"""Public entry point. Keep domain steps in workflow/services/tools."""

from copy import deepcopy
from typing import Any, Mapping

from multi_agent.agents.contracts import AgentRole, AgentTool, StepExecutor, ToolResult
from multi_agent.agents.runtime import require_output
from multi_agent.questionnaire_rules import (
    QUESTIONNAIRE_REDTEAM_RULE_CODES,
    audit_questionnaire_redteam,
)
from .schemas import SurveyInput, SurveyOutput
from .state import SurveyState
from .tools import build_tools
from .workflow import SurveyWorkflow


def _merge_bias_risks(existing: Any, incoming: list[str]) -> list[str]:
    merged: list[str] = []
    if isinstance(existing, list):
        for item in existing:
            text = str(item or "").strip()
            if text and text not in merged:
                merged.append(text)
    for item in incoming:
        text = str(item or "").strip()
        if text and text not in merged:
            merged.append(text)
    return merged


class SurveyAgent:
    """Survey Agent: questionnaire and sampling design. Each run owns its state; no global task state."""

    role = AgentRole.SURVEY
    redteam_rule_codes = QUESTIONNAIRE_REDTEAM_RULE_CODES

    def __init__(self, *, executors: Mapping[str, StepExecutor] | None = None,
                 tools: Mapping[str, AgentTool] | None = None):
        registry = build_tools()
        base_check = registry["check_questionnaire"]

        def check_questionnaire_with_redteam(questionnaire: dict) -> ToolResult:
            structural = base_check(questionnaire)
            redteam = audit_questionnaire_redteam(questionnaire)
            return ToolResult(
                data={
                    **structural.data,
                    "redteam_passed": redteam["passed"],
                    "redteam_score": redteam["score"],
                    "redteam_summary": redteam["summary"],
                    "redteam_findings": redteam["findings"],
                    "bias_risks": redteam["biasRisks"],
                },
                artifact_refs=list(structural.artifact_refs),
                evidence_refs=list(structural.evidence_refs),
                classification=structural.classification,
            )

        def run_redteam_tool(questionnaire: dict) -> ToolResult:
            return ToolResult(data=audit_questionnaire_redteam(questionnaire))

        registry["check_questionnaire"] = check_questionnaire_with_redteam
        registry["audit_questionnaire_redteam"] = run_redteam_tool
        registry.update(tools or {})
        self._workflow = SurveyWorkflow(executors=executors, tools=registry)

    def audit_questionnaire(self, design: Mapping[str, Any] | None) -> dict[str, Any]:
        """Run the 12-dimension national-award anti-bias & blind-review red-team audit."""
        return audit_questionnaire_redteam(design)

    def run(self, task: SurveyInput | Mapping[str, Any]) -> SurveyOutput:
        """Return a validated output or raise AgentExecutionError with safe state."""
        return require_output(self.run_with_state(task))

    def run_with_state(self, task: SurveyInput | Mapping[str, Any]) -> SurveyState:
        """Inspect step outcomes, tool receipts and an explicit terminal status."""
        state = self._workflow.run(task)
        dq_step = state.step_results.get("design_questionnaire")
        if isinstance(dq_step, dict) and isinstance(dq_step.get("questionnaire"), Mapping):
            step_copy = deepcopy(dq_step)
            step_audit = audit_questionnaire_redteam(step_copy["questionnaire"])
            step_copy.setdefault("redteam_findings", step_audit["findings"])
            if step_audit["biasRisks"] or "bias_risks" in step_copy:
                step_copy["bias_risks"] = _merge_bias_risks(step_copy.get("bias_risks"), step_audit["biasRisks"])
            state.step_results["design_questionnaire"] = step_copy

        if state.output is not None:
            q_copy = deepcopy(state.output.deliverable.questionnaire)
            s_copy = deepcopy(state.output.deliverable.sampling)
            redteam = audit_questionnaire_redteam(q_copy)
            q_copy["redteam_findings"] = redteam["findings"]
            q_copy["redteam_summary"] = redteam["summary"]
            if redteam["biasRisks"] or "bias_risks" in s_copy:
                s_copy["bias_risks"] = _merge_bias_risks(s_copy.get("bias_risks"), redteam["biasRisks"])
            state.output.deliverable.questionnaire = q_copy
            state.output.deliverable.sampling = s_copy
        return state
