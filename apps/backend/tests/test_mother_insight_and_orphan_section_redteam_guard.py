"""Permanent CI guard #47 (CI-BE-47): Mother-Insight Threading, Chapter Bridge & Orphan Section Red-Team Guard (Wave 36).

Locks down the 3 Mother-Insight & Narrative Coherence red-team interceptors in
`apps/backend/src/multi_agent/pre_submission_rules.py` (re-exported via `pre_submission_gate.py`
and served on `POST /api/reports/preflight-audit`):
1. `orphan_nlp_or_wordcloud_section` <-> `orphanNlpOrWordcloud`:
   - Catches pre-research / descriptive web-scraping, word-cloud, sentiment-analysis, TF-IDF, or LDA
     sections that fail to operationalize into questionnaire constructs/items (`Q1..Q32`, construct
     mapping tables) or echo into downstream empirical models;
   - Preserves construct-mapped exploratory NLP, open-ended `Qxx` survey text co-occurrence,
     bibliography citations, and split appendices.
2. `robotic_chapter_announcer_bridge` <-> `roboticChapterBridge`:
   - Catches >= 2 mechanical chapter/section announcer transitions ("本章主要分析了…下一章将分析…",
     "上文探讨了…本章将继续研究…");
   - Preserves single isolated mentions (< 2), 3-beat statistical suspense bridges exposing
     methodological blind spots ("虽揭示…但无法剥离混杂…为此引入…"), and meta-prohibition guidance.
3. `recommendation_segment_disconnect` <-> `segmentActionDisconnect`:
   - Catches reports where clustering / LPA / LCA has partitioned heterogeneous respondent segments
     (in prose or structured `ResultSnapshot` tables), yet the recommendation/action chapters emit
     generic macro advice without naming any segment or differentiated segment targeting;
   - Preserves persona-named actions, `第 X 类（...）` targeting, differentiated segment strategies,
     KANO attribute categories (`必备型/期望型/魅力型/无差异型`), and pre-action partial drafts.
"""
from __future__ import annotations

import ast
from copy import deepcopy
from datetime import timedelta
from pathlib import Path
import re
from typing import Any

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.pool import StaticPool

from application.providers import FixtureProvider
from evix_api.app import create_app
from infrastructure.database.models import Base, Member, Project, Session as DbSessionModel, Team, User, now
from infrastructure.security import keyed
from infrastructure.settings import Settings
from multi_agent import pre_submission_rules as rules_mod
from multi_agent.agents.writing_agent.services import pre_submission_gate as gate_facade

TRUSTED_ORIGIN = "http://127.0.0.1:3180"
EXPECTED_NARRATIVE_CODES = (
    "orphan_nlp_or_wordcloud_section",
    "robotic_chapter_announcer_bridge",
    "recommendation_segment_disconnect",
)
EXPECTED_NARRATIVE_PARITY_MAP = {
    "orphan_nlp_or_wordcloud_section": "orphanNlpOrWordcloud",
    "robotic_chapter_announcer_bridge": "roboticChapterBridge",
    "recommendation_segment_disconnect": "segmentActionDisconnect",
}

_CHINESE_RE = re.compile(r"[\u4e00-\u9fff]")
_FORBIDDEN_BRACKETS_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f\[\]\{\}]")
_ZERO_P_RE = re.compile(r"(?<![A-Za-z])[pP]\s*=\s*0\.0+(?![0-9])")
_HEX_COLOR_RE = re.compile(r"#[0-9A-Fa-f]{6}\b")
_PRIVATE_JARGON_RE = re.compile(r"\b(?:ReAct|EpistemicGraph|BYOK)\b|Track\s*[12]|\bQ/A\b", re.IGNORECASE)
_TRACEBACK_OR_PATH_RE = re.compile(
    r"Traceback\s*\(most recent call last\)"
    r"|(?<![A-Za-z])[A-Za-z]:(?:\\|/(?!/))[^\s\"'<>]+"
    r"|/(?:Users|home|var|tmp|etc|opt|private|root)/[^\s\"'<>]+"
)


def _assert_audit_hygiene(audit_res: dict[str, Any]) -> None:
    assert audit_res["ok"] is True
    assert isinstance(audit_res["passed"], bool)
    assert isinstance(audit_res["score"], int) and 0 <= audit_res["score"] <= 100
    for chk in audit_res["checks"]:
        for key in ("title", "message"):
            txt = chk[key]
            assert isinstance(txt, str) and len(txt) >= 4
            assert _CHINESE_RE.search(txt), f"Expected Chinese prose in {key}: {txt}"
            assert not _FORBIDDEN_BRACKETS_RE.search(txt), f"Forbidden bracket in {key}: {txt}"
            assert "**" not in txt, f"Bare markdown bold in {key}: {txt}"
            assert not _ZERO_P_RE.search(txt), f"Zero p-value notation in {key}: {txt}"
            assert not _HEX_COLOR_RE.search(txt), f"Raw hex color in {key}: {txt}"
            assert not _PRIVATE_JARGON_RE.search(txt), f"Private jargon or Q/A in {key}: {txt}"
            assert not _TRACEBACK_OR_PATH_RE.search(txt), f"Host path or traceback in {key}: {txt}"


def _clean_mother_insight_report(**overrides: Any) -> dict[str, Any]:
    abstract_body = (
        "围绕县域社区老年助餐“高认知渗透与低持续复购”核心张力，本研究在某高校调研团队匿名规范下采用三阶段分层概率比例抽样，"
        "结合设计效应 Deff = 1.36 核算样本并回收有效问卷 632 份。先导舆情与半结构化深访提炼餐品适老、计价透明与配送准点三大构念，"
        "经信效度检验后运用列联卡方、K-Means 客群聚类与有序 Logit 模型递进识别，发现规则透明感知同持续复购意愿呈显著正向关联（p < 0.0001），"
        "并在横截面观测边界内审慎界定条件统计预测关系。据此锚定价格敏感观望型等重点细分客群，构建政企社协同四要素分层改进方案。"
    )
    payload: dict[str, Any] = {
        "title": "银发餐桌的冷热温差：县域社区老年助餐复购断点与分层供给调查研究",
        "subtitle": "基于 632 份三阶段分层抽样问卷的实证分析",
        "competitionName": rules_mod.DEFAULT_COMPETITION_17,
        "expectedEdition": 17,
        "requireBlindReview": True,
        "estimatedPages": 58,
        "sections": [
            {"id": "s-abs", "title": "摘要", "body": abstract_body},
            {
                "id": "s-pre",
                "title": "二、先导舆情挖掘与问卷构念映射",
                "body": (
                    "采集属地民生平台 4,200 条助餐反馈开展分词词频、高频词云与 LDA 主题归纳，锁定菜品软烂度、补贴结算规则与雨雪送餐准点三项高频痛点，"
                    "逐条转化为正式问卷 Q6–Q14 测量构念（见表 2-1 前哨发现至题项映射表）；但线上评论受制于年轻家属代发偏误，尚无法无偏代表高龄总体，"
                    "故第三章引入街道名册三阶段分层 PPS 抽样框开展实地验证。"
                ),
            },
            {
                "id": "s-design",
                "title": "三、抽样设计与数据质量控制",
                "body": (
                    "依托县域老龄人口分布构建三阶段分层抽样框，计入设计效应 Deff = 1.36，经四级清洗保留有效样本 n=632。\n"
                    "表 3-1 分层抽样配额与权重校准表"
                ),
            },
            {
                "id": "s-cluster",
                "title": "四、客群细分与异质性画像",
                "body": (
                    "基于 Z-score 标准化体验指标执行 K-Means 聚类（平均轮廓系数 0.42），识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”三类客群，"
                    "并以未参与聚类的近 30 天就餐频次（Q4）完成外部效度交叉核验（p < 0.0001）；但无监督分群难以剥离年龄与收入共线性混杂，"
                    "下文进一步构建有序 Logit 回归估计净边际关联。\n图 4-1 三类细分客群均值雷达轮廓图"
                ),
            },
            {
                "id": "s-model",
                "title": "五、有序 Logit 条件关联建模",
                "body": "控制人口学协变量后，结算规则透明度与持续复购倾向呈显著正向统计关联（OR = 2.18，p < 0.0001）。\n表 5-1 有序 Logit 参数估计表",
            },
            {
                "id": "s-action",
                "title": "六、分层靶向对策与试点评估方案",
                "body": (
                    "紧扣前文图表断点与客群异质性，第一，针对“价格敏感观望型”客群，由街道民政办联合运营方在打菜窗口前置公示阶梯补贴抵扣明细，"
                    "以 30 天复购转化率提升 10 个百分点为考核门槛；第二，面向“刚需高频依赖型”高龄独居长者，由社区网格站建立恶劣天气保温入户兜底专班；"
                    "第三，围绕“品质审慎偶发型”诉求推行周度低盐食谱留样公示。"
                ),
            },
            {
                "id": "s-app",
                "title": "附录 合规与辅助工具透明披露",
                "body": "调研团队归属脱敏为某高校调研小组，指导教师：已脱敏。文末附第十七届辅助工具使用说明（人机协同台账）。",
            },
        ],
        "results": [],
    }
    payload.update(overrides)
    return payload


# ===========================================================================
# 1. Registry Constants, Benchmark Bijection & Architectural Purity
# ===========================================================================


def test_narrative_coherence_rule_codes_and_benchmark_parity_map_exact_contract():
    assert rules_mod.NARRATIVE_COHERENCE_RULE_CODES == EXPECTED_NARRATIVE_CODES
    assert rules_mod.NARRATIVE_COHERENCE_BENCHMARK_PARITY_MAP == EXPECTED_NARRATIVE_PARITY_MAP
    assert set(rules_mod.NARRATIVE_COHERENCE_RULES.keys()) == set(EXPECTED_NARRATIVE_CODES)

    # Disjoint from Wave 35 specialty model pitfall codes
    assert not (set(EXPECTED_NARRATIVE_CODES) & set(rules_mod.GRAND_FINALS_METHOD_PITFALL_RULE_CODES))
    assert len(set(EXPECTED_NARRATIVE_PARITY_MAP.values())) == 3

    for code in EXPECTED_NARRATIVE_CODES:
        meta = rules_mod.NARRATIVE_COHERENCE_RULES[code]
        assert meta["id"] == code
        assert meta["benchmarkId"] == EXPECTED_NARRATIVE_PARITY_MAP[code]
        assert meta["category"] in {"statistics", "prose_style"}
        assert meta["severity"] == "warn"
        for field in ("title", "remediation"):
            val = meta[field]
            assert _CHINESE_RE.search(val)
            assert not _FORBIDDEN_BRACKETS_RE.search(val)
            assert "**" not in val
            assert not _PRIVATE_JARGON_RE.search(val)


def test_pre_submission_rules_retains_zero_cross_role_and_zero_framework_imports():
    rules_path = Path(__file__).resolve().parents[1] / "src" / "multi_agent" / "pre_submission_rules.py"
    parsed = ast.parse(rules_path.read_text(encoding="utf-8"))
    imported: set[str] = set()
    for node in ast.walk(parsed):
        if isinstance(node, ast.Import):
            imported.update(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module:
            imported.add(node.module)
    for mod in imported:
        top = mod.split(".")[0]
        assert top not in {"evix_api", "application", "infrastructure", "features", "fastapi", "starlette", "sqlalchemy"}
        assert not mod.startswith("multi_agent.agents."), f"Cross-role import forbidden: {mod}"
        assert not mod.startswith("multi_agent.workflow"), f"Workflow import forbidden: {mod}"


# ===========================================================================
# 2. Compliant Mother-Insight Exemplars & Safe Exemptions (Zero False Positives)
# ===========================================================================


@pytest.mark.parametrize(
    ("case_id", "mutator"),
    [
        ("clean_full_mother_insight_exemplar", lambda _d: None),
        (
            "nlp_mapped_to_construct_in_downstream_chapter_only",
            lambda d: (
                d["sections"][1].update(
                    title="二、网络评论情感倾向与高频词云探索",
                    body="抓取本地生活平台 6,500 条用户评价绘制高频词云图（图 2-1）并开展 SnowNLP 情感极性测度，归纳出排队时长、计价规则与餐温保持三大焦点。",
                ),
                d["sections"][2].update(
                    body=(
                        "承接第二章网络舆情与词云提炼的三大焦点维度，将其逐一转化为正式问卷构念与量表题项（Q5–Q13），"
                        "并按三阶段分层抽样（Deff = 1.36）回收有效样本 n=632。\n表 3-1 题项映射与抽样框"
                    )
                ),
            ),
        ),
        (
            "open_ended_survey_item_wordcloud_and_likert_cross_check",
            lambda d: d["sections"][1].update(
                title="四、描述统计与主观建言交叉印证",
                body=(
                    "结合实际体验者近 30 天频次（Q4）与核心五级量表作答分布，同步对开放题 Q32 开展分词词频与双轴主题词云分析（图 4-2），"
                    "多维呈现受访者诉求结构。"
                ),
            ),
        ),
        (
            "bibliography_section_with_wordcloud_and_announcer_titles_exempt",
            lambda d: d["sections"].append(
                {
                    "id": "s-ref",
                    "title": "参考文献",
                    "body": (
                        "王磊. 基于网络爬虫与高频词云的餐饮评论情感分析. 情报科学, 2025.\n"
                        "陈静. 本章主要分析了消费分群，下一章将分析营销对策的写作误区. 统计与决策, 2025."
                    ),
                }
            ),
        ),
        (
            "appendix_section_with_raw_coding_notes_exempt",
            lambda d: d["sections"].append(
                {
                    "id": "s-app-2",
                    "title": "附录二 舆情词云词典与编码台账",
                    "body": "本附录汇总爬虫自定义停用词表、Jieba 分词词频及高频词云原始权重明细。",
                }
            ),
        ),
        (
            "single_announcer_sentence_below_threshold_of_two_allowed",
            lambda d: d["sections"][2].update(
                body=(
                    "依托三阶段分层抽样（Deff = 1.36）回收有效样本 n=632。\n表 3-1 抽样框\n"
                    "本章主要介绍了抽样设计与质量控制流程，下一章将分析受访者分群画像。"
                )
            ),
        ),
        (
            "three_beat_statistical_suspense_bridges_across_all_chapters_allowed",
            lambda d: (
                d["sections"][1].update(
                    body=(
                        "采用文本挖掘与高频词云提炼三大痛点并映射至问卷 Q6–Q14；但公域评论存在自选择偏误而无法无偏估计总体比例，"
                        "下一章通过概率比例分层抽样加以校准。\n表 2-1 构念映射"
                    )
                ),
                d["sections"][2].update(
                    body=(
                        "分层抽样（Deff = 1.36，有效样本 n=632）确认样本结构对齐统计年鉴；但总量描述难以刻画群际分化，"
                        "下一章借助轮廓系数优选聚类识别异质性人群。\n表 3-1 抽样分布"
                    )
                ),
            ),
        ),
        (
            "meta_prohibition_of_robotic_bridges_and_orphan_wordcloud_allowed",
            lambda d: d["sections"][2].update(
                body=(
                    "成文质量控制严禁将词云独立成章，并杜绝使用“本章主要分析了…下一章将分析…”机械报幕过渡。"
                    "采用分层抽样（Deff = 1.36，有效样本 n=632）。\n表 3-1 质控规则"
                )
            ),
        ),
        (
            "rich_study_numbered_cluster_parenthetical_targeted_in_action_chapter",
            lambda d: (
                d["sections"][3].update(
                    body=(
                        "基于六项标准化指标执行自适应 K-means 聚类，在 k∈{2,3,4,5} 上优选最佳分群，"
                        "经外生变量核验锁定 第 2 类（规则透明低评组） 为核心待扶持客群。\n图 4-1 聚类雷达图"
                    )
                ),
                d["sections"][5].update(
                    body=(
                        "锚定六维聚类识别出的 第 2 类（规则透明低评组） 低频断点，由社区网格员与运营组联动推送三步计价指引卡，"
                        "以 30 天复访完成率提升 10 个百分点为验收指标。"
                    )
                ),
            ),
        ),
        (
            "lpa_latent_profile_targeted_via_differentiated_segment_strategy",
            lambda d: (
                d["sections"][3].update(
                    body="采用潜在剖面分析（LPA）依据 BIC 与 Entropy=0.86 将受访者划分为 3 类异质性受众画像。\n表 4-2 潜剖面拟合指标"
                ),
                d["sections"][5].update(
                    body="结合前文潜剖面分析识别的三类客群特征实施差异化分群施策，按不同细分客群承受力配置阶梯补贴与社区触达渠道。"
                ),
            ),
        ),
        (
            "clustering_present_without_action_chapter_yet_in_progress_draft_allowed",
            lambda d: d.update(sections=[s for s in d["sections"] if s["id"] != "s-action"]),
        ),
        (
            "kano_attribute_types_without_respondent_clustering_never_misread_as_segments",
            lambda d: (
                d["sections"][3].update(
                    title="四、KANO 需求属性分类分析",
                    body="基于正反双向配对矩阵将候选服务划分为必备型、期望型、魅力型与无差异型四类功能属性（Better=0.59，Worse=-0.48）。\n表 4-1 KANO 矩阵",
                ),
                d["sections"][5].update(
                    body="街道民政科与助餐运营方优先补齐基础食品安全与热链配送保障，30 天投诉率下降 20% 以上。"
                ),
            ),
        ),
        (
            "structured_kmeans_snapshot_properly_named_in_recommendations_allowed",
            lambda d: (
                d["sections"][3].update(body="结合表 4-3 聚类分群中心对比各群体行为特征。\n表 4-3 聚类中心"),
                d.update(
                    results=[
                        {
                            "id": "res-km-ok",
                            "title": "表 4-3 客群聚类中心",
                            "method": "kmeans",
                            "headers": ["细分客群", "占比", "满意度中心"],
                            "rows": [["银发高频刚需群", "44.2%", 4.35], ["独居价格敏感群", "35.8%", 2.81]],
                        }
                    ]
                ),
                d["sections"][5].update(
                    body="针对独居价格敏感群推出小份半价营养餐券，并面向银发高频刚需群固化雨雪天气上门送餐SOP。"
                ),
            ),
        ),
        (
            "nlp_sentiment_incorporated_as_regression_covariate_allowed",
            lambda d: d["sections"][1].update(
                title="二、评论情感分析与协变量构建",
                body="提取 5,800 条网点评价开展情感分析，将网点历史口碑极性映射为多元回归控制协变量并对应问卷 Q12 服务信任维度。",
            ),
        ),
        (
            "dual_action_chapters_where_plan_targets_segments_and_conclusion_summarizes_kpis_allowed",
            lambda d: d["sections"].insert(
                5,
                {
                    "id": "s-plan-ok",
                    "title": "六、实施方案设计",
                    "body": "围绕“价格敏感观望型”与“刚需高频依赖型”实施客群分层施策与阶梯补贴核验。",
                },
            ),
        ),
        (
            "ward_clustering_targeted_via_explicit_three_segment_phrase_allowed",
            lambda d: (
                d["sections"][3].update(body="采用层次聚类划分出 3 类细分人群并完成外部效度核验。\n表 4-1 分群表"),
                d["sections"][5].update(body="面向上述三类客群分别制定社区驻点、微信指引与入户送餐差异化服务包。"),
            ),
        ),
        (
            "tfidf_and_lda_bridged_via_construct_mapping_table_allowed",
            lambda d: d["sections"][1].update(
                title="二、公域文本 TF-IDF 与 LDA 先导探索",
                body="对 7,200 条评论运行 TF-IDF 与 LDA 主题模型，编制前哨发现与量表维度对照表指导正式问卷开发。",
            ),
        ),
    ],
)
def test_compliant_mother_insight_reports_have_zero_narrative_false_positives(case_id: str, mutator):
    draft = _clean_mother_insight_report()
    mutator(draft)
    res = rules_mod.run_preflight_audit(draft)
    _assert_audit_hygiene(res)
    flagged = {c["id"] for c in res["checks"]}
    assert not (flagged & set(EXPECTED_NARRATIVE_CODES)), f"[{case_id}] unexpected narrative hit: {res['checks']}"
    assert res["passed"] is True
    assert res["score"] == 100, f"[{case_id}] compliant report lost score: {res['checks']}"


# ===========================================================================
# 3. Adversarial Narrative Pitfall Matrix Across All 3 Wave 36 Rules
# ===========================================================================


@pytest.mark.parametrize(
    ("case_id", "mutator", "expected_code", "expected_category"),
    [
        # --- Rule 1: orphan_nlp_or_wordcloud_section (11 cases) ---
        (
            "orphan_xiaohongshu_crawler_and_wordcloud_no_construct_link",
            lambda d: d["sections"].__setitem__(
                1,
                {
                    "id": "s-orphan-xhs",
                    "title": "二、小红书网络舆情爬虫与词云图展示",
                    "body": "本研究利用网络爬虫抓取小红书平台 12,800 条笔记评论，绘制高频词云图（图 2-1），展示网友热议词汇分布。",
                },
            ),
            "orphan_nlp_or_wordcloud_section",
            "statistics",
        ),
        (
            "orphan_weibo_snownlp_sentiment_with_figure_and_satisfaction_word_still_caught",
            lambda d: d["sections"].__setitem__(
                1,
                {
                    "id": "s-orphan-wb",
                    "title": "二、微博评论情感倾向分析",
                    "body": "采集微博讨论语料 9,400 条开展 SnowNLP 情感倾向计算（图 2-2），正面评论占 69.3%，整体满意度口碑较好。",
                },
            ),
            "orphan_nlp_or_wordcloud_section",
            "statistics",
        ),
        (
            "orphan_dianping_jieba_tfidf_keyword_table_island",
            lambda d: d["sections"].__setitem__(
                1,
                {
                    "id": "s-orphan-dp",
                    "title": "二、大众点评评论分词与特征词提取",
                    "body": "基于美团与大众点评评论文本，采用 Jieba 分词与 TF-IDF 权重排名前二十热词（表 2-1），反映消费关注热度。",
                },
            ),
            "orphan_nlp_or_wordcloud_section",
            "statistics",
        ),
        (
            "orphan_lda_topic_modeling_unreferenced_downstream",
            lambda d: d["sections"][1].update(
                title="二、公域评论 LDA 主题模型挖掘",
                body="抓取 15,200 条社媒评论运行 LDA 主题模型，提取出环境氛围、排队体验、价格感知与拍照打卡四个潜在话题。",
            ),
            "orphan_nlp_or_wordcloud_section",
            "statistics",
        ),
        (
            "orphan_ecommerce_sentiment_polarity_standalone_chapter",
            lambda d: d["sections"][1].update(
                title="二、电商平台评价情感极性分析",
                body="针对京东与淘宝商品评价开展文本挖掘与情感极性得分统计，好评词汇集中在包装精美与发货迅速。",
            ),
            "orphan_nlp_or_wordcloud_section",
            "statistics",
        ),
        (
            "orphan_douyin_comment_wordcloud_in_structured_blocks",
            lambda d: d["sections"].__setitem__(
                1,
                {
                    "id": "s-orphan-blk",
                    "title": "二、短视频评论热度扫描",
                    "body": "",
                    "blocks": [
                        {
                            "kind": "paragraph",
                            "text": "抓取抖音评论 8,000 条生成高频词云与分词词频统计，展示大众讨论焦点。",
                        }
                    ],
                },
            ),
            "orphan_nlp_or_wordcloud_section",
            "statistics",
        ),
        (
            "orphan_zhihu_text_mining_unmapped_to_questionnaire",
            lambda d: d["sections"][1].update(
                title="二、知乎长文讨论文本挖掘",
                body="围绕相关话题抓取 3,600 条知乎回答开展文本挖掘与词云可视化，呈现网民观点倾向。",
            ),
            "orphan_nlp_or_wordcloud_section",
            "statistics",
        ),
        (
            "orphan_travel_ctrip_reviews_sentiment_island",
            lambda d: d["sections"].__setitem__(
                1,
                {
                    "id": "s-orphan-ctrip",
                    "title": "二、携程游客评论词云分析",
                    "body": "爬取携程景区评论 5,120 条开展高频词云与情感分析，积极情绪占比为 74.6%。",
                },
            ),
            "orphan_nlp_or_wordcloud_section",
            "statistics",
        ),
        (
            "orphan_social_media_buzz_frequency_without_item_bridge",
            lambda d: d["sections"][1].update(
                title="二、社交媒体评论热词扫描",
                body="对社交媒体评论进行分词词频统计并绘制词云图，前三位高频词依次为味道、排队与服务。",
            ),
            "orphan_nlp_or_wordcloud_section",
            "statistics",
        ),
        (
            "orphan_scraped_corpus_lda_and_snownlp_combined_island",
            lambda d: d["sections"][1].update(
                title="二、在线舆情情感与主题全景",
                body="网络爬虫获取 21,000 条公域评论，依次计算 SnowNLP 情感得分并拟合 LDA 主题模型，呈现舆论热度分布。",
            ),
            "orphan_nlp_or_wordcloud_section",
            "statistics",
        ),
        (
            "orphan_public_comment_wordcloud_before_unlinked_sampling",
            lambda d: d["sections"][1].update(
                title="二、网络舆情词云预览",
                body="通过网络舆情评论生成高频词云（图 2-1），直观展示受众自发提及的日常词汇。",
            ),
            "orphan_nlp_or_wordcloud_section",
            "statistics",
        ),
        # --- Rule 2: robotic_chapter_announcer_bridge (11 cases) ---
        (
            "robotic_bridge_two_chapters_classic_benzhang_xiayizhang",
            lambda d: (
                d["sections"][1].update(
                    body=d["sections"][1]["body"] + "\n本章主要分析了网络舆情与构念映射情况，下一章将分析抽样设计与数据质量控制。"
                ),
                d["sections"][2].update(
                    body=d["sections"][2]["body"] + "\n本章重点介绍了抽样方案与清洗流程，下一章将继续分析受访者客群细分特征。"
                ),
            ),
            "robotic_chapter_announcer_bridge",
            "prose_style",
        ),
        (
            "robotic_bridge_shangyizhang_benzhang_openers_across_two_chapters",
            lambda d: (
                d["sections"][2].update(
                    body="上一章主要探讨了先导舆情与问卷构念，本章将重点介绍三阶段抽样方案设计。\n" + d["sections"][2]["body"]
                ),
                d["sections"][4].update(
                    body="上一章系统分析了客群聚类画像结果，本章将继续研究有序 Logit 回归模型。\n" + d["sections"][4]["body"]
                ),
            ),
            "robotic_chapter_announcer_bridge",
            "prose_style",
        ),
        (
            "robotic_bridge_adjacent_two_sentence_pairs_across_chapters",
            lambda d: (
                d["sections"][2].update(
                    body=d["sections"][2]["body"] + "\n本章主要对抽样设计与样本清洗进行了全面分析。下一章我们将继续对人群聚类特征进行深入研究。"
                ),
                d["sections"][3].update(
                    body=d["sections"][3]["body"] + "\n本章重点对客群细分画像进行了系统阐述。接下来的第五章将进一步探讨回归影响机理。"
                ),
            ),
            "robotic_chapter_announcer_bridge",
            "prose_style",
        ),
        (
            "robotic_bridge_subsection_level_benjie_xiayijie_twice",
            lambda d: (
                d["sections"][2].update(
                    body=d["sections"][2]["body"] + "\n本节主要梳理了抽样框构建步骤，下一节将进一步介绍预调查信效度检验。"
                ),
                d["sections"][4].update(
                    body=d["sections"][4]["body"] + "\n本节重点讨论了回归系数显著性，下一节将继续探讨稳健性检验结果。"
                ),
            ),
            "robotic_chapter_announcer_bridge",
            "prose_style",
        ),
        (
            "robotic_bridge_standalone_chapter_summary_and_preview_sentences",
            lambda d: (
                d["sections"][1].update(
                    body=d["sections"][1]["body"] + "\n本章主要对前期舆情痛点进行了梳理。"
                ),
                d["sections"][2].update(
                    body=d["sections"][2]["body"] + "\n下一章将继续对受访者分群画像进行分析。"
                ),
            ),
            "robotic_chapter_announcer_bridge",
            "prose_style",
        ),
        (
            "robotic_bridge_compact_single_section_two_paragraphs",
            lambda d: d["sections"][2].update(
                body=(
                    "依托分层抽样（Deff = 1.36）回收有效样本 n=632。\n表 3-1 抽样表\n"
                    "本章主要介绍了调查抽样与回收情况，下一章将分析描述统计特征。\n\n"
                    "上文系统分析了样本人口结构分布，下文将继续探讨多元回归模型。"
                )
            ),
            "robotic_chapter_announcer_bridge",
            "prose_style",
        ),
        (
            "robotic_bridge_three_chapters_with_zhongshushangshu_prefix",
            lambda d: (
                d["sections"][1].update(body=d["sections"][1]["body"] + "\n通过以上分析，本章主要阐述了舆情特征，下一章将介绍问卷设计。"),
                d["sections"][2].update(body=d["sections"][2]["body"] + "\n本章全面总结了数据质量检验，下面将继续研究分群画像。"),
                d["sections"][4].update(body=d["sections"][4]["body"] + "\n本章深入讨论了回归显著变量，接下来将重点阐述对策建议。"),
            ),
            "robotic_chapter_announcer_bridge",
            "prose_style",
        ),
        (
            "robotic_bridge_shangwen_xiawen_pair_twice",
            lambda d: (
                d["sections"][2].update(body="上文详细介绍了前哨构念来源，下文将重点阐述分层抽样执行过程。\n" + d["sections"][2]["body"]),
                d["sections"][4].update(body="上文主要探讨了群体差异特征，下文将进一步分析回归净关联效应。\n" + d["sections"][4]["body"]),
            ),
            "robotic_chapter_announcer_bridge",
            "prose_style",
        ),
        (
            "robotic_bridge_weirao_topic_jinxingle_fenxi_twice",
            lambda d: (
                d["sections"][1].update(body=d["sections"][1]["body"] + "\n本章围绕先导文本语料进行了分析，下一章将对抽样方案进行介绍。"),
                d["sections"][4].update(body=d["sections"][4]["body"] + "\n本章围绕有序回归模型进行了探讨，下一章将对改进对策进行阐述。"),
            ),
            "robotic_chapter_announcer_bridge",
            "prose_style",
        ),
        (
            "robotic_bridge_in_blocks_across_two_sections",
            lambda d: (
                d["sections"][2].update(
                    blocks=[{"kind": "paragraph", "text": "本章主要分析了抽样框权重校准，下一章将继续探讨聚类分群结果。"}]
                ),
                d["sections"][4].update(
                    blocks=[{"kind": "paragraph", "text": "本章重点研究了回归边际效应，下一章将进一步介绍靶向治理对策。"}]
                ),
            ),
            "robotic_chapter_announcer_bridge",
            "prose_style",
        ),
        (
            "robotic_bridge_benwen_jiang_jixu_yanjiu_twice",
            lambda d: (
                d["sections"][1].update(body=d["sections"][1]["body"] + "\n本章已经梳理了文献与舆情脉络，下一章本文将重点介绍调查实施过程。"),
                d["sections"][2].update(body=d["sections"][2]["body"] + "\n本章已经完成了信效度检验分析，下一章本研究将继续探讨群体异质性。"),
            ),
            "robotic_chapter_announcer_bridge",
            "prose_style",
        ),
        # --- Rule 3: recommendation_segment_disconnect (11 cases) ---
        (
            "segment_disconnect_quoted_kmeans_personas_vs_generic_macro_actions",
            lambda d: d["sections"][5].update(
                body=(
                    "一、政府主管部门应健全养老助餐行业监管标准并加大财政扶持力度；"
                    "二、助餐运营企业应持续提升菜品营养质量与配送服务效率，优化线上小程序界面；"
                    "三、社区居委会应加强助餐政策宣传引导，营造尊老敬老良好社区氛围。"
                )
            ),
            "recommendation_segment_disconnect",
            "statistics",
        ),
        (
            "segment_disconnect_bold_personas_vs_generic_4p_suggestions",
            lambda d: (
                d["sections"][3].update(
                    body=(
                        "通过 K-Means 聚类将受访者划分为 **高频刚需依赖群**、**价格敏感观望群** 与 **规则顾虑游离群** 三类客群。\n"
                        "图 4-1 聚类轮廓图"
                    )
                ),
                d["sections"][5].update(
                    body="围绕产品策略、价格策略、渠道策略与促销策略四个维度全面升级助餐网点服务体系并建立月度复盘机制。"
                ),
            ),
            "recommendation_segment_disconnect",
            "statistics",
        ),
        (
            "segment_disconnect_numbered_parenthetical_clusters_ignored_in_actions",
            lambda d: (
                d["sections"][3].update(
                    body="六维 K-means 聚类优选 k=3，锁定 第 1 类（高频活跃稳健组） 与 第 2 类（规则透明低评组） 存在显著外部差异。\n表 4-1 聚类表"
                ),
                d["sections"][5].update(
                    body="建议街道办事处统筹推进中央厨房热链建设，统一完善食品安全留样巡检清单，季度抽检合格率达到 98% 以上。"
                ),
            ),
            "recommendation_segment_disconnect",
            "statistics",
        ),
        (
            "segment_disconnect_inline_unquoted_xing_personas_ignored_in_actions",
            lambda d: (
                d["sections"][3].update(
                    body="采用二阶段聚类算法将样本划分为实用功能导向型、社交体验偏好型与保守价格防御型三类细分客群。\n表 4-2 分群特征"
                ),
                d["sections"][5].update(
                    body="运营方应优化供应链采购流程降低食材损耗，联合市场监管所强化明厨亮灶视频公示与服务员培训。"
                ),
            ),
            "recommendation_segment_disconnect",
            "statistics",
        ),
        (
            "segment_disconnect_lpa_four_profiles_ignored_in_suggestions",
            lambda d: (
                d["sections"][3].update(
                    body="基于潜在剖面分析（LPA，Entropy=0.88）识别出 4 类异质性用户画像并完成外生复购率方差核验。\n图 4-2 潜剖面图"
                ),
                d["sections"][5].update(
                    body="建议平台技术部升级语音播报字号并缩短结算步骤，民政部门建立年度服务质量星级评定制度。"
                ),
            ),
            "recommendation_segment_disconnect",
            "statistics",
        ),
        (
            "segment_disconnect_lca_three_classes_ignored_in_governance_plan",
            lambda d: (
                d["sections"][3].update(
                    body="针对离散行为指标开展潜类别分析（LCA），将潜在受众归为 3 类群体。\n表 4-3 潜类别条件概率"
                ),
                d["sections"][5].update(
                    title="六、属地治理优化方案",
                    body="街道与企业协同完善配送冷热链基础设施，建立投诉 24 小时响应办结机制与季度满意度回访。",
                ),
            ),
            "recommendation_segment_disconnect",
            "statistics",
        ),
        (
            "segment_disconnect_hierarchical_clustering_ignored_in_countermeasures",
            lambda d: (
                d["sections"][3].update(
                    body="采用 Ward 层次聚类结合 K-Prototypes 混合聚类析出“深度活跃拥护派”、“观望比价犹豫派”两类人群。\n图 4-3 树状图"
                ),
                d["sections"][5].update(
                    body="相关部门应强化跨科室数据共享，优化财政补贴拨付周期，提升助餐食堂日常运营可持续性。"
                ),
            ),
            "recommendation_segment_disconnect",
            "statistics",
        ),
        (
            "segment_disconnect_structured_kmeans_result_snapshot_ignored_in_actions",
            lambda d: (
                d["sections"][3].update(body="表 4-4 展示了各细分群体的标准化中心分布。\n表 4-4 中心分布"),
                d.update(
                    results=[
                        {
                            "id": "res-km-disc",
                            "title": "表 4-4 K-Means 客群聚类表",
                            "method": "kmeans",
                            "headers": ["客群名称", "样本占比", "复购均值"],
                            "rows": [["银发高频刚需群", "46.0%", 4.41], ["独居价格敏感群", "54.0%", 2.63]],
                        }
                    ]
                ),
                d["sections"][5].update(
                    body="建议全面推进社区食堂标准化改造，健全营养师配餐制度与食品安全追溯体系，降低整体运营成本。"
                ),
            ),
            "recommendation_segment_disconnect",
            "statistics",
        ),
        (
            "segment_disconnect_compact_single_section_clustering_plus_inline_actions",
            lambda d: d.update(
                sections=[
                    d["sections"][0],
                    d["sections"][2],
                    {
                        "id": "s-compact",
                        "title": "四、实证分群与综合分析",
                        "body": (
                            "采用 K-Means 聚类分析将受访者划分为“高频刚需依赖型”与“价格敏感观望型”两类客群（轮廓系数 0.44）。\n"
                            "图 4-1 分群图\n"
                            "对策建议：政府部门应加大整体财政投入力度，企业应全面提升餐食质量与服务态度，扩大社区宣传覆盖面。"
                        ),
                    },
                    d["sections"][6],
                ]
            ),
            "recommendation_segment_disconnect",
            "statistics",
        ),
        (
            "segment_disconnect_kmodes_categorical_clusters_ignored_in_strategy",
            lambda d: (
                d["sections"][3].update(
                    body="针对定类偏好变量执行 K-Modes 聚类分群，划分为“窗口堂食社交群”与“居家送餐刚需群”两类客群。\n表 4-5 众数特征"
                ),
                d["sections"][5].update(
                    title="六、运营提升策略",
                    body="围绕菜品研发、门店卫生、员工考核与财务审计四个方面健全常态化管理制度。",
                ),
            ),
            "recommendation_segment_disconnect",
            "statistics",
        ),
        (
            "segment_disconnect_multiple_action_sections_all_generic",
            lambda d: (
                d["sections"][5].update(
                    title="六、短期改进措施",
                    body="加快收银终端硬件升级并完善日常巡检台账，确保窗口排队时长控制在合理区间。",
                ),
                d["sections"].insert(
                    6,
                    {
                        "id": "s-act-2",
                        "title": "七、中长期发展建议",
                        "body": "健全政企联动考核指标体系，完善志愿者积分激励制度并拓宽慈善基金筹资渠道。",
                    },
                ),
            ),
            "recommendation_segment_disconnect",
            "statistics",
        ),
        (
            "orphan_douban_review_wordcloud_and_sentiment_unmapped",
            lambda d: d["sections"][1].update(
                title="二、豆瓣社区讨论词云与情感挖掘",
                body="采集豆瓣小组 4,300 条发帖开展高频词云与情感挖掘，梳理读者日常感慨词汇。",
            ),
            "orphan_nlp_or_wordcloud_section",
            "statistics",
        ),
        (
            "orphan_scraped_3000_posts_frequency_without_construct_bridge",
            lambda d: d["sections"][1].update(
                title="二、线上发帖热词概览",
                body="抓取 3,200 条公开帖子执行分词词频统计，列出出现频次最高的前十五个名词。",
            ),
            "orphan_nlp_or_wordcloud_section",
            "statistics",
        ),
        (
            "robotic_bridge_benjie_shouxian_xiajie_jiang_zhezhong_twice",
            lambda d: (
                d["sections"][1].update(body=d["sections"][1]["body"] + "\n本节首先梳理了舆情高频主题，下节将着重分析问卷题项结构。"),
                d["sections"][3].update(body=d["sections"][3]["body"] + "\n本节首先介绍了聚类轮廓系数，下节将着重探讨外生变量差异。"),
            ),
            "robotic_chapter_announcer_bridge",
            "prose_style",
        ),
        (
            "robotic_bridge_four_chapter_chain_escalation",
            lambda d: (
                d["sections"][1].update(body=d["sections"][1]["body"] + "\n本章主要介绍了先导调研情况，下一章将分析抽样设计方案。"),
                d["sections"][2].update(body=d["sections"][2]["body"] + "\n本章主要分析了样本回收质量，下一章将探讨客群聚类画像。"),
                d["sections"][3].update(body=d["sections"][3]["body"] + "\n本章重点探讨了聚类分群特征，下一章将继续研究回归模型。"),
                d["sections"][4].update(body=d["sections"][4]["body"] + "\n本章系统阐述了回归估计结果，下一章将重点介绍对策建议。"),
            ),
            "robotic_chapter_announcer_bridge",
            "prose_style",
        ),
        (
            "segment_disconnect_lca_structured_snapshot_ignored_in_implementation_plan",
            lambda d: (
                d["sections"][3].update(body="表 4-6 汇报了潜类别模型参数。\n表 4-6 潜类别表"),
                d.update(
                    results=[
                        {
                            "id": "res-lca-disc",
                            "title": "表 4-6 潜类别分析分群结果",
                            "method": "lca",
                            "headers": ["潜类别", "归属比例"],
                            "rows": [["积极拥抱尝鲜族", "38.5%"], ["谨慎观望防御族", "61.5%"]],
                        }
                    ]
                ),
                d["sections"][5].update(
                    title="六、落地实施路径",
                    body="建议统筹推进数字化平台建设、加强食品安全日常抽检并完善服务评价反馈流程。",
                ),
            ),
            "recommendation_segment_disconnect",
            "statistics",
        ),
    ],
)
def test_adversarial_narrative_coherence_flaws_are_caught_cleanly(
    case_id: str,
    mutator,
    expected_code: str,
    expected_category: str,
):
    draft = _clean_mother_insight_report()
    mutator(draft)
    res = rules_mod.run_preflight_audit(draft)
    _assert_audit_hygiene(res)
    matched = [c for c in res["checks"] if c["id"] == expected_code]
    assert len(matched) >= 1, f"[{case_id}] expected {expected_code}, got {res['checks']}"
    assert matched[0]["category"] == expected_category
    assert matched[0]["severity"] == "warn"
    assert res["score"] <= 93


# ===========================================================================
# 4. Facade Parity, Multi-Rule Compounding, Direct Helpers & HTTP Endpoint
# ===========================================================================


@pytest.fixture
def narrative_http_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("EVIX_ENABLE_LIVE_SCHOLAR_API", "0")
    monkeypatch.setenv("OPENAI_API_KEY", "")
    monkeypatch.setenv("DEEPSEEK_API_KEY", "")

    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    def _on_connect(dbapi_conn, _rec):
        dbapi_conn.create_function("set_config", 3, lambda _k, val, _l: val)
        dbapi_conn.create_function("pg_advisory_xact_lock", 1, lambda _lock_id: 1)

    event.listen(engine, "connect", _on_connect)
    Base.metadata.create_all(engine)

    settings = Settings(
        mode="local_test",
        database_url="postgresql+psycopg://evix_user:guard47_pw@127.0.0.1:55432/evix_guard47_test",
        allowed_origins=[TRUSTED_ORIGIN],
        invited_emails=["owner47@example.test"],
        auth_secret="a1b2c3d4e5f60718293a4b5c6d7e8f90" * 2,
        keyring={"v1": "0f1e2d3c4b5a69788796a5b4c3d2e1f0" * 2},
        mail_mode="fixture",
        provider_mode="fixture",
        sav_temp_dir=tmp_path / "sav-guard-47",
        preflight_temp_dir=tmp_path / "preflight-guard-47",
    )
    ts_naive = now().replace(tzinfo=None)
    monkeypatch.setattr("evix_api.dependencies.now", lambda: ts_naive)

    cookie_raw = "ci-be-47-owner-cookie-token-abcdef0123456789"
    csrf_tok = "ci-be-47-owner-csrf-token-abcdef0123456789"
    user_id = "aaaaaaaa-4747-4aaa-8aaa-aaaaaaaaaaaa"
    team_id = "11111111-4747-4111-8111-111111111111"
    proj_id = "33333333-4747-4333-8333-333333333333"

    with engine.begin() as conn:
        conn.execute(User.__table__.insert(), [{"id": user_id, "email": "owner47@example.test", "created_at": ts_naive}])
        conn.execute(
            DbSessionModel.__table__.insert().values(
                user_id=user_id,
                token_hash=keyed(settings, "session/v1", cookie_raw),
                csrf=csrf_tok,
                expires_at=ts_naive + timedelta(days=7),
                revoked_at=None,
            )
        )
        conn.execute(Team.__table__.insert(), [{"id": team_id, "name": "母洞察红队核验组"}])
        conn.execute(Member.__table__.insert(), [{"team_id": team_id, "user_id": user_id, "role": "owner"}])
        conn.execute(
            Project.__table__.insert(),
            [
                {
                    "id": proj_id,
                    "team_id": team_id,
                    "title": "母洞察贯通测试项目",
                    "revision": 1,
                    "questionnaire_revision": 1,
                    "created_at": ts_naive,
                    "updated_at": ts_naive,
                }
            ],
        )

    app = create_app(settings, provider=FixtureProvider(), engine=engine)
    headers = {
        "Origin": TRUSTED_ORIGIN,
        "Cookie": f"evix_session={cookie_raw}",
        "X-CSRF-Token": csrf_tok,
    }
    with TestClient(app) as client:
        yield {"client": client, "headers": headers}
    engine.dispose()


def test_all_three_narrative_flaws_compound_and_match_writing_agent_facade():
    draft = _clean_mother_insight_report()
    draft["sections"][1] = {
        "id": "s-orphan",
        "title": "二、小红书舆情爬虫与高频词云",
        "body": (
            "本研究爬取小红书平台 14,000 条评论绘制高频词云（图 2-1）与 SnowNLP 情感极性图，正面情绪占 72.1%。\n"
            "本章主要分析了网络评论情感倾向，下一章将介绍调查抽样方案。"
        ),
    }
    draft["sections"][2]["body"] += "\n本章重点阐述了抽样设计与清洗规则，下一章将继续分析客群聚类结果。"
    draft["sections"][5]["body"] = "政府应加强监管扶持，运营企业应提升餐食质量与服务态度，社区应扩大宣传引导。"

    direct_res = rules_mod.run_preflight_audit(draft)
    facade_res = gate_facade.run_preflight_audit(draft)
    assert direct_res == facade_res
    _assert_audit_hygiene(direct_res)

    hit_ids = {c["id"] for c in direct_res["checks"]}
    assert set(EXPECTED_NARRATIVE_CODES) <= hit_ids
    assert len(direct_res["recommendations"]) >= 3


@pytest.mark.parametrize(
    ("expected_code", "mutator"),
    [
        (
            "orphan_nlp_or_wordcloud_section",
            lambda d: d["sections"][1].update(
                title="二、微博评论爬虫与词云展示",
                body="通过网络爬虫采集微博评论 11,000 条生成高频词云图（图 2-1），反映网民热议话题。",
            ),
        ),
        (
            "robotic_chapter_announcer_bridge",
            lambda d: (
                d["sections"][1].update(body=d["sections"][1]["body"] + "\n本章主要分析了先导舆情与构念，下一章将介绍抽样设计。"),
                d["sections"][2].update(body=d["sections"][2]["body"] + "\n本章重点探讨了数据清洗流程，下一章将继续分析客群画像。"),
            ),
        ),
        (
            "recommendation_segment_disconnect",
            lambda d: d["sections"][5].update(
                body="建议政府健全补贴制度、企业提升供餐品质、社区加强养老宣传，共同促进助餐服务可持续发展。"
            ),
        ),
    ],
)
def test_http_preflight_audit_endpoint_surfaces_all_three_narrative_rules(
    narrative_http_env: dict[str, Any],
    expected_code: str,
    mutator,
):
    client: TestClient = narrative_http_env["client"]
    headers = narrative_http_env["headers"]

    clean_resp = client.post("/api/reports/preflight-audit", json=_clean_mother_insight_report(), headers=headers)
    assert clean_resp.status_code == 200, clean_resp.text
    clean_json = clean_resp.json()
    _assert_audit_hygiene(clean_json)
    assert clean_json["score"] == 100

    bad_draft = _clean_mother_insight_report()
    mutator(bad_draft)
    bad_resp = client.post("/api/reports/preflight-audit", json=bad_draft, headers=headers)
    assert bad_resp.status_code == 200, bad_resp.text
    assert not _TRACEBACK_OR_PATH_RE.search(bad_resp.text)
    bad_json = bad_resp.json()
    _assert_audit_hygiene(bad_json)
    assert expected_code in {c["id"] for c in bad_json["checks"]}


@pytest.mark.parametrize(
    ("raw_text", "expected_labels"),
    [
        (
            "通过 K-Means 聚类识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”三类客群。",
            ["刚需高频依赖型", "价格敏感观望型", "品质审慎偶发型"],
        ),
        (
            "锁定 第 1 类（高频活跃稳健组） 与 第 2 类（规则透明低评组） 为重点群体。",
            ["高频活跃稳健组", "规则透明低评组"],
        ),
        (
            "聚类划分为 **深度依赖核心群** 与 **低频边缘观望群**，同时 KANO 含必备型与魅力型功能。",
            ["深度依赖核心群", "低频边缘观望群"],
        ),
        (
            "二阶段聚类将受访者归为实用功能导向型、社交体验驱动型和保守价格防御型。",
            ["实用功能导向型", "社交体验驱动型", "保守价格防御型"],
        ),
    ],
)
def test_persona_label_extractor_isolates_true_segments_and_ignores_kano_types(
    raw_text: str,
    expected_labels: list[str],
):
    extracted = rules_mod._extract_persona_labels_from_text(raw_text)
    assert extracted == expected_labels


@pytest.mark.parametrize(
    ("bridge_count_expected", "sec_bodies"),
    [
        (0, ["列联卡方虽揭示群体差异，但未控制收入混杂，下一章引入有序 Logit 模型加以识别。"]),
        (1, ["本章主要分析了样本描述特征，下一章将分析回归模型结果。"]),
        (
            2,
            [
                "本章主要分析了先导舆情特征，下一章将介绍问卷抽样方案。",
                "本章重点探讨了客群聚类画像，下一章将继续研究回归影响因素。",
            ],
        ),
    ],
)
def test_robotic_bridge_counter_respects_threshold_and_suspense_exemption(
    bridge_count_expected: int,
    sec_bodies: list[str],
):
    secs = [{"id": f"s-{i}", "title": f"第{i + 1}章 测试章节", "body": b} for i, b in enumerate(sec_bodies)]
    cnt, hits = rules_mod._find_robotic_announcer_bridges(secs)
    assert cnt == bridge_count_expected
    assert len(hits) == bridge_count_expected


def test_combined_wave35_and_wave36_seven_rules_coexist_without_interference():
    draft = _clean_mother_insight_report()
    draft["sections"][1] = {
        "id": "s-orphan-nlp",
        "title": "二、小红书爬虫与高频词云",
        "body": (
            "抓取小红书评论 10,000 条生成高频词云（图 2-1）。\n"
            "本章主要分析了网络评论热词，下一章将介绍抽样方案。"
        ),
    }
    draft["sections"][2]["body"] += "\n本章重点介绍了抽样与清洗过程，下一章将继续分析特种模型与分群。"
    draft["sections"][4]["body"] = (
        "fsQCA 组态 S1 原始一致性为 0.67、PRI=0.41，构成高意愿充分组态；"
        "通过倾向得分匹配（PSM）彻底消除了全部内生性；"
        "KANO 模型仅凭李克特满意度均值直接划分魅力属性与必备属性；"
        "联合分析要求每位受访者连续评估 20 张正交轮廓卡。\n表 5-1 模型汇总"
    )
    draft["sections"][5]["body"] = "建议政府加大补贴投入、企业提升餐品质量、社区加强政策宣传。"

    res = rules_mod.run_preflight_audit(draft)
    _assert_audit_hygiene(res)
    hit_ids = {c["id"] for c in res["checks"]}
    assert set(EXPECTED_NARRATIVE_CODES) <= hit_ids
    assert set(rules_mod.GRAND_FINALS_METHOD_PITFALL_RULE_CODES) <= hit_ids
    assert res["passed"] is False


@pytest.mark.parametrize(
    ("case_id", "malformed"),
    [
        ("none_input", None),
        ("empty_dict", {}),
        ("corrupt_sections", {"sections": [None, {"title": "二、词云", "body": None}, {"title": "六、对策建议", "body": ""}]}),
    ],
)
def test_narrative_rules_handle_malformed_inputs_gracefully(case_id: str, malformed: Any):
    res = rules_mod.run_preflight_audit(malformed)
    _assert_audit_hygiene(res)

