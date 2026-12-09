"""HTTP routes for the IDE multi-step file pipeline planner."""
from __future__ import annotations

import asyncio

from fastapi import Depends, Request, Response

from application.services.ide_pipeline import build_ide_pipeline_plan
from evix_api.requests import body

IDE_PLAN_REQUIRED = ("prompt",)
IDE_PLAN_OPTIONAL = ("mentions", "hasDataset", "hasQuestionnaire", "sectionCount", "csvPreview")
IDE_PLAN_LIMIT = 2_600_000


def register_ide_pipeline(app, *, auth, db, owned_project):
    @app.post("/api/projects/{project_id}/ide/plan")
    async def plan_ide_pipeline(
        project_id: str,
        request: Request,
        response: Response,
        user=Depends(auth),
        session=Depends(db),
    ):
        owned_project(session, user, project_id)
        data = await body(request, IDE_PLAN_REQUIRED, IDE_PLAN_OPTIONAL, limit=IDE_PLAN_LIMIT)
        plan = await asyncio.to_thread(
            build_ide_pipeline_plan,
            project_id=project_id,
            prompt=data["prompt"],
            mentions=data.get("mentions"),
            has_dataset=data.get("hasDataset", False),
            has_questionnaire=data.get("hasQuestionnaire", False),
            section_count=data.get("sectionCount", 0),
            csv_preview=data.get("csvPreview"),
        )
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        return plan
