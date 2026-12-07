"""Unit tests for proposals prompt and parse_proposal default 3..8 and signaled up-to-32 contracts."""
import json

import pytest

from multi_agent.agents.survey_agent.services import proposals
from shared.errors import ProviderFailure


def _make_raw(count: int) -> str:
    items = [
        {
            "text": f"题项 {i}：您对服务维度 {i} 的认可程度如何？",
            "type": "likert" if i > 2 else "single",
            "choices": [] if i > 2 else ["选项一", "选项二"],
            "researchQuestion": f"RQ{i}",
            "decisionUse": f"支持决策 {i}",
        }
        for i in range(1, count + 1)
    ]
    return json.dumps(
        {
            "title": "消费者体验拟议问卷",
            "objective": "评估服务关键体验维度",
            "population": "近期服务使用人群",
            "items": items,
        },
        ensure_ascii=False,
    )


def test_default_proposal_contract_stays_three_to_eight_items():
    p = proposals.prompt({"topic": "社区生鲜配送满意度"})
    assert "3至8题" in p and "互斥" in p and "不兼问" in p

    parsed = proposals.parse_proposal(_make_raw(5))
    assert len(parsed["questions"]) == 5

    for bad_count in (2, 9):
        with pytest.raises(ProviderFailure):
            proposals.parse_proposal(_make_raw(bad_count))


def test_rich_proposal_allows_up_to_32_items_when_signaled():
    p_dict = proposals.prompt({"topic": "新能源汽车使用体验", "itemCount": 24})
    assert "24题" in p_dict and "互斥" in p_dict and "不兼问" in p_dict

    p_str = proposals.prompt("请设计一份32题的完整问卷用于实证建模")
    assert "32题" in p_str and "互斥" in p_str and "不兼问" in p_str

    parsed_24 = proposals.parse_proposal(_make_raw(24), max_items=24)
    assert len(parsed_24["questions"]) == 24
    assert parsed_24["questions"][-1]["variable"] == "Q24"

    parsed_32 = proposals.parse_proposal(_make_raw(32), brief="需要32题完整问卷")
    assert len(parsed_32["questions"]) == 32
    assert parsed_32["questions"][-1]["variable"] == "Q32"

    with pytest.raises(ProviderFailure):
        proposals.parse_proposal(_make_raw(33), max_items=32)


def test_rich_prompt_embeds_questionnaire_engineering_contract_without_forbidden_brackets():
    p_rich = proposals.prompt({"topic": "城市社区智慧助餐满意度调查", "itemCount": 20, "rich": True})
    assert "12至20题" in p_rich
    assert "screening" in p_rich and "routing" in p_rich
    assert "reverse" in p_rich
    assert "互斥" in p_rich and "不兼问" in p_rich
    for ch in "【】「」『』":
        assert ch not in p_rich


def test_parse_proposal_accepts_rich_metadata_and_rejects_unknown_keys():
    rich_payload = {
        "title": "新能源汽车社区共享充电桩使用体验拟议问卷",
        "objective": "评估充电桩可达性、计价透明与售后响应对复用意愿的条件关联",
        "population": "近半年在社区使用过新能源充电桩的车主群体",
        "geography": "上海市浦东新区与闵行区试点社区",
        "period": "过去六个月",
        "recruitment": "多阶段分层抽样结合社区车库拦截访问",
        "introduction": "您好！我们是大学生调研团队，本问卷全程匿名，无需填写姓名或手机号，预计耗时4分钟。",
        "items": [
            {
                "text": "请问您过去六个月内是否在社区内使用过共享充电桩？",
                "type": "single",
                "choices": ["每周使用两次及以上", "每月使用一至三次", "从未接触或完全不了解（结束作答）"],
                "purpose": "screening",
                "construct": "目标经历前置甄别",
                "analysis": "routing",
                "researchQuestion": "筛选具有实际使用经历的目标车主样本",
                "decisionUse": "排除零接触样本，确保体验量表测量效度",
            },
            {
                "text": "您的周岁年龄处于以下哪个区间？",
                "type": "single",
                "choices": ["18至29岁", "30至44岁", "45至59岁", "60岁及以上"],
                "purpose": "background",
                "construct": "受访者年龄分组",
                "analysis": "comparison",
                "researchQuestion": "不同年龄段车主的充电习惯差异",
                "decisionUse": "按年龄分层检验群体异质性",
            },
            {
                "text": "小区内共享充电桩的空位预约流程清晰易懂。",
                "type": "likert",
                "choices": [],
                "purpose": "research",
                "construct": "流程便捷感知",
                "analysis": "measurement",
                "reverse": False,
                "minLabel": "完全不同意",
                "maxLabel": "完全同意",
                "researchQuestion": "评估预约流程便捷度水平",
                "decisionUse": "指导小程序预约界面精简优化",
            },
            {
                "text": "扫码启动与结算计费步骤整体上让我感到繁琐。",
                "type": "likert",
                "choices": [],
                "purpose": "research",
                "construct": "流程便捷感知",
                "analysis": "measurement",
                "reverse": True,
                "minLabel": "完全不同意",
                "maxLabel": "完全同意",
                "researchQuestion": "核验预约与结算操作阻力",
                "decisionUse": "定位需优先简化的一线交互步骤",
            },
            {
                "text": "为确认页面选项显示正常，本题请直接选择“完全同意”。",
                "type": "likert",
                "choices": [],
                "purpose": "background",
                "construct": "作答注意力质控",
                "analysis": "description",
                "minLabel": "完全不同意",
                "maxLabel": "完全同意",
                "researchQuestion": "核查受访者是否认真阅读题干",
                "decisionUse": "清洗阶段剔除未按指令作答的无效问卷",
            },
            {
                "text": "您对社区充电桩后续运营改进有哪些具体建议？",
                "type": "text",
                "choices": [],
                "purpose": "research",
                "analysis": "coding",
                "researchQuestion": "收集开放性痛点与优化诉求",
                "decisionUse": "补充定量量表未覆盖的场景细节",
            },
        ],
    }

    parsed = proposals.parse_proposal(json.dumps(rich_payload, ensure_ascii=False), max_items=20)
    assert parsed["geography"] == "上海市浦东新区与闵行区试点社区"
    assert parsed["period"] == "过去六个月"
    assert parsed["recruitment"] == "多阶段分层抽样结合社区车库拦截访问"
    assert "大学生调研团队" in parsed["introduction"]
    assert len(parsed["questions"]) == 6

    q_screen, q_age, q_pos, q_rev, q_attn, q_open = parsed["questions"]
    assert q_screen["purpose"] == "screening" and q_screen["analysis"] == "routing"
    assert q_screen["condition"] is None
    for follow_q in (q_age, q_pos, q_rev, q_attn, q_open):
        assert follow_q["condition"] == {"questionId": q_screen["id"], "codes": ["1", "2"]}
    assert q_pos["reverse"] is False and q_pos["minLabel"] == "完全不同意" and q_pos["maxLabel"] == "完全同意"
    assert q_rev["reverse"] is True and q_rev["construct"] == "流程便捷感知"
    assert q_attn["purpose"] == "background" and q_attn["analysis"] == "description" and q_attn["reverse"] is False
    assert q_open["analysis"] == "coding"

    bad_root = {**rich_payload, "unknownExtraRoot": "forbidden"}
    with pytest.raises(ProviderFailure):
        proposals.parse_proposal(json.dumps(bad_root, ensure_ascii=False), max_items=20)

    bad_item = {
        **rich_payload,
        "items": [{**rich_payload["items"][0], "unknownExtraItem": 1}, *rich_payload["items"][1:]],
    }
    with pytest.raises(ProviderFailure):
        proposals.parse_proposal(json.dumps(bad_item, ensure_ascii=False), max_items=20)


def test_parse_proposal_enriches_classic_five_key_items_with_routing_constructs_and_non_undecided_analysis():
    classic_payload = {
        "title": "社区老年助餐服务满意度调查",
        "objective": "评估社区助餐服务质量与复购意愿关联",
        "population": "年满60周岁的社区常住老年居民",
        "items": [
            {
                "text": "过去三个月内您是否使用过社区助餐服务？",
                "type": "single",
                "choices": ["经常使用", "偶尔尝试", "从未接触（终止作答）"],
                "researchQuestion": "识别目标体验人群",
                "decisionUse": "筛选合格受访者进入量表题",
            },
            {
                "text": "您的周岁年龄属于以下哪一档？",
                "type": "single",
                "choices": ["60至69岁", "70至79岁", "80岁及以上"],
                "researchQuestion": "比较不同年龄段需求差异",
                "decisionUse": "分层配额与亚组对比",
            },
            {
                "text": "助餐点的菜品口味符合日常清淡饮食习惯。",
                "type": "likert",
                "choices": [],
                "researchQuestion": "评估菜品适老口味匹配度",
                "decisionUse": "指导后厨调整菜单配方",
            },
            {
                "text": "现场刷卡结算与取餐排队流程让我感到繁琐。",
                "type": "likert",
                "choices": [],
                "researchQuestion": "评估就餐核销操作负担",
                "decisionUse": "简化窗口结算流程",
            },
            {
                "text": "透明的营养公示能够消除我对餐食卫生的担忧。",
                "type": "likert",
                "choices": [],
                "researchQuestion": "评估信息透明对食安信任的作用",
                "decisionUse": "优化明厨亮灶公示牌",
            },
            {
                "text": "为核对页面完整显示，本题请直接选择“非常同意”。",
                "type": "likert",
                "choices": [],
                "researchQuestion": "检验受访者是否认真读题",
                "decisionUse": "剔除未按指令勾选的低质问卷",
            },
            {
                "text": "您对助餐点还有哪些具体改进建议？",
                "type": "text",
                "choices": [],
                "researchQuestion": "收集开放性改善线索",
                "decisionUse": "辅助制定运营改进清单",
            },
        ],
    }

    parsed = proposals.parse_proposal(
        json.dumps(classic_payload, ensure_ascii=False),
        brief={"topic": "武汉市社区助餐服务满意度调查", "period": "过去三个月"},
    )
    assert parsed["geography"] == "武汉市"
    assert parsed["period"] == "过去三个月"
    assert parsed["recruitment"].strip() != ""
    assert "匿名" in parsed["introduction"]

    qs = parsed["questions"]
    assert qs[0]["purpose"] == "screening"
    assert qs[0]["analysis"] == "routing"
    assert qs[0]["condition"] is None

    for follow in qs[1:]:
        assert follow["condition"] == {"questionId": qs[0]["id"], "codes": ["1", "2"]}
        assert follow["analysis"] != "undecided"
        assert follow["decisionUse"].strip() != ""

    assert qs[1]["purpose"] == "background"
    assert qs[1]["analysis"] == "comparison"
    assert qs[2]["analysis"] == "measurement" and qs[2]["construct"].strip() != "" and qs[2]["reverse"] is False
    # Negative wording alone ("繁琐") must never silently flip reverse=True without an explicit flag or marker.
    assert qs[3]["analysis"] == "measurement" and qs[3]["reverse"] is False
    # Negated negative stem ("消除...担忧") also stays reverse=False.
    assert qs[4]["analysis"] == "measurement" and qs[4]["reverse"] is False
    # Attention-check item uses schema-valid enums ("background" / "description") and never reverse=True.
    assert qs[5]["purpose"] == "background"
    assert qs[5]["analysis"] == "description"
    assert qs[5]["construct"] == "作答注意力质控"
    assert qs[5]["reverse"] is False
    assert qs[6]["analysis"] == "coding"

    # Zero forbidden CJK brackets anywhere in enriched output.
    serialized = json.dumps(parsed, ensure_ascii=False)
    for ch in "【】「」『』":
        assert ch not in serialized


@pytest.mark.asyncio
async def test_proposal_service_forwards_brief_to_parse_proposal_for_rich_questionnaires(settings):
    from datetime import datetime, timezone
    from types import SimpleNamespace
    from uuid import uuid4

    from application.services.proposals import ProposalService
    from infrastructure.security import encrypt

    user = SimpleNamespace(id=str(uuid4()))
    project = SimpleNamespace(id=str(uuid4()), questionnaire_revision=2)
    service_row = SimpleNamespace(
        id=str(uuid4()),
        user_id=user.id,
        label="fixture",
        provider="openai",
        base_url="https://api.openai.com/v1",
        model="fixture",
        capabilities=["questionnaire"],
        max_output_tokens=2048,
        revision=1,
        deleted=False,
    )
    encrypt(settings, service_row, "synthetic-provider-key-24items")

    class _ScalarResult:
        def __init__(self, row):
            self._row = row

        def scalar_one_or_none(self):
            return self._row

        def scalar_one(self):
            return self._row

    class _FakeSession:
        def __init__(self):
            self.added = None

        def execute(self, stmt, params=None):
            text_sql = str(stmt)
            if "WITH FOR UPDATE" in text_sql.upper() or "FOR UPDATE" in text_sql.upper() or (
                self.added is not None and "proposals.id" in text_sql
            ):
                return _ScalarResult(self.added)
            return _ScalarResult(None)

        def scalar(self, _stmt):
            return 0

        def add(self, obj):
            if obj.created_at is None:
                obj.created_at = datetime.now(timezone.utc)
            self.added = obj

        def commit(self):
            return None

    async def _gen_24(_config, _key, _brief):
        return _make_raw(24)

    svc = ProposalService(
        settings=settings,
        generator=_gen_24,
        owned_project=lambda _s, _u, _pid, **_kw: (project, None),
        owned_service=lambda _s, _u, _sid: service_row,
        lock_user=lambda _s, _u: None,
    )

    rich_view = await svc.generate_proposal(
        project_id=project.id,
        user=user,
        session=_FakeSession(),
        check_session=lambda _s: None,
        data={
            "idempotencyKey": str(uuid4()),
            "consent": True,
            "serviceId": service_row.id,
            "serviceRevision": 1,
            "expectedQuestionnaireRevision": 2,
            "brief": "请设计一份24题的完整问卷，覆盖上海市近六个月新能源车主体验",
        },
        p=project,
    )
    assert rich_view["status"] == "ready"
    assert rich_view.get("errorCode") is None
    assert len(rich_view["design"]["questions"]) == 24
    assert rich_view["design"]["questions"][-1]["variable"] == "Q24"
    assert rich_view["design"]["geography"] == "上海市"

    short_view = await svc.generate_proposal(
        project_id=project.id,
        user=user,
        session=_FakeSession(),
        check_session=lambda _s: None,
        data={
            "idempotencyKey": str(uuid4()),
            "consent": True,
            "serviceId": service_row.id,
            "serviceRevision": 1,
            "expectedQuestionnaireRevision": 2,
            "brief": "设计一份简短的社区食堂满意度问卷",
        },
        p=project,
    )
    assert short_view["status"] == "failed"
    assert short_view["errorCode"] == "invalid_proposal"


def test_ordinary_awareness_question_never_hijacked_as_screening_or_hides_downstream():
    # 1. Explicit purpose="research" awareness question with "完全不了解" must NOT become screening or hide downstream items.
    explicit_research_payload = {
        "title": "数字政务服务认知与评价问卷",
        "objective": "评估公众对数字政务服务的认知度与体验感知",
        "population": "成年常住居民",
        "items": [
            {
                "text": "您对该服务的了解程度？",
                "type": "single",
                "choices": ["非常了解", "比较了解", "一般了解", "完全不了解"],
                "purpose": "research",
                "researchQuestion": "测度公众对数字政务服务的认知梯度",
                "decisionUse": "按认知水平分层分析宣传触达缺口",
            },
            {
                "text": "您的周岁年龄处于哪个区间？",
                "type": "single",
                "choices": ["18至29岁", "30至49岁", "50岁及以上"],
                "purpose": "background",
                "researchQuestion": "收集样本年龄结构",
                "decisionUse": "亚组比较",
            },
            {
                "text": "我认为线上办事入口指引清晰易懂。",
                "type": "likert",
                "choices": [],
                "purpose": "research",
                "construct": "易用感知",
                "researchQuestion": "评估界面易用性",
                "decisionUse": "优化首页导航",
            },
        ],
    }
    parsed_explicit = proposals.parse_proposal(json.dumps(explicit_research_payload, ensure_ascii=False))
    q0, q1, q2 = parsed_explicit["questions"]
    assert q0["purpose"] == "research"
    assert q0["analysis"] == "description"
    assert q0["condition"] is None
    assert q1["condition"] is None
    assert q2["condition"] is None

    # 2. Even without an explicit purpose field, an ordinary awareness question lacking any screening/termination directive stays research.
    omitted_purpose_payload = {
        **explicit_research_payload,
        "items": [
            {k: v for k, v in item.items() if k != "purpose"}
            for item in explicit_research_payload["items"]
        ],
    }
    parsed_omitted = proposals.parse_proposal(json.dumps(omitted_purpose_payload, ensure_ascii=False))
    assert parsed_omitted["questions"][0]["purpose"] == "research"
    assert parsed_omitted["questions"][0]["analysis"] == "description"
    assert all(q["condition"] is None for q in parsed_omitted["questions"])

    # 3. Explicit stem/option screening directive DOES activate screening + routing + skip conditions.
    directive_payload = {
        **explicit_research_payload,
        "items": [
            {
                "text": "请问您是否符合本次本地常住居民调查对象条件？",
                "type": "single",
                "choices": ["是", "否"],
                "researchQuestion": "核验受访者样本资格",
                "decisionUse": "前置过滤非目标人群",
            },
            *omitted_purpose_payload["items"][1:],
        ],
    }
    parsed_dir = proposals.parse_proposal(json.dumps(directive_payload, ensure_ascii=False))
    assert parsed_dir["questions"][0]["purpose"] == "screening"
    assert parsed_dir["questions"][0]["analysis"] == "routing"
    assert parsed_dir["questions"][1]["condition"] == {"questionId": parsed_dir["questions"][0]["id"], "codes": ["1"]}
    assert parsed_dir["questions"][2]["condition"] == {"questionId": parsed_dir["questions"][0]["id"], "codes": ["1"]}


def test_reverse_scoring_derives_from_explicit_flag_or_marker_not_negative_affect_words():
    payload = {
        "title": "AI 助手感知风险与满意度量表",
        "objective": "检验感知风险与操作便捷对使用意愿的作用",
        "population": "AI 助手活跃用户",
        "items": [
            {
                "text": "我担忧个人信息泄露。",
                "type": "likert",
                "choices": [],
                "construct": "感知风险",
                "researchQuestion": "测度隐私风险感知强度",
                "decisionUse": "评估隐私合规沟通优先级",
            },
            {
                "text": "频繁的弹窗与复杂步骤让我感到困扰、焦虑和不便。",
                "type": "likert",
                "choices": [],
                "construct": "使用负担",
                "researchQuestion": "测度使用过程负担感",
                "decisionUse": "识别交互痛点",
            },
            {
                "text": "该工具界面布局清晰，上手容易。",
                "type": "likert",
                "choices": [],
                "construct": "易用性",
                "reverse": False,
                "researchQuestion": "测度正向易用性",
                "decisionUse": "衡量交互体验",
            },
            {
                "text": "该工具的菜单层级令我难以快速找到目标功能。",
                "type": "likert",
                "choices": [],
                "construct": "易用性",
                "reverse": True,
                "researchQuestion": "测度易用性反向核验题",
                "decisionUse": "防止单向作答偏差",
            },
            {
                "text": "整体而言我认为该工具的响应效率偏低（反向计分）。",
                "type": "likert",
                "choices": [],
                "construct": "效率感知",
                "researchQuestion": "测度效率感知反向表述题",
                "decisionUse": "校验作答一致性",
            },
            {
                "text": "该项保留正向计分口径（反向题）。",
                "type": "likert",
                "choices": [],
                "construct": "感知风险",
                "reverse": False,
                "researchQuestion": "验证显式 reverse=False 优先于题干标注",
                "decisionUse": "确保显式配置不被覆盖",
            },
        ],
    }
    parsed = proposals.parse_proposal(json.dumps(payload, ensure_ascii=False))
    qs = parsed["questions"]
    # Negative-affect risk/burden constructs stay forward-scored (agreement = higher risk/burden)
    assert qs[0]["reverse"] is False
    assert qs[1]["reverse"] is False
    assert qs[2]["reverse"] is False
    # Explicit proposal reverse=True and explicit marker （反向计分） preserve reverse=True
    assert qs[3]["reverse"] is True
    assert qs[4]["reverse"] is True
    # Explicit proposal reverse=False is strictly respected
    assert qs[5]["reverse"] is False


def test_parse_proposal_accepts_scale_brief_above_eight_items_and_markdown_fence():
    scale_brief = "武汉市青年夜间文体消费调查，涵盖商圈片区、性别、收入与4个构念5级Likert量表"
    assert proposals._requested_item_bounds(scale_brief) == (3, 32)
    fenced = "```json\n" + _make_raw(10) + "\n```"
    parsed = proposals.parse_proposal(fenced, brief=scale_brief)
    assert len(parsed["questions"]) == 10
    assert parsed["questions"][-1]["variable"] == "Q10"


