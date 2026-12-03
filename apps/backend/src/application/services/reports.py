from datetime import datetime, timedelta, timezone
from sqlalchemy import func, select
from infrastructure.database.models import Member, ReportVersion, SectionComment, User, new_id, now
from shared.errors import ApiError
from shared.contracts import integer, uuid_string, fingerprint
from multi_agent.agents.writing_agent.services import reports as domain


class ReportService:

    def __init__(self, *, owned_project, operation):
        self.owned_project = owned_project
        self.operation = operation

    def latest(self, *, session, project_id):
        return session.execute(
            select(ReportVersion)
            .where(ReportVersion.project_id == project_id)
            .order_by(ReportVersion.revision.desc())
            .limit(1)
        ).scalar_one_or_none()

    def by_revision(self, *, session, project_id, revision: int):
        return session.execute(
            select(ReportVersion).where(
                ReportVersion.project_id == project_id,
                ReportVersion.revision == revision,
            )
        ).scalar_one_or_none()

    def get_report(self, *, project_id: str, user, session):
        project, _ = self.owned_project(session, user, project_id)
        report = self.latest(session=session, project_id=project.id)
        return {'report': domain.view(report) if report else None}

    def versions(self, *, project_id: str, beforeRevision: int | None = None, user, session):
        project, _ = self.owned_project(session, user, project_id)
        query = select(ReportVersion).where(ReportVersion.project_id == project.id)
        if beforeRevision is not None:
            query = query.where(ReportVersion.revision < integer(beforeRevision, 1))
        items = session.execute(query.order_by(ReportVersion.revision.desc()).limit(31)).scalars().all()
        return {
            'versions': [domain.view(v, False) for v in items[:30]],
            'nextBeforeRevision': items[29].revision if len(items) > 30 else None,
        }

    def version(self, *, project_id: str, version_id: str, user, session):
        project, _ = self.owned_project(session, user, project_id)
        uuid_string(version_id)
        item = session.execute(
            select(ReportVersion).where(
                ReportVersion.id == version_id,
                ReportVersion.project_id == project.id,
            )
        ).scalar_one_or_none()
        if item is None:
            raise ApiError(404, 'not_found', '版本不存在。')
        return domain.view(item)

    async def save(self, *, project_id: str, user, session, data, force_section_merge: bool = False):
        project, _ = self.owned_project(session, user, project_id, edit=True, lock=True)
        if 'allowSectionMerge' in data and type(data['allowSectionMerge']) is not bool:
            raise ApiError()
        if force_section_merge and data.get('allowSectionMerge') is False:
            raise ApiError()

        allow_merge = bool(force_section_merge or data.get('allowSectionMerge') is True)
        scope = ('report-merge:' if force_section_merge else 'report:') + project.id
        op, repeated = self.operation(session, user, scope, data)
        if repeated:
            return op.response

        if force_section_merge:
            has_expected = 'expectedRevision' in data
            has_base = 'baseRevision' in data
            if not has_expected and not has_base:
                raise ApiError()
            expected = integer(
                data['expectedRevision'] if has_expected else data['baseRevision'],
                0,
                2147483646,
            )
            if has_expected and has_base and integer(data['baseRevision'], 0, 2147483646) != expected:
                raise ApiError()
        else:
            expected = integer(data['expectedRevision'], 0, 2147483646)

        previous = self.latest(session=session, project_id=project.id)
        current_revision = previous.revision if previous else 0
        if current_revision >= 2147483647:
            raise ApiError(409, 'version_limit', '报告版本已达上限，请归档后新建项目。')

        if not allow_merge:
            if expected != current_revision:
                raise ApiError(409, 'revision_conflict', '报告已有新版本，请保留当前编辑并核对。')
            content = domain.report_content(data['content'])
            item = ReportVersion(
                id=new_id(),
                project_id=project.id,
                revision=expected + 1,
                content=content,
                content_hash=fingerprint(content),
                created_by=user.id,
            )
            session.add(item)
            session.flush()
            op.response = domain.view(item)
            session.commit()
            return op.response

        incoming_checked = domain.report_content(data['content'])
        if expected == current_revision:
            merged_content = incoming_checked
            merged_section_ids: list[str] = []
        else:
            if expected > current_revision or expected == 0:
                raise ApiError(
                    409,
                    'revision_conflict',
                    '报告已有新版本且缺少共同历史基线版本，请先同步最新草稿后再合并。',
                )
            base_version = self.by_revision(
                session=session,
                project_id=project.id,
                revision=expected,
            )
            if base_version is None:
                raise ApiError(
                    409,
                    'revision_conflict',
                    '报告历史基线版本不存在，请先同步最新草稿后再合并。',
                )
            merged_content, merged_section_ids = domain.merge_report_sections(
                base_version.content,
                previous.content,
                incoming_checked,
            )

        item = ReportVersion(
            id=new_id(),
            project_id=project.id,
            revision=current_revision + 1,
            content=merged_content,
            content_hash=fingerprint(merged_content),
            created_by=user.id,
        )
        session.add(item)
        session.flush()
        op.response = {**domain.view(item), 'mergedSectionIds': merged_section_ids}
        session.commit()
        return op.response

    def _comment_author_map(self, *, session, team_id: str, user_ids: set[str]) -> dict[str, tuple[str, str]]:
        if not user_ids:
            return {}
        rows = session.execute(
            select(User.id, User.email, Member.role)
            .outerjoin(Member, (Member.team_id == team_id) & (Member.user_id == User.id))
            .where(User.id.in_(user_ids))
        ).all()
        return {uid: (email or '', role or 'member') for uid, email, role in rows}

    def comments(
        self,
        *,
        project_id: str,
        sectionId: str | None = None,
        includeResolved: bool = True,
        user,
        session,
    ):
        project, _ = self.owned_project(session, user, project_id, edit=False)
        query = select(SectionComment).where(SectionComment.project_id == project.id)
        if sectionId is not None and sectionId != '':
            clean_section_id = domain.comment_section_id(sectionId)
            query = query.where(SectionComment.section_id == clean_section_id)
        if not includeResolved:
            query = query.where(SectionComment.resolved.is_(False))
        items = (
            session.execute(
                query.order_by(SectionComment.created_at.asc(), SectionComment.id.asc())
            )
            .scalars()
            .all()
        )
        authors = self._comment_author_map(
            session=session,
            team_id=project.team_id,
            user_ids={item.user_id for item in items},
        )
        return {
            'comments': [
                domain.comment_view(
                    item,
                    author_email=authors.get(item.user_id, ('', 'member'))[0],
                    author_role=authors.get(item.user_id, ('', 'member'))[1],
                )
                for item in items
            ]
        }

    async def create_comment(self, *, project_id: str, user, session, data):
        project, role = self.owned_project(session, user, project_id, edit=False, lock=True)
        if role not in domain.COMMENT_WRITE_ROLES:
            raise ApiError(403, 'permission_denied', '当前只读观摩成员无权发表或处理章节批注。')

        op = None
        if 'idempotencyKey' in data:
            op, repeated = self.operation(session, user, 'report-comment:' + project.id, data)
            if repeated:
                return op.response

        section_id, comment_text = domain.comment_input(data)
        total = session.execute(
            select(func.count())
            .select_from(SectionComment)
            .where(SectionComment.project_id == project.id)
        ).scalar_one()
        if int(total) >= domain.MAX_PROJECT_COMMENTS:
            raise ApiError(
                409,
                'comment_limit',
                '当前项目章节批注数量已达上限，请先归档或清理历史批注。',
            )

        latest_ts = session.execute(
            select(SectionComment.created_at)
            .where(SectionComment.project_id == project.id)
            .order_by(SectionComment.created_at.desc())
            .limit(1)
        ).scalar_one_or_none()
        ts = now()
        if latest_ts is not None:
            if isinstance(latest_ts, str):
                latest_ts = datetime.fromisoformat(latest_ts)
            prev_ts = latest_ts if latest_ts.tzinfo is not None else latest_ts.replace(tzinfo=timezone.utc)
            cur_ts = ts if ts.tzinfo is not None else ts.replace(tzinfo=timezone.utc)
            if cur_ts <= prev_ts:
                ts = prev_ts + timedelta(microseconds=1)

        item = SectionComment(
            id=new_id(),
            project_id=project.id,
            user_id=user.id,
            section_id=section_id,
            body=comment_text,
            resolved=False,
            created_at=ts,
        )
        session.add(item)
        session.flush()
        payload = domain.comment_view(item, author_email=user.email, author_role=role)
        if op is not None:
            op.response = payload
        session.commit()
        return payload

    async def resolve_comment(self, *, project_id: str, comment_id: str, user, session, data: dict):
        project, role = self.owned_project(session, user, project_id, edit=False, lock=True)
        if role not in domain.COMMENT_WRITE_ROLES:
            raise ApiError(403, 'permission_denied', '当前只读观摩成员无权发表或处理章节批注。')
        uuid_string(comment_id)
        if 'resolved' in data and type(data['resolved']) is not bool:
            raise ApiError()
        target_resolved = data.get('resolved', True)

        op = None
        if 'idempotencyKey' in data:
            op, repeated = self.operation(
                session,
                user,
                f'report-comment-resolve:{project.id}:{comment_id}',
                data,
            )
            if repeated:
                return op.response

        item = session.execute(
            select(SectionComment).where(
                SectionComment.id == comment_id,
                SectionComment.project_id == project.id,
            )
        ).scalar_one_or_none()
        if item is None:
            raise ApiError(404, 'not_found', '章节批注不存在。')

        item.resolved = target_resolved
        session.flush()
        authors = self._comment_author_map(
            session=session,
            team_id=project.team_id,
            user_ids={item.user_id},
        )
        author_email, author_role = authors.get(item.user_id, ('', 'member'))
        payload = domain.comment_view(item, author_email=author_email, author_role=author_role)
        if op is not None:
            op.response = payload
        session.commit()
        return payload
