import csv
import io
import re
from sqlalchemy import select, func, text as sql_text
from shared.errors import ApiError
from shared.contracts import canonical, fingerprint, integer, uuid_string
from infrastructure.database.models import RateEvent, SurveyRelease, SurveyResponse, Version, now, new_id
from infrastructure.security import keyed, random_token
from multi_agent.agents.survey_agent.services import surveys as domain

_SAFE_NEGATIVE_DECIMAL_RE = re.compile(r"^-(?:\d+(?:\.\d+)?|\.\d+)$")
_FORMULA_LEAD_CHARS = ("=", "+", "@", "|", "\t", "\r", "\n")


def sanitize_csv_cell(value: str) -> str:
    """OWASP CSV formula-injection defense preserving legitimate negative decimals (e.g. -12, -0.55)."""
    if not value:
        return value
    if value[0] in ("\t", "\r", "\n"):
        return "'" + value
    stripped = value.lstrip(" ")
    if not stripped:
        return value
    lead = stripped[0]
    if lead in _FORMULA_LEAD_CHARS:
        return "'" + value
    if lead == "-" and not _SAFE_NEGATIVE_DECIMAL_RE.fullmatch(stripped.rstrip(" ")):
        return "'" + value
    return value


def sanitize_csv_document(raw_csv: str) -> str:
    """Re-encode downloadable CSV rows with strict OWASP formula neutralization while keeping headers intact."""
    rows = list(csv.reader(io.StringIO(raw_csv, newline="")))
    if not rows:
        return ""
    stream = io.StringIO(newline="")
    writer = csv.writer(stream, lineterminator="\r\n")
    writer.writerow(rows[0])
    for row in rows[1:]:
        writer.writerow([sanitize_csv_cell(cell) for cell in row])
    return stream.getvalue()

class SurveyService:

    def __init__(self, *, settings, owned_project, operation):
        self.settings = settings
        self.owned_project = owned_project
        self.operation = operation
        'Reuse the session/auth contracts without widening anonymous authority.'

    def project_release(self, *, session, user, project_id, release_id, edit=False, lock=False):
        self.owned_project(session, user, project_id, edit=edit)
        uuid_string(release_id)
        query = select(SurveyRelease).where(SurveyRelease.id == release_id, SurveyRelease.project_id == project_id).execution_options(populate_existing=True)
        row = session.execute(query.with_for_update() if lock else query).scalar_one_or_none()
        if row is None:
            raise ApiError(404, 'not_found', '问卷发布记录不存在。')
        return row

    def public_release(self, *, session, token, lock=False):
        if not re.fullmatch('[A-Za-z0-9_-]{43}', token):
            raise ApiError(404, 'not_found', '问卷不存在。')
        session.execute(sql_text("SELECT set_config('evix.survey_token',:token,true)"), {'token': token})
        query = select(SurveyRelease).where(SurveyRelease.token == token).execution_options(populate_existing=True)
        row = session.execute(query.with_for_update() if lock else query).scalar_one_or_none()
        if row is None:
            raise ApiError(404, 'not_found', '问卷不存在。')
        return row

    def list_releases(self, *, project_id: str, user, session):
        self.owned_project(session, user, project_id)
        rows = session.scalars(select(SurveyRelease).where(SurveyRelease.project_id == project_id).order_by(SurveyRelease.created_at.desc(), SurveyRelease.id.desc())).all()
        return {'surveys': [domain.release_view(row) for row in rows]}

    async def publish(self, *, project_id: str, user, session, data):
        project, _ = self.owned_project(session, user, project_id, edit=True, lock=True)
        op, repeated = self.operation(session, user, 'survey-publish:' + project_id, data)
        if repeated:
            return op.response
        expected = integer(data['expectedQuestionnaireRevision'], 1)
        if expected != project.questionnaire_revision:
            raise ApiError(409, 'revision_conflict', '问卷版本已变化，请重新载入后发布。')
        version = session.scalar(select(Version).where(Version.project_id == project_id, Version.revision == expected))
        if version is None:
            raise ApiError(409, 'unsaved_questionnaire', '请先保存问卷。')
        design = domain.publishable_design(version.design)
        max_responses, per_ip_limit, quota_rules = domain.validate_publish_limits(
            design,
            max_responses=data.get('maxResponses'),
            per_ip_limit=data.get('perIpLimit'),
            quota_rules=data.get('quotaRules'),
        )
        existing = session.scalar(select(SurveyRelease).where(SurveyRelease.project_id == project_id, SurveyRelease.version_id == version.id))
        if existing:
            op.response = domain.release_view(existing)
            session.commit()
            return op.response
        if session.scalar(select(func.count()).select_from(SurveyRelease).where(SurveyRelease.project_id == project_id)) >= 50:
            raise ApiError(409, 'release_limit', '每个项目最多发布50个问卷版本。')
        release = SurveyRelease(
            id=new_id(),
            project_id=project_id,
            version_id=version.id,
            questionnaire_revision=expected,
            token=random_token(),
            public_design=domain.public_design(design),
            classification='synthetic' if self.settings.mode == 'local_test' else 'actual',
            revision=1,
            status='open',
            response_count=0,
            response_bytes=0,
            max_responses=max_responses,
            per_ip_limit=per_ip_limit,
            quota_rules=quota_rules,
            created_at=now(),
        )
        session.add(release)
        session.flush()
        op.response = domain.release_view(release)
        session.commit()
        return op.response

    async def close(self, *, project_id: str, release_id: str, user, session, data):
        release = self.project_release(session=session, user=user, project_id=project_id, release_id=release_id, edit=True, lock=True)
        op, repeated = self.operation(session, user, 'survey-close:' + release_id, data)
        if repeated:
            return op.response
        if integer(data['expectedRevision'], 1) != release.revision:
            raise ApiError(409, 'revision_conflict', '回收状态已变化，请刷新。')
        if release.status == 'open':
            release.status, release.closed_at, release.revision = ('closed', now(), release.revision + 1)
        session.flush()
        op.response = domain.release_view(release)
        session.commit()
        return op.response

    def export_dataset(self, *, project_id: str, release_id: str, user, session):
        self.project_release(session=session, user=user, project_id=project_id, release_id=release_id)
        session.execute(sql_text('SELECT pg_advisory_xact_lock(:key)'), {'key': int(fingerprint(['survey', release_id])[:15], 16)})
        release = self.project_release(session=session, user=user, project_id=project_id, release_id=release_id)
        version = session.get(Version, release.version_id)
        responses = session.scalars(select(SurveyResponse).where(SurveyResponse.release_id == release_id).order_by(SurveyResponse.created_at, SurveyResponse.id)).all()
        result = domain.dataset_view(release, version.design, responses)
        result['downloadCsv'] = sanitize_csv_document(result['csv'])
        if len(canonical(result).encode('utf-8')) > domain.MAX_DATASET_BYTES:
            raise ApiError(413, 'dataset_too_large', '答卷导出超过容量，请联系项目管理员。')
        return result

    def telemetry(self, *, project_id: str, release_id: str, user, session):
        self.project_release(session=session, user=user, project_id=project_id, release_id=release_id)
        session.execute(sql_text('SELECT pg_advisory_xact_lock(:key)'), {'key': int(fingerprint(['survey', release_id])[:15], 16)})
        release = self.project_release(session=session, user=user, project_id=project_id, release_id=release_id)
        responses = session.scalars(
            select(SurveyResponse)
            .where(SurveyResponse.release_id == release_id)
            .order_by(SurveyResponse.created_at, SurveyResponse.id)
        ).all()
        return domain.telemetry_view(release, responses)

    def get_public(self, *, token: str, session):
        release = self.public_release(session=session, token=token)
        return {'id': release.id, 'status': release.status, 'classification': release.classification, **release.public_design}

    async def submit(self, *, token: str, session, data, client_host: str = 'unknown'):
        key = uuid_string(data['idempotencyKey'])
        duration_ms = domain.validate_duration_ms(data.get('durationMs'))
        session.execute(sql_text("SELECT set_config('evix.submission_key',:key,true)"), {'key': key})
        release = self.public_release(session=session, token=token)
        session.execute(sql_text('SELECT pg_advisory_xact_lock(:key)'), {'key': int(fingerprint(['survey', release.id])[:15], 16)})
        release = self.public_release(session=session, token=token, lock=True)
        digest = keyed(self.settings, 'survey-response/v1', canonical(data))
        existing = session.scalar(select(SurveyResponse).where(SurveyResponse.release_id == release.id, SurveyResponse.idempotency_key == key))
        if existing:
            if existing.payload_hash != digest:
                raise ApiError(409, 'idempotency_conflict', '提交标识已用于不同答卷。')
            return domain.receipt(existing, release)
        if release.status != 'open':
            raise ApiError(409, 'survey_closed', '本问卷已结束回收。')
        answers, visibility = domain.validate_answers(release.public_design, data['answers'])
        size = len(canonical(answers).encode('utf-8'))
        if size > domain.MAX_REQUEST_BYTES:
            raise ApiError(413, 'response_too_large', '答卷内容超过64 KiB，请缩短开放题回答。')

        norm_host = str(client_host or 'unknown').strip() or 'unknown'
        ip_hmac = keyed(self.settings, f'survey-ip/v1:{release.id}', norm_host)
        ip_rate_scope = f'svip:{ip_hmac[:59]}'
        per_ip_limit = int(getattr(release, 'per_ip_limit', None) or domain.DEFAULT_PER_IP_LIMIT)
        enforce_ip_limit = not (
            self.settings.mode == 'local_test'
            and norm_host == 'testclient'
            and per_ip_limit == domain.DEFAULT_PER_IP_LIMIT
        )
        if enforce_ip_limit:
            resp_ip_cnt = int(
                session.scalar(
                    select(func.count())
                    .select_from(SurveyResponse)
                    .where(SurveyResponse.release_id == release.id, SurveyResponse.ip_hmac == ip_hmac)
                )
                or 0
            )
            rate_ip_cnt = int(
                session.scalar(
                    select(func.count())
                    .select_from(RateEvent)
                    .where(RateEvent.scope == ip_rate_scope)
                )
                or 0
            )
            if max(resp_ip_cnt, rate_ip_cnt) >= per_ip_limit:
                raise ApiError(
                    429,
                    'survey_ip_rate_limit',
                    '当前网络或设备的答卷提交次数已达本问卷上限，请勿重复提交。',
                )

        max_responses = min(
            domain.MAX_RESPONSES,
            int(getattr(release, 'max_responses', None) or domain.MAX_RESPONSES),
        )
        if release.response_count >= max_responses or release.response_bytes + size > domain.MAX_ANSWER_BYTES:
            raise ApiError(409, 'survey_capacity', '本问卷回收容量已满。')

        quota_rules = list(getattr(release, 'quota_rules', None) or [])
        matched_rules = domain.matching_quota_rules(release.public_design, quota_rules, answers, visibility)
        if matched_rules:
            visible_responses = session.scalars(
                select(SurveyResponse).where(SurveyResponse.release_id == release.id)
            ).all()
            for m_rule in matched_rules:
                q_scope = keyed(
                    self.settings,
                    f'survey-quota/v1:{release.id}',
                    f"{m_rule['questionId']}:{m_rule['choiceCode']}",
                )
                rate_q_cnt = int(
                    session.scalar(
                        select(func.count())
                        .select_from(RateEvent)
                        .where(RateEvent.scope == q_scope)
                    )
                    or 0
                )
                resp_q_cnt = sum(
                    1
                    for r in visible_responses
                    if domain.answer_matches_quota_rule(r.answers or {}, r.visibility or {}, m_rule)
                )
                if max(rate_q_cnt, resp_q_cnt) >= m_rule['maxCount']:
                    raise ApiError(
                        409,
                        'survey_quota_full',
                        f"该受访分组（{m_rule['label']}）回收名额已满，感谢您的参与。",
                    )

        attention_passed = domain.detect_attention_passed(release.public_design, answers, visibility)
        response = SurveyResponse(
            id=new_id(),
            release_id=release.id,
            idempotency_key=key,
            payload_hash=digest,
            answers=answers,
            visibility=visibility,
            duration_ms=duration_ms,
            ip_hmac=ip_hmac,
            attention_passed=attention_passed,
            created_at=now(),
        )
        session.add(response)
        session.add(RateEvent(scope=ip_rate_scope))
        for m_rule in matched_rules:
            q_scope = keyed(
                self.settings,
                f'survey-quota/v1:{release.id}',
                f"{m_rule['questionId']}:{m_rule['choiceCode']}",
            )
            session.add(RateEvent(scope=q_scope))
        release.response_count += 1
        release.response_bytes += size
        session.flush()
        result = domain.receipt(response, release)
        session.commit()
        return result
