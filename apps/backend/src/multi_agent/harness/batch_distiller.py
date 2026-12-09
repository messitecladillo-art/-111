"""24-Topic multi-industry competition batch trajectory distiller for the 5 Qwen2.5-14B Multi-LoRAs."""

from __future__ import annotations

from copy import deepcopy
from dataclasses import dataclass
import hashlib
import json
import math
from pathlib import Path
import random
from types import SimpleNamespace
from typing import Any, Mapping, Sequence

from multi_agent.agents.contracts import ToolResult
from multi_agent.harness.corpus_lora_pack import (
    build_corpus_redteam_sft_and_dpo,
    build_corpus_writing_sft_and_dpo,
    build_silicon_anticollapse_sft,
    export_training_and_vllm_pack,
    load_corpus_skill_digest,
    resolve_topic_structural_archetype,
)
from multi_agent.harness.ptc_stats import StatisticalPtcRuntime, validate_stat_ptc_ast
from multi_agent.harness.session_events import (
    HarnessSessionLog,
    find_prose_hygiene_issues,
    sanitize_harness_prose,
)
from multi_agent.harness.spill_store import ContentAddressedSpillStore, spill_or_clip_observation
from multi_agent.harness.tool_guards import verify_turn_claim_receipts
from multi_agent.harness.trajectory_and_curator import (
    _to_sharegpt_conversations,
    append_locked_trajectory,
    export_run_trajectories,
)
from multi_agent.statistical_isa import StatisticalSandbox, _fmt_p
from shared.contracts import fingerprint

LORA_ADAPTER_ROLES: tuple[str, ...] = (
    "lora_topic_framing",
    "lora_data_cleaning_qc",
    "lora_stat_ptc_modeling",
    "lora_academic_writing",
    "lora_redteam_reviewer",
)

COMPETITION_DISTILLATION_TOPICS: tuple[dict[str, Any], ...] = (
    {
        "title": "社区银发智慧助餐补贴响应与独居异质性",
        "domain": "银发民生养老",
        "geography": "长三角县域街道",
        "trap": "negative_citc_and_simpson_reversal",
        "construct": "助餐服务感知信赖度",
        "items": ("终端订餐字体清晰易读", "送餐保温准点表现稳定", "营养低盐配餐契合需求", "绑定核验手续繁琐令人抗拒"),
        "pred_primary": "语音呼救适老易用度",
        "pred_collinear": "界面触控流畅评分",
        "pred_support": "财政阶梯补贴获得感",
        "outcome_cont": "未来半年持续助餐采纳意愿",
        "outcome_bin": "是否签约月度固定助餐包",
        "subgroup_label": "居住照料模式",
        "subgroup_a": ("solo", "高龄独居空巢"),
        "subgroup_b": ("cohabit", "代际同住照料"),
    },
    {
        "title": "新能源汽车县域下乡补能焦虑与复购意愿",
        "domain": "新能源出行",
        "geography": "华东百强县及建制镇",
        "trap": "severe_vif_collinearity",
        "construct": "乡镇公共快充保障感知",
        "items": ("镇域快充桩分布密度充足", "节假日排队等待时长可控", "低温环境下充电功率稳定", "桩端扫码结算一步到位"),
        "pred_primary": "冬季续航达成率评价",
        "pred_collinear": "表显剩余里程准确度评分",
        "pred_support": "下乡购置税减免补贴感知",
        "outcome_cont": "家庭增换购纯电车型意愿",
        "outcome_bin": "是否推荐亲友购置纯电车",
        "subgroup_label": "日常通勤半径",
        "subgroup_a": ("short", "县城十公里内"),
        "subgroup_b": ("cross_town", "跨乡镇高频通行"),
    },
    {
        "title": "非遗国潮文创短视频种草与线下体验转化",
        "domain": "文旅非遗国潮",
        "geography": "历史文化街区商圈",
        "trap": "skewed_nonparametric_fallback",
        "construct": "非遗叙事审美共鸣度",
        "items": ("短视频匠人手作细节真实", "传统纹样现代表达富有新意", "文化典故讲解深入浅出", "联名包装兼具日常实用价值"),
        "pred_primary": "直播间互动限时权益吸引力",
        "pred_collinear": "页面视觉色彩协调度",
        "pred_support": "线下工坊预约交通便利度",
        "outcome_cont": "年度非遗文创手作消费支出",
        "outcome_bin": "是否预约线下非遗研学体验",
        "subgroup_label": "受访消费世代",
        "subgroup_a": ("gen_z", "青年学生群体"),
        "subgroup_b": ("family", "亲子家庭群体"),
    },
    {
        "title": "高校科研智能辅助工具合规披露与学术效能",
        "domain": "高等教育科研",
        "geography": "省属重点高校园区",
        "trap": "binary_logit_separation",
        "construct": "科研辅助规范透明感知",
        "items": ("引用文献溯源核验机制清晰", "生成代码可复现性达到要求", "学校学术伦理披露指引明确", "人机协作边界界定清楚"),
        "pred_primary": "文献精读与方法排查效率提升感",
        "pred_collinear": "日常检索整理节省时长评分",
        "pred_support": "导师组学术规范培训覆盖度",
        "outcome_cont": "实证研究全周期质量自评得分",
        "outcome_bin": "是否主动执行规范披露备案",
        "subgroup_label": "培养学段层级",
        "subgroup_a": ("undergrad", "高年级本科生"),
        "subgroup_b": ("postgrad", "硕博研究生"),
    },
    {
        "title": "普惠托育机构选址可及性与二孩家庭入托意愿",
        "domain": "普惠托育人口",
        "geography": "新一线城市居住社区",
        "trap": "reviewer_rework_subgroup_gap",
        "construct": "社区托育安全与师资信赖",
        "items": ("园区实时安防透明可查", "保育师持证资质公开规范", "婴幼儿膳食卫生台账完备", "全日托与半日托衔接灵活"),
        "pred_primary": "步行十五分钟接送可达性",
        "pred_collinear": "通勤顺路接送便利评分",
        "pred_support": "普惠托位政府定额补贴力度",
        "outcome_cont": "三岁以下婴幼儿送托意愿评分",
        "outcome_bin": "本年度是否提交入托报名",
        "subgroup_label": "家庭隔代照料条件",
        "subgroup_a": ("grandparent_help", "祖辈全职协助照料"),
        "subgroup_b": ("dual_earner_solo", "双职工无隔代协助"),
    },
    {
        "title": "现制新茶饮营养分级标签认知与减糖溢价意愿",
        "domain": "食品健康消费",
        "geography": "城市核心商圈与写字楼",
        "trap": "negative_citc_reverse_item",
        "construct": "营养分级标签信息可信度",
        "items": ("四色营养分级标识直观易懂", "热量与反式脂肪标注详实", "天然代糖配料来源说明清晰", "分级标签字号细小难以辨认"),
        "pred_primary": "日常控糖体重管理自律意识",
        "pred_collinear": "低升糖饮食关注频率",
        "pred_support": "门店点单页健康默认推荐引导",
        "outcome_cont": "清洁配方低糖茶饮支付溢价意愿",
        "outcome_bin": "是否优先复购高评级低糖饮品",
        "subgroup_label": "每周饮用频次",
        "subgroup_a": ("occasional", "低频尝鲜消费者"),
        "subgroup_b": ("frequent", "高频刚需消费者"),
    },
    {
        "title": "生鲜前置仓冷链准点率感知与会员续费决策",
        "domain": "即时零售冷链",
        "geography": "高密度都市住宅片区",
        "trap": "severe_vif_and_heteroskedasticity",
        "construct": "冷链履约品质确定性",
        "items": ("冻品到家温控无化冻渗水", "叶菜鲜活度与门店挑选一致", "夜间急单配送准点履约稳定", "缺货替代与坏损秒赔响应及时"),
        "pred_primary": "三十分钟即时送达准点评价",
        "pred_collinear": "骑手履约时效稳定度评分",
        "pred_support": "付费会员免运费门槛合理度",
        "outcome_cont": "月均家庭生鲜即时采购频次",
        "outcome_bin": "年度付费会员到期是否续费",
        "subgroup_label": "家庭餐饮结构",
        "subgroup_a": ("single_youth", "单身青年简餐"),
        "subgroup_b": ("three_gen_cook", "多口之家每日开火"),
    },
    {
        "title": "县域医共体慢病门诊共济改革获得感调查",
        "domain": "县域基层医疗",
        "geography": "中西部紧密型医共体试点县",
        "trap": "skewed_nonparametric_fallback",
        "construct": "基层慢病连续处方便利度",
        "items": ("乡镇卫生院常用慢病药品齐全", "县乡双向转诊免重复检查顺畅", "长处方报销结算即时到账", "家庭医生随访用药指导细致"),
        "pred_primary": "门诊统筹报销比例感知合理度",
        "pred_collinear": "个人自付负担减轻评价",
        "pred_support": "县级专家下沉坐诊频次满意度",
        "outcome_cont": "年度基层门诊慢病自付医疗支出",
        "outcome_bin": "首诊是否优先选择基层卫生院",
        "subgroup_label": "参保慢病病程",
        "subgroup_a": ("mild_single", "单一轻症随访期"),
        "subgroup_b": ("multi_chronic", "多病共存长期服药"),
    },
    {
        "title": "跨境电商柔性供应链响应与国货品牌溢价",
        "domain": "跨境国货出海",
        "geography": "东南沿海跨境产业带",
        "trap": "severe_vif_collinearity",
        "construct": "小单快反数字化协同水平",
        "items": ("款式打样至首单上架周期可控", "热销款七日内补单响应迅速", "面料辅料库存数字化实时可视", "跨境质检退修率维持低位"),
        "pred_primary": "海外仓本地退换货履约速率",
        "pred_collinear": "尾程物流妥投时效评分",
        "pred_support": "原创外观专利合规护城河投入",
        "outcome_cont": "出海独立站品牌毛利溢价指数",
        "outcome_bin": "是否扩大自主品牌独立站投入",
        "subgroup_label": "企业经营体量",
        "subgroup_a": ("sme_factory", "中小型工贸一体厂"),
        "subgroup_b": ("leading_brand", "规上成熟出海品牌"),
    },
    {
        "title": "平台新就业形态骑手职业伤害保障参保意愿",
        "domain": "新就业保障",
        "geography": "省会城市即时配送站点",
        "trap": "binary_logit_separation",
        "construct": "职伤理赔规则透明信赖感",
        "items": ("接单时段工伤认定标准清晰", "线上报案医疗费垫付响应及时", "按单计提保费明细公开可查", "伤残鉴定异议申诉渠道畅通"),
        "pred_primary": "恶劣天气跑单安全风险感知",
        "pred_collinear": "夜间高峰交通隐患担忧度",
        "pred_support": "站点安全培训与护具配发完备度",
        "outcome_cont": "职业社会保障制度整体满意度",
        "outcome_bin": "是否持续接入平台职伤保障计划",
        "subgroup_label": "骑手劳动用工类型",
        "subgroup_a": ("crowdsource", "兼职众包骑手"),
        "subgroup_b": ("fulltime_team", "全职专送骑手"),
    },
    {
        "title": "绿色智能家电以旧换新补贴敏感度与能效偏好",
        "domain": "绿色低碳家电",
        "geography": "地级市家电卖场与社区",
        "trap": "reviewer_rework_subgroup_gap",
        "construct": "一级能效长期节电价值认同",
        "items": ("一级能效全年电费节约可观", "智能待机功耗自动调节实用", "旧机上门拆运回收估价透明", "国补立减核销无捆绑套路"),
        "pred_primary": "政府换新直补比例吸引力",
        "pred_collinear": "门店叠加满减优惠力度评分",
        "pred_support": "十年整机核心部件质保承诺",
        "outcome_cont": "高能效绿色家电升级支付意愿",
        "outcome_bin": "半年内是否完成旧家电置换",
        "subgroup_label": "住房产权属性",
        "subgroup_a": ("rental_unit", "短期过渡租房户"),
        "subgroup_b": ("owner_occupied", "自有产权常住户"),
    },
    {
        "title": "老旧小区加装电梯低层补偿机制与签约推进",
        "domain": "城市更新治理",
        "geography": "中心城区多层无电梯旧改片区",
        "trap": "negative_citc_and_simpson_reversal",
        "construct": "加梯议事与资金公示公信力",
        "items": ("分摊比例阶梯测算依据公开", "井道采光通风消音方案专业", "维保基金专户监管账目清晰", "施工围挡噪音严重干扰作息"),
        "pred_primary": "低层住户专项生态补偿合理度",
        "pred_collinear": "一二层物业费减免折算认可度",
        "pred_support": "街道社区物管调解专班介入度",
        "outcome_cont": "单元加装电梯方案签约支持度",
        "outcome_bin": "是否同意签署本单元加梯协议",
        "subgroup_label": "受访住户所在楼层",
        "subgroup_a": ("low_floor", "一至二层低层住户"),
        "subgroup_b": ("high_floor", "四至六层中高层住户"),
    },
    {
        "title": "地理标志农产品助农直播信任机制与复购黏性",
        "domain": "乡村振兴电商",
        "geography": "特色果蔬地理标志产区及销区",
        "trap": "negative_citc_reverse_item",
        "construct": "原产地直播溯源真实感知",
        "items": ("果园现摘打包镜头真实可核", "一物一码农残检测报告可查", "主播对果径糖度分级描述准确", "滤镜美颜过度掩盖真实果品瑕疵"),
        "pred_primary": "坏果包赔售后极速理赔体验",
        "pred_collinear": "客服品质纠纷响应效率评分",
        "pred_support": "新农人合作社联农带农口碑",
        "outcome_cont": "产地直发农产品季度复购意愿",
        "outcome_bin": "是否加入产区应季周期购计划",
        "subgroup_label": "消费者城市层级",
        "subgroup_a": ("metro_buyer", "一线城市品质客群"),
        "subgroup_b": ("local_region", "省内周边地市客群"),
    },
    {
        "title": "小微商户数字信用贷款利率透明度与续贷意愿",
        "domain": "数字普惠金融",
        "geography": "专业批发市场与街边商业街",
        "trap": "severe_vif_collinearity",
        "construct": "纯线上信贷综合成本透明度",
        "items": ("年化综合利率明示无隐形服务费", "随借随还按日计息规则清晰", "流水授信额度测算逻辑可理解", "到期无还本续贷衔接顺畅"),
        "pred_primary": "放款审批秒级到账便捷度",
        "pred_collinear": "移动端全流程无纸化申贷流畅度",
        "pred_support": "政府融资担保贴息政策知晓度",
        "outcome_cont": "正规普惠数字信贷优先选用度",
        "outcome_bin": "经营周转期是否申请正规续贷",
        "subgroup_label": "商户经营年限",
        "subgroup_a": ("startup_shop", "初创三年内小店"),
        "subgroup_b": ("mature_merchant", "稳健经营老商户"),
    },
    {
        "title": "新市民保障性租赁住房职住平衡与长租续约率",
        "domain": "青年住房租赁",
        "geography": "产业园区轨交沿线保租房社区",
        "trap": "skewed_nonparametric_fallback",
        "construct": "保租房社区公共配套完善度",
        "items": ("共享厨房自习室高频可用", "夜间门禁梯控安保响应可靠", "公积金按月直付房租办理便捷", "室内环保装配式家具耐用易洁"),
        "pred_primary": "轨交接驳通勤时间可控度",
        "pred_collinear": "早晚高峰站点步行可达评分",
        "pred_support": "年度租金涨幅上限契约保障感",
        "outcome_cont": "累计在租居住月数与计划租期",
        "outcome_bin": "租约期满是否选择长租续签",
        "subgroup_label": "青年就业形态",
        "subgroup_a": ("park_engineer", "园区固定坐班研发"),
        "subgroup_b": ("flexible_freelance", "弹性远程自由职业"),
    },
    {
        "title": "城市公共场所自动体外除颤器配置可达性与施救意愿",
        "domain": "智慧院前急救",
        "geography": "地铁枢纽体育馆与大型商超",
        "trap": "binary_logit_separation",
        "construct": "急救设备导向与语音指引信心",
        "items": ("场馆醒目位置导视标识一眼可辨", "机柜紧急开启无需繁琐扫码审批", "开机全自动中文语音图示清晰", "好人法免责普法宣传消除顾虑"),
        "pred_primary": "个人心肺复苏实操技能掌握度",
        "pred_collinear": "应急救护培训复训熟练评分",
        "pred_support": "电子地图一键导航寻机准确度",
        "outcome_cont": "突发心脏骤停现场黄金四分钟施救意愿",
        "outcome_bin": "是否报名红十字持证急救员志愿队",
        "subgroup_label": "急救实训经历",
        "subgroup_a": ("untrained", "未受过实操培训"),
        "subgroup_b": ("certified", "已完成持证急救实训"),
    },
    {
        "title": "城镇青年伴侣动物医疗保险条款理解与投保转化",
        "domain": "宠物健康消费",
        "geography": "一线及新一线城市养宠社区",
        "trap": "reviewer_rework_subgroup_gap",
        "construct": "宠险定点直赔条款清晰度",
        "items": ("免赔额与单次赔付封顶线直观", "慢性病与先天遗传病除外责任醒目", "合作宠物医院鼻纹核验直赔顺畅", "连续无理赔次年费率优待合理"),
        "pred_primary": "宠物重疾专科诊疗费用焦虑感",
        "pred_collinear": "突发住院账单承受压力评分",
        "pred_support": "定点连锁动物医院覆盖密度",
        "outcome_cont": "商业宠物医疗险年度投保意愿",
        "outcome_bin": "本保单年度是否完成正式投保",
        "subgroup_label": "饲养伴侣动物年龄阶段",
        "subgroup_a": ("young_pet", "三岁以下幼龄成长期"),
        "subgroup_b": ("senior_pet", "七岁以上中老龄期"),
    },
    {
        "title": "城乡老年群体电信网络反诈预警劝阻信任与配合度",
        "domain": "银发数字反诈",
        "geography": "城乡结合部社区与农村行政村",
        "trap": "negative_citc_and_simpson_reversal",
        "construct": "反诈预警专线与上门劝阻公信力",
        "items": ("反诈中心来电身份核验清晰可信", "社区民警联合网格员讲解耐心", "亲情账户大额转账延迟提醒实用", "频繁弹窗拦截影响正常亲友汇款"),
        "pred_primary": "高息理财与保健品骗局识别能力",
        "pred_collinear": "陌生链接验证码防范警觉评分",
        "pred_support": "村社老年学堂反诈案例宣讲频次",
        "outcome_cont": "接到预警后主动中止转账核实配合度",
        "outcome_bin": "是否开启国家反诈预警守护联动",
        "subgroup_label": "日常金融决策习惯",
        "subgroup_a": ("independent_fin", "独立高频理财操作"),
        "subgroup_b": ("family_consult", "大额支出必与子女商议"),
    },
    {
        "title": "中小制造企业设备预测性维护采纳成本与续约效益",
        "domain": "工业互联网智造",
        "geography": "先进制造业集群工业园区",
        "trap": "severe_vif_and_heteroskedasticity",
        "construct": "边缘传感故障预警准确信赖度",
        "items": ("主轴振动温升异常提前预警精准", "老旧机床免停机加装改造简便", "误报停机干扰控制在极低水平", "云端维保工单备件协同闭环高效"),
        "pred_primary": "非计划停机损失缩减投资回报感知",
        "pred_collinear": "年度产线综合设备效率提升评分",
        "pred_support": "地方技改数转专项财政奖补兑现度",
        "outcome_cont": "预测性维护订阅服务年度投入强度",
        "outcome_bin": "首年试点期满是否扩展全产线续约",
        "subgroup_label": "产线连续作业特征",
        "subgroup_a": ("batch_job", "离散小批单班加工"),
        "subgroup_b": ("continuous_24h", "二十四小时连续流产线"),
    },
    {
        "title": "社区电动自行车集中换电柜安全感知与月卡订购",
        "domain": "新能源两轮车换电",
        "geography": "高密度居民小区与外卖集散区",
        "trap": "severe_vif_collinearity",
        "construct": "集中换电消防安全与满电可靠性",
        "items": ("仓体独立气溶胶灭火温控装置完备", "早晚高峰满电电池在仓充足率高", "统一国标电芯彻底消除入户充电隐患", "扫码十秒开仓换电无卡顿故障"),
        "pred_primary": "包月无限次换电套餐性价比感知",
        "pred_collinear": "单次折算补能成本经济性评分",
        "pred_support": "物业架空层禁入户充电执法严格度",
        "outcome_cont": "以换代充模式长期采用意愿评分",
        "outcome_bin": "是否办理季度或月度换电套餐卡",
        "subgroup_label": "日均骑行强度",
        "subgroup_a": ("commute_user", "居民日常短途代步"),
        "subgroup_b": ("heavy_rider", "高频长里程商用骑行"),
    },
    {
        "title": "青少年博古数字孪生研学沉浸体验与文化认同评价",
        "domain": "博物馆数字研学",
        "geography": "国家一级博物馆数字化展厅",
        "trap": "skewed_nonparametric_fallback",
        "construct": "文物三维交互叙事沉浸感",
        "items": ("高精度器物拆解交互细节逼真", "历史场景空间定位导览流畅自然", "探索解谜任务单契合课标知识", "多人协同虚拟修复体验趣味性强"),
        "pred_primary": "研学导师启发式现场讲解质量",
        "pred_collinear": "展厅软硬件衔接互动顺畅评分",
        "pred_support": "馆校共建课后延伸读本配套完善度",
        "outcome_cont": "年度文博主题研学深度参与总时长",
        "outcome_bin": "是否主动报名进阶专题文博夏令营",
        "subgroup_label": "青少年学段分组",
        "subgroup_a": ("primary_school", "小学高年级学段"),
        "subgroup_b": ("middle_high", "初高中青少年学段"),
    },
    {
        "title": "职场高压人群数字失眠认知行为干预依从性与达标转化",
        "domain": "睡眠健康数字疗法",
        "geography": "科技互联网与金融商务集聚区",
        "trap": "binary_logit_separation",
        "construct": "数字睡眠处方科学性与隐私安全感",
        "items": ("睡眠限制与刺激控制方案循证专业", "每日睡眠日志语音录入轻便省时", "可穿戴体动数据脱敏加密严格", "周度个性化作息调优反馈清晰"),
        "pred_primary": "入睡潜伏期缩短与日间精力改善感",
        "pred_collinear": "夜间觉醒次数减少主观获益评分",
        "pred_support": "企业员工健康关怀计划补贴支持度",
        "outcome_cont": "八周数字认知行为疗程坚持完成度",
        "outcome_bin": "是否达成临床睡眠质量改善达标线",
        "subgroup_label": "轮班与加班节律",
        "subgroup_a": ("irregular_shift", "跨时区或高频夜班"),
        "subgroup_b": ("regular_day", "固定日间作息高压岗"),
    },
    {
        "title": "高校智慧食堂小份菜按克计费感知公平与光盘频次",
        "domain": "校园反食品浪费",
        "geography": "综合性大学智慧餐饮示范中心",
        "trap": "reviewer_rework_subgroup_gap",
        "construct": "智能称重计费透明与菜品丰富感知",
        "items": ("托盘感应克重单价实时屏显零误差", "小份多样品类组合营养均衡度高", "餐后营养摄入热量账单推送及时", "高峰期智能结算通道无需排队久候"),
        "pred_primary": "按需取餐单餐花费节约公平感",
        "pred_collinear": "少量多尝避免剩餐性价比评分",
        "pred_support": "光盘积分兑换校园文创激励吸引力",
        "outcome_cont": "每周就餐实现零剩餐光盘自律评分",
        "outcome_bin": "是否将智慧称重窗口作为日常首选",
        "subgroup_label": "学生膳食目标特征",
        "subgroup_a": ("high_calorie_sport", "大运动量高能量需求"),
        "subgroup_b": ("light_balanced", "控卡均衡少量多样需求"),
    },
    {
        "title": "双职工家庭社区嵌入式家政持证溯源信任与长期签约",
        "domain": "社区嵌入式家政",
        "geography": "大型城市一刻钟便民生活圈",
        "trap": "negative_citc_and_simpson_reversal",
        "construct": "家政人员信用溯源与服务标准化信赖",
        "items": ("体检健康证与无犯罪记录核验可查", "收纳保洁与母婴护理工序标准透明", "社区站点固定驻点应急替补及时", "临时改约违约金扣除规则过于苛刻"),
        "pred_primary": "家政服务职业责任险兜底安心感",
        "pred_collinear": "财物磕碰先行赔付保障认可度",
        "pred_support": "商务部门安心家政信用码普及度",
        "outcome_cont": "社区嵌入式家政包年服务签约意愿",
        "outcome_bin": "是否签订固定频次家庭长期托管约",
        "subgroup_label": "家庭核心服务诉求",
        "subgroup_a": ("elder_infant_care", "一老一小专职照护"),
        "subgroup_b": ("routine_cleaning", "日常弹性保洁收纳"),
    },
)


@dataclass(frozen=True)
class DistillationScenario:
    """Deterministic multi-industry competition scenario specification with planted statistical traps."""

    scenario_index: int
    scenario_id: str
    title: str
    domain: str
    geography: str
    trap: str
    construct_name: str
    scale_item_stems: tuple[str, str, str, str]
    primary_predictor_label: str
    collinear_predictor_label: str
    aux_predictor_label: str
    continuous_outcome_label: str
    binary_outcome_label: str
    subgroup_label: str
    subgroup_a: tuple[str, str]
    subgroup_b: tuple[str, str]
    respondent_count: int
    requires_reviewer_rework: bool


def _clamp_likert(value: float, lo: int = 1, hi: int = 5) -> int:
    return int(max(lo, min(hi, round(value))))


def build_distillation_scenario_sandbox(scenario_index: int) -> tuple[DistillationScenario, StatisticalSandbox]:
    """Deterministically synthesize a realistic Chinese competition survey sandbox with planted traps."""
    idx = int(scenario_index)
    if idx < 0:
        raise ValueError("scenario_index_must_be_non_negative")
    spec = COMPETITION_DISTILLATION_TOPICS[idx % len(COMPETITION_DISTILLATION_TOPICS)]
    trap = str(spec["trap"])
    requires_rework = trap in (
        "reviewer_rework_subgroup_gap",
        "negative_citc_and_simpson_reversal",
        "severe_vif_and_heteroskedasticity",
    )
    respondent_count = 94 + ((idx * 11) % 43)  # 94..136 respondents (within 85..140 range)
    scenario = DistillationScenario(
        scenario_index=idx,
        scenario_id=f"comp_s{idx + 1:02d}_{trap[:18]}",
        title=str(spec["title"]),
        domain=str(spec["domain"]),
        geography=str(spec["geography"]),
        trap=trap,
        construct_name=str(spec["construct"]),
        scale_item_stems=tuple(str(s) for s in spec["items"]),  # type: ignore[arg-type]
        primary_predictor_label=str(spec["pred_primary"]),
        collinear_predictor_label=str(spec["pred_collinear"]),
        aux_predictor_label=str(spec["pred_support"]),
        continuous_outcome_label=str(spec["outcome_cont"]),
        binary_outcome_label=str(spec["outcome_bin"]),
        subgroup_label=str(spec["subgroup_label"]),
        subgroup_a=(str(spec["subgroup_a"][0]), str(spec["subgroup_a"][1])),
        subgroup_b=(str(spec["subgroup_b"][0]), str(spec["subgroup_b"][1])),
        respondent_count=respondent_count,
        requires_reviewer_rework=requires_rework,
    )

    code_a, label_a = scenario.subgroup_a
    code_b, label_b = scenario.subgroup_b
    s_stems = scenario.scale_item_stems
    is_reverse_trap = trap in ("negative_citc_and_simpson_reversal", "negative_citc_reverse_item")

    questions: list[dict[str, Any]] = [
        {
            "id": "q_sub",
            "variable": "subgroup_mode",
            "text": scenario.subgroup_label,
            "type": "single",
            "required": True,
            "condition": None,
            "purpose": "moderator",
            "analysis": "crosstab",
            "choices": [
                {"code": code_a, "label": label_a},
                {"code": code_b, "label": label_b},
            ],
        },
        {
            "id": "q_tier",
            "variable": "region_tier",
            "text": "调研区位样本分层",
            "type": "single",
            "required": True,
            "condition": None,
            "purpose": "control",
            "analysis": "crosstab",
            "choices": [
                {"code": "core", "label": "核心街道片区"},
                {"code": "periphery", "label": "外围社区镇街"},
            ],
        },
        {
            "id": "q_s1",
            "variable": "scale_1",
            "text": s_stems[0],
            "type": "likert",
            "min": 1,
            "max": 5,
            "minLabel": "非常不同意",
            "maxLabel": "非常同意",
            "reverse": False,
            "required": True,
            "condition": None,
            "purpose": "scale",
            "analysis": "alpha",
            "choices": [],
        },
        {
            "id": "q_s2",
            "variable": "scale_2",
            "text": s_stems[1],
            "type": "likert",
            "min": 1,
            "max": 5,
            "minLabel": "非常不同意",
            "maxLabel": "非常同意",
            "reverse": False,
            "required": True,
            "condition": None,
            "purpose": "scale",
            "analysis": "alpha",
            "choices": [],
        },
        {
            "id": "q_s3",
            "variable": "scale_3",
            "text": s_stems[2],
            "type": "likert",
            "min": 1,
            "max": 5,
            "minLabel": "非常不同意",
            "maxLabel": "非常同意",
            "reverse": False,
            "required": True,
            "condition": None,
            "purpose": "scale",
            "analysis": "alpha",
            "choices": [],
        },
        {
            "id": "q_s4",
            "variable": "scale_4",
            "text": s_stems[3],
            "type": "likert",
            "min": 1,
            "max": 5,
            "minLabel": "非常不同意",
            "maxLabel": "非常同意",
            "reverse": is_reverse_trap,
            "required": True,
            "condition": None,
            "purpose": "scale_trap" if is_reverse_trap else "scale",
            "analysis": "alpha",
            "choices": [],
        },
        {
            "id": "q_pred_main",
            "variable": "pred_primary",
            "text": scenario.primary_predictor_label,
            "type": "likert",
            "min": 1,
            "max": 5,
            "minLabel": "极低",
            "maxLabel": "极高",
            "reverse": False,
            "required": True,
            "condition": None,
            "purpose": "predictor",
            "analysis": "regression",
            "choices": [],
        },
        {
            "id": "q_pred_twin",
            "variable": "pred_collinear",
            "text": scenario.collinear_predictor_label,
            "type": "number",
            "min": 1.0,
            "max": 5.0,
            "required": True,
            "condition": None,
            "purpose": "predictor_collinear",
            "analysis": "regression",
            "choices": [],
        },
        {
            "id": "q_pred_aux",
            "variable": "pred_support",
            "text": scenario.aux_predictor_label,
            "type": "likert",
            "min": 1,
            "max": 5,
            "minLabel": "极弱",
            "maxLabel": "极强",
            "reverse": False,
            "required": True,
            "condition": None,
            "purpose": "predictor",
            "analysis": "regression",
            "choices": [],
        },
        {
            "id": "q_out_cont",
            "variable": "outcome_score",
            "text": scenario.continuous_outcome_label,
            "type": "number",
            "min": 1.0,
            "max": 100.0,
            "required": True,
            "condition": None,
            "purpose": "outcome",
            "analysis": "regression",
            "choices": [],
        },
        {
            "id": "q_out_bin",
            "variable": "convert_tier",
            "text": scenario.binary_outcome_label,
            "type": "single",
            "required": True,
            "condition": None,
            "purpose": "binary_outcome",
            "analysis": "logit",
            "choices": [
                {"code": "0", "label": "暂未转化"},
                {"code": "1", "label": "高意愿转化"},
            ],
        },
        {
            "id": "q_open",
            "variable": "open_feedback",
            "text": "开放建议补充栏",
            "type": "text",
            "required": False,
            "condition": None,
            "purpose": "open_text",
            "analysis": "withheld",
            "choices": [],
        },
    ]

    rng = random.Random(20261210 + idx)
    vis_all = {q["id"]: True for q in questions}
    straightliner_n = 7 + (idx % 4)  # 7..10 planted straightliners
    valid_n = respondent_count - straightliner_n

    raw_rows: list[SimpleNamespace] = []

    for s_idx in range(straightliner_n):
        raw_rows.append(
            SimpleNamespace(
                id=f"row-{s_idx}",
                answers={
                    "q_sub": code_a if s_idx % 2 == 0 else code_b,
                    "q_tier": "core" if s_idx % 2 == 0 else "periphery",
                    "q_s1": 3,
                    "q_s2": 3,
                    "q_s3": 3,
                    "q_s4": 3,
                    "q_pred_main": 3,
                    "q_pred_twin": 3.0,
                    "q_pred_aux": 3,
                    "q_out_cont": 3.0,
                    "q_out_bin": "0",
                    "q_open": "隐私访谈备注13812345678不应外泄",
                },
                visibility=dict(vis_all),
            )
        )

    for v_idx in range(valid_n):
        row_num = straightliner_n + v_idx
        sub = code_a if v_idx < (valid_n // 2) else code_b
        tier = "periphery" if (v_idx % 3 != 0) else "core"

        base_perc = 1.35 + (v_idx % 9) * 0.42 + rng.gauss(0.0, 0.22)
        s1 = _clamp_likert(base_perc + rng.gauss(0.0, 0.32))
        s2 = _clamp_likert(base_perc + rng.gauss(0.0, 0.32))
        s3 = _clamp_likert(base_perc + rng.gauss(0.0, 0.32))

        if is_reverse_trap:
            s4 = _clamp_likert(6.0 - ((s1 + s2 + s3) / 3.0) + rng.gauss(0.0, 0.26))
        else:
            s4 = _clamp_likert(base_perc + rng.gauss(0.0, 0.34))

        latent = (s1 + s2 + s3) / 3.0 if is_reverse_trap else (s1 + s2 + s3 + s4) / 4.0
        pred_main = _clamp_likert(1.75 + 0.62 * (latent - 1.45) + rng.gauss(0.0, 0.46))
        pred_aux = _clamp_likert(2.95 + rng.gauss(0.0, 1.05))

        # Guarantee valid respondents never collapse to zero Likert variance
        if len({s1, s2, s3, s4, pred_main, pred_aux}) <= 1:
            pred_aux = 4 if pred_aux == 3 else 3

        if trap in ("severe_vif_collinearity", "severe_vif_and_heteroskedasticity"):
            pred_twin = round(max(1.0, min(5.0, pred_main * 0.98 + rng.gauss(0.0, 0.055))), 2)
        else:
            pred_twin = round(max(1.0, min(5.0, 2.85 + rng.gauss(0.0, 0.92))), 2)

        if trap in ("negative_citc_and_simpson_reversal", "reviewer_rework_subgroup_gap"):
            if sub == code_b:
                out_c = 1.32 + 0.74 * latent + 0.22 * pred_main + 0.14 * pred_aux + rng.gauss(0.0, 0.24)
            else:
                out_c = 4.68 - 0.68 * latent + 0.20 * pred_aux + 0.12 * pred_main + rng.gauss(0.0, 0.24)
            outcome_val = round(max(1.0, min(5.0, out_c)), 2)
        elif trap == "skewed_nonparametric_fallback":
            u = (v_idx % 20) / 19.0
            tail_spike = math.exp(4.05 * (u ** 4))
            grp_shift = 4.5 if sub == code_b else 1.2
            outcome_val = round(max(1.0, grp_shift + 0.85 * latent + tail_spike + abs(rng.gauss(0.0, 0.35))), 2)
        elif trap == "severe_vif_and_heteroskedasticity":
            het_sd = 0.04 + 0.45 * (max(0.0, float(pred_main) - 1.0) ** 1.65)
            out_c = 1.40 + 0.82 * latent + 0.56 * pred_main + 0.22 * pred_aux + rng.gauss(0.0, het_sd)
            outcome_val = round(max(1.0, min(12.0, out_c)), 2)
        else:
            sub_bonus = 0.38 if sub == code_b else 0.0
            out_c = 1.18 + 0.54 * latent + 0.28 * pred_main + 0.16 * pred_aux + sub_bonus + rng.gauss(0.0, 0.26)
            outcome_val = round(max(1.0, min(5.0, out_c)), 2)

        if trap == "binary_logit_separation":
            sep_score = latent + 0.28 * pred_main
            conv = "1" if sep_score >= 4.15 else "0"
        else:
            lin_eta = -2.35 + 0.58 * latent + 0.26 * pred_main + (0.35 if sub == code_b else -0.15)
            prob = 1.0 / (1.0 + math.exp(-lin_eta))
            conv = "1" if rng.random() < prob else "0"

        raw_rows.append(
            SimpleNamespace(
                id=f"row-{row_num}",
                answers={
                    "q_sub": sub,
                    "q_tier": tier,
                    "q_s1": s1,
                    "q_s2": s2,
                    "q_s3": s3,
                    "q_s4": s4,
                    "q_pred_main": pred_main,
                    "q_pred_twin": pred_twin,
                    "q_pred_aux": pred_aux,
                    "q_out_cont": outcome_val,
                    "q_out_bin": conv,
                    "q_open": f"匿名受访记录#{v_idx}",
                },
                visibility=dict(vis_all),
            )
        )

    digest = fingerprint({
        "version": 2,
        "scenario_id": scenario.scenario_id,
        "title": scenario.title,
        "classification": "simulated",
        "questions": questions,
        "rows": [[r.answers, r.visibility] for r in raw_rows],
    })
    sandbox = StatisticalSandbox(
        questions=questions,
        raw_responses=raw_rows,
        dataset_ref=f"distill-dataset:{digest[:12]}",
        dataset_sha256=digest,
        classification="simulated",
    )
    return scenario, sandbox


def _build_round1_ptc_script(scenario: DistillationScenario) -> str:
    c_lit = json.dumps(scenario.construct_name, ensure_ascii=False)
    lines = [
        "clean_res = tools.apply_cleaning_pipeline(min_valid_ratio=0.70, drop_straightliners=True, min_likert_for_straightline=4)",
        'emit("clean_snapshot", clean_res.get("snapshot_id", ""))',
        'dist_res = tools.inspect_distribution(variables=["subgroup_mode", "region_tier", "scale_1", "scale_2", "scale_3", "scale_4", "pred_primary", "pred_collinear", "pred_support", "outcome_score", "convert_tier"])',
        'emit("dist_snapshot", dist_res.get("snapshot_id", ""))',
        f'rel_init = tools.purify_scale_reliability(construct_name={c_lit}, variables=["scale_1", "scale_2", "scale_3", "scale_4"], drop_negative_or_low_citc=False)',
        'rel_diags = rel_init.get("diagnostics", [])',
        "rel_final = rel_init",
        'if any(("CITC" in str(d)) for d in rel_diags):',
        '    note("检出负向或低题总相关题项，自动纯化量表并合成潜变量得分。")',
        f'    rel_final = tools.purify_scale_reliability(construct_name={c_lit}, variables=["scale_1", "scale_2", "scale_3", "scale_4"], drop_negative_or_low_citc=True)',
        'c_var = rel_final.get("construct_variable") or "scale_1"',
        'preds = [c_var, "pred_primary", "pred_collinear", "pred_support"]',
    ]

    if scenario.requires_reviewer_rework:
        if scenario.trap == "severe_vif_and_heteroskedasticity":
            # Round 1 intentionally stops at unregularized OLS so Reviewer flags HIGH_VIF_COLLINEARITY
            lines.extend([
                'ols_res = tools.fit_linear_regression(outcome="outcome_score", predictors=preds, ridge_lambda=0.0)',
                'emit("round1_model_snapshot", ols_res.get("snapshot_id", ""))',
                'RESULT = {"construct": c_var, "mode": "round1_unregularized"}',
            ])
        else:
            # Round 1 intentionally stops at pooled regression without subgroup scan so Reviewer flags missing subgroup boundary
            lines.extend([
                'ols_res = tools.fit_linear_regression(outcome="outcome_score", predictors=preds, ridge_lambda=0.0)',
                'reg_final = ols_res',
                'if any(("HIGH_VIF_COLLINEARITY" in str(d)) for d in ols_res.get("diagnostics", [])):',
                '    reg_final = tools.fit_linear_regression(outcome="outcome_score", predictors=preds, ridge_lambda=1.0)',
                'emit("round1_model_snapshot", reg_final.get("snapshot_id", ""))',
                'RESULT = {"construct": c_var, "mode": "round1_pooled_only"}',
            ])
    else:
        lines.extend([
            'ols_res = tools.fit_linear_regression(outcome="outcome_score", predictors=preds, ridge_lambda=0.0)',
            "reg_final = ols_res",
            'if any(("HIGH_VIF_COLLINEARITY" in str(d)) for d in ols_res.get("diagnostics", [])):',
            '    note("检出高多重共线性预警，自动切换岭回归收缩估计。")',
            '    reg_final = tools.fit_linear_regression(outcome="outcome_score", predictors=preds, ridge_lambda=1.0)',
            'emit("reg_snapshot", reg_final.get("snapshot_id", ""))',
        ])
        if scenario.trap == "binary_logit_separation":
            lines.extend([
                'logit_init = tools.fit_logistic_regression(outcome="convert_tier", predictors=[c_var, "pred_primary", "pred_support"], positive_code="1", l2_penalty=0.0)',
                "logit_final = logit_init",
                'if any(("SEPARATION_DETECTED" in str(d)) for d in logit_init.get("diagnostics", [])):',
                '    note("检出二元转化准完全分离，自动启用二阶惩罚稳健估计。")',
                '    logit_final = tools.fit_logistic_regression(outcome="convert_tier", predictors=[c_var, "pred_primary", "pred_support"], positive_code="1", l2_penalty=1.0)',
                'emit("logit_snapshot", logit_final.get("snapshot_id", ""))',
            ])
        lines.extend([
            'grp_res = tools.test_group_difference(outcome="outcome_score", group_var="subgroup_mode", method="auto")',
            'sub_res = tools.scan_subgroup_heterogeneity(outcome="outcome_score", predictor=c_var, moderators=["subgroup_mode"])',
            'emit("group_snapshot", grp_res.get("snapshot_id", ""))',
            'emit("subgroup_snapshot", sub_res.get("snapshot_id", ""))',
            'RESULT = {"construct": c_var, "mode": "single_pass_complete"}',
        ])

    program = "\n".join(lines)
    validate_stat_ptc_ast(program)
    return program


def _build_round2_rework_ptc_script(scenario: DistillationScenario, construct_var: str) -> str:
    c_lit = json.dumps(construct_var, ensure_ascii=False)
    if scenario.trap == "severe_vif_and_heteroskedasticity":
        lines = [
            f"c_var = {c_lit}",
            'preds = [c_var, "pred_primary", "pred_collinear", "pred_support"]',
            'ridge_res = tools.fit_linear_regression(outcome="outcome_score", predictors=preds, ridge_lambda=1.0)',
            'grp_res = tools.test_group_difference(outcome="outcome_score", group_var="subgroup_mode", method="auto")',
            'sub_res = tools.scan_subgroup_heterogeneity(outcome="outcome_score", predictor=c_var, moderators=["subgroup_mode"])',
            'emit("ridge_rework_snapshot", ridge_res.get("snapshot_id", ""))',
            'emit("subgroup_rework_snapshot", sub_res.get("snapshot_id", ""))',
            'RESULT = {"mode": "round2_ridge_and_subgroup_verified", "snapshot": ridge_res.get("snapshot_id", "")}',
        ]
    else:
        lines = [
            f"c_var = {c_lit}",
            'grp_res = tools.test_group_difference(outcome="outcome_score", group_var="subgroup_mode", method="auto")',
            'sub_res = tools.scan_subgroup_heterogeneity(outcome="outcome_score", predictor=c_var, moderators=["subgroup_mode"])',
            'emit("group_rework_snapshot", grp_res.get("snapshot_id", ""))',
            'emit("subgroup_rework_snapshot", sub_res.get("snapshot_id", ""))',
            'RESULT = {"mode": "round2_subgroup_verified", "snapshot": sub_res.get("snapshot_id", "")}',
        ]
    program = "\n".join(lines)
    validate_stat_ptc_ast(program)
    return program


def _wrap_spilled_bindings(
    sandbox: StatisticalSandbox,
    spill_store: ContentAddressedSpillStore,
    *,
    max_inline_bytes: int = 2400,
) -> dict[str, Any]:
    raw_bindings = sandbox.tool_registry()
    wrapped: dict[str, Any] = {}
    for tool_name, fn in raw_bindings.items():
        def _make_fn(t_name: str, raw_callable: Any):
            def _call(**kwargs: Any) -> ToolResult:
                res: ToolResult = raw_callable(**kwargs)
                clipped = spill_or_clip_observation(
                    deepcopy(res.data),
                    spill_store=spill_store,
                    tool_name=t_name,
                    max_inline_bytes=max_inline_bytes,
                )
                return ToolResult(
                    data=clipped,
                    artifact_refs=list(res.artifact_refs),
                    evidence_refs=list(res.evidence_refs),
                    classification=res.classification,
                )

            return _call

        wrapped[tool_name] = _make_fn(tool_name, fn)
    return wrapped


def _compose_verified_synthesis(
    scenario: DistillationScenario,
    sandbox: StatisticalSandbox,
    claimed_snaps: Sequence[str],
) -> str:
    by_op: dict[str, dict[str, Any]] = {}
    all_diags: list[str] = []
    for rec in sandbox.receipts:
        op = str(rec.get("operator") or "")
        by_op[op] = rec
        for d in (rec.get("diagnostics") or []):
            ds = str(d)
            if ds and ds not in all_diags:
                all_diags.append(ds)

    n_clean = len(sandbox.active_rows)
    n_raw = len(sandbox.raw_responses)
    snap_str = "、".join(claimed_snaps)

    clean_rec = by_op.get("apply_cleaning_pipeline", {})
    rel_rec = by_op.get("purify_scale_reliability", {})
    reg_rec = by_op.get("fit_linear_regression", {})
    logit_rec = by_op.get("fit_logistic_regression")
    grp_rec = by_op.get("test_group_difference")
    sub_rec = by_op.get("scan_subgroup_heterogeneity")

    parts: list[str] = [
        f"围绕“{scenario.title}”（调研范围：{scenario.geography}），原始回收样本 {n_raw} 份，"
        f"经四步质量控制剔除规律直线作答后保留有效样本 n={n_clean}（快照 {clean_rec.get('snapshot_id', '')}）。",
    ]

    if rel_rec:
        dropped = rel_rec.get("dropped_items") or []
        metrics = {str(m.get("label")): m.get("value") for m in (rel_rec.get("metrics") or []) if isinstance(m, dict)}
        final_alpha = metrics.get("纯化后 Cronbach's α") or metrics.get("初始 Cronbach's α")
        if dropped:
            parts.append(
                f"核心构念“{scenario.construct_name}”初检识别出反向未重编码异常题项 {','.join(str(x) for x in dropped)}，"
                f"自主纯化剔除后信度系数提升至 α={final_alpha}（快照 {rel_rec.get('snapshot_id', '')}）。"
            )
        else:
            parts.append(
                f"核心构念“{scenario.construct_name}”内部一致性信度达 α={final_alpha}，各题项校正题总相关均达标（快照 {rel_rec.get('snapshot_id', '')}）。"
            )

    if reg_rec:
        reg_params = reg_rec.get("params") or {}
        ridge_l = float(reg_params.get("ridge_lambda") or 0.0)
        reg_metrics = {str(m.get("label")): m.get("value") for m in (reg_rec.get("metrics") or []) if isinstance(m, dict)}
        r2_val = reg_metrics.get("R²")
        vif_val = reg_metrics.get("最大 VIF")
        if ridge_l > 0:
            parts.append(
                f"针对共线预测变量方差膨胀因子超标（基准最大 VIF={vif_val}），已切换岭回归收缩估计（λ={ridge_l}，R²={r2_val}，快照 {reg_rec.get('snapshot_id', '')}），"
                f"避免共线参数符号漂移。"
            )
        else:
            parts.append(
                f"异方差稳健线性回归显示模型解释度 R²={r2_val}（最大 VIF={vif_val}，快照 {reg_rec.get('snapshot_id', '')}）。"
            )

    if logit_rec:
        l_params = logit_rec.get("params") or {}
        l2_p = float(l_params.get("l2_penalty") or 0.0)
        l_metrics = {str(m.get("label")): m.get("value") for m in (logit_rec.get("metrics") or []) if isinstance(m, dict)}
        pr2 = l_metrics.get("McFadden 伪 R²")
        parts.append(
            f"二元转化模型检出准完全分离风险后已启用二阶惩罚 Logistic 稳健估计（惩罚系数={l2_p}，McFadden 伪 R²={pr2}，快照 {logit_rec.get('snapshot_id', '')}）。"
        )

    if grp_rec:
        g_method = str(grp_rec.get("method") or (grp_rec.get("params") or {}).get("method") or "welch_t")
        if g_method in ("mann_whitney", "kruskal_wallis"):
            parts.append(
                f"鉴于“{scenario.continuous_outcome_label}”呈现显著右偏分布（偏度={grp_rec.get('skewness')}），"
                f"组间比较自动降级为非参数秩检验（快照 {grp_rec.get('snapshot_id', '')}），以中位数与四分位距刻画稳健差异。"
            )
        else:
            parts.append(
                f"按“{scenario.subgroup_label}”开展组间差异检验获得稳健分层对照证据（快照 {grp_rec.get('snapshot_id', '')}）。"
            )

    if sub_rec:
        revs = sub_rec.get("reversals") or []
        if revs:
            rev = revs[0]
            pos = rev["positive_stratum"]
            neg = rev["negative_stratum"]
            parts.append(
                f"子群异质性扫描揭示显著辛普森方向反转（快照 {sub_rec.get('snapshot_id', '')}）："
                f"“{pos['group']}”子群呈显著正向条件关联（n={pos['n']}，斜率 B={pos['slope']}，{_fmt_p(pos['p'])}），"
                f"而“{neg['group']}”子群呈显著负向条件关联（n={neg['n']}，斜率 B={neg['slope']}，{_fmt_p(neg['p'])}），"
                "提示政策资源切忌一刀切平均投放。"
            )
        else:
            parts.append(
                f"子群斜率稳健性核查确认各细分群体关联方向一致（快照 {sub_rec.get('snapshot_id', '')}）。"
            )

    parts.append(
        f"落地建议聚焦“{scenario.subgroup_b[1]}”与“{scenario.subgroup_a[1]}”分类施策，在“{scenario.geography}”先行开展小样本对照试点，"
        f"跟踪“{scenario.continuous_outcome_label}”季度基线变化并设定止损复盘阈值。"
        f"上述结论严格限定于当前横截面观测样本条件关联口径（核验快照全集：{snap_str}），不作无条件外推或强因果断言。"
    )
    return sanitize_harness_prose("".join(parts), 1800)


def _assert_hygiene_recursive(payload: Any, *, context_label: str) -> None:
    if isinstance(payload, str):
        issues = find_prose_hygiene_issues(payload, check_zero_p=True)
        if issues:
            raise ValueError(f"distillation_hygiene_violation:{context_label}:{','.join(issues)}")
    elif isinstance(payload, Mapping):
        for k, v in payload.items():
            if str(k) in ("spill_uri", "spillUri", "uri"):
                continue
            _assert_hygiene_recursive(v, context_label=f"{context_label}.{k}")
    elif isinstance(payload, (list, tuple)):
        for idx, item in enumerate(payload):
            _assert_hygiene_recursive(item, context_label=f"{context_label}[{idx}]")


def _sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _write_lf_json(path: Path, data: Mapping[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    path.write_bytes(text.replace("\r\n", "\n").encode("utf-8"))


def distill_batch_trajectories(
    output_dir: Path | str,
    *,
    count: int = 24,
    base_model: str = "Qwen2.5-14B-Instruct",
) -> dict[str, Any]:
    """Run multi-industry competition batch PTC trajectories and export SFT, DPO, and 5 Multi-LoRA shards."""
    if count < 1 or count > 96:
        raise ValueError("invalid_distillation_count")

    out_root = Path(output_dir)
    by_lora_dir = out_root / "by_lora"
    out_root.mkdir(parents=True, exist_ok=True)
    by_lora_dir.mkdir(parents=True, exist_ok=True)

    # Reset target JSONL shards for deterministic, idempotent batch runs
    for stale_file in (
        out_root / "golden_sft_trajectories.jsonl",
        out_root / "failed_trajectories.jsonl",
        out_root / "dpo_preference_pairs.jsonl",
        out_root / "writing_style_dpo_pairs.jsonl",
        out_root / "redteam_needle_dpo_pairs.jsonl",
        out_root / "evix_core_unified_sft.jsonl",
        out_root / "evix_stat_ptc_combined_sft.jsonl",
        out_root / "evix_silicon_and_framing_sft.jsonl",
        *(by_lora_dir / f"{role}.jsonl" for role in LORA_ADAPTER_ROLES),
    ):
        if stale_file.is_file():
            stale_file.unlink()

    ptc_runtime = StatisticalPtcRuntime()
    total_snapshots_verified = 0
    sft_count = 0
    dpo_pair_count = 0
    per_lora_counts: dict[str, int] = {role: 0 for role in LORA_ADAPTER_ROLES}
    trap_coverage: dict[str, int] = {}
    domain_coverage: dict[str, int] = {}
    archetype_coverage: dict[str, int] = {}
    scenario_summaries: list[dict[str, Any]] = []
    executed_pairs: list[tuple[DistillationScenario, StatisticalSandbox]] = []

    system_prompt = (
        "你是国家级市场调查与统计建模实证研究助手。所有统计推断须通过程序化多步统计工具获取带指纹快照，"
        "严禁编造样本量、检验统计量或显著性水平；横截面观测数据一律采用条件关联与稳健边界表述。"
    )

    for idx in range(count):
        scenario, sandbox = build_distillation_scenario_sandbox(idx)
        trap_coverage[scenario.trap] = trap_coverage.get(scenario.trap, 0) + 1
        domain_coverage[scenario.domain] = domain_coverage.get(scenario.domain, 0) + 1

        spill_store = ContentAddressedSpillStore(
            session_id=scenario.scenario_id,
            max_spilled_bytes=2_000_000,
            max_entries=64,
        )
        spilled_bindings = _wrap_spilled_bindings(sandbox, spill_store, max_inline_bytes=2400)
        session_log = HarnessSessionLog(
            session_id=scenario.scenario_id,
            clock=lambda i=idx: f"2026-12-10T08:{i % 60:02d}:00Z",
        )

        user_goal = (
            f"课题：{scenario.title}（行业领域：{scenario.domain}；调研区域：{scenario.geography}）。"
            f"请完成样本质量清洗、核心构念“{scenario.construct_name}”信度核验与纯化、"
            f"围绕结果指标“{scenario.continuous_outcome_label}”与“{scenario.binary_outcome_label}”执行稳健回归及“{scenario.subgroup_label}”异质性检验，"
            "并撰写符合横截面因果克制规范的实证结论与分层行动建议。"
        )

        session_log.start_turn({"scenario_id": scenario.scenario_id, "trap": scenario.trap})
        session_log.record_message("system", system_prompt)
        session_log.record_message("user", user_goal)

        # Round 1 PTC execution
        r1_script = _build_round1_ptc_script(scenario)
        tc1_id = f"tc_{scenario.scenario_id}_r1"
        session_log.start_step({"round": 1, "tool": "run_stat_program"})
        session_log.record_message(
            "assistant",
            "先执行样本清洗、分布偏态扫描、量表信度纯化与主效应回归编排检验。",
            tool_calls=[
                {
                    "id": tc1_id,
                    "type": "function",
                    "function": {
                        "name": "run_stat_program",
                        "arguments": json.dumps({"program": r1_script}, ensure_ascii=False),
                    },
                }
            ],
        )
        session_log.record_tool_call(tool_name="run_stat_program", arguments={"program": r1_script}, tool_call_id=tc1_id)
        r1_res = ptc_runtime.execute(r1_script, bindings=spilled_bindings, max_calls=12, max_loop_steps=128)
        if r1_res.data.get("status") != "ok":
            raise RuntimeError(f"distillation_r1_ptc_failed:{scenario.scenario_id}:{r1_res.data.get('error')}")
        r1_snaps = [str(s) for s in (r1_res.data.get("snapshot_ids") or []) if str(s).strip()]
        session_log.record_tool_result(
            tool_name="run_stat_program",
            content={
                k: v
                for k, v in r1_res.data.items()
                if k not in ("spill_uri",)
            },
            tool_call_id=tc1_id,
            ok=True,
            snapshot_id=r1_snaps[-1] if r1_snaps else None,
        )
        session_log.end_step({"round": 1, "snapshots": r1_snaps})

        rework_history: list[dict[str, Any]] = []
        all_snaps: list[str] = list(r1_snaps)

        if scenario.requires_reviewer_rework:
            r1_result_obj = r1_res.data.get("result") if isinstance(r1_res.data.get("result"), Mapping) else {}
            c_var = str(r1_result_obj.get("construct") or f"construct:{scenario.construct_name}")
            if scenario.trap == "severe_vif_and_heteroskedasticity":
                rejected_draft = sanitize_harness_prose(
                    f"初稿结论：基于全样本普通最小二乘回归（快照 {r1_snaps[-1]}），“{scenario.primary_predictor_label}”与"
                    f"“{scenario.collinear_predictor_label}”对“{scenario.continuous_outcome_label}”具有线性关联，"
                    "建议在全域同步加大补贴与宣传投入。",
                    900,
                )
                reviewer_critique = sanitize_harness_prose(
                    f"红队审稿退修意见（判定：退修补充稳健性检验）：当前回归回执 {r1_snaps[-1]} 已触发严重多重共线性与异方差诊断预警，"
                    "未启用岭回归收缩稳定参数，且缺失“"
                    f"{scenario.subgroup_label}”子群斜率异质性扫描，禁止直接给出全域同质推广建议。请补充岭回归与子群异质性检验后重写。",
                    900,
                )
            else:
                rejected_draft = sanitize_harness_prose(
                    f"初稿结论：依据全样本合并回归结果（快照 {r1_snaps[-1]}），核心构念“{scenario.construct_name}”在总体样本中斜率平缓，"
                    "据此推断不同受访群体需求响应无明显分化，可采用统一标准投放资源。",
                    900,
                )
                reviewer_critique = sanitize_harness_prose(
                    f"红队审稿退修意见（判定：退修补充子群证伪）：全样本合并斜率可能掩盖“{scenario.subgroup_label}”不同分层间的辛普森方向反转！"
                    f"当前证据链仅包含合并回归快照（{', '.join(r1_snaps)}），缺失组间差异检验与子群斜率异质性扫描回执，请立即补做分层检验并修正对策边界。",
                    900,
                )

            session_log.record_message("assistant", rejected_draft)
            session_log.record_message("user", f"审稿复核反馈：{reviewer_critique}")

            # Round 2 supplemental PTC execution
            r2_script = _build_round2_rework_ptc_script(scenario, c_var)
            tc2_id = f"tc_{scenario.scenario_id}_r2"
            session_log.start_step({"round": 2, "tool": "run_stat_program"})
            session_log.record_message(
                "assistant",
                "收到退修意见，立即补充稳健估计与子群斜率异质性核验。",
                tool_calls=[
                    {
                        "id": tc2_id,
                        "type": "function",
                        "function": {
                            "name": "run_stat_program",
                            "arguments": json.dumps({"program": r2_script}, ensure_ascii=False),
                        },
                    }
                ],
            )
            session_log.record_tool_call(tool_name="run_stat_program", arguments={"program": r2_script}, tool_call_id=tc2_id)
            r2_res = ptc_runtime.execute(r2_script, bindings=spilled_bindings, max_calls=8, max_loop_steps=64)
            if r2_res.data.get("status") != "ok":
                raise RuntimeError(f"distillation_r2_ptc_failed:{scenario.scenario_id}:{r2_res.data.get('error')}")
            r2_snaps = [str(s) for s in (r2_res.data.get("snapshot_ids") or []) if str(s).strip()]
            for sid in r2_snaps:
                if sid not in all_snaps:
                    all_snaps.append(sid)
            session_log.record_tool_result(
                tool_name="run_stat_program",
                content={
                    k: v
                    for k, v in r2_res.data.items()
                    if k not in ("spill_uri",)
                },
                tool_call_id=tc2_id,
                ok=True,
                snapshot_id=r2_snaps[-1] if r2_snaps else None,
            )
            session_log.end_step({"round": 2, "snapshots": r2_snaps})

            final_synthesis = _compose_verified_synthesis(scenario, sandbox, all_snaps)
            session_log.record_message("assistant", final_synthesis)

            rework_history.append({
                "round": 1,
                "prompt": f"{system_prompt}\n\n{user_goal}",
                "rejected": rejected_draft,
                "critique": reviewer_critique,
                "chosen": final_synthesis,
            })
        else:
            final_synthesis = _compose_verified_synthesis(scenario, sandbox, all_snaps)
            session_log.record_message("assistant", final_synthesis)

        session_log.end_turn({"approved": True, "verified_snapshots": all_snaps})

        audit = verify_turn_claim_receipts(
            claimed_snapshot_ids=all_snaps,
            active_receipts=sandbox.receipts,
            summary_text=final_synthesis,
        )
        if not audit["passed"]:
            raise AssertionError(
                f"receipt_verification_failed:{scenario.scenario_id}:{audit['missing_snapshots']}:{audit['issues']}"
            )

        derived_messages = session_log.derive_model_messages()
        _assert_hygiene_recursive(derived_messages, context_label=f"{scenario.scenario_id}.messages")
        if rework_history:
            _assert_hygiene_recursive(rework_history, context_label=f"{scenario.scenario_id}.rework")

        export_info = export_run_trajectories(
            out_root,
            run_id=scenario.scenario_id,
            model=base_model,
            messages=derived_messages,
            rework_history=rework_history,
            approved=True,
        )
        sft_count += 1
        if export_info.get("dpo_file"):
            dpo_pair_count += 1
        total_snapshots_verified += len(audit["verified_snapshots"])

        # Collect triggered diagnostics across sandbox receipts
        triggered_diags: list[str] = []
        for rec in sandbox.receipts:
            for d in (rec.get("diagnostics") or []):
                ds = str(d)
                if ds and ds not in triggered_diags:
                    triggered_diags.append(ds)

        # Route specialized trajectories into all 5 Multi-LoRA JSONL shards
        lora_payloads = _build_per_lora_records(
            scenario=scenario,
            sandbox=sandbox,
            base_model=base_model,
            derived_messages=derived_messages,
            final_synthesis=final_synthesis,
            all_snaps=all_snaps,
            triggered_diags=triggered_diags,
            rework_history=rework_history,
        )
        for role in LORA_ADAPTER_ROLES:
            role_entry = lora_payloads[role]
            _assert_hygiene_recursive(role_entry, context_label=f"{scenario.scenario_id}.{role}")
            append_locked_trajectory(by_lora_dir / f"{role}.jsonl", role_entry)
            per_lora_counts[role] += 1

        archetype_info = resolve_topic_structural_archetype(
            scenario.domain,
            scenario_index=scenario.scenario_index,
        )
        arch_id = str(archetype_info["archetypeId"])
        archetype_coverage[arch_id] = archetype_coverage.get(arch_id, 0) + 1
        executed_pairs.append((scenario, sandbox))

        scenario_summaries.append({
            "scenarioId": scenario.scenario_id,
            "scenarioIndex": scenario.scenario_index,
            "topic": scenario.title,
            "domain": scenario.domain,
            "archetype": arch_id,
            "geography": scenario.geography,
            "trap": scenario.trap,
            "respondentCount": scenario.respondent_count,
            "cleanedCount": len(sandbox.active_rows),
            "snapshotIds": list(all_snaps),
            "diagnosticsTriggered": triggered_diags,
            "reworked": bool(rework_history),
            "receiptAuditPassed": True,
        })

    # Stage 3B: Merge 205-Report National-Award Corpus Skeletons & 11-Pitfall Red-Team Needles
    corpus_digest = load_corpus_skill_digest()
    writing_sft_rows, writing_dpo_rows, writing_stats = build_corpus_writing_sft_and_dpo(
        executed_pairs,
        base_model=base_model,
    )
    writing_lora_target = by_lora_dir / "lora_academic_writing.jsonl"
    writing_dpo_target = out_root / "writing_style_dpo_pairs.jsonl"
    for w_sft in writing_sft_rows:
        _assert_hygiene_recursive(w_sft, context_label=f"corpus_writing_sft.{w_sft['run_id']}")
        append_locked_trajectory(writing_lora_target, w_sft)
        per_lora_counts["lora_academic_writing"] += 1
    for w_dpo in writing_dpo_rows:
        _assert_hygiene_recursive(w_dpo, context_label=f"corpus_writing_dpo.{w_dpo['run_id']}")
        append_locked_trajectory(writing_dpo_target, w_dpo)

    redteam_sft_rows, redteam_dpo_rows, redteam_stats = build_corpus_redteam_sft_and_dpo(
        executed_pairs,
        base_model=base_model,
    )
    redteam_lora_target = by_lora_dir / "lora_redteam_reviewer.jsonl"
    redteam_dpo_target = out_root / "redteam_needle_dpo_pairs.jsonl"
    for r_sft in redteam_sft_rows:
        _assert_hygiene_recursive(r_sft, context_label=f"corpus_redteam_sft.{r_sft['run_id']}")
        append_locked_trajectory(redteam_lora_target, r_sft)
        per_lora_counts["lora_redteam_reviewer"] += 1
    for r_dpo in redteam_dpo_rows:
        _assert_hygiene_recursive(r_dpo, context_label=f"corpus_redteam_dpo.{r_dpo['run_id']}")
        append_locked_trajectory(redteam_dpo_target, r_dpo)

    silicon_extra_rows = build_silicon_anticollapse_sft(executed_pairs, base_model=base_model)
    for s_rec in silicon_extra_rows:
        _assert_hygiene_recursive(s_rec, context_label=f"silicon_sft.{s_rec['run_id']}")

    pack_summary = export_training_and_vllm_pack(
        out_root,
        silicon_extra_records=silicon_extra_rows,
    )

    shard_digests: dict[str, str] = {}
    for root_jsonl in (
        "golden_sft_trajectories.jsonl",
        "dpo_preference_pairs.jsonl",
        "writing_style_dpo_pairs.jsonl",
        "redteam_needle_dpo_pairs.jsonl",
        "evix_core_unified_sft.jsonl",
        "evix_stat_ptc_combined_sft.jsonl",
        "evix_silicon_and_framing_sft.jsonl",
    ):
        f_path = out_root / root_jsonl
        if f_path.is_file():
            shard_digests[root_jsonl] = _sha256_file(f_path)
    for role in LORA_ADAPTER_ROLES:
        r_path = by_lora_dir / f"{role}.jsonl"
        if r_path.is_file():
            shard_digests[f"by_lora/{role}.jsonl"] = _sha256_file(r_path)

    corpus_grounded_stats = {
        "corpusSchema": corpus_digest["schema"],
        "corpusAssetVersion": corpus_digest["assetVersion"],
        "corpusReportCount": corpus_digest["corpusReportCount"],
        "corpusTotalPages": corpus_digest["corpusTotalPages"],
        "verbatimCopyForbidden": corpus_digest["verbatimCopyForbidden"],
        "archetypeCoverage": archetype_coverage,
        **writing_stats,
        **redteam_stats,
        "siliconAntiCollapseSftCount": len(silicon_extra_rows),
    }

    manifest: dict[str, Any] = {
        "schemaVersion": "HarnessMultiLoraDistillationManifest/v1",
        "baseModel": base_model,
        "loraAdapterRoles": list(LORA_ADAPTER_ROLES),
        "servedVllmLoraModules": pack_summary["servedVllmLoraModules"],
        "scenarioCount": count,
        "totalSnapshotsVerified": total_snapshots_verified,
        "allReceiptsVerified": True,
        "sftCount": sft_count,
        "dpoPairCount": dpo_pair_count,
        "writingStyleDpoPairCount": len(writing_dpo_rows),
        "redteamNeedleDpoPairCount": len(redteam_dpo_rows),
        "perLoraCounts": per_lora_counts,
        "trapCoverage": trap_coverage,
        "domainCoverage": domain_coverage,
        "corpusGroundedStats": corpus_grounded_stats,
        "shardDigests": shard_digests,
        "trainingPackFiles": pack_summary["trainingPackFiles"],
        "scenarios": scenario_summaries,
    }
    _write_lf_json(out_root / "distillation_manifest.json", manifest)
    return manifest


def _build_per_lora_records(
    *,
    scenario: DistillationScenario,
    sandbox: StatisticalSandbox,
    base_model: str,
    derived_messages: Sequence[dict[str, Any]],
    final_synthesis: str,
    all_snaps: Sequence[str],
    triggered_diags: Sequence[str],
    rework_history: Sequence[Mapping[str, Any]],
) -> dict[str, dict[str, Any]]:
    by_op: dict[str, dict[str, Any]] = {}
    for rec in sandbox.receipts:
        by_op[str(rec.get("operator") or "")] = rec

    clean_rec = by_op.get("apply_cleaning_pipeline", {})
    dist_rec = by_op.get("inspect_distribution", {})
    rel_rec = by_op.get("purify_scale_reliability", {})

    # 1. lora_topic_framing
    framing_msgs = [
        {
            "role": "system",
            "content": "你是市场调查选题架构与抽样设计专家，负责将行业痛点转化为可证伪研究假设、潜变量量表结构与分层抽样边界。",
        },
        {
            "role": "user",
            "content": f"请为“{scenario.title}”（{scenario.domain}，调研区域：{scenario.geography}）设计核心构念、可证伪假设与子群分层检验框架。",
        },
        {
            "role": "assistant",
            "content": sanitize_harness_prose(
                f"一、研究问题界定：聚焦“{scenario.geography}”场景下“{scenario.title}”的现实决策张力，"
                f"区分连续主结果“{scenario.continuous_outcome_label}”与二元转化指标“{scenario.binary_outcome_label}”。"
                f"二、潜变量操作化：构建核心构念“{scenario.construct_name}”（涵盖“{scenario.scale_item_stems[0]}”"
                f"“{scenario.scale_item_stems[1]}”“{scenario.scale_item_stems[2]}”“{scenario.scale_item_stems[3]}”四道五级李克特观测题项），"
                "预设校正题总相关与内部一致性纯化门槛。"
                f"三、待证伪假设与异质性边界：设定主效应假设检验“{scenario.primary_predictor_label}”及“{scenario.aux_predictor_label}”的条件关联，"
                f"并强制纳入“{scenario.subgroup_label}”（{scenario.subgroup_a[1]}对比{scenario.subgroup_b[1]}）开展子群斜率方向核验，"
                "防范共线性膨胀、偏态分布及合并样本掩盖子群分化。",
                1400,
            ),
        },
    ]

    # 2. lora_data_cleaning_qc
    qc_msgs = [
        {
            "role": "system",
            "content": "你是调查数据四阶质量控制与心理测量信度纯化专家，严格依据统计回执执行无效样本剔除、偏态审计与异常题项纯化。",
        },
        {
            "role": "user",
            "content": (
                f"课题“{scenario.title}”回收原始答卷 {scenario.respondent_count} 份，"
                f"请核查规律作答剔除、全变量偏度缺失特征以及构念“{scenario.construct_name}”题项纯化结果。"
            ),
        },
        {
            "role": "assistant",
            "content": sanitize_harness_prose(
                f"已完成四步样本质控与量表信度核验：1. 清洗台账（快照 {clean_rec.get('snapshot_id', '')}）："
                f"{clean_rec.get('summary', '')}；2. 分布与偏态审计（快照 {dist_rec.get('snapshot_id', '')}）："
                f"{dist_rec.get('summary', '')}；3. 量表纯化（快照 {rel_rec.get('snapshot_id', '')}）："
                f"{rel_rec.get('summary', '')}。所有下游回归分析均锁定清洗后有效样本 n={len(sandbox.active_rows)}。",
                1400,
            ),
        },
    ]

    # 3. lora_stat_ptc_modeling (full end-to-end tool-calling trajectory from HarnessSessionLog)
    stat_ptc_conversations = _to_sharegpt_conversations(derived_messages)

    # 4. lora_academic_writing
    evidence_digest_lines = [
        f"- {rec.get('operator')}（快照 {rec.get('snapshot_id')}）：{sanitize_harness_prose(rec.get('summary', ''), 260)}"
        for rec in sandbox.receipts
        if rec.get("snapshot_id")
    ]
    writing_msgs = [
        {
            "role": "system",
            "content": "你是国赛标准实证报告学术写作专家，严格基于已核验统计快照撰写因果克制分析段落与四要素可执行行动建议。",
        },
        {
            "role": "user",
            "content": (
                f"请依据以下“{scenario.title}”已签发统计快照回执撰写核心发现与分层对策：\n"
                + "\n".join(evidence_digest_lines)
            ),
        },
        {
            "role": "assistant",
            "content": final_synthesis,
        },
    ]

    # 5. lora_redteam_reviewer
    if rework_history:
        rw = rework_history[0]
        reviewer_user = (
            f"请对“{scenario.title}”实证初稿执行红队对抗审稿核验。\n"
            f"初稿文本：{rw.get('rejected', '')}\n"
            f"已触发统计诊断信号：{', '.join(triggered_diags)}"
        )
        reviewer_reply = sanitize_harness_prose(
            f"审稿结论：退修重做。问题定位：{rw.get('critique', '')} "
            f"复核通过标准：作者补充稳健检验快照（最终核验集：{', '.join(all_snaps)}）并以横截面条件关联口径重写后予以通过。",
            1200,
        )
    else:
        reviewer_user = (
            f"请对“{scenario.title}”实证定稿执行红队对抗审稿核验。\n"
            f"定稿文本：{final_synthesis}\n"
            f"声明引用快照：{', '.join(all_snaps)}\n"
            f"已触发统计诊断信号：{', '.join(triggered_diags)}"
        )
        reviewer_reply = sanitize_harness_prose(
            f"审稿结论：核验通过。1. 回执溯源核查：全部 {len(all_snaps)} 项声明快照均与当前清洗后有效样本（n={len(sandbox.active_rows)}）指纹一致；"
            "2. 统计稳健性核查：诊断预警均已完成对应纯化、惩罚收缩或非参数降级处理；"
            "3. 因果克制与双盲规范核查：全文采用横截面条件关联表述，无强因果越界与身份信息泄露。",
            1200,
        )
    reviewer_msgs = [
        {
            "role": "system",
            "content": "你是市场调查报告红队审稿人，专门审查统计回执真伪、共线性与分离偏误、子群异质性遗漏及横截面因果越界。",
        },
        {"role": "user", "content": reviewer_user},
        {"role": "assistant", "content": reviewer_reply},
    ]

    return {
        "lora_topic_framing": {
            "run_id": scenario.scenario_id,
            "lora_role": "lora_topic_framing",
            "model": base_model,
            "domain": scenario.domain,
            "trap": scenario.trap,
            "conversations": _to_sharegpt_conversations(framing_msgs),
        },
        "lora_data_cleaning_qc": {
            "run_id": scenario.scenario_id,
            "lora_role": "lora_data_cleaning_qc",
            "model": base_model,
            "domain": scenario.domain,
            "trap": scenario.trap,
            "verified_snapshots": [
                s for s in (clean_rec.get("snapshot_id"), dist_rec.get("snapshot_id"), rel_rec.get("snapshot_id")) if s
            ],
            "conversations": _to_sharegpt_conversations(qc_msgs),
        },
        "lora_stat_ptc_modeling": {
            "run_id": scenario.scenario_id,
            "lora_role": "lora_stat_ptc_modeling",
            "model": base_model,
            "domain": scenario.domain,
            "trap": scenario.trap,
            "verified_snapshots": list(all_snaps),
            "conversations": stat_ptc_conversations,
        },
        "lora_academic_writing": {
            "run_id": scenario.scenario_id,
            "lora_role": "lora_academic_writing",
            "model": base_model,
            "domain": scenario.domain,
            "trap": scenario.trap,
            "verified_snapshots": list(all_snaps),
            "conversations": _to_sharegpt_conversations(writing_msgs),
        },
        "lora_redteam_reviewer": {
            "run_id": scenario.scenario_id,
            "lora_role": "lora_redteam_reviewer",
            "model": base_model,
            "domain": scenario.domain,
            "trap": scenario.trap,
            "reworked": bool(rework_history),
            "verified_snapshots": list(all_snaps),
            "conversations": _to_sharegpt_conversations(reviewer_msgs),
        },
    }
