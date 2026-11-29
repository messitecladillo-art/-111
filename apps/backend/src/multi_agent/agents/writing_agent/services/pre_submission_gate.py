"""Writing-agent facade re-exporting shared pre-submission red-team rules."""
from __future__ import annotations

from multi_agent.pre_submission_rules import (
    CLICHE_TERMS,
    DEFAULT_COMPETITION_17,
    _compute_abstract_layout_chars,
    _extract_nonsignificant_constructs,
    _extract_sections,
    _find_blind_school,
    _is_appendix_section,
    _sanitize_gate_ui_text,
    run_preflight_audit,
)

__all__ = [
    "CLICHE_TERMS",
    "DEFAULT_COMPETITION_17",
    "_compute_abstract_layout_chars",
    "_extract_nonsignificant_constructs",
    "_extract_sections",
    "_find_blind_school",
    "_is_appendix_section",
    "_sanitize_gate_ui_text",
    "run_preflight_audit",
]
