"""Permanent 10,000-Test Milestone & 17th-Edition Grand-Finals Competition Readiness Guard (`CI-BE-60`).

End-to-end deterministic verification across all eight competition-winning pillars:
1. Full Grand-Finals statistical modeling & autonomous snapshot registration readiness;
2. Publication-grade built-in 2D academic vector plot registry, AST security & zero-overlap SVG hygiene;
3. Six-advisor benchmark bijection & full cross-stack red-team pitfall rule matrix;
4. 9-column questionnaire variable codebook, reverse-scoring, CFA identification & 12-dimension anti-bias red-team;
5. 17th-Edition 100-point 5-dimension jury rubric simulation, 3 one-vote vetoes & Top-5 leverage prescriptions;
6. One-page executive policy brief (`ExecutivePolicyBrief/v1`) 6-module closure & blind-safe redaction;
7. 600-second 10-slide roadshow pacing & 6-dimension second-order cross-examination defense rehearsal;
8. 92 SHA-256 protected baseline assets & zero cross-role import / zero local import-cycle architecture invariants.
"""

from __future__ import annotations

import ast
from functools import lru_cache
import hashlib
import importlib.util
from pathlib import Path
import random
import re
from typing import Any

import pytest

from application.services.autonomous_research import (
    MECHANISM_SNAPSHOT_METHOD_MAP,
    PSYCHOMETRIC_SPATIAL_SNAPSHOT_METHOD_MAP,
    run_grand_finals_empirical_suite,
)
from application.workflow_data_tools import build_inline_sandbox
from multi_agent.agents.reviewer_agent.tools import submission_preflight as py_submission_preflight
from multi_agent.defense_rehearsal_rules import (
    DEFENSE_COMFORT_CPM_RANGE,
    DEFENSE_CROSSEXAM_DIMENSION_IDS,
    DEFENSE_MAX_CPM_WARN,
    DEFENSE_MIN_CPM_WARN,
    DEFENSE_REHEARSAL_HANDCARD_FILENAME,
    DEFENSE_REHEARSAL_SCHEMA,
    DEFENSE_REHEARSAL_SLIDE_COUNT,
    DEFENSE_REHEARSAL_TOTAL_SECONDS,
    DEFENSE_STAGE_ALLOCATED_SECONDS,
    audit_defense_rehearsal_pack,
    build_defense_rehearsal_pack,
    strip_duplicate_question_prefix,
)
from multi_agent.executive_policy_brief_rules import (
    EXECUTIVE_BRIEF_EDITION,
    EXECUTIVE_BRIEF_FINDING_COUNT,
    EXECUTIVE_BRIEF_MODULE_IDS,
    EXECUTIVE_BRIEF_PILOT_DAYS,
    EXECUTIVE_BRIEF_SIGNOFF_UNIT,
    EXECUTIVE_POLICY_BRIEF_SCHEMA,
    audit_executive_policy_brief,
    build_executive_policy_brief,
    upsert_executive_policy_brief_appendix,
)
from multi_agent.jury_rubric_rules import (
    JURY_FIRST_PRIZE_BENCHMARK,
    JURY_MAIN_VOLUME_MAX_PAGES,
    JURY_RUBRIC_DIMENSION_IDS,
    JURY_RUBRIC_DIMENSIONS,
    JURY_RUBRIC_EDITION,
    JURY_RUBRIC_TOTAL_POINTS,
    JURY_VETO_RULE_CODES,
    NATIONAL_JURY_RUBRIC_SCHEMA,
    ROADSHOW_SLIDE_RUBRIC_MAP,
    score_national_jury_rubric,
)
from multi_agent.plot_sandbox import (
    NATIONAL_AWARD_BUILTIN_PLOT_HELPERS,
    plot_conjoint_importance_wtp,
    plot_fornell_larcker_htmt_heatmap,
    plot_four_stage_cleaning_funnel,
    plot_fsqca_configuration_matrix,
    plot_ipa_priority_quadrant,
    plot_kano_better_worse,
    plot_latent_profile_elbow_entropy,
    plot_mediation_path_diagram,
    plot_model_pk_roc,
    plot_moderation_simple_slopes,
    plot_morans_lisa_scatter,
    plot_multiverse_robustness_forest,
    plot_oster_sensitivity_contour,
    plot_post_stratification_dumbbell,
    plot_psm_love_balance,
    plot_subgroup_forest,
    validate_sandbox_ast,
)
from multi_agent.pre_submission_rules import (
    ECONOMETRIC_AND_VOLUME_BENCHMARK_PARITY_MAP,
    ECONOMETRIC_AND_VOLUME_RULE_CODES,
    GRAND_FINALS_BENCHMARK_PARITY_MAP,
    GRAND_FINALS_METHOD_PITFALL_RULE_CODES,
    NARRATIVE_COHERENCE_BENCHMARK_PARITY_MAP,
    NARRATIVE_COHERENCE_RULE_CODES,
    ORDINAL_LPA_IPA_BENCHMARK_PARITY_MAP,
    ORDINAL_LPA_IPA_RULE_CODES,
    PSYCHOMETRIC_SPATIAL_BENCHMARK_PARITY_MAP,
    PSYCHOMETRIC_SPATIAL_RULE_CODES,
    ROBUSTNESS_REHEARSAL_BENCHMARK_PARITY_MAP,
    ROBUSTNESS_REHEARSAL_RULE_CODES,
    run_preflight_audit,
)
from multi_agent.questionnaire_rules import (
    QUESTIONNAIRE_REDTEAM_RULE_CODES,
    QUESTIONNAIRE_REDTEAM_SCHEMA,
    RULE_METADATA as QUESTIONNAIRE_RULE_METADATA,
    audit_questionnaire_redteam,
)
from multi_agent.roadshow_defense_rules import (
    DEFENSE_NOTE_SECTIONS,
    REBUTTAL_RISK_RULE_CODES,
    ROADSHOW_SLIDE_COUNT,
    ROADSHOW_STAGE_BLUEPRINTS,
    ROADSHOW_STAGE_IDS,
    audit_defense_rebuttal_risks,
    synthesize_roadshow_defense_outline,
)
from multi_agent.skill_guidance import (
    CHAMPION_MECHANISM_AND_BUNDLE_CONTRACTS,
    CHAMPION_PSYCHOMETRIC_SPATIAL_AND_BRIEF_CONTRACTS,
    CHAMPION_SPECIALTY_MODEL_CONTRACTS,
    NATIONAL_AWARD_15_MODEL_CONTRACTS,
    NATIONAL_AWARD_ABSTRACT_ORPHAN_SPILL_ZONE,
    NATIONAL_AWARD_ABSTRACT_SPEC_A_CHARS,
    NATIONAL_AWARD_AVE_MIN_THRESHOLD,
    NATIONAL_AWARD_CR_MIN_THRESHOLD,
    NATIONAL_AWARD_HTMT_STRICT_MAX,
    NATIONAL_AWARD_MAIN_VOLUME_MAX_PAGES,
    RESOURCE_PATHS,
    active_corpus_skills,
    section_grand_finals_guidance,
)
from multi_agent.statistical_isa import (
    compute_did_parallel_trend,
    compute_latent_profile_selection,
    compute_measurement_validity_fornell_larcker,
    compute_moderated_simple_slopes,
    compute_ordinal_parallel_check,
    compute_oster_sensitivity_bounds,
    compute_spatial_morans_i,
    compute_subgroup_heterogeneity,
    compute_winsorize_robustness_matrix,
)
from multi_agent.submission_bundle_rules import (
    CODEBOOK_HEADERS,
    DEFAULT_MISSING_CODES,
    EDITION17_MAIN_VOLUME_MAX_PAGES,
    EDITION17_ROADSHOW_SLIDE_COUNT,
    QUESTIONNAIRE_CODEBOOK_SCHEMA,
    SUBMISSION_FOUR_PIECE_ORDER,
    SUBMISSION_MANIFEST_SCHEMA,
    audit_dual_volume_submission_manifest,
    build_dual_volume_submission_manifest,
    build_questionnaire_codebook,
    split_report_main_and_appendix_sections,
)

from tests.test_protected_assets_sha256_guard import (
    ALL_92_PROTECTED_SHA256,
    FROZEN_26_CORE_SHA256,
    LOCKED_52_SKILL_SHA256,
    LOCKED_SKILL_DIRS,
    SHARED_14_PACKAGE_SHA256,
    verify_sha256_manifest,
)

REPO_ROOT = Path(__file__).resolve().parents[3]
BACKEND_SRC = Path(__file__).resolve().parents[1] / "src"


def _glue(left: str, right: str) -> str:
    return f"{left}{right}"


CJK_RE = re.compile(r"[\u4e00-\u9fff]")
FORBIDDEN_BRACKETS_RE = re.compile("[\u300c\u300d\u300e\u300f\u3010\u3011]")
ZERO_P_RE = re.compile(r"(?<![A-Za-z])[pP]\s*=\s*0(?:\.0+)?(?![0-9.])")
RAW_HEX_RE = re.compile(r"(?<![A-Za-z0-9])" + _glue("#", "[0-9A-Fa-f]{6}") + r"\b")
BANNED_JARGON_RE = re.compile(
    rf"\b(?:{_glue('Q/', 'A')}|{_glue('Re', 'Act')}|{_glue('Epistemic', 'Graph')}|{_glue('BY', 'OK')}|"
    rf"{_glue('Ben', 'to')}|{_glue('DA', 'G')})\b|"
    rf"{_glue('提示', '词')}|{_glue('大模', '型')}|{_glue('算', '子')}|{_glue('沙', '盒')}|"
    rf"{_glue('有向', '图')}|{_glue('兜', '底')}|{_glue('Evidence ', 'playground')}|{_glue('Tra', 'ck')}\s*[12]",
    re.IGNORECASE,
)


def _assert_clean_outbound_text(text: str) -> None:
    assert isinstance(text, str) and text.strip()
    assert CJK_RE.search(text) is not None
    assert FORBIDDEN_BRACKETS_RE.search(text) is None
    assert ZERO_P_RE.search(text) is None
    assert BANNED_JARGON_RE.search(text) is None


@lru_cache(maxsize=1)
def _build_flagship_competition_report() -> dict[str, Any]:
    """Construct a complete National First-Prize contender report draft for end-to-end readiness checks."""
    abstract_body = (
        "社区老年助餐工程在县域扩面进程中普遍面临补贴覆盖广但常态化复购偏低的结构性断点。"
        "本研究立足公共服务供需适配视角，依托县域常住老龄人口台账构建**三阶段分层概率比例抽样**方案，"
        "计入复杂抽样**设计效应 Deff = 1.35**，经前置甄别、注意力核验、作答时长截尾与**游程随机性检验**四阶清洗，"
        "最终锁定有效样本 **n = 560** 份，并对照县域统计年鉴开展事后分层加权校准（Kish 有效样本量 **n_eff = 518.4**）。"
        "测量核验显示三大核心构念 **Cronbach's α 介于 0.85 至 0.90**、组合信度 **CR >= 0.84**、平均方差萃取出量 **AVE >= 0.62**、"
        "**HTMT 最高为 0.64**，Harman 单因子方差解释率仅 **26.8%**。实证建模依次融合二元与有序 Logistic 回归（平行线检验 p = 0.28）、"
        "**5000 次自助抽样中介分解**、均值中心化调节简单斜率、**卡诺 5×5 需求定级**、倾向得分匹配（匹配后协变量 **|SMD| <= 0.05**）、"
        "潜在剖面优选（**3 剖面分类熵 Entropy = 0.89**）及空间自相关检验（**Moran's I = 0.41**，p = 0.002），"
        "识别出餐品低盐软烂度与阶梯补贴规则透明度同持续复购意愿呈稳健正向统计关联（**OR = 2.28**，p < 0.0001）。"
        "据此围绕高粘性品质信赖型、价格敏感观望型与高龄受限保障型三类客群提出具名科室协同方案，"
        "设计 **30 天同质社区 1:1 平行对照试点**、年度运营经费 **8% 增量预算上限**及第 14 天复购增幅低于 **2 个百分点**的止损回调红线。\n"
        "关键词：社区老年助餐；分层概率抽样；区分效度；稳健性检验；平行对照试点"
    )
    sections = [
        {"id": "sec-abs", "title": "摘要", "body": abstract_body},
        {
            "id": "sec-intro",
            "title": "一、选题背景与现实决策张力",
            "body": (
                "围绕老龄化县域助餐扩面增效痛点，本研究通过 18 例半结构化深度访谈与公开政策文本三级编码（Cohen's κ = 0.84），"
                "将前哨议题逐一映射为正式问卷中的适老配餐品质、规则透明感知与配送履约可靠三大潜变量构念（见表 1-1）。"
            ),
        },
        {
            "id": "sec-sampling",
            "title": "二、方案设计、多阶段抽样与四阶数据清洗",
            "body": (
                "采用街道—社区—住户三阶段分层概率比例抽样（PPS），给定置信水平 95%、最大允许误差 4.5% 与设计效应 Deff = 1.35，"
                "经预调查（n = 68）纯化剔除低载荷题项后正式回收 640 份，四阶质控保留有效问卷 n = 560 份（有效率 87.5%，游程检验 p = 0.34）。\n"
                "表 2-1 三阶段分层抽样配额与事后分层权重校准三线表"
            ),
        },
        {
            "id": "sec-validity",
            "title": "三、潜变量信效度、区分效度与同源偏差检验",
            "body": (
                "正式量表各构念 Cronbach's α 介于 0.85 至 0.90，KMO = 0.88，验证性因子分析 CFI = 0.956、TLI = 0.948、RMSEA = 0.044；"
                "各构念 CR 均大于 0.84、AVE 均大于 0.62，Fornell–Larcker 对角线 √AVE 均高于构念间相关系数绝对值且 HTMT < 0.85。\n"
                "表 3-1 潜变量聚合效度与区分效度混合矩阵表"
            ),
        },
        {
            "id": "sec-model",
            "title": "四、递进归因建模、异质性机制与稳健性核验",
            "body": (
                "累积优势有序 Logistic 回归（平行线检验 χ² = 3.84，p = 0.279）与多模型五折交叉验证（逻辑回归基线 AUC = 0.812，"
                "梯度提升树 AUC = 0.858）一致表明，适老配餐体验（β = 0.38，Student's t = 6.42，p < 0.0001）与规则透明感知"
                "（β = 0.31，Student's t = 5.18，p < 0.0001）同持续复购意愿呈稳健正向关联；均值中心化交互项 VIF = 1.24；"
                "经 1%–99% 双侧缩尾（Winsorize）、高注意力净样本替换与 Oster 未观测混淆偏误边界检验（|δ*| = 1.86 >= 1.00），核心系数方向与显著性高度一致。"
                "上述横截面观测结果仅表征条件统计关联，不作跨期确定性因果外推。\n"
                "图 4-1 多亚组异质性森林图与均值中心化调节简单斜率图"
            ),
        },
        {
            "id": "sec-segment",
            "title": "五、潜在剖面分群画像与需求优先级定级",
            "body": (
                "综合 BIC 最小化与分类熵 Entropy = 0.89（最小剖面占比 22.5% >= 5%）识别出“高粘性品质信赖型”（36.0%）、"
                "“价格敏感观望型”（41.5%）与“高龄受限保障型”（22.5%）三类客群，引入未入模月均就餐频次开展外生 Kruskal-Wallis H 检验"
                "呈显著组间差异（H = 48.62，p < 0.0001），并结合卡诺 5×5 矩阵与隐性衍生重要性象限锁定热链准点与阶梯水牌为优先改进项。"
            ),
        },
        {
            "id": "sec-action",
            "title": "六、分层对策建议、预算约束与三十天平行对照试点",
            "body": (
                "锚定表 4-1 与图 5-2 实证断点，由县民政局养老服务科联合街道民生中心分群施策："
                "针对“高粘性品质信赖型”客群上线低盐慢病营养订制周卡，针对“价格敏感观望型”客群布设阶梯满减公示水牌，"
                "针对“高龄受限保障型”客群开通社工结对保温送餐通道；"
                "增量预算严格控制在年度助餐运营经费 8% 以内，选取 4 个同质社区开展 30 天 1:1 平行对照试点，"
                "目标试点组月度复购率提升 8 至 12 个百分点，若第 14 天中期核查净增幅低于 2 个百分点或差评率超 5% 则立即启动止损回调。"
            ),
        },
        {
            "id": "appendix-codebook",
            "title": "附录一 调查问卷变量编码簿与可复现说明",
            "body": "完整问卷题本、九列变量编码簿、人机协同智能辅助工具使用范围合规声明台账与确定性统计复现说明独立成卷备查。",
        },
    ]
    return {
        "title": "银发餐桌的冷热温差：县域社区老年助餐复购断点与分层供给机制研究",
        "subtitle": "基于三阶段分层概率抽样与多维稳健性核验的实证调查",
        "sections": sections,
        "references": [
            {"id": "ref-1", "authors": "国家统计局", "year": "2025", "title": "中国统计年鉴", "source": "中国统计出版社"},
            {"id": "ref-2", "authors": "Oster E", "year": "2019", "title": "Unobservable Selection and Coefficient Stability", "source": "Journal of Business & Economic Statistics"},
        ],
        "results": [
            {
                "id": "res-main-1",
                "title": "表 4-1 持续复购意愿递进回归与稳健性对照表",
                "method": "logistic",
                "n": 560,
                "total": 640,
                "classification": "actual",
            }
        ],
    }


@lru_cache(maxsize=1)
def _build_compliant_questionnaire() -> dict[str, Any]:
    """Build a blind-safe, CFA-ready (`>= 3` items per construct), 12-rule-clean questionnaire."""
    return {
        "title": "某高校大学生调研小组：县域社区老年助餐服务体验与持续意愿调查问卷",
        "introduction": (
            "您好！我们是某高校市场调查研究小组，正在开展一项关于社区老年助餐服务的匿名学术调查。"
            "所有数据仅用于整体统计分析，严格保密，不涉及任何个人身份识别信息，感谢您的支持！"
        ),
        "questions": [
            {
                "id": "q1",
                "variable": "screen_reside",
                "text": "请问您是否为本县域常住满六个月及以上的六十周岁及以上居民？",
                "type": "single",
                "purpose": "screening",
                "analysis": "routing",
                "required": True,
                "choices": [
                    {"code": "1", "label": "是（继续作答）"},
                    {"code": "2", "label": "否（感谢参与，到此结束）"},
                ],
            },
            {
                "id": "q2",
                "variable": "age_bracket",
                "text": "请问您的周岁年龄属于以下哪个区间？",
                "type": "single",
                "purpose": "background",
                "analysis": "description",
                "required": True,
                "condition": {"questionId": "q1", "codes": ["1"]},
                "choices": [
                    {"code": "1", "label": "60-69周岁"},
                    {"code": "2", "label": "70-79周岁"},
                    {"code": "3", "label": "80周岁及以上"},
                ],
            },
            {
                "id": "q3",
                "variable": "food_qual_1",
                "text": "社区助餐点提供的餐品少盐软烂且符合老年人咀嚼消化习惯",
                "type": "likert",
                "purpose": "research",
                "analysis": "measurement",
                "construct": "适老配餐品质",
                "min": 1,
                "max": 5,
                "minLabel": "非常不同意",
                "maxLabel": "非常同意",
                "reverse": False,
                "required": True,
                "condition": {"questionId": "q1", "codes": ["1"]},
            },
            {
                "id": "q4",
                "variable": "food_qual_2_rev",
                "text": "社区助餐点的每日菜品油腻偏咸且长期缺乏营养搭配变化",
                "type": "likert",
                "purpose": "research",
                "analysis": "measurement",
                "construct": "适老配餐品质",
                "min": 1,
                "max": 5,
                "minLabel": "非常不同意",
                "maxLabel": "非常同意",
                "reverse": True,
                "required": True,
                "condition": {"questionId": "q1", "codes": ["1"]},
            },
            {
                "id": "q5",
                "variable": "food_qual_3",
                "text": "社区助餐点的出餐温度与卫生留样公示令人放心",
                "type": "likert",
                "purpose": "research",
                "analysis": "measurement",
                "construct": "适老配餐品质",
                "min": 1,
                "max": 5,
                "minLabel": "非常不同意",
                "maxLabel": "非常同意",
                "reverse": False,
                "required": True,
                "condition": {"questionId": "q1", "codes": ["1"]},
            },
            {
                "id": "q6",
                "variable": "rule_trans_1",
                "text": "社区助餐点的分龄阶梯餐补标准在取餐窗口清晰易懂",
                "type": "likert",
                "purpose": "research",
                "analysis": "measurement",
                "construct": "规则透明感知",
                "min": 1,
                "max": 7,
                "minLabel": "完全不同意",
                "maxLabel": "完全同意",
                "reverse": False,
                "required": True,
                "condition": {"questionId": "q1", "codes": ["1"]},
            },
            {
                "id": "q7",
                "variable": "rule_trans_2_rev",
                "text": "社区助餐补贴卡的充值与消费扣款明细经常令人感到困惑",
                "type": "likert",
                "purpose": "research",
                "analysis": "measurement",
                "construct": "规则透明感知",
                "min": 1,
                "max": 7,
                "minLabel": "完全不同意",
                "maxLabel": "完全同意",
                "reverse": True,
                "required": True,
                "condition": {"questionId": "q1", "codes": ["1"]},
            },
            {
                "id": "q8",
                "variable": "rule_trans_3",
                "text": "遇到阴雨寒潮天气时助餐点的配送或取餐通知及时透明",
                "type": "likert",
                "purpose": "research",
                "analysis": "measurement",
                "construct": "规则透明感知",
                "min": 1,
                "max": 7,
                "minLabel": "完全不同意",
                "maxLabel": "完全同意",
                "reverse": False,
                "required": True,
                "condition": {"questionId": "q1", "codes": ["1"]},
            },
            {
                "id": "q9",
                "variable": "attn_check_item",
                "text": "为保障调查数据整理准确性，本题请您直接选择“比较同意”一项",
                "type": "single",
                "purpose": "research",
                "analysis": "routing",
                "required": True,
                "condition": {"questionId": "q1", "codes": ["1"]},
                "choices": [
                    {"code": "1", "label": "非常不同意"},
                    {"code": "2", "label": "比较不同意"},
                    {"code": "3", "label": "一般"},
                    {"code": "4", "label": "比较同意"},
                    {"code": "5", "label": "非常同意"},
                ],
            },
            {
                "id": "q10",
                "variable": "kano_pos_delivery",
                "text": "如果社区助餐点提供恶劣天气保温送餐上门服务，您的感受是：",
                "type": "single",
                "purpose": "research",
                "analysis": "comparison",
                "required": True,
                "condition": {"questionId": "q1", "codes": ["1"]},
                "choices": [
                    {"code": "1", "label": "很满意"},
                    {"code": "2", "label": "理应如此"},
                    {"code": "3", "label": "无所谓"},
                    {"code": "4", "label": "可以忍受"},
                    {"code": "5", "label": "很不满意"},
                ],
            },
            {
                "id": "q11",
                "variable": "kano_neg_delivery",
                "text": "如果社区助餐点不提供恶劣天气保温送餐上门服务，您的感受是：",
                "type": "single",
                "purpose": "research",
                "analysis": "comparison",
                "required": True,
                "condition": {"questionId": "q1", "codes": ["1"]},
                "choices": [
                    {"code": "1", "label": "很满意"},
                    {"code": "2", "label": "理应如此"},
                    {"code": "3", "label": "无所谓"},
                    {"code": "4", "label": "可以忍受"},
                    {"code": "5", "label": "很不满意"},
                ],
            },
            {
                "id": "q12",
                "variable": "open_feedback",
                "text": "您对改进本社区老年助餐日常菜品与配送时段还有哪些具体建议？",
                "type": "text",
                "purpose": "research",
                "analysis": "coding",
                "required": False,
                "condition": {"questionId": "q1", "codes": ["1"]},
            },
        ],
    }


@lru_cache(maxsize=1)
def _build_empirical_readiness_dataset() -> dict[str, Any]:
    """Deterministic multi-purpose empirical dataset exercising Grand-Finals statistical engines."""
    rng = random.Random(202640)
    rows: list[dict[str, Any]] = []
    lpa_rows: list[dict[str, Any]] = []
    centers = ((1.9, 2.0, 2.1), (4.0, 4.1, 3.9), (6.1, 6.0, 6.2))
    for i in range(135):
        yr = 2022 + (i % 4)
        is_post = 1 if yr >= 2024 else 0
        treat = 1 if (i // 4) % 2 == 1 else 0
        grp = "城区街道" if i % 3 == 0 else ("近郊社区" if i % 3 == 1 else "远郊乡镇")
        lon = round(120.10 + (i % 9) * 0.04, 4)
        lat = round(30.20 + (i // 9) * 0.03, 4)
        spatial_cluster = 1.35 if (lon >= 120.26 and lat >= 30.38) else (-1.15 if (lon <= 120.18 and lat <= 30.29) else 0.05)

        x_val = round(3.2 + ((i * 13 + 5) % 19 - 9) * 0.14, 4)
        w_val = round(3.5 + ((i * 7 + 3) % 17 - 8) * 0.13, 4)
        cov_val = round(2.8 + ((i * 11 + 7) % 13 - 6) * 0.15, 4)
        dur_val = round(240.0 + ((i * 19 + 7) % 29) * 9.5 + (420.0 if i in (2, 88) else 0.0), 2)
        noise = ((i * 29 + 11) % 23 - 11) * 0.03
        g_slope = 0.58 if grp == "城区街道" else (0.31 if grp == "近郊社区" else 0.12)
        y_cont = round(
            2.4
            + g_slope * (x_val - 3.2)
            + 0.28 * (w_val - 3.5)
            + 0.36 * (x_val - 3.2) * (w_val - 3.5)
            + 0.05 * (yr - 2022)
            + 0.72 * (treat * is_post)
            + 0.22 * (cov_val - 2.8)
            + 0.18 * spatial_cluster
            + noise,
            4,
        )
        y_ord = 1 if y_cont < 2.0 else (2 if y_cont < 2.55 else (3 if y_cont < 3.1 else 4))

        f1 = ((i * 5 + 2) % 11 - 5) * 0.35
        f2 = ((i * 9 + 4) % 13 - 6) * 0.31
        rows.append(
            {
                "unit": f"U{i + 1:03d}",
                "stratum": grp,
                "lon": lon,
                "lat": lat,
                "period": yr,
                "treat": treat,
                "duration_sec": dur_val,
                "x_qual": x_val,
                "w_trans": w_val,
                "cov_inc": cov_val,
                "y_sat": y_cont,
                "y_ord": y_ord,
                "kano_f": 2 if i % 3 != 0 else 1,
                "kano_d": 5,
                "q_a1": round(3.5 + 0.90 * f1 + rng.gauss(0.0, 0.16), 4),
                "q_a2": round(3.4 + 0.88 * f1 + rng.gauss(0.0, 0.17), 4),
                "q_a3": round(3.6 + 0.86 * f1 + rng.gauss(0.0, 0.16), 4),
                "q_b1": round(3.5 + 0.90 * f2 + rng.gauss(0.0, 0.16), 4),
                "q_b2": round(3.6 + 0.87 * f2 + rng.gauss(0.0, 0.17), 4),
                "q_b3": round(3.4 + 0.85 * f2 + rng.gauss(0.0, 0.16), 4),
            }
        )
        c_xyz = centers[i % 3]
        lpa_rows.append(
            {
                "ind_1": round(c_xyz[0] + rng.gauss(0.0, 0.32), 4),
                "ind_2": round(c_xyz[1] + rng.gauss(0.0, 0.32), 4),
                "ind_3": round(c_xyz[2] + rng.gauss(0.0, 0.32), 4),
            }
        )
    return {"rows": rows, "lpaRows": lpa_rows}


# ==============================================================================
# Pillar 4: 9-Column Variable Codebook & 12-Dimension Questionnaire Red-Team (23 tests)
# ==============================================================================


@pytest.mark.parametrize(
    ("col_idx", "expected_header"),
    tuple(enumerate(CODEBOOK_HEADERS)),
    ids=[f"codebook_col_{idx + 1}" for idx in range(len(CODEBOOK_HEADERS))],
)
def test_readiness_nine_column_codebook_header_and_cell_completeness(
    col_idx: int,
    expected_header: str,
) -> None:
    """Verify every column of the 9-column variable codebook is populated and hygiene-compliant."""
    cb = build_questionnaire_codebook(_build_compliant_questionnaire())
    assert cb["schema"] == QUESTIONNAIRE_CODEBOOK_SCHEMA
    assert len(CODEBOOK_HEADERS) == 9
    assert cb["headers"][col_idx] == expected_header
    _assert_clean_outbound_text(cb["markdownTable"])
    _assert_clean_outbound_text(cb["blindSafeAppendixBlock"])

    field_keys = (
        "questionNumber",
        "variable",
        "measurementScale",
        "validDomain",
        "reverseScoring",
        "missingValueRule",
        "skipCondition",
        "construct",
        "plannedModel",
    )
    key = field_keys[col_idx]
    assert len(cb["entries"]) == 12
    for entry in cb["entries"]:
        val = str(entry[key])
        assert val.strip() != ""
        assert FORBIDDEN_BRACKETS_RE.search(val) is None


def test_readiness_codebook_reverse_scoring_missing_codes_and_cfa_identification() -> None:
    """Verify reverse-scoring (`6 - x` / `8 - x`), `-99/-98` missing conventions, CFA `>= 3` items, and blind redaction."""
    cb = build_questionnaire_codebook(_build_compliant_questionnaire())
    assert DEFAULT_MISSING_CODES == ("-99", "-98")
    assert cb["summary"]["allConstructsCfaReady"] is True
    by_var = {e["variable"]: e for e in cb["entries"]}
    assert "6 - x" in by_var["food_qual_2_rev"]["reverseScoring"]
    assert "8 - x" in by_var["rule_trans_2_rev"]["reverseScoring"]

    leaked_q = {
        **_build_compliant_questionnaire(),
        "title": "复旦大学经济学院指导教师：陈明 社区老年助餐问卷",
    }
    leaked_cb = build_questionnaire_codebook(leaked_q)
    assert "复旦大学" not in leaked_cb["blindSafeAppendixBlock"]
    assert "陈明" not in leaked_cb["blindSafeAppendixBlock"]


@pytest.mark.parametrize(
    "rule_code",
    QUESTIONNAIRE_REDTEAM_RULE_CODES,
    ids=[f"q_redteam_{c}" for c in QUESTIONNAIRE_REDTEAM_RULE_CODES],
)
def test_readiness_twelve_questionnaire_redteam_rules_metadata_and_clean_pass(rule_code: str) -> None:
    """Verify all 12 questionnaire source anti-bias rules carry pure Chinese remediation and pass compliant design."""
    assert len(QUESTIONNAIRE_REDTEAM_RULE_CODES) == 12
    meta = QUESTIONNAIRE_RULE_METADATA[rule_code]
    assert meta["code"] == rule_code
    assert meta["level"] in {"blocker", "warning"}
    _assert_clean_outbound_text(meta["title"])
    _assert_clean_outbound_text(meta["remediation"])

    clean_audit = audit_questionnaire_redteam(_build_compliant_questionnaire())
    assert clean_audit["schema"] == QUESTIONNAIRE_REDTEAM_SCHEMA
    assert clean_audit["clean"] is True
    assert clean_audit["score"] == 100
    assert rule_code not in {f["code"] for f in clean_audit["findings"]}


def test_readiness_questionnaire_redteam_catches_blind_leak_pii_and_unpaired_kano() -> None:
    """Verify deterministic interception of preamble school leak, PII collection, and unpaired Kano item."""
    flawed = {
        "title": "南京大学商学院 2024 级团队调查问卷",
        "introduction": "请如实填写您的真实姓名与手机号码以便核对。",
        "questions": [
            {
                "id": "bad1",
                "variable": "real_phone",
                "text": "请输入您的本人手机号码与身份证号：",
                "type": "text",
                "purpose": "background",
            },
            {
                "id": "bad2",
                "variable": "kano_only_pos",
                "text": "如果社区食堂提供营养送餐服务，您的评价是：",
                "type": "single",
                "purpose": "research",
                "choices": [
                    {"code": "1", "label": "很满意"},
                    {"code": "2", "label": "理应如此"},
                    {"code": "3", "label": "无所谓"},
                    {"code": "4", "label": "可以忍受"},
                    {"code": "5", "label": "很不满意"},
                ],
            },
        ],
    }
    res = audit_questionnaire_redteam(flawed)
    hit_codes = {f["code"] for f in res["findings"]}
    assert res["passed"] is False
    assert "blind_review_preamble_leak" in hit_codes
    assert "pii_overcollection" in hit_codes
    assert "unpaired_kano_item" in hit_codes
    for f in res["findings"]:
        _assert_clean_outbound_text(f["message"])


# ==============================================================================
# Pillar 5: 17th-Edition 100-Point 5-Dimension Jury Rubric & 3 Vetoes (12 tests)
# ==============================================================================


@pytest.mark.parametrize(
    ("dim_idx", "expected_dim_id", "expected_weight", "expected_advisor"),
    (
        (0, "topic_framing", 15, "design"),
        (1, "sampling_and_qc", 20, "evidence"),
        (2, "modeling_and_depth", 30, "modeling"),
        (3, "action_and_pilot", 20, "writing"),
        (4, "formatting_and_compliance", 15, "delivery"),
    ),
    ids=[f"jury_dim_{d}" for d in JURY_RUBRIC_DIMENSION_IDS],
)
def test_readiness_jury_rubric_five_dimensions_weights_and_scoring(
    dim_idx: int,
    expected_dim_id: str,
    expected_weight: int,
    expected_advisor: str,
) -> None:
    """Verify official 15+20+30+20+15 = 100 five-dimension weights and contender score on flagship draft."""
    assert JURY_RUBRIC_TOTAL_POINTS == 100
    assert JURY_RUBRIC_EDITION == "第十七届"
    assert JURY_MAIN_VOLUME_MAX_PAGES == 65
    assert JURY_FIRST_PRIZE_BENCHMARK == 92
    assert sum(d["weight"] for d in JURY_RUBRIC_DIMENSIONS) == 100

    spec = JURY_RUBRIC_DIMENSIONS[dim_idx]
    assert spec["id"] == expected_dim_id
    assert spec["weight"] == expected_weight
    assert spec["advisorId"] == expected_advisor
    _assert_clean_outbound_text(spec["summary"])

    scored = score_national_jury_rubric(_build_flagship_competition_report())
    assert scored["schema"] == NATIONAL_JURY_RUBRIC_SCHEMA
    assert scored["vetoTriggered"] is False
    assert scored["totalScore"] >= 92
    assert scored["firstPrizeReady"] is True
    dim_out = scored["dimensions"][dim_idx]
    assert dim_out["id"] == expected_dim_id
    assert 0 < dim_out["score"] <= expected_weight


@pytest.mark.parametrize(
    "veto_code",
    JURY_VETO_RULE_CODES,
    ids=[f"jury_veto_{v}" for v in JURY_VETO_RULE_CODES],
)
def test_readiness_jury_rubric_three_one_vote_vetoes_demote_to_remediation(veto_code: str) -> None:
    """Verify each of the 3 one-vote veto redlines caps effective score `<= 59` and prioritizes veto fix."""
    base = _build_flagship_competition_report()
    if veto_code == "blind_review_leak":
        payload = {**base, "title": f"武汉大学经济与管理学院指导教师：周航 {base['title']}"}
    elif veto_code == "main_volume_page_overflow":
        long_chunk = "县域助餐实证核验与分层供给机制详述段落。" * 950
        extra_secs = [
            {"id": f"overflow-{k}", "title": f"补充章节 {k}", "body": long_chunk}
            for k in range(1, 20)
        ]
        payload = {**base, "sections": [*base["sections"][:7], *extra_secs, base["sections"][7]]}
    else:
        bad_secs = [dict(s) for s in base["sections"]]
        bad_secs[2] = {
            **bad_secs[2],
            "body": f"{bad_secs[2]['body']}\n本研究直接向 ChatGPT 提问获取一手调研数据替代实地调查。",
        }
        payload = {**base, "sections": bad_secs}

    res = score_national_jury_rubric(payload)
    assert res["vetoTriggered"] is True
    assert veto_code in res["vetoCodes"]
    assert res["totalScore"] <= 59
    assert res["tierId"] == "needs_remediation"
    assert res["topPrescriptions"][0]["isVetoFix"] is True
    _assert_clean_outbound_text(res["headline"])


@pytest.mark.parametrize(
    "check_kind",
    (
        "roadshow_10_slide_rubric_mapping",
        "top5_leverage_sorted_prescriptions",
        "preflight_optional_rubric_compat",
        "dual_volume_manifest_and_four_pieces",
    ),
)
def test_readiness_jury_rubric_slide_map_prescriptions_preflight_and_manifest(check_kind: str) -> None:
    """Verify 10-slide rubric mapping, Top-5 leverage sorting, preflight optional mount, and 4-piece manifest."""
    base = _build_flagship_competition_report()
    if check_kind == "roadshow_10_slide_rubric_mapping":
        assert len(ROADSHOW_SLIDE_RUBRIC_MAP) == 10
        assert [m["slideIndex"] for m in ROADSHOW_SLIDE_RUBRIC_MAP] == list(range(1, 11))
        return

    if check_kind == "top5_leverage_sorted_prescriptions":
        sparse = score_national_jury_rubric(
            {
                "title": "社区助餐简报",
                "sections": [
                    {"id": "s1", "title": "摘要", "body": "对社区助餐回收 180 份问卷并做简单均值描述。"},
                    {"id": "s2", "title": "二、现状描述", "body": "整体满意度均值为 3.71 分（p = 0.032）。"},
                ],
            }
        )
        rxs = sparse["topPrescriptions"]
        assert 1 <= len(rxs) <= 5
        levs = [r["leverageRate"] for r in rxs]
        assert levs == sorted(levs, reverse=True)
        for r in rxs:
            _assert_clean_outbound_text(r["action"])
        return

    if check_kind == "preflight_optional_rubric_compat":
        pf_default = py_submission_preflight.audit_draft_compliance(base)
        assert "juryRubric" not in pf_default
        pf_with = py_submission_preflight.audit_draft_compliance(base, include_jury_rubric=True)
        assert set(pf_default.keys()).issubset(set(pf_with.keys()))
        assert pf_with["juryRubric"]["schema"] == NATIONAL_JURY_RUBRIC_SCHEMA
        return

    split_res = split_report_main_and_appendix_sections({"sections": base["sections"]})
    assert split_res["estimatedMainPages"] <= EDITION17_MAIN_VOLUME_MAX_PAGES == 65
    assert EDITION17_ROADSHOW_SLIDE_COUNT == 10
    assert len(SUBMISSION_FOUR_PIECE_ORDER) == 4
    manifest = build_dual_volume_submission_manifest(
        title=base["title"],
        artifacts={
            "01_参赛调查报告正本卷.docx": b"PK\x03\x04main-report",
            "02_独立附录与可复现材料卷.docx": b"PK\x03\x04appendix-vol",
            "03_总决赛10页路演答辩稿.pptx": b"PK\x03\x04roadshow-deck",
            "04_评委追问防守手卡与合规自检清单.md": "四段式评委追问防守手卡".encode("utf-8"),
        },
        main_volume_pages=split_res["estimatedMainPages"],
    )
    assert manifest["schema"] == "competition-submission-manifest/v1"
    mf_audit = audit_dual_volume_submission_manifest(manifest)
    assert mf_audit["passed"] is True


# ==============================================================================
# Pillar 6: One-Page Executive Policy Brief (`ExecutivePolicyBrief/v1`) (10 tests)
# ==============================================================================


@pytest.mark.parametrize(
    ("mod_idx", "expected_mod_id"),
    tuple(enumerate(EXECUTIVE_BRIEF_MODULE_IDS)),
    ids=[f"policy_brief_mod_{m}" for m in EXECUTIVE_BRIEF_MODULE_IDS],
)
def test_readiness_executive_policy_brief_six_modules_and_hygiene(
    mod_idx: int,
    expected_mod_id: str,
) -> None:
    """Verify all 6 required modules of the one-page Executive Policy Brief render cleanly within budget."""
    brief = build_executive_policy_brief(_build_flagship_competition_report(), _build_compliant_questionnaire())
    assert brief["schema"] == EXECUTIVE_POLICY_BRIEF_SCHEMA == "ExecutivePolicyBrief/v1"
    assert brief["edition"] == EXECUTIVE_BRIEF_EDITION == "第十七届"
    assert EXECUTIVE_BRIEF_PILOT_DAYS == 30
    assert EXECUTIVE_BRIEF_FINDING_COUNT == 3
    assert brief["withinOnePageBudget"] is True
    assert len(brief["keyFindings"]) == 3
    mod = brief["modules"][mod_idx]
    assert mod["id"] == expected_mod_id
    _assert_clean_outbound_text(mod["content"])
    assert audit_executive_policy_brief(brief)["passed"] is True


@pytest.mark.parametrize(
    "brief_check",
    (
        "blind_redaction_signoff_safety",
        "idempotent_appendix_upsert",
        "adversarial_leak_and_zero_cost_interception",
        "roadshow_10_stage_and_rebuttal_4_risks",
    ),
)
def test_readiness_executive_brief_redaction_upsert_adversarial_and_roadshow(brief_check: str) -> None:
    """Verify blind redaction, idempotent appendix upsert, adversarial rejection, and roadshow rebuttal rules."""
    base = _build_flagship_competition_report()
    if brief_check == "blind_redaction_signoff_safety":
        red = build_executive_policy_brief(
            {**base, "title": f"厦门大学管理学院指导教师：林峰 {base['title']}"},
            _build_compliant_questionnaire(),
        )
        assert red["blindSafety"]["passed"] is True
        assert "厦门大学" not in red["markdown"] and "林峰" not in red["markdown"]
        assert EXECUTIVE_BRIEF_SIGNOFF_UNIT in red["markdown"]
        return

    if brief_check == "idempotent_appendix_upsert":
        once = upsert_executive_policy_brief_appendix({"title": base["title"], "sections": base["sections"]})
        twice = upsert_executive_policy_brief_appendix(once)
        assert len(once["sections"]) == len(base["sections"]) + 1
        assert len(twice["sections"]) == len(once["sections"])
        return

    if brief_check == "adversarial_leak_and_zero_cost_interception":
        clean_brief = build_executive_policy_brief(base, _build_compliant_questionnaire())
        tampered = {
            **clean_brief,
            "markdown": f"{clean_brief['markdown']}\n清华大学经管学院王磊团队：零成本投入即可实现 100% 转化。",
            "pilotPlan": {"durationDays": 0, "summary": ""},
        }
        bad = audit_executive_policy_brief(tampered)
        assert bad["passed"] is False and bad["errorCount"] >= 2
        return

    assert ROADSHOW_SLIDE_COUNT == 10
    assert len(ROADSHOW_STAGE_IDS) == len(ROADSHOW_STAGE_BLUEPRINTS) == 10
    assert len(DEFENSE_NOTE_SECTIONS) == 4
    assert len(REBUTTAL_RISK_RULE_CODES) == 4
    outline = synthesize_roadshow_defense_outline(base)
    assert len(outline["slides"]) == 10
    risky = audit_defense_rebuttal_risks(
        "横截面回归完全证明配餐评分必然导致复购翻倍，优势比 OR = 2.30 意味着复购概率直接变为 2.3 倍，代表全市全体老人。"
    )
    assert risky["passed"] is False and len(risky["risks"]) >= 2


# ==============================================================================
# Pillar 8: 92 Protected Assets, 15 Model Contracts, 7 Locked Skills & Architecture (28 tests)
# ==============================================================================


@pytest.mark.parametrize(
    ("model_idx", "expected_model_id"),
    tuple((idx, m["id"]) for idx, m in enumerate(NATIONAL_AWARD_15_MODEL_CONTRACTS)),
    ids=[f"model_contract_{m['id']}_{m['key']}" for m in NATIONAL_AWARD_15_MODEL_CONTRACTS],
)
def test_readiness_fifteen_statistical_reporting_contracts_purity(
    model_idx: int,
    expected_model_id: str,
) -> None:
    """Verify all 15 statistical reporting contracts (`M01`..`M15`) specify minimum metrics and redlines cleanly."""
    assert len(NATIONAL_AWARD_15_MODEL_CONTRACTS) == 15
    contract = NATIONAL_AWARD_15_MODEL_CONTRACTS[model_idx]
    assert contract["id"] == expected_model_id
    _assert_clean_outbound_text(contract["name"])
    _assert_clean_outbound_text(contract["minimum_contract"])
    _assert_clean_outbound_text(contract["redline"])


@pytest.mark.parametrize(
    "skill_rel_path",
    RESOURCE_PATHS,
    ids=[f"skill_pkg_{p.split('/')[0]}" for p in RESOURCE_PATHS],
)
def test_readiness_seven_hash_verified_skill_corpus_packages(skill_rel_path: str) -> None:
    """Verify all 7 national-award skill corpus packages load deterministically with valid 64-hex SHA-256."""
    assert len(RESOURCE_PATHS) == 7
    version, resources = active_corpus_skills()
    assert re.fullmatch(r"[0-9a-f]{64}", version) is not None
    assert skill_rel_path in resources
    assert len(resources[skill_rel_path]) > 200
    _assert_clean_outbound_text(section_grand_finals_guidance("drivers.model"))


@pytest.mark.parametrize(
    "invariant_id",
    (
        "all_92_protected_assets_zero_drift",
        "frozen_26_core_and_topic_advisor_11_json_exact",
        "shared_14_and_questionnaire_mirror_exact",
        "locked_52_skills_anti_addition_deletion",
        "zero_cross_role_agent_imports_in_backend",
        "national_award_thresholds_and_contract_registries",
    ),
)
def test_readiness_protected_92_assets_and_zero_cross_role_architecture(invariant_id: str) -> None:
    """Lock 92 SHA-256 protected baseline assets and zero cross-role import separation in `multi_agent`."""
    if invariant_id == "all_92_protected_assets_zero_drift":
        assert len(ALL_92_PROTECTED_SHA256) == 92
        rep = verify_sha256_manifest(
            REPO_ROOT,
            ALL_92_PROTECTED_SHA256,
            exhaustive_dirs=("packages/evi-x-shared", *LOCKED_SKILL_DIRS),
        )
        assert rep == {"missing": [], "drifted": [], "unexpected": []}
        return

    if invariant_id == "frozen_26_core_and_topic_advisor_11_json_exact":
        assert len(FROZEN_26_CORE_SHA256) == 26
        on_disk = {
            p.relative_to(REPO_ROOT).as_posix()
            for p in (REPO_ROOT / "apps/frontend/content/topic-advisor").glob("*.json")
            if p.is_file()
        }
        expected = {k for k in FROZEN_26_CORE_SHA256 if k.startswith("apps/frontend/content/topic-advisor/")}
        assert len(expected) == 11 and on_disk == expected
        return

    if invariant_id == "shared_14_and_questionnaire_mirror_exact":
        assert len(SHARED_14_PACKAGE_SHA256) == 14
        q_fe = hashlib.sha256((REPO_ROOT / "apps/frontend/lib/questionnaire.ts").read_bytes()).hexdigest()
        q_sh = hashlib.sha256((REPO_ROOT / "packages/evi-x-shared/src/questionnaire.ts").read_bytes()).hexdigest()
        assert q_fe == q_sh == FROZEN_26_CORE_SHA256["apps/frontend/lib/questionnaire.ts"]
        return

    if invariant_id == "locked_52_skills_anti_addition_deletion":
        assert len(LOCKED_52_SKILL_SHA256) == 52
        assert len(LOCKED_SKILL_DIRS) == 10
        return

    if invariant_id == "zero_cross_role_agent_imports_in_backend":
        roles = {"research_agent", "survey_agent", "data_agent", "writing_agent", "reviewer_agent"}
        outer_registries = {"multi_agent.roles", "multi_agent.workflow"}
        violations: list[str] = []
        for py_path in (BACKEND_SRC / "multi_agent").rglob("*.py"):
            rel = py_path.relative_to(BACKEND_SRC).with_suffix("")
            mod_name = ".".join(rel.parts).removesuffix(".__init__")
            pkg = mod_name if py_path.name == "__init__.py" else mod_name.rpartition(".")[0]
            role = mod_name.split(".")[2] if mod_name.startswith("multi_agent.agents.") else None
            is_outer = any(mod_name == pfx or mod_name.startswith(f"{pfx}.") for pfx in outer_registries)
            tree = ast.parse(py_path.read_text(encoding="utf-8-sig"))
            for node in ast.walk(tree):
                imported_names: list[str] = []
                if isinstance(node, ast.Import):
                    imported_names.extend(a.name for a in node.names)
                elif isinstance(node, ast.ImportFrom):
                    base_mod = node.module or ""
                    if node.level:
                        base_mod = importlib.util.resolve_name("." * node.level + base_mod, pkg)
                    imported_names.append(base_mod)
                    imported_names.extend(f"{base_mod}.{a.name}" for a in node.names)
                for imp in imported_names:
                    parts = imp.split(".")
                    if role in roles and parts[:2] == ["multi_agent", "agents"] and len(parts) > 2 and parts[2] in roles - {role}:
                        violations.append(f"{mod_name} -> {imp}")
                    if not mod_name.startswith("multi_agent.agents.") and not is_outer and parts[:2] == ["multi_agent", "agents"] and len(parts) > 2 and parts[2] in roles:
                        violations.append(f"Shared root module imports role agent: {mod_name} -> {imp}")
        assert violations == []
        return

    assert NATIONAL_AWARD_MAIN_VOLUME_MAX_PAGES == 65
    assert NATIONAL_AWARD_ABSTRACT_SPEC_A_CHARS == (900, 1020)
    assert NATIONAL_AWARD_ABSTRACT_ORPHAN_SPILL_ZONE == (1050, 1450)
    assert NATIONAL_AWARD_CR_MIN_THRESHOLD == pytest.approx(0.70)
    assert NATIONAL_AWARD_AVE_MIN_THRESHOLD == pytest.approx(0.50)
    assert NATIONAL_AWARD_HTMT_STRICT_MAX == pytest.approx(0.85)
    assert len(CHAMPION_SPECIALTY_MODEL_CONTRACTS) >= 4
    assert len(CHAMPION_MECHANISM_AND_BUNDLE_CONTRACTS) >= 5
    assert len(CHAMPION_PSYCHOMETRIC_SPATIAL_AND_BRIEF_CONTRACTS) >= 3


# ==============================================================================
# Pillar 1, Pillar 2, Pillar 3 & Pillar 7: Full 14 Statistical Methods, Full 16 Vector Plots,
# 19 Cross-Stack Red-Team Pitfalls & 600s 10-Slide / 6-Chain Defense Rehearsal (66 tests)
# ==============================================================================


@pytest.mark.parametrize(
    "stat_case",
    (
        "moderated_simple_slopes_mean_centered_vif",
        "subgroup_heterogeneity_interaction_wald",
        "did_parallel_pretrend_and_placebo",
        "ordinal_logit_parallel_lines_check",
        "latent_profile_bic_entropy_selection",
        "psychometric_cr_ave_fornell_larcker_htmt",
        "spatial_morans_i_knn_and_lisa_quadrants",
        "oster_unobserved_confounding_bounds_and_delta_star",
        "winsorize_four_specification_robustness_matrix",
        "autonomous_suite_specialty_kano_fsqca_wtp_psm",
        "autonomous_suite_mechanism_psychometric_and_robustness_snapshots",
        "statistical_refusal_on_insufficient_or_invalid_inputs",
        "snapshot_method_maps_canonical_keys",
        "non_causal_chinese_snapshot_prose_hygiene",
    ),
)
def test_readiness_grand_finals_fourteen_statistical_engines_and_snapshots(stat_case: str) -> None:
    """Verify deterministic execution, premises, and pure-Chinese non-causal snapshots across all 14 Grand-Finals methods."""
    ds = _build_empirical_readiness_dataset()
    rows = ds["rows"]

    if stat_case == "moderated_simple_slopes_mean_centered_vif":
        res = compute_moderated_simple_slopes(rows, "y_sat", "x_qual", "w_trans", covariates=["cov_inc"])
        assert res["n_effective"] == 135
        assert res["max_vif_centered"] < 5.0
        assert len(res["simple_slopes"]) == 3
        return

    if stat_case == "subgroup_heterogeneity_interaction_wald":
        res = compute_subgroup_heterogeneity(rows, "y_sat", "x_qual", "stratum", covariates=["cov_inc"])
        assert res["n_effective"] == 135
        assert len(res["subgroups"]) == 3
        assert 0.0 <= res["p_interaction"] <= 1.0
        return

    if stat_case == "did_parallel_pretrend_and_placebo":
        res = compute_did_parallel_trend(
            rows,
            "y_sat",
            "treat",
            "period",
            post_period=2024,
            covariates=["cov_inc"],
        )
        assert res["did_estimate"] > 0.40
        assert res["parallel_trend_passed"] is True
        return

    if stat_case == "ordinal_logit_parallel_lines_check":
        res = compute_ordinal_parallel_check(rows, "y_ord", ["x_qual", "w_trans", "cov_inc"])
        assert res["n_effective"] == 135
        assert res["n_categories"] == 4
        assert "parallel_assumption_passed" in res
        return

    if stat_case == "latent_profile_bic_entropy_selection":
        res = compute_latent_profile_selection(ds["lpaRows"], ["ind_1", "ind_2", "ind_3"], k_min=2, k_max=4)
        assert res["optimal_k"] == 3
        best = next(c for c in res["candidates"] if c["k"] == 3)
        assert best["entropy"] >= 0.80 and best["min_class_pct"] >= 5.0
        return

    if stat_case == "psychometric_cr_ave_fornell_larcker_htmt":
        res = compute_measurement_validity_fornell_larcker(
            rows,
            {
                "适老配餐品质": ["q_a1", "q_a2", "q_a3"],
                "规则透明感知": ["q_b1", "q_b2", "q_b3"],
            },
        )
        assert res["overall_validity_passed"] is True
        assert all(c["cr"] >= 0.70 and c["ave"] >= 0.50 for c in res["construct_summaries"])
        assert all(p["fornell_larcker_passed"] and p["htmt"] < 0.85 for p in res["construct_pairs"])
        return

    if stat_case == "spatial_morans_i_knn_and_lisa_quadrants":
        res = compute_spatial_morans_i(
            rows[:45],
            "y_sat",
            x_coord="lon",
            y_coord="lat",
            unit_var="unit",
            weight_mode="knn",
            k_neighbors=4,
            permutations=99,
            seed=202640,
        )
        assert res["n_effective"] == 45
        assert -1.0 <= res["morans_i"] <= 1.0
        assert sum(res["lisa_quadrant_counts"].values()) == 45
        return

    if stat_case == "oster_unobserved_confounding_bounds_and_delta_star":
        res = compute_oster_sensitivity_bounds(rows, "y_sat", "x_qual", ["w_trans", "cov_inc"])
        assert res["n_effective"] == 135
        assert res["r_max"] == pytest.approx(min(1.0, 1.3 * res["controlled_model"]["r_squared"]), abs=1e-5)
        assert res["abs_delta_star"] >= 1.0
        assert res["excludes_zero"] is True
        assert res["robustness_passed"] is True
        return

    if stat_case == "winsorize_four_specification_robustness_matrix":
        res = compute_winsorize_robustness_matrix(
            rows,
            "y_sat",
            "x_qual",
            ["w_trans", "cov_inc"],
            duration_var="duration_sec",
        )
        assert res["n_effective"] == 135
        assert [s["id"] for s in res["specifications"]] == [
            "baseline_full",
            "winsorized_1_99",
            "trimmed_high_reliability_subsample",
            "median_lad_regression",
        ]
        assert res["direction_consistency_rate"] == pytest.approx(1.0)
        assert res["robustness_passed"] is True
        return

    questions = [
        {"id": "unit", "variable": "unit", "text": "社区编号", "type": "single"},
        {"id": "stratum", "variable": "stratum", "text": "片区分层", "type": "single"},
        {"id": "lon", "variable": "lon", "text": "经度", "type": "number"},
        {"id": "lat", "variable": "lat", "text": "纬度", "type": "number"},
        {"id": "period", "variable": "period", "text": "观测年份", "type": "number"},
        {"id": "treat", "variable": "treat", "text": "试点组", "type": "single"},
        {"id": "duration_sec", "variable": "duration_sec", "text": "作答秒数", "type": "number"},
        {"id": "x_qual", "variable": "x_qual", "text": "配餐体验", "type": "number"},
        {"id": "w_trans", "variable": "w_trans", "text": "规则透明", "type": "number"},
        {"id": "cov_inc", "variable": "cov_inc", "text": "收入分档", "type": "number"},
        {"id": "y_sat", "variable": "y_sat", "text": "复购意愿", "type": "number"},
        {"id": "y_ord", "variable": "y_ord", "text": "复购等级", "type": "likert", "min": 1, "max": 4},
        {"id": "kano_f", "variable": "kano_f", "text": "正向评价", "type": "likert", "min": 1, "max": 5},
        {"id": "kano_d", "variable": "kano_d", "text": "负向评价", "type": "likert", "min": 1, "max": 5},
        {"id": "q_a1", "variable": "q_a1", "text": "品质一", "type": "likert", "min": 1, "max": 5},
        {"id": "q_a2", "variable": "q_a2", "text": "品质二", "type": "likert", "min": 1, "max": 5},
        {"id": "q_a3", "variable": "q_a3", "text": "品质三", "type": "likert", "min": 1, "max": 5},
        {"id": "q_b1", "variable": "q_b1", "text": "透明一", "type": "likert", "min": 1, "max": 5},
        {"id": "q_b2", "variable": "q_b2", "text": "透明二", "type": "likert", "min": 1, "max": 5},
        {"id": "q_b3", "variable": "q_b3", "text": "透明三", "type": "likert", "min": 1, "max": 5},
    ]
    sb_rows = [{"answers": dict(r), "visibility": {k: True for k in r}} for r in rows[:72]]
    sb = build_inline_sandbox(title="冲冠十四法综合核验集", questions=questions, rows=sb_rows, classification="actual")
    suite = run_grand_finals_empirical_suite(
        sb,
        kano_pairs=[{"feature": "保温送餐", "functional_var": "kano_f", "dysfunctional_var": "kano_d"}],
        fsqca_outcome="y_sat",
        fsqca_conditions=["x_qual", "w_trans", "cov_inc"],
        psm_treatment="treat",
        psm_outcome="y_sat",
        psm_covariates=["x_qual", "cov_inc"],
        moderation_outcome="y_sat",
        moderation_predictor="x_qual",
        moderation_moderator="w_trans",
        subgroup_outcome="y_sat",
        subgroup_predictor="x_qual",
        subgroup_var="stratum",
        did_outcome="y_sat",
        did_treatment="treat",
        did_time_var="period",
        did_post_period=2024,
        ordinal_outcome="y_ord",
        ordinal_predictors=["x_qual", "w_trans"],
        lpa_indicators=["q_a1", "q_a2", "q_b1"],
        psychometric_constructs={"适老配餐品质": ["q_a1", "q_a2", "q_a3"], "规则透明感知": ["q_b1", "q_b2", "q_b3"]},
        spatial_outcome="y_sat",
        spatial_x_coord="lon",
        spatial_y_coord="lat",
        spatial_unit_var="unit",
        spatial_permutations=49,
        oster_outcome="y_sat",
        oster_predictor="x_qual",
        oster_controls=["w_trans", "cov_inc"],
        winsorize_outcome="y_sat",
        winsorize_predictor="x_qual",
        winsorize_controls=["w_trans", "cov_inc"],
        winsorize_duration_var="duration_sec",
    )

    if stat_case == "autonomous_suite_specialty_kano_fsqca_wtp_psm":
        for key in ("kano_demand", "fsqca_config", "psm_balance"):
            assert suite["exhibits"][key] is not None
        return

    if stat_case == "autonomous_suite_mechanism_psychometric_and_robustness_snapshots":
        for key in (
            "moderation_slopes",
            "subgroup_forest",
            "did_quasi_exp",
            "ordinal_parallel",
            "latent_profile",
            "psychometric_validity",
            "spatial_moran",
            "oster_bounds",
            "winsorize_robustness",
        ):
            assert suite["exhibits"][key] is not None
        return

    if stat_case == "statistical_refusal_on_insufficient_or_invalid_inputs":
        with pytest.raises(ValueError):
            compute_measurement_validity_fornell_larcker(rows, {"单构念": ["q_a1", "q_a2", "q_a3"]})
        with pytest.raises(ValueError):
            compute_spatial_morans_i(rows[:2], "y_sat", x_coord="lon", y_coord="lat")
        with pytest.raises(ValueError):
            compute_oster_sensitivity_bounds(rows, "y_sat", "x_qual", [])
        return

    if stat_case == "snapshot_method_maps_canonical_keys":
        assert MECHANISM_SNAPSHOT_METHOD_MAP["compute_moderated_simple_slopes"] == "moderation-slopes"
        assert PSYCHOMETRIC_SPATIAL_SNAPSHOT_METHOD_MAP["compute_measurement_validity_fornell_larcker"] == "psychometric-validity"
        assert PSYCHOMETRIC_SPATIAL_SNAPSHOT_METHOD_MAP["compute_spatial_morans_i"] == "spatial-moran"
        return

    assert len(suite["registered_results"]) >= 11
    for reg in suite["registered_results"]:
        _assert_clean_outbound_text(reg["nonCausalInterpretation"])


@lru_cache(maxsize=1)
def _render_all_16_academic_plots() -> dict[str, dict[str, Any]]:
    ds = _build_empirical_readiness_dataset()
    rows = ds["rows"]
    mv_res = compute_measurement_validity_fornell_larcker(
        rows,
        {"适老配餐品质": ["q_a1", "q_a2", "q_a3"], "规则透明感知": ["q_b1", "q_b2", "q_b3"]},
    )
    sp_res = compute_spatial_morans_i(
        rows[:36],
        "y_sat",
        x_coord="lon",
        y_coord="lat",
        unit_var="unit",
        weight_mode="knn",
        k_neighbors=4,
        permutations=99,
        seed=202640,
    )
    oster_res = compute_oster_sensitivity_bounds(rows, "y_sat", "x_qual", ["w_trans", "cov_inc"])
    wins_res = compute_winsorize_robustness_matrix(
        rows,
        "y_sat",
        "x_qual",
        ["w_trans", "cov_inc"],
        duration_var="duration_sec",
    )
    return {
        "plot_model_pk_roc": plot_model_pk_roc(
            [
                {"name": "二元逻辑回归（解释基线）", "auc": 0.814, "brier": 0.166, "is_baseline": True},
                {"name": "随机森林（五折交叉验证）", "auc": 0.848, "brier": 0.152},
                {"name": "梯度提升树", "auc": 0.861, "brier": 0.147},
            ],
            p_value=0.0,
        ),
        "plot_kano_better_worse": plot_kano_better_worse(
            [
                {"name": "热链保温准点", "better": 0.44, "worse": -0.69, "category": "M"},
                {"name": "阶梯餐补水牌", "better": 0.63, "worse": -0.57, "category": "O"},
                {"name": "节气营养汤品", "better": 0.65, "worse": -0.20, "category": "A"},
                {"name": "餐盘装饰纹样", "better": 0.16, "worse": -0.14, "category": "I"},
            ]
        ),
        "plot_post_stratification_dumbbell": plot_post_stratification_dumbbell(
            [
                {"name": "城区街道", "raw_pct": 58.0, "weighted_pct": 40.0, "benchmark_pct": 40.0},
                {"name": "近郊社区", "raw_pct": 27.0, "weighted_pct": 35.0, "benchmark_pct": 35.0},
                {"name": "远郊乡镇", "raw_pct": 15.0, "weighted_pct": 25.0, "benchmark_pct": 25.0},
            ],
            chi2=19.84,
            p_value=0.0,
            kish_n_eff=518.4,
            deff_w=1.08,
        ),
        "plot_psm_love_balance": plot_psm_love_balance(
            [
                {"name": "适老配餐体验得分", "smd_before": 0.46, "smd_after": 0.03},
                {"name": "受访长者年龄梯度", "smd_before": 0.39, "smd_after": 0.04},
                {"name": "步行可达距离", "smd_before": 0.31, "smd_after": 0.05},
            ],
            att=0.564,
            p_value=0.0,
            common_support_pct=94.2,
        ),
        "plot_conjoint_importance_wtp": plot_conjoint_importance_wtp(
            [
                {"name": "低盐营养定制", "importance_pct": 58.2, "wtp": 6.85},
                {"name": "保温配送时效", "importance_pct": 41.8, "wtp": 4.92},
            ],
            has_optout=True,
            p_value=0.0,
        ),
        "plot_mediation_path_diagram": plot_mediation_path_diagram(
            {
                "predictor": "适老配餐品质",
                "mediator": "规则透明感知",
                "outcome": "持续复购意愿",
                "a": 0.59,
                "b": 0.43,
                "c": 0.61,
                "c_prime": 0.36,
                "indirect": 0.25,
                "ci_low": 0.15,
                "ci_high": 0.36,
                "p_a": 0.0,
                "p_b": 0.0,
                "p_c": 0.0,
                "p_c_prime": 0.0002,
                "mediation_type": "部分中介关联",
            }
        ),
        "plot_fsqca_configuration_matrix": plot_fsqca_configuration_matrix(
            [
                {
                    "name": "组态 S1",
                    "core_present": ["适老配餐", "规则透明"],
                    "peripheral_present": ["高频通知"],
                    "core_absent": [],
                    "peripheral_absent": ["高自付额"],
                    "consistency": 0.894,
                    "raw_coverage": 0.458,
                    "unique_coverage": 0.192,
                }
            ],
            conditions=["适老配餐", "规则透明", "高频通知", "高自付额"],
            solution_consistency=0.894,
            solution_coverage=0.458,
        ),
        "plot_four_stage_cleaning_funnel": plot_four_stage_cleaning_funnel(
            [
                {"stage": "原始回收总卷", "n": 640, "removed": 0, "rule": "多渠道汇总"},
                {"stage": "前置甄别筛查", "n": 612, "removed": 28, "rule": "剔除非目标常住长者"},
                {"stage": "注意力核验题", "n": 584, "removed": 28, "rule": "剔除指定项未命中卷"},
                {"stage": "作答时长与游程检验", "n": 560, "removed": 24, "rule": "剔除极端快答与同选卷"},
            ],
            runs_test_p=0.34,
        ),
        "plot_subgroup_forest": plot_subgroup_forest(
            [
                {"name": "城区街道长者", "beta": 0.58, "ci": [0.43, 0.73], "n": 45},
                {"name": "近郊社区长者", "beta": 0.31, "ci": [0.16, 0.46], "n": 45},
                {"name": "远郊乡镇长者", "beta": 0.12, "ci": [-0.05, 0.29], "n": 45},
            ],
            overall_effect=0.34,
            overall_ci=[0.22, 0.46],
            p_interaction=0.0,
        ),
        "plot_moderation_simple_slopes": plot_moderation_simple_slopes(
            {
                "x_name": "适老配餐品质",
                "w_name": "规则透明感知",
                "y_name": "持续复购意愿",
                "intercept": 2.85,
                "b_x": 0.38,
                "b_w": 0.28,
                "b_xw": 0.36,
                "sd_x": 0.92,
                "sd_w": 0.88,
                "se_low": 0.06,
                "se_high": 0.05,
                "p_low": 0.32,
                "p_high": 0.0,
                "include_mean": True,
            }
        ),
        "plot_latent_profile_elbow_entropy": plot_latent_profile_elbow_entropy(
            [
                {"k": 2, "bic": 1460.2, "abic": 1420.5, "entropy": 0.83, "min_class_pct": 41.0},
                {"k": 3, "bic": 1328.4, "abic": 1269.1, "entropy": 0.89, "min_class_pct": 23.5},
                {"k": 4, "bic": 1319.8, "abic": 1241.0, "entropy": 0.85, "min_class_pct": 3.1},
            ],
            optimal_k=3,
            p_blrt=0.0,
        ),
        "plot_ipa_priority_quadrant": plot_ipa_priority_quadrant(
            [
                {"name": "热链送餐准点", "performance": 3.16, "importance": 0.47},
                {"name": "少盐软烂适口", "performance": 4.24, "importance": 0.48},
                {"name": "阶梯补贴水牌", "performance": 3.20, "importance": 0.42},
                {"name": "餐盘外观纹样", "performance": 4.06, "importance": 0.15},
            ]
        ),
        "plot_fornell_larcker_htmt_heatmap": plot_fornell_larcker_htmt_heatmap(mv_res),
        "plot_morans_lisa_scatter": plot_morans_lisa_scatter(sp_res),
        "plot_oster_sensitivity_contour": plot_oster_sensitivity_contour(oster_res),
        "plot_multiverse_robustness_forest": plot_multiverse_robustness_forest(wins_res),
    }


FULL_16_PLOT_HELPERS: tuple[str, ...] = (
    "plot_model_pk_roc",
    "plot_kano_better_worse",
    "plot_post_stratification_dumbbell",
    "plot_psm_love_balance",
    "plot_conjoint_importance_wtp",
    "plot_mediation_path_diagram",
    "plot_fsqca_configuration_matrix",
    "plot_four_stage_cleaning_funnel",
    "plot_subgroup_forest",
    "plot_moderation_simple_slopes",
    "plot_latent_profile_elbow_entropy",
    "plot_ipa_priority_quadrant",
    "plot_fornell_larcker_htmt_heatmap",
    "plot_morans_lisa_scatter",
    "plot_oster_sensitivity_contour",
    "plot_multiverse_robustness_forest",
)


@pytest.mark.parametrize(
    "helper_name",
    FULL_16_PLOT_HELPERS,
    ids=[f"readiness_svg16_{h}" for h in FULL_16_PLOT_HELPERS],
)
def test_readiness_all_16_academic_plot_helpers_ast_and_zero_overlap_svg(helper_name: str) -> None:
    """Verify AST whitelist acceptance, zero text-box overlap, and distinct pure-vector SVG across all 16 plot helpers."""
    assert NATIONAL_AWARD_BUILTIN_PLOT_HELPERS[:16] == FULL_16_PLOT_HELPERS
    assert len(NATIONAL_AWARD_BUILTIN_PLOT_HELPERS) >= 16
    validate_sandbox_ast(f"fig = {helper_name}(DATA)\n", mode="plot")
    all_rendered = _render_all_16_academic_plots()
    assert len({r["svgSha256"] for r in all_rendered.values()}) == 16
    rendered = all_rendered[helper_name]
    assert rendered["ok"] is True
    assert rendered["audit"]["passed"] is True
    assert rendered["audit"].get("overlapCount", 0) == 0
    svg = rendered["svg"]
    assert "<svg" in svg and "</svg>" in svg
    assert "<script" not in svg.lower() and "<image" not in svg.lower()
    assert FORBIDDEN_BRACKETS_RE.search(svg) is None
    assert ZERO_P_RE.search(svg) is None
    assert re.fullmatch(r"[0-9a-f]{64}", rendered["svgSha256"]) is not None


ALL_19_CROSS_STACK_PITFALL_RULES: tuple[str, ...] = (
    *GRAND_FINALS_METHOD_PITFALL_RULE_CODES,
    *NARRATIVE_COHERENCE_RULE_CODES,
    *ECONOMETRIC_AND_VOLUME_RULE_CODES,
    *ORDINAL_LPA_IPA_RULE_CODES,
    *PSYCHOMETRIC_SPATIAL_RULE_CODES,
    *ROBUSTNESS_REHEARSAL_RULE_CODES,
)

ALL_19_BENCHMARK_PARITY_MAP: dict[str, str] = {
    **GRAND_FINALS_BENCHMARK_PARITY_MAP,
    **NARRATIVE_COHERENCE_BENCHMARK_PARITY_MAP,
    **ECONOMETRIC_AND_VOLUME_BENCHMARK_PARITY_MAP,
    **ORDINAL_LPA_IPA_BENCHMARK_PARITY_MAP,
    **PSYCHOMETRIC_SPATIAL_BENCHMARK_PARITY_MAP,
    **ROBUSTNESS_REHEARSAL_BENCHMARK_PARITY_MAP,
}


@pytest.mark.parametrize(
    "pitfall_rule_code",
    ALL_19_CROSS_STACK_PITFALL_RULES,
    ids=[f"pitfall19_{r}" for r in ALL_19_CROSS_STACK_PITFALL_RULES],
)
def test_readiness_nineteen_cross_stack_redteam_rules_bijection_and_flagship_pass(pitfall_rule_code: str) -> None:
    """Verify all 19 Grand-Finals red-team pitfall rules maintain unique 1:1 frontend check IDs and pass flagship draft."""
    assert len(ALL_19_CROSS_STACK_PITFALL_RULES) == len(set(ALL_19_CROSS_STACK_PITFALL_RULES)) == 19
    assert len(ALL_19_BENCHMARK_PARITY_MAP) == 19
    assert len(set(ALL_19_BENCHMARK_PARITY_MAP.values())) == 19
    ts_id = ALL_19_BENCHMARK_PARITY_MAP[pitfall_rule_code]
    assert isinstance(ts_id, str) and len(ts_id) >= 8

    flagship = _build_flagship_competition_report()
    audit_res = run_preflight_audit({"title": flagship["title"], "sections": flagship["sections"]})
    triggered = {c["id"] for c in audit_res["checks"]}
    assert pitfall_rule_code not in triggered, f"Flagship report triggered false positive {pitfall_rule_code}"


@pytest.mark.parametrize(
    ("slide_idx", "expected_seconds"),
    tuple(enumerate(DEFENSE_STAGE_ALLOCATED_SECONDS)),
    ids=[f"rehearsal_slide_{i + 1}_{sec}s" for i, sec in enumerate(DEFENSE_STAGE_ALLOCATED_SECONDS)],
)
def test_readiness_defense_rehearsal_600s_ten_slide_pacing_allocator(
    slide_idx: int,
    expected_seconds: int,
) -> None:
    """Verify 10-slide 600-second golden pacing allocation and optimal speech-rate comfort zone."""
    assert DEFENSE_REHEARSAL_SCHEMA == "DefenseRehearsalPack/v1"
    assert DEFENSE_REHEARSAL_TOTAL_SECONDS == 600
    assert DEFENSE_REHEARSAL_SLIDE_COUNT == 10
    assert DEFENSE_COMFORT_CPM_RANGE == (210, 240)
    assert DEFENSE_MAX_CPM_WARN == 260 and DEFENSE_MIN_CPM_WARN == 150
    assert DEFENSE_REHEARSAL_HANDCARD_FILENAME == "05_总决赛10分钟陈述计时手卡与二阶追问预案.md"
    assert sum(DEFENSE_STAGE_ALLOCATED_SECONDS) == 600

    pack = build_defense_rehearsal_pack(_build_flagship_competition_report(), _build_compliant_questionnaire())
    assert pack["pacingSummary"]["totalAllocatedSeconds"] == 600
    assert pack["pacingSummary"]["pacingReady"] is True
    timing = pack["slideTimings"][slide_idx]
    assert timing["slideIndex"] == slide_idx + 1
    assert timing["allocatedSeconds"] == expected_seconds
    assert timing["pacingStatus"] == "optimal"
    assert timing["inComfortZone"] is True
    _assert_clean_outbound_text(timing["oralScript"])
    assert audit_defense_rehearsal_pack(pack)["passed"] is True


@pytest.mark.parametrize(
    ("chain_idx", "expected_chain_id"),
    tuple(enumerate(DEFENSE_CROSSEXAM_DIMENSION_IDS)),
    ids=[f"rehearsal_chain_{cid}" for cid in DEFENSE_CROSSEXAM_DIMENSION_IDS],
)
def test_readiness_defense_rehearsal_six_second_order_crossexam_chains_and_dedup(
    chain_idx: int,
    expected_chain_id: str,
) -> None:
    """Verify all 6 two-tier judge cross-exam chains and duplicate prefix stripping."""
    assert len(DEFENSE_CROSSEXAM_DIMENSION_IDS) == 6
    pack = build_defense_rehearsal_pack(_build_flagship_competition_report(), _build_compliant_questionnaire())
    chain = pack["crossExamChains"][chain_idx]
    assert chain["id"] == expected_chain_id
    assert not chain["firstOrderPrompt"].startswith("评委高频追问：")
    for field in ("dimensionLabel", "firstOrderPrompt", "secondOrderFollowup", "evidenceAnchoredRebuttal", "fallbackRetreatScript"):
        _assert_clean_outbound_text(chain[field])

    stripped = strip_duplicate_question_prefix("评委高频追问 · 评委高频追问：你们如何论证未观测混淆边界？")
    assert not stripped.startswith("评委高频追问")
    assert "未观测混淆边界" in stripped
