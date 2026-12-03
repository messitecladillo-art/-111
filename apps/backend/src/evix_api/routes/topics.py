from collections.abc import Mapping
from urllib.parse import urlsplit
from fastapi import Depends, Request
from evix_api.requests import body
from application.services.topics import TopicAdvisorService
from multi_agent.study_diversity import (
    PLOT_KERNEL_IDS,
    STUDY_ARCHETYPE_IDS,
    StudyDiversityPlanner,
)
from shared.errors import ApiError


def register_topics(app, settings, db, session_user, lock_user, operation, owned_service, generator, corpus=None):
    service = TopicAdvisorService(settings=settings, lock_user=lock_user, operation=operation, owned_service=owned_service, generator=generator, corpus=corpus)
    diversity_planner = StudyDiversityPlanner()

    def auth(request: Request, session=Depends(db)):
        user, _ = session_user(request, session)
        return user

    def enforce_guest_origin(request: Request) -> None:
        req_origin = request.headers.get('origin')
        referer = request.headers.get('referer')
        referer_ok = True
        if referer is not None:
            parts = urlsplit(referer)
            ref_origin = (
                f'{parts.scheme}://{parts.netloc}'
                if parts.scheme and parts.netloc and not parts.username and not parts.password
                else ''
            )
            referer_ok = ref_origin in settings.allowed_origins
        if (
            req_origin not in settings.allowed_origins
            or not referer_ok
            or request.headers.get('sec-fetch-site') == 'cross-site'
        ):
            raise ApiError(403, 'origin_forbidden', '请从本站发起操作。')

    @app.get('/api/topic-advisor/proposals')
    def history(user=Depends(auth), session=Depends(db)):
        return service.history(user=user, session=session)

    @app.get('/api/topic-advisor/proposals/{operation_id}')
    def receipt(operation_id: str, user=Depends(auth), session=Depends(db)):
        return service.receipt(operation_id=operation_id, user=user, session=session)

    @app.post('/api/topic-advisor/proposals', status_code=201)
    async def propose(request: Request, user=Depends(auth), session=Depends(db)):
        data = await body(request, ('serviceId', 'serviceRevision', 'idempotencyKey', 'consent', 'catalogVersion', 'profile', 'candidateIds', 'goal'), ('lookupId',), limit=20000)
        return await service.propose(user=user, session=session, check_session=lambda session, **kwargs: session_user(request, session, **kwargs), data=data)

    @app.post('/api/topics/diversity-plan')
    async def diversity_plan(request: Request, session=Depends(db)):
        user, _ = session_user(request, session, required=False)
        if user is None:
            enforce_guest_origin(request)
        data = await body(
            request,
            ('topic',),
            ('existingFingerprints', 'preferredArchetype', 'preferredPlotKernel', 'topKCorpus', 'campusScope'),
            limit=32768,
        )

        raw_topic = data.get('topic')
        if not isinstance(raw_topic, str) or not (2 <= len(raw_topic.strip()) <= 300):
            raise ApiError(422, 'invalid_input', '请填写2至300字的研究主题。')

        raw_existing = data.get('existingFingerprints')
        if raw_existing is None:
            existing_fps = []
        elif isinstance(raw_existing, list) and len(raw_existing) <= 64:
            existing_fps = []
            for item in raw_existing:
                if isinstance(item, str) and len(item) <= 512:
                    existing_fps.append(item)
                elif isinstance(item, Mapping) and len(item) <= 32:
                    existing_fps.append(dict(item))
                else:
                    raise ApiError(422, 'invalid_input', '已注册结构指纹项格式无效。')
        else:
            raise ApiError(422, 'invalid_input', '已注册结构指纹列表格式无效或数量超限。')

        pref_arch = data.get('preferredArchetype')
        if pref_arch is not None and (not isinstance(pref_arch, str) or pref_arch not in STUDY_ARCHETYPE_IDS):
            raise ApiError(422, 'invalid_input', '指定的研究结构母型不受支持。')

        pref_kernel = data.get('preferredPlotKernel')
        if pref_kernel is not None and (not isinstance(pref_kernel, str) or pref_kernel not in PLOT_KERNEL_IDS):
            raise ApiError(422, 'invalid_input', '指定的科学剧情核不受支持。')

        top_k = data.get('topKCorpus', 3)
        if top_k is None:
            top_k = 3
        elif isinstance(top_k, bool) or not isinstance(top_k, int) or top_k not in (2, 3):
            raise ApiError(422, 'invalid_input', '参考骨架检索篇数须为2或3。')

        campus_scope = data.get('campusScope')
        if campus_scope is not None and (not isinstance(campus_scope, str) or len(campus_scope.strip()) > 80):
            raise ApiError(422, 'invalid_input', '赛区或院校范围标识格式无效。')

        plan = diversity_planner.plan(
            raw_topic.strip(),
            existing_fingerprints=existing_fps,
            preferred_archetype=pref_arch,
            preferred_plot_kernel=pref_kernel,
            top_k_corpus=top_k,
            campus_scope=campus_scope.strip() if isinstance(campus_scope, str) and campus_scope.strip() else None,
        )
        payload = plan.to_dict()
        payload['authMode'] = 'authenticated' if user is not None else 'guest'
        return payload
