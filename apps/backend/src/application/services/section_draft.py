import asyncio
from datetime import timedelta
from sqlalchemy import func, select, text as sql_text
from shared.errors import ApiError, ProviderFailure
from shared.contracts import uuid_string
from infrastructure.database.models import Operation, RateEvent, Service, now
from infrastructure.security import keyed
from application.services.managed_compute import (
    is_managed_service_row,
    needs_vllm_probe,
    record_managed_execution_failure,
    refresh_vllm_gateway_health,
    reserve_managed_credits,
    resolve_service_execution_target,
)
from multi_agent.agents.writing_agent.services import section_draft as domain

# A section draft is longer and rarer than a conversation turn, and still billed to the user's own key.
DRAFTS_PER_HOUR = 20


class SectionDraftService:
    """One model draft of a report section: recorded before dispatch, replayed by key, reconciled by receipt."""

    def __init__(self, *, settings, lock_user, operation, owned_service, generator):
        self.settings = settings
        self.lock_user = lock_user
        self.operation = operation
        self.owned_service = owned_service
        self.generator = generator

    def receipt(self, *, draft_id, user, session):
        op = session.get(Operation, (user.id, domain.SCOPE, draft_id))
        if not op or not op.response:
            raise ApiError(404, 'not_found', '拟稿回执不存在。')
        domain.expire_draft(op)
        session.commit()
        return op.response

    async def create_draft(self, *, user, session, check_session, raw_data):
        key_id = uuid_string(raw_data['idempotencyKey'])
        if needs_vllm_probe(self.settings, action="section_draft"):
            existing_key = session.scalar(
                select(Operation.key).where(
                    Operation.user_id == user.id,
                    Operation.scope == domain.SCOPE,
                    Operation.key == key_id,
                )
            )
            if existing_key is None:
                raw_sid = raw_data.get('serviceId') if isinstance(raw_data, dict) else None
                try:
                    sid = uuid_string(raw_sid)
                except ApiError:
                    sid = None
                if sid is not None:
                    svc = session.get(Service, sid)
                    is_managed_svc = bool(
                        svc is not None
                        and not svc.deleted
                        and svc.user_id == user.id
                        and is_managed_service_row(svc)
                    )
                    if svc is not None and hasattr(session, "expire"):
                        session.expire(svc)
                    if is_managed_svc:
                        await refresh_vllm_gateway_health(self.settings, action="section_draft")
        self.lock_user(session, user)
        op, repeated = self.operation(session, user, domain.SCOPE, raw_data)
        if repeated:
            domain.expire_draft(op)
            session.commit()
            return op.response
        data = domain.request_input(raw_data)
        service = self.owned_service(session, user, data['serviceId'], lock=True)
        if service.revision != data['serviceRevision']:
            raise ApiError(409, 'revision_conflict', '模型服务已变化，请重新选择。')
        if 'report' not in service.capabilities:
            raise ApiError(422, 'capability_unavailable', '此服务未启用报告能力。')
        scope = keyed(self.settings, 'agent-draft-call-rate/v1', user.id)
        count = session.scalar(select(func.count()).select_from(RateEvent).where(RateEvent.scope == scope, RateEvent.created_at > now() - timedelta(hours=1)))
        if count >= DRAFTS_PER_HOUR:
            raise ApiError(429, 'call_rate_limit', f'每小时最多{DRAFTS_PER_HOUR}次拟稿调用。')
        active = session.execute(select(Operation).where(Operation.user_id == user.id, Operation.scope == domain.SCOPE, Operation.key != op.key, Operation.response['status'].as_string() == 'running')).scalars().all()
        for previous in active:
            domain.expire_draft(previous)
            if previous.response['status'] == 'running':
                raise ApiError(429, 'call_active', '上一份拟稿还在生成，请先核对它的回执。')
        session.flush()
        unknown = select(Operation.key).where(Operation.user_id == user.id, Operation.scope == domain.SCOPE, Operation.key != op.key, Operation.response['status'].as_string() == 'outcome_unknown', Operation.response['inputFingerprint'].as_string() == domain.input_fingerprint(data)).exists()
        if session.scalar(select(unknown)):
            raise ApiError(409, 'outcome_unknown', '同样的拟稿有一次结果尚未明确，请先核对原回执。')
        config, key, is_managed = resolve_service_execution_target(self.settings, service, action="section_draft")
        message = domain.draft_prompt(data)
        if key in message or domain.contains_secret({name: data[name] for name in ('section', 'project', 'facts', 'findings', 'existing', 'outline') if name in data}, key):
            raise ApiError(422, 'sensitive_input', '资料包含服务密钥，请移除后重试。')
        credit_res = reserve_managed_credits(
            session,
            self.settings,
            user,
            service=service,
            action='section_draft',
            operation_key=op.key,
            detail_note=str(data.get('section', {}).get('title', '') or '')[:32],
        )
        session.add(RateEvent(scope=scope))
        op.response = domain.draft_receipt(data, self.settings.provider_mode)
        session.commit()
        draft, failure, usage = (None, None, None)
        try:
            async with asyncio.timeout(90):
                raw = await self.generator.section_draft(config, key, message)
                # Billed once the provider answered, whether or not the draft is then accepted.
                usage = getattr(raw, 'usage', None)
                if not isinstance(raw, str) or key in raw:
                    raise ProviderFailure('invalid_response')
                draft = domain.parse_draft(raw, {fact['id'] for fact in data['facts']})
                if domain.contains_secret(draft, key):
                    raise ProviderFailure('invalid_response')
        except ProviderFailure as error:
            failure = error
        except (TimeoutError, asyncio.CancelledError):
            failure = ProviderFailure('provider_timeout', unknown=True)
        except Exception:
            failure = ProviderFailure('provider_failure', unknown=True)
        finally:
            key = ''
        if failure is not None:
            record_managed_execution_failure(config, is_managed, failure.code)
        session.execute(sql_text("SELECT set_config('evix.user_id', :id, true)"), {'id': user.id})
        current = session.execute(select(Operation).where(Operation.user_id == user.id, Operation.scope == domain.SCOPE, Operation.key == op.key).with_for_update().execution_options(populate_existing=True)).scalar_one()
        if current.response['status'] == 'running':
            status = 'outcome_unknown' if failure and failure.unknown else 'failed' if failure else 'ready'
            current.response = {**current.response, 'status': status, 'paragraphs': draft['paragraphs'] if draft else [],
                                'droppedParagraphs': draft['droppedParagraphs'] if draft else 0,
                                'errorCode': failure.code if failure else None, 'usage': usage, 'finishedAt': domain.iso(now())}
        session.commit()
        if credit_res is not None:
            if current.response.get('status') == 'ready':
                credit_res.settle(session, usage=usage)
            else:
                credit_res.refund(session, reason=failure.code if failure else 'not_ready')
        check_session(session)
        return current.response
