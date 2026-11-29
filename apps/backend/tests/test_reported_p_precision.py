import json
from xml.etree import ElementTree

import pytest

from multi_agent.citation_provenance_rules import purify_citation_provenance_prose
from multi_agent.compliance_disclosure_rules import purify_compliance_prose
from multi_agent.cross_chapter_consistency_rules import purify_consistency_prose
from multi_agent.defense_rehearsal_rules import build_defense_rehearsal_pack, sanitize_rehearsal_prose
from multi_agent.executive_policy_brief_rules import build_executive_policy_brief
from multi_agent.page_budget_density_rules import purify_page_budget_prose
from multi_agent.plot_sandbox import sanitize_outbound_plot_svg
from multi_agent.roadshow_defense_rules import sanitize_roadshow_text, synthesize_roadshow_defense_outline
from multi_agent.submission_bundle_rules import sanitize_blind_and_academic_text


@pytest.mark.parametrize("sanitize", [
    purify_citation_provenance_prose, purify_compliance_prose, purify_consistency_prose,
    sanitize_rehearsal_prose, purify_page_budget_prose, sanitize_roadshow_text,
    lambda text: sanitize_blind_and_academic_text(text)[0],
])
def test_text_delivery_keeps_displayed_precision_separate_from_bounds(sanitize):
    raw = "原表P＝.00，p=0.0000。复核 p = 0.004，另一项 p < 0.0001；录入 p = 0.0e-3。"
    expected = "原表p 值按原精度显示为 .00，p 值按原精度显示为 0.0000。复核 p = 0.004，另一项 p < 0.0001；录入 p = 0.0e-3。"
    assert sanitize(raw) == expected
    assert sanitize(expected) == expected


def test_svg_export_preserves_a_rounded_label_and_an_independent_test_bound():
    svg = '<svg xmlns="http://www.w3.org/2000/svg"><text>原表 p=0.000</text><text>另一检验 p &lt; 0.0001</text></svg>'
    root = ElementTree.fromstring(sanitize_outbound_plot_svg(svg))
    assert list(root.itertext()) == ["原表 p 值按原精度显示为 0.000", "另一检验 p < 0.0001"]


@pytest.mark.parametrize("build", [
    build_executive_policy_brief, build_defense_rehearsal_pack, synthesize_roadshow_defense_outline,
])
def test_delivery_without_results_does_not_supply_a_significance_bound(build):
    assert "p < 0.0001" not in json.dumps(build({}), ensure_ascii=False)


@pytest.mark.parametrize(("sentence", "anchor"), [
    ("OR = 2.12，p=0.000。", "OR = 2.12（p 值按原精度显示为 0.000）"),
    ("OR = 0.94（p = 0.43）。", "OR = 0.94（p = 0.43）"),
    ("OR = 1.20。另一检验 p < 0.0001。", "OR = 1.20。"),
])
def test_rehearsal_effect_anchor_only_quotes_its_own_test(sentence, anchor):
    payload = {"sections": [{"title": "结果", "body": sentence}]}
    rendered = json.dumps(build_defense_rehearsal_pack(payload), ensure_ascii=False)
    assert anchor in rendered
    assert "p < 0.0001" not in rendered


def test_policy_brief_retains_significance_precision_of_finding():
    payload = {"sections": [{"title": "检验", "body": "回归模型 OR = 2.12，p = 0.000。"}]}
    findings = json.dumps(build_executive_policy_brief(payload)["keyFindings"], ensure_ascii=False)
    assert "p 值按原精度显示为 0.000" in findings
    assert "p < 0.0001" not in findings
