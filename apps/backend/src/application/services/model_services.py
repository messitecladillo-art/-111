from sqlalchemy import select, func
from shared.errors import ApiError
from application.agent_model_bindings import hybrid_role_binding_plan
from multi_agent.neural_model_presets import (
    NEURAL_PRESETS_SCHEMA_VERSION, PRESET_BY_ID, build_compatible_service_config, list_neural_model_presets,
)
from shared.contracts import uuid_string, integer, text
from infrastructure.database.models import Service, new_id
from infrastructure.security import config_view, encrypt, decrypt
from application.services.managed_compute import (
    CREDIT_SCHEDULE,
    configured_cloud_ready,
    create_credit_voucher,
    is_managed_service_row,
    is_vllm_circuit_open,
    list_credit_vouchers,
    managed_pool_ready,
    provision_user_managed_services,
    revoke_credit_voucher,
)

class ModelConfigurationService:

    def __init__(self, *, settings, lock_user, operation, settings_input, owned_service):
        self.settings = settings
        self.lock_user = lock_user
        self.operation = operation
        self.settings_input = settings_input
        self.owned_service = owned_service

    def neural_presets(self, role_binding):
        presets = list_neural_model_presets(role_binding, verified_only=True)
        return {
            "schema": NEURAL_PRESETS_SCHEMA_VERSION,
            "presets": [{"provenanceWarning": None, **preset} for preset in presets],
        }

    def neural_service_config(self, data):
        preset_id = text(data["presetId"], 120, 1)
        base_url = text(data["baseUrl"], 512, 1)
        preset = PRESET_BY_ID.get(preset_id)
        if not preset or not preset.get("verifiedBenchmarks"):
            raise ApiError(422, "unknown_neural_preset", "请选择已验证的专有模型。")
        if not preset["serviceCapabilities"]:
            raise ApiError(422, "unsupported_model_service", "该模型需要专用评分服务。")
        tokens = integer(data["maxOutputTokens"], 128, 4096) if "maxOutputTokens" in data else None
        try:
            built = build_compatible_service_config(preset_id, base_url, max_output_tokens=tokens)
        except ValueError:
            raise ApiError(422, "destination_not_allowed", "服务地址未获运营者允许。") from None
        config = {
            "label": preset["displayName"], "capabilities": list(preset["serviceCapabilities"]),
            **{key: built[key] for key in ("provider", "baseUrl", "model", "maxOutputTokens")},
        }
        self.settings_input(config)
        return {"serviceConfig": config, "presetId": preset_id,
                "roleBinding": built["roleBinding"], "recommendedTemperature": built["recommendedTemperature"]}

    def hybrid_plan(self):
        return {"plan": hybrid_role_binding_plan()}

    def managed_status(self, *, user=None):
        presets = list_neural_model_presets(None, verified_only=True)
        vllm_url = str(self.settings.managed_vllm_base_url or "").strip()
        vllm_has_key = bool(self.settings.managed_vllm_api_key)
        vllm_ready = bool(vllm_url and (vllm_has_key or self.settings.provider_mode == "fixture"))
        fb_provider = str(self.settings.managed_fallback_provider or "").strip()
        fb_has_key = bool(self.settings.managed_fallback_api_key)
        fb_ready = bool(fb_provider and (fb_has_key or (self.settings.provider_mode == "fixture" and fb_provider != "")))
        pool_ready = managed_pool_ready(self.settings)
        cloud_ready = fb_ready or configured_cloud_ready(self.settings)
        circuit_open = is_vllm_circuit_open(vllm_url)
        vllm_operational = vllm_ready and not circuit_open

        if vllm_operational and fb_ready:
            active_mode = "dual_active"
            mode_label = "平台专精算力集群与云端通道双活就绪"
        elif vllm_operational:
            active_mode = "managed_vllm"
            mode_label = "平台统一专精研究算力集群已就绪"
        elif circuit_open and cloud_ready:
            active_mode = "cloud_fallback"
            mode_label = "专精算力节点休眠熔断中，已自动切换云端通道"
        elif circuit_open:
            active_mode = "degraded_vllm_cooldown"
            mode_label = "专精算力节点休眠重连中，暂由自配或本地向导响应"
        elif cloud_ready:
            active_mode = "cloud_fallback"
            mode_label = "平台统一托管算力池已就绪，免配密钥即开即用"
        else:
            active_mode = "user_service_only"
            mode_label = "当前采用个人或赛队自配模型服务模式"

        preset_ids = [str(p["presetId"]) for p in presets if p.get("serviceCapabilities")]
        preset_summaries = [
            {
                "presetId": p["presetId"],
                "displayName": p["displayName"],
                "roleBinding": p["roleBinding"],
                "servedModelName": p.get("vllmServedModelName", ""),
                "serviceCapabilities": list(p.get("serviceCapabilities", ())),
            }
            for p in presets
            if p.get("serviceCapabilities")
        ]
        is_operator = bool(user is not None and getattr(user, "email", "") in self.settings.invited_emails)
        return {
            "schema": "ManagedComputeStatus/v1",
            "managedVllmConfigured": vllm_ready,
            "vllmConfigured": vllm_ready,
            "managedVllmBaseUrl": vllm_url if is_operator else "",
            "vllmCircuitOpen": circuit_open,
            "multiLoraEnabled": vllm_ready,
            "maxLoraAdapters": 5,
            "fallbackConfigured": fb_ready,
            "fallbackProvider": fb_provider,
            "dualActiveReady": vllm_operational and fb_ready,
            "managedPoolReady": pool_ready,
            "isOperator": is_operator,
            "creditSchedule": list(CREDIT_SCHEDULE),
            "activeMode": active_mode,
            "modeLabel": mode_label,
            "defaultTrialCredits": int(self.settings.default_team_trial_credits),
            "availablePresets": preset_ids,
            "presets": preset_ids,
            "presetSummaries": preset_summaries,
        }

    def provision_managed(self, *, user, session):
        return provision_user_managed_services(session, self.settings, user, lock_user=self.lock_user)

    def list_vouchers(self, *, user, session):
        return list_credit_vouchers(session, self.settings, user)

    def create_voucher(self, *, user, session, data):
        return create_credit_voucher(session, self.settings, user, data)

    def revoke_voucher(self, *, user, session, voucher_id: str):
        return revoke_credit_voucher(session, self.settings, user, voucher_id)

    def services(self, *, user, session):
        return {'services': [config_view(s) for s in session.execute(select(Service).where(Service.user_id == user.id, Service.deleted.is_(False))).scalars()]}

    async def create_service(self, *, user, session, data):
        self.lock_user(session, user)
        op, repeated = self.operation(session, user, 'services', data)
        if repeated:
            return op.response
        config = self.settings_input(data)
        if session.scalar(select(func.count()).select_from(Service).where(Service.user_id == user.id, Service.deleted.is_(False))) >= 8:
            raise ApiError(409, 'service_limit', '最多保存8个服务。')
        s = Service(id=new_id(), user_id=user.id, revision=1, **config)
        encrypt(self.settings, s, data['apiKey'])
        session.add(s)
        op.response = config_view(s)
        session.commit()
        return op.response

    async def edit_service(self, *, service_id: str, user, session, data):
        self.lock_user(session, user)
        uuid_string(service_id)
        op, repeated = self.operation(session, user, 'service:' + service_id, data)
        if repeated:
            return op.response
        s = self.owned_service(session, user, service_id, lock=True)
        if is_managed_service_row(s):
            raise ApiError(403, 'managed_service_readonly', '平台统一托管算力由系统维护，无需手动修改。')
        if integer(data['expectedRevision'], 1) != s.revision:
            raise ApiError(409, 'revision_conflict', '配置已变化，请刷新。')
        if s.revision >= 2147483647:
            raise ApiError(409, 'version_limit', '服务版本上限已达到，请新建配置。')
        config = self.settings_input(data)
        if (config['provider'] != s.provider or config['base_url'] != s.base_url) and 'apiKey' not in data:
            raise ApiError(422, 'new_key_required', '改变服务地址必须重新提供密钥。')
        key = data.get('apiKey') or decrypt(self.settings, s)
        for name, value in config.items():
            setattr(s, name, value)
        s.revision += 1
        encrypt(self.settings, s, key)
        op.response = config_view(s)
        session.commit()
        return op.response

    async def remove_service(self, *, service_id: str, user, session, data):
        self.lock_user(session, user)
        op, repeated = self.operation(session, user, 'delete-service:' + service_id, data)
        if repeated:
            return None
        s = self.owned_service(session, user, service_id, lock=True)
        if is_managed_service_row(s):
            raise ApiError(403, 'managed_service_readonly', '平台统一托管算力由系统维护，无需手动修改。')
        if integer(data['expectedRevision'], 1) != s.revision:
            raise ApiError(409, 'revision_conflict', '配置已变化，请刷新。')
        s.deleted, s.ciphertext, s.iv = (True, b'', b'')
        op.response = {'deleted': True}
        session.commit()
        return None
