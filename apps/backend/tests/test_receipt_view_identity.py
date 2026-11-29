from copy import deepcopy

from application.workflow_data_tools import (
    build_falsification_reviewer_tools, build_inline_sandbox, inline_dataset_legacy_digest,
)


def make_sandbox(questions, answers):
    return build_inline_sandbox(
        title="synthetic identity fixture",
        classification="simulated",
        questions=questions,
        rows=[{"answers": row} for row in answers],
    )


def test_recoding_the_same_answers_creates_a_new_dataset_version():
    questions = [
        {"id": "g", "variable": "group", "type": "single", "choices": [
            {"code": "a", "label": "A"}, {"code": "b", "label": "B"},
        ]},
        {"id": "y", "variable": "wait", "type": "number", "text": "waiting minutes"},
    ]
    answers = [{"g": "a" if i < 10 else "b", "y": i} for i in range(20)]
    before = make_sandbox(questions, answers)
    recoded = deepcopy(questions)
    recoded[0]["choices"][0]["label"], recoded[0]["choices"][1]["label"] = "B", "A"
    after = make_sandbox(recoded, answers)
    assert before.dataset_sha256 != after.dataset_sha256
    assert before.dataset_sha256 == make_sandbox(deepcopy(questions), answers).dataset_sha256
    assert inline_dataset_legacy_digest(before, "synthetic identity fixture") == inline_dataset_legacy_digest(after, "synthetic identity fixture")
    old = before.test_group_difference("wait", "group").data
    new = after.test_group_difference("wait", "group").data
    assert old["table"]["rows"][0][:3] == ["A", 10, 4.5]
    assert new["table"]["rows"][0][:3] == ["B", 10, 4.5]
    assert not after.is_current_receipt(old)


def test_two_cleaning_plans_with_equal_dimensions_bind_different_source_rows():
    items = ["a", "b", "c", "d"]
    questions = [{"id": name, "variable": name, "type": "likert"} for name in items]
    questions.append({"id": "wait", "variable": "wait", "type": "number"})
    answers = [
        {"a": 1, "b": 1, "c": 1, "d": 1, "wait": 1},
        {"a": 1, "b": 2, "wait": 9},
        *[{"a": 1, "b": 2, "c": 3, "d": 4, "wait": 5} for _ in range(5)],
    ]
    first = make_sandbox(questions, answers)
    second = make_sandbox(questions, answers)
    raw = first.inspect_distribution(["wait"]).data
    first.apply_cleaning_pipeline(min_valid_ratio=0.5, drop_straightliners=True)
    second.apply_cleaning_pipeline(min_valid_ratio=0.9, drop_straightliners=False)
    a = first.inspect_distribution(["wait"]).data
    b = second.inspect_distribution(["wait"]).data
    assert a["n_effective"] == b["n_effective"] == 6
    assert (a["columns"][0]["mean"], b["columns"][0]["mean"]) == (5.6667, 4.3333)
    assert a["working_view_sha256"] != b["working_view_sha256"]
    assert first.is_current_receipt(a) and not first.is_current_receipt(raw)
    audit = build_falsification_reviewer_tools(sandbox=first)["verify_evidence_hashes"]
    assert audit([raw["snapshot_id"]]).data["auditVerified"] is False
    assert audit([]).data["auditVerified"] is False
    assert audit([a["snapshot_id"]]).data["auditVerified"] is True
    assert raw["snapshot_id"] not in audit().data["verifiedSnapshots"]


def test_changing_a_score_invalidates_only_receipts_using_that_score():
    questions = [{"id": v, "variable": v, "type": "number"} for v in ("a", "b", "c")]
    sb = make_sandbox(questions, [{"a": i, "b": i + 1, "c": 2 * i} for i in range(12)])
    raw = sb.inspect_distribution(["a"]).data
    sb.purify_scale_reliability("score", ["a", "b"])
    score = sb.inspect_distribution(["construct:score"]).data
    sb.purify_scale_reliability("other", ["a", "c"])
    other = sb.inspect_distribution(["construct:other"]).data
    assert all(sb.is_current_receipt(r) for r in (raw, score, other))
    sb.purify_scale_reliability("score", ["b", "c"])
    assert sb.is_current_receipt(raw) and sb.is_current_receipt(other)
    assert not sb.is_current_receipt(score)


def test_recalibrating_entropy_weights_clears_excluded_rows_and_expires_old_receipt():
    variables = ("outcome", "partial_outcome", "treatment", "covariate")
    questions = [{"id": name, "variable": name, "type": "number"} for name in variables]
    answers = []
    for i in range(48):
        treatment = i % 2
        covariate = (i // 2) % 12
        outcome = 10 + covariate + treatment
        answers.append({
            "outcome": outcome, "partial_outcome": outcome if i else None,
            "treatment": treatment, "covariate": covariate,
        })
    sandbox = make_sandbox(questions, answers)
    first = sandbox.compute_entropy_balancing_att("outcome", "treatment", ["covariate"]).data
    weight = first["derived_weight_variable"]
    excluded_row = sandbox.active_rows[0]
    assert excluded_row.visibility[weight] and excluded_row.answers[weight] > 0
    assert sandbox.is_current_receipt(first)

    second = sandbox.compute_entropy_balancing_att("partial_outcome", "treatment", ["covariate"]).data
    assert second["derived_weight_variable"] == weight
    assert excluded_row.answers[weight] is None
    assert not excluded_row.visibility[weight]
    assert all(row.visibility[weight] and row.answers[weight] > 0 for row in sandbox.active_rows[1:])
    assert not sandbox.is_current_receipt(first)
    assert sandbox.is_current_receipt(second)
