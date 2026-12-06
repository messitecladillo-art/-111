"""A report section drafted by the 证见 Agent: what a request may carry, what the prompt holds, what a draft may say."""
import json
from uuid import uuid4

import pytest

from multi_agent.agents.writing_agent.services import section_draft as draft
from shared.errors import ApiError, ProviderFailure


def request(**extra):
    data = {"schemaVersion": 1, "idempotencyKey": str(uuid4()),
            "section": {"node": "sample.profile", "title": "样本特征分析", "purpose": "描述样本结构并说明代表性。",
                        "moves": ["先总述有效样本", "再分述各项人口特征"], "needs": ["图"], "length": [400, 900]},
            "project": {"title": "社区体育设施满意度调查（教学模拟）", "objective": "找出设施改进的优先次序", "population": "本市常住居民"},
            "facts": [{"id": "F1", "text": "「受访者构成」：有效样本 212 人（共 240 人）"}, {"id": "F2", "text": "「受访者构成」：女性占 54.2%"}],
            "findings": [{"title": "高年级满意度更低", "interpretation": "差异来自开放时间。", "scope": "仅限本校。", "action": "延长开放时间。"}],
            "existing": "", "serviceId": str(uuid4()), "serviceRevision": 1, "consent": True}
    data.update(extra)
    return data


def test_a_valid_request_is_kept_exactly_and_the_prompt_holds_the_section_and_the_number_rule():
    data = request()
    assert draft.request_input(data) == data
    prompt = draft.draft_prompt(data)
    assert "不可信资料" in prompt and "样本特征分析" in prompt and "{F编号}" in prompt and "不得自己写任何阿拉伯数字" in prompt
    assert "本节建议共 400 到 900 字" in prompt
    assert json.loads(prompt.split("资料JSON：", 1)[1])["facts"] == data["facts"]
    assert draft.input_fingerprint(data) == draft.input_fingerprint({**data, "idempotencyKey": str(uuid4())})


@pytest.mark.parametrize("change", [
    {"schemaVersion": 2}, {"idempotencyKey": "x"}, {"facts": [{"id": "F0", "text": "x"}]}, {"facts": [{"id": "F1", "text": "a"}, {"id": "F1", "text": "b"}]},
    {"facts": [{"id": "F1", "text": "x" * 161}]}, {"facts": [{"id": f"F{i + 1}", "text": "x"} for i in range(draft.MAX_FACTS + 1)]},
    {"existing": "x" * 3001}, {"section": {**request()["section"], "length": [900, 400]}}, {"section": {**request()["section"], "moves": ["x"] * 9}},
    {"findings": [{"title": "x"}]}, {"project": {"title": "x"}}, {"extra": 1},
])
def test_a_malformed_request_is_refused(change):
    with pytest.raises(ApiError):
        draft.request_input(request(**change))


def test_the_prompt_orders_a_result_paragraph_and_names_the_common_misreadings():
    prompt = draft.draft_prompt(request())
    assert "样本与条件、结果与对应的图表、它支持的解释、因设计限制尚不能推及的范围" in prompt
    assert "不是概率的倍数" in prompt and "不显著不写成没有差异" in prompt and "模拟数据的结果不写成调查发现" in prompt


def test_a_request_at_the_browser_budget_still_fits_the_prompt():
    # The browser trims a draft request to 34000 bytes; the rules added to the prompt must not push such a request over.
    data = request(facts=[{"id": f"F{i + 1}", "text": "长" * 150} for i in range(60)], existing="长" * 2000)
    assert len(json.dumps(data, ensure_ascii=False).encode("utf-8")) >= 33000
    assert draft.request_input(data) == data
    assert draft.encoded_size(draft.draft_prompt(data)) <= draft.PROMPT_BYTES


def test_consent_and_size_are_explained():
    with pytest.raises(ApiError) as refused:
        draft.request_input(request(consent=False))
    assert refused.value.code == "consent_required"
    with pytest.raises(ApiError) as large:
        draft.request_input(request(facts=[{"id": f"F{i + 1}", "text": "长" * 160} for i in range(80)], existing="长" * 3000,
                                    findings=[{"title": "长" * 80, "interpretation": "长" * 600, "scope": "长" * 300, "action": "长" * 300}] * 20))
    assert large.value.code == "input_too_large"


def test_a_draft_keeps_only_paragraphs_whose_numbers_are_all_facts():
    raw = "```json\n" + json.dumps({"paragraphs": [
        {"text": "本次调查有效样本为{F1}，其中{F2}。"},
        {"text": "调查覆盖了 5 个街道。"},
        {"text": "调查覆盖了５个街道。"},
        {"text": "引用了不存在的{F9}。"},
        {"text": "样本结构与总体大体一致，但仍需（待补：总体的性别比例）。"},
    ]}, ensure_ascii=False) + "\n```"
    assert draft.parse_draft(raw, {"F1", "F2"}) == {"droppedParagraphs": 3, "paragraphs": [
        {"text": "本次调查有效样本为{F1}，其中{F2}。", "facts": ["F1", "F2"]},
        {"text": "样本结构与总体大体一致，但仍需（待补：总体的性别比例）。", "facts": []}]}


@pytest.mark.parametrize("raw", ["不是 JSON", json.dumps({"paragraphs": []}), json.dumps({"paragraphs": [{"text": "共 3 个"}]}),
                                 json.dumps({"paragraphs": "x"}), json.dumps({"paragraphs": [{"text": "好"}], "extra": 1}),
                                 pytest.param("x" * 70000, id="oversized")])
def test_a_draft_out_of_shape_or_with_nothing_left_is_an_invalid_response(raw):
    with pytest.raises(ProviderFailure) as failure:
        draft.parse_draft(raw, {"F1"})
    assert failure.value.code == "invalid_response"


def test_a_draft_keeps_at_most_eight_paragraphs_and_counts_the_rest():
    raw = json.dumps({"paragraphs": [{"text": f"第{'一二三四五六七八九十'[i]}段，引用{{F1}}。"} for i in range(10)]}, ensure_ascii=False)
    parsed = draft.parse_draft(raw, {"F1"})
    assert len(parsed["paragraphs"]) == draft.MAX_PARAGRAPHS and parsed["droppedParagraphs"] == 2


def test_the_receipt_starts_running_and_binds_the_request():
    data = request()
    receipt = draft.draft_receipt(data, "fixture")
    assert receipt["status"] == "running" and receipt["modelCalled"] is True and receipt["node"] == "sample.profile"
    assert receipt["inputFingerprint"] == draft.input_fingerprint(data) and receipt["paragraphs"] == [] and receipt["createdAt"].endswith("Z")


def test_a_secret_is_found_in_decoded_text_or_a_property_name():
    assert draft.contains_secret({"facts": [{"id": "F1", "text": "密钥 sk-123"}]}, "sk-123")
    assert draft.contains_secret({"sk-123": 1}, "sk-123")
    assert not draft.contains_secret({"facts": []}, "sk-123")


def test_a_summarising_section_carries_an_outline_and_is_told_to_add_nothing_new():
    outline = [{"title": "样本特征分析", "excerpt": "受访者以高年级学生为主。"}, {"title": "回归模型分析", "excerpt": "课程评价与满意度正相关。"}]
    data = request(section={**request()["section"], "node": "abstract", "title": "摘要"}, outline=outline)
    assert draft.request_input(data) == data
    prompt = draft.draft_prompt(data)
    assert "只能复述其中已有的方法、发现与建议" in prompt and "摘录里的数字同样不能照抄" in prompt
    assert json.loads(prompt.split("资料JSON：", 1)[1])["outline"] == outline
    plain = request()
    assert "outline" not in draft.draft_prompt(plain) and draft.input_fingerprint(data) != draft.input_fingerprint({**data, "outline": outline[:1]})
    for bad in ([{"title": "x"}], [{"title": "", "excerpt": "x"}], [{"title": "x", "excerpt": "长" * 401}], [{"title": "x", "excerpt": ""}] * 61, "x"):
        with pytest.raises(ApiError):
            draft.request_input(request(outline=bad))


def test_optional_competition_name_and_action_phrasing():
    data = request(project={**request()["project"], "competitionName": "“益普索杯”第十七届全国大学生市场调查与分析大赛"})
    assert draft.request_input(data) == data
    prompt = draft.draft_prompt(data)
    assert "“益普索杯”第十七届全国大学生市场调查与分析大赛" in prompt
    assert "具体落地动作" in prompt and "具体抓手" not in prompt

    null_comp = request(project={**request()["project"], "competitionName": None})
    assert draft.request_input(null_comp) == null_comp
    assert "全国大学生市场调查与分析大赛" in draft.draft_prompt(null_comp)

    for bad_comp in (123, "x" * 121, "bad\x00name"):
        with pytest.raises(ApiError):
            draft.request_input(request(project={**request()["project"], "competitionName": bad_comp}))


def test_wave53_abstract_contract_budget_and_keyword_retention():
    outline = [{"title": "三、调查数据处理及检验", "excerpt": "有效回收样本通过信效度检验。"},
               {"title": "五、实证回归分析", "excerpt": "核销便利与跨区转化显著正向关联。"}]
    data = request(
        section={**request()["section"], "node": "abstract", "title": "摘要", "length": [900, 1020]},
        facts=[{"id": f"F{i + 1}", "text": "长" * 140} for i in range(55)],
        existing="长" * 1800,
        outline=outline,
    )
    assert draft.request_input(data) == data
    prompt = draft.draft_prompt(data)
    assert "摘要专项契约" in prompt and "Delta of Understanding" in prompt
    assert "900 到 1,020 字" in prompt and "严禁独立成段报模型菜名" in prompt
    assert "严禁出现任何阿拉伯数字" in prompt and "具体抓手" not in prompt
    assert draft.encoded_size(prompt) <= draft.PROMPT_BYTES

    raw = json.dumps({"paragraphs": [
        {"text": "针对供需剪刀差，本研究聚焦核心转化断点，有效样本为{F1}。"},
        {"text": "关键词：武汉马拉松；票根经济；空间分流；结构方程模型"},
    ]}, ensure_ascii=False)
    parsed = draft.parse_draft(raw, {"F1"})
    assert parsed["droppedParagraphs"] == 0 and len(parsed["paragraphs"]) == 2
    assert parsed["paragraphs"][1]["text"].startswith("关键词：")


def test_parse_draft_allows_structural_digit_labels_while_rejecting_fabricated_empirical_numbers():
    allowed_paragraphs = [
        {"text": "量表部分由Q1至Q24构成，其中题项Q12与q3采用5点李克特量表测度，均值为{F1}。"},
        {"text": "问卷同时包含3级量表与7级量表维度，覆盖核心构念并保持5级量表单调口径。"},
        {"text": "第1章界定研究背景，第3章第2节完成抽样设计，第1类与第2组差异见第4步及第2维度第3阶段分析，效应量为{F2}。"},
        {"text": "回归优势比的95%置信区间为{F1}，稳健性检验同步核对95% CI、99% CI与90%置信区间边界。"},
    ]
    parsed = draft.parse_draft(json.dumps({"paragraphs": allowed_paragraphs}, ensure_ascii=False), {"F1", "F2"})
    assert parsed["droppedParagraphs"] == 0
    assert len(parsed["paragraphs"]) == len(allowed_paragraphs)
    assert "Q12" in parsed["paragraphs"][0]["text"] and "5点李克特量表" in parsed["paragraphs"][0]["text"]
    assert "第1类" in parsed["paragraphs"][2]["text"] and "第3章" in parsed["paragraphs"][2]["text"]
    assert "95%置信区间" in parsed["paragraphs"][3]["text"] and "95% CI" in parsed["paragraphs"][3]["text"]

    fabricated_cases = [
        "题项Q12的样本均值达到4.23，显著高于中位数。",
        "第1类客群占比为68.5%，为全样本最大细分群体。",
        "本次调查回收有效问卷n = 500份，满足建模要求。",
        "核心自变量回归系数显著（p = 0.002），关联方向稳健。",
        "有95%的受访者对社区服务表示满意。",
        "优势比的95% CI为[1.12, 2.34]，不包含基准值。",
        "采用5级量表测度后，满意度得分为3.85分。",
        "样本量Q500份进入最终模型。",
        "采用4级量表或15级量表进行评分。",
        "使用全角数字６８.５％伪装统计占比。",
        "尝试通过占位符拆字偷渡Q{F1}5与9{F1}5% CI。",
        "尝试通过占位符拆字偷渡第{F1}1类客群占比。",
        "尝试通过占位符拆字偷渡第1{F1}类客群占比。",
        "尝试通过占位符拆字偷渡5{F1}级量表得分。",
        "尝试通过前置占位符拼接{F1}5级量表得分。",
        "尝试通过占位符拆字偷渡95{F1}% CI边界。",
        "尝试通过占位符拆字偷渡95%{F1}CI边界。",
        "尝试通过前置占位符拼接{F1}95% CI边界。",
        "尝试通过后置占位符拼接Q1{F1}得分。",
        "尝试通过前置占位符拼接{F1}Q12得分。",
    ]
    for bad_text in fabricated_cases:
        mixed_raw = json.dumps(
            {"paragraphs": [{"text": bad_text}, {"text": "严格通过占位符引用事实：{F1}。"}]},
            ensure_ascii=False,
        )
        res = draft.parse_draft(mixed_raw, {"F1"})
        assert res["droppedParagraphs"] == 1, f"Fabricated empirical number was NOT rejected: {bad_text}"
        assert len(res["paragraphs"]) == 1 and res["paragraphs"][0]["facts"] == ["F1"]


def test_section_draft_accepts_up_to_140_compact_facts_and_rejects_141():
    assert draft.MAX_FACTS == 140
    ok_data = request(facts=[{"id": f"F{i + 1}", "text": f"回归项{i + 1}的p为<0.001"} for i in range(140)])
    assert draft.request_input(ok_data) == ok_data
    with pytest.raises(ApiError):
        draft.request_input(request(facts=[{"id": f"F{i + 1}", "text": "x"} for i in range(141)]))
