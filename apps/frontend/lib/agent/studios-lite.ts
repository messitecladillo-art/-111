/**
 * Lightweight, zero-runtime-dependency studio blueprint & silicon-theater helpers.
 * Extracted so `AgentShell.tsx` and callers that only need topic decomposition, template inference,
 * or silicon theater card metadata never pull in heavy chart/code/writing studio builders.
 */

import type { Questionnaire } from '../questionnaire.ts';
import type { DemoBlueprint, DemoDimension } from './demo-study.ts';
import type { RouterContext } from './router.ts';

const DEMO_QUESTION_COUNT = 20;

type StudioTopicTemplate = Omit<DemoBlueprint, 'id' | 'slug' | 'title' | 'subtitle' | 'region'> & {
  match: RegExp;
  defaultTitle: string;
};

const STUDIO_TOPIC_TEMPLATES: readonly StudioTopicTemplate[] = [
  {
    match: /银发|养老|助餐|适老|老年|长者|社区食堂/u,
    defaultTitle: '城市社区助餐服务的使用体验、满意度与持续使用意愿调查',
    domainLabel: '社区养老与助餐服务',
    shortTitle: '社区助餐服务',
    groupConstruct: '年龄分组',
    groupA: '60–70 岁老年人',
    groupB: '71 岁及以上老年人',
    statusConstruct: '助餐服务使用方式',
    statusCategories: ['堂食和送餐都用过', '只在助餐点堂食', '只用过送餐上门', '知道但还没用过'],
    scaleConstruct: '助餐服务体验量表',
    dimensions: [
      { code: 'Q3', short: '菜品口味与营养搭配', question: '您对助餐点菜品的口味和营养搭配满意吗？' },
      { code: 'Q4', short: '步行可达与就餐环境', question: '您对从家走到助餐点的方便程度和就餐环境满意吗？' },
      { code: 'Q5', short: '点餐与支付的便利', question: '您觉得助餐点点餐、刷卡或扫码付款方便吗？' },
      { code: 'Q6', short: '送餐准时与补贴结算', question: '您对送餐是否准时、补贴是否算得清楚满意吗？' },
      { code: 'Q7', short: '邻里交流与健康服务', question: '您对在助餐点和邻居交流、参加健康服务活动满意吗？' },
    ],
    mechanismConstruct: '助餐与健康服务联动的支持度',
    mechanismQuestion: '如果助餐点和社区卫生服务、文体活动联动起来，您支持吗？',
    overallSatConstruct: '助餐服务整体满意度',
    overallSatQuestion: '总的来说，您对社区助餐服务满意吗？',
    conversionConstruct: '继续使用并推荐的意愿',
    conversionQuestion: '今后您愿意继续使用社区助餐服务，并推荐给身边的老人吗？',
    tierConstruct: '可接受的每餐自付金额',
    tierQuestion: '一顿饭您自己最多愿意付多少钱？',
    tierChoices: ['8 元及以下', '9–12 元', '13–18 元', '18 元以上'],
    keywords: ['社区助餐', '老年人', '服务体验', '满意度', '持续使用意愿'],
    context: '社区助餐是居家养老服务的一部分，服务能否让老人愿意长期使用，取决于饭菜、距离、价格和服务细节。',
  },
  {
    match: /aigc|生成式|\u5927\u6a21\u578b|人工智能|ai\s*工具|chatgpt|deepseek|智能助手/iu,
    defaultTitle: '大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查',
    domainLabel: '高校学习与数字工具',
    shortTitle: '大学生 AI 学习工具',
    groupConstruct: '学科门类',
    groupA: '理工医农类学生',
    groupB: '人文社科类学生',
    statusConstruct: 'AI 工具使用场景',
    statusCategories: ['课程学习和科研都用', '只在课程作业中用', '只用来查资料或润色', '了解但还没用过'],
    scaleConstruct: 'AI 学习工具体验量表',
    dimensions: [
      { code: 'Q3', short: '查找资料与启发思路', question: '您对 AI 工具帮助查找资料、启发思路的效果满意吗？' },
      { code: 'Q4', short: '解题与写作辅助', question: '您对 AI 工具在解题、编程或写作中的辅助效果满意吗？' },
      { code: 'Q5', short: '回答的可靠程度', question: '您觉得 AI 工具给出的内容和引用可靠吗？' },
      { code: 'Q6', short: '使用规范的清晰程度', question: '您所在学校或课程关于使用 AI 的规定清楚吗？' },
      { code: 'Q7', short: '对独立思考的帮助', question: '您觉得使用 AI 工具对自己的独立思考有帮助吗？' },
    ],
    mechanismConstruct: '透明使用声明制度的支持度',
    mechanismQuestion: '如果课程要求在作业中说明 AI 的使用方式，您支持吗？',
    overallSatConstruct: 'AI 学习工具整体满意度',
    overallSatQuestion: '总的来说，您对用 AI 工具辅助学习满意吗？',
    conversionConstruct: '继续规范使用的意愿',
    conversionQuestion: '今后您愿意在遵守规定的前提下继续使用 AI 工具学习吗？',
    tierConstruct: '每月在 AI 工具上的花费',
    tierQuestion: '您每月在 AI 工具上大约花多少钱？',
    tierChoices: ['不花钱', '1–30 元', '31–100 元', '100 元以上'],
    keywords: ['生成式人工智能', '大学生', '学习体验', '使用规范', '持续使用意愿'],
    context: 'AI 工具已进入许多大学生的日常学习，高校需要弄清学生怎样使用、遇到哪些问题，才能把规范定得既清楚又可行。',
  },
  {
    match: /赛事|球赛|足球|篮球|演出|音乐节|演唱会|文旅|景区|旅游|观赛|展会|博物馆/u,
    defaultTitle: '城市文体活动的现场体验、满意度与重游意愿调查',
    domainLabel: '城市文体活动与文旅消费',
    shortTitle: '城市文体活动',
    groupConstruct: '受访者身份',
    groupA: '本地常住居民',
    groupB: '外地来访者',
    statusConstruct: '参与方式',
    statusCategories: ['现场和线上都参与过', '只到过现场', '只在线上关注', '了解但没参与过'],
    scaleConstruct: '活动体验量表',
    dimensions: [
      { code: 'Q3', short: '现场氛围与内容质量', question: '您对活动现场氛围和内容质量满意吗？' },
      { code: 'Q4', short: '场馆设施与秩序', question: '您对场馆设施和现场秩序满意吗？' },
      { code: 'Q5', short: '购票与信息获取', question: '您觉得购票、查询活动信息方便吗？' },
      { code: 'Q6', short: '交通往返与散场疏导', question: '您对往返交通和散场疏导满意吗？' },
      { code: 'Q7', short: '周边餐饮与文创消费', question: '您对活动周边的餐饮和文创消费体验满意吗？' },
    ],
    mechanismConstruct: '凭票享受周边优惠的支持度',
    mechanismQuestion: '如果凭活动票可以在周边商家享受优惠，您支持吗？',
    overallSatConstruct: '活动整体满意度',
    overallSatQuestion: '总的来说，您对这项活动满意吗？',
    conversionConstruct: '再次参与并推荐的意愿',
    conversionQuestion: '今后您愿意再次参加，并推荐给亲友吗？',
    tierConstruct: '单次活动的周边花费',
    tierQuestion: '参加一次活动，您在周边大约会花多少钱？',
    tierChoices: ['50 元及以下', '51–100 元', '101–200 元', '200 元以上'],
    keywords: ['文体活动', '现场体验', '满意度', '重游意愿', '文旅消费'],
    context: '文体活动能把人带到城市里来，但人们愿不愿意再来，取决于现场体验和交通、购票、周边消费这些配套。',
  },
  {
    match: /正大|水饺|好咖|鸡肉|无抗/u,
    defaultTitle: '食品饮料新品口味感知、场景渠道触达与复购意愿调查',
    domainLabel: '快消食饮与正大企业命题',
    shortTitle: '正大食品与新消费',
    groupConstruct: '日常食饮消费层级',
    groupA: 'Z世代高频尝鲜群体',
    groupB: '家庭日常刚需采购者',
    statusConstruct: '当前购买渠道',
    statusCategories: ['线下商超/自动售货机常买', '即时零售/外卖平台下单', '偶尔线上拼团购入', '关注但暂未购买'],
    scaleConstruct: '食饮产品感知与复购量表',
    dimensions: [
      { code: 'Q3', short: '口味研发与减糖/低脂配方', question: '您对产品风味口感及配料健康透明度满意吗？' },
      { code: 'Q4', short: '烹饪还原度与便携封装', question: '您对食用制备便利性及包装锁鲜体验满意吗？' },
      { code: 'Q5', short: '质价感知与单份性价比', question: '您觉得当前定价与日常份量配置合理吗？' },
      { code: 'Q6', short: '品牌信任与食品溯源背书', question: '您对企业品控溯源与冷链配送卫生放心吗？' },
      { code: 'Q7', short: '创意跨界联名与话题吸引', question: '产品的创新风味或联名场景对您的尝鲜驱动大吗？' },
    ],
    mechanismConstruct: '定制小份多拼与企业命题优化支持度',
    mechanismQuestion: '如果推出可自选组合的小份尝鲜装与营养标签可视化展示，您愿意复购吗？',
    overallSatConstruct: '产品与品牌整体满意度',
    overallSatQuestion: '总的来说，您对该食饮产品与消费体验满意吗？',
    conversionConstruct: '常态化复购并口碑推荐意愿',
    conversionQuestion: '今后您愿意将其纳入日常饮食清单并向亲友推荐吗？',
    tierConstruct: '单次采购预算区间',
    tierQuestion: '您单次购买该品类产品通常预算在什么区间？',
    tierChoices: ['20 元及以下', '21–45 元', '46–80 元', '80 元以上'],
    keywords: ['食品创新', '正大命题', '购买偏好', '复购意愿', '特征重要度'],
    context: '面对 Z 世代健康轻食与家庭快捷餐厨双重需求，食品企业需要识别口感、配料透明与渠道可达对复购转化的真实权重。',
  },
  {
    match: /低空|无人机|无人驾驶|自动驾驶|智能眼镜|机器人|智能客服|utaut/iu,
    defaultTitle: '新兴智能硬件与低空应用的技术信任、场景接受度与付费意愿调查',
    domainLabel: '低空经济与智慧智能终端',
    shortTitle: '新兴智能技术采纳',
    groupConstruct: '科技产品涉入度',
    groupA: '早期科技尝鲜用户',
    groupB: '审慎实用观望人群',
    statusConstruct: '接触与体验状态',
    statusCategories: ['高频日常或工作场景使用', '线下体验/试乘试戴过', '仅在短视频看过评测', '听说但仍存疑虑'],
    scaleConstruct: 'UTAUT-II 拓展技术采纳量表',
    dimensions: [
      { code: 'Q3', short: '功能效能与效率提升预期', question: '您认可该智能技术或低空服务在日常场景中的效率提升吗？' },
      { code: 'Q4', short: '交互易用性与学习门槛', question: '您觉得硬件操控或低空配送/预约流程直观易上手吗？' },
      { code: 'Q5', short: '隐私合规与运行安全信任', question: '您对该技术运行中的人身安全与个人数据隐私保护放心吗？' },
      { code: 'Q6', short: '价格价值与维护成本匹配', question: '相比同类传统方案，您认为它的收费或售价物有所值吗？' },
      { code: 'Q7', short: '同辈口碑与社群示范影响', question: '身边朋友评价或行业示范案例对您的使用意愿影响大吗？' },
    ],
    mechanismConstruct: '安全认证分级与透明提示支持度',
    mechanismQuestion: '若产品加装明显的安全运行认证与一键人工接管机制，您会更愿意尝试吗？',
    overallSatConstruct: '新兴智能场景整体认可度',
    overallSatQuestion: '总的来说，您对该新兴智能/低空应用的当前表现满意吗？',
    conversionConstruct: '实际下单或推广应用意愿',
    conversionQuestion: '未来一年内您愿意为相关智能硬件或服务付费并推荐他人吗？',
    tierConstruct: '单次服务可接受溢价区间',
    tierQuestion: '相比传统方式，您最多愿意额外支付多少便捷/智能服务溢价？',
    tierChoices: ['不愿付溢价', '5 元及以下', '6–15 元', '15 元以上'],
    keywords: ['低空经济', '智能终端', 'UTAUT模型', '技术信任', '采纳意愿'],
    context: '以低空配送、自动驾驶与智能可穿戴为代表的新兴业态正处市场培育期，安全感、隐私顾虑与价格价值决定了大众跃迁速度。',
  },
  {
    match: /情绪|悦己|谷子|盲盒|联名|宠物|即时零售|社区团购|二手|会员/u,
    defaultTitle: '青年情绪价值消费、圈层认同与复购转化机制调查',
    domainLabel: '情绪圈层与新消费模式',
    shortTitle: '情绪与圈层新消费',
    groupConstruct: '消费者年龄层',
    groupA: '18–25 岁青年/学生族',
    groupB: '26 岁以上在职消费群体',
    statusConstruct: '消费频次与卷入度',
    statusCategories: ['每月稳定复购核心玩家', '仅因喜爱 IP/刚需偶尔购入', '曾经购买现已趋于理性', '仅围观关注尚未下单'],
    scaleConstruct: '情绪价值与商业转化量表',
    dimensions: [
      { code: 'Q3', short: '情绪舒压与悦己治愈感知', question: '该类消费是否能显著带来快乐、舒压或陪伴满足感？' },
      { code: 'Q4', short: 'IP 设计共鸣与圈层社交标签', question: '您对商品创意设计或圈层同好认同感满意吗？' },
      { code: 'Q5', short: '实用耐用品质与售后保障', question: '相比颜值与噱头，您认为实物品质和售后规范达标吗？' },
      { code: 'Q6', short: '定价合理性与隐性规则透明', question: '您觉得会员权益/抽取机制/配送费规则清楚公平吗？' },
      { code: 'Q7', short: '线下快闪体验与社群互动', question: '线上社群或线下主题快闪活动能否增强您的消费黏性？' },
    ],
    mechanismConstruct: '透明配比/实用融合升级支持度',
    mechanismQuestion: '若产品增强日常实用属性并明确售后与定价透明机制，您支持吗？',
    overallSatConstruct: '情绪与圈层消费整体满意度',
    overallSatQuestion: '总的来说，您对该消费体验的性价比与获得感满意吗？',
    conversionConstruct: '持续支持并长期活跃意愿',
    conversionQuestion: '未来半年您愿意继续为同系列优质商品买单并自发安利吗？',
    tierConstruct: '月均情绪/圈层消费支出',
    tierQuestion: '您每月在该类悦己或圈层消费上的预算大约是多少？',
    tierChoices: ['50 元及以下', '51–150 元', '151–400 元', '400 元以上'],
    keywords: ['情绪消费', '圈层认同', '即时体验', '消费者行为', '复购黏性'],
    context: '从“谷子经济”“宠物拟人化”到“即时零售”，消费者既为情绪瞬时愉悦买单，也会迅速以实用性与透明规则检验长期忠诚度。',
  },
  {
    match: /无陪护|病房|医护|医疗|陪护|医院|疫苗|健康/u,
    defaultTitle: '医院便民医疗试点与家庭健康服务信任度及满意度调查',
    domainLabel: '公共卫生与医疗试点服务',
    shortTitle: '医院便民与健康服务',
    groupConstruct: '就医角色视角',
    groupA: '就诊患者与直接体验人',
    groupB: '陪护家属与缴费决策者',
    statusConstruct: '服务使用经历',
    statusCategories: ['全程使用过该医疗试点服务', '部分环节接触体验过', '仅在就医时听说了解', '尚不清楚具体流程'],
    scaleConstruct: '医疗照护服务感知量表',
    dimensions: [
      { code: 'Q3', short: '护理员/医护专业操作水平', question: '您对护理或医疗团队的专业操作技能和责任心满意吗？' },
      { code: 'Q4', short: '收费公开与医保分担可承受度', question: '您觉得服务日费标准透明度及家庭负担可接受吗？' },
      { code: 'Q5', short: '陪护沟通反馈与探视制度便利', question: '医患/护患间日常状态反馈及探视安排方便放心吗？' },
      { code: 'Q6', short: '病区安全隐私与饮食照料细节', question: '您对住院期间患者隐私保护、安全监护和餐食照料满意吗？' },
      { code: 'Q7', short: '缓解家庭陪护人力压力效果', question: '该试点服务在减轻子女请假陪护压力方面帮助明显吗？' },
    ],
    mechanismConstruct: '日费明细公示与分级照护机制支持度',
    mechanismQuestion: '如果推行按护理等级明码标价并开通家属日报小程序，您支持吗？',
    overallSatConstruct: '医疗便民试点整体满意度',
    overallSatQuestion: '总的来说，您对当前医疗/无陪护试点服务的质量满意吗？',
    conversionConstruct: '优先选择与主动推荐意愿',
    conversionQuestion: '若亲友未来有住院照护需要，您愿意推荐并优先选用该服务吗？',
    tierConstruct: '可接受日均自付护理费用',
    tierQuestion: '在医保外，您家庭每天最多能接受多高的专业照护自付费用？',
    tierChoices: ['80 元及以下', '81–150 元', '151–220 元', '220 元以上'],
    keywords: ['无陪护病房', '患者满意度', '家庭减负', 'IPA矩阵', '医疗服务'],
    context: '在“一人住院全家忙”的现实痛点下，评估无陪护病房等医疗试点必须兼顾护理专业度、家属知情安心感与分层费用可及性。',
  },
];

const STUDIO_REGIONS = /^(全国|北京|上海|广州|深圳|武汉|重庆|南京|杭州|成都|西安|长沙|苏州|天津|青岛|郑州|合肥|厦门|宁波|济南|沈阳|大连|昆明|福州|长三角|粤港澳|京津冀|川渝)/u;

function fnvHash32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * Pure, dependency-free topic blueprint resolver matching `demo-study.ts:decomposeTopic` without pulling in
 * the simulation/analysis/diagram/dagre graph at module evaluation time.
 */
export function decomposeStudioTopic(rawTopic = '', existingDesign?: Questionnaire | null): DemoBlueprint {
  const input = (rawTopic || existingDesign?.title || '').trim();
  const region = STUDIO_REGIONS.exec(input)?.[1] ?? '样本城市';
  const slug = `topic_${fnvHash32(input || 'demo').toString(16).padStart(8, '0')}`;
  const template = STUDIO_TOPIC_TEMPLATES.find(tpl => tpl.match.test(input)) ?? (input ? null : STUDIO_TOPIC_TEMPLATES[0]);
  if (template) {
    const { match: _match, defaultTitle, ...rest } = template;
    void _match;
    const title = input.length >= 8 ? input : defaultTitle;
    return { ...rest, id: `demo-${slug}`, slug, title, subtitle: '教学模拟数据，不作为实际调查结论', region };
  }

  const stem = input
    .replace(/^.*——/u, '')
    .replace(/^(基于|围绕|关于)/u, '')
    .replace(new RegExp(`^${region}(市|省|地区)?`, 'u'), '')
    .trim();
  const cut = stem.slice(4).search(/的|与|及|和|供需|使用|消费|满意|体验|需求|现状|发展|影响|机制|优化|问题|行为|意愿|调研|调查|研究|分析/u);
  const subject = (cut >= 0 ? stem.slice(0, cut + 4) : stem).slice(0, 16) || '目标服务';
  const shortTitle = subject.slice(0, 12);
  const single = existingDesign?.questions.find(q => q.type === 'single' && q.choices.length >= 2);
  const likerts = (existingDesign?.questions ?? []).filter(q => q.type === 'likert' && q.purpose !== 'screening');
  const aspect = (i: number, short: string, question: string): DemoDimension => ({
    code: (['Q3', 'Q4', 'Q5', 'Q6', 'Q7'] as const)[i],
    short: likerts[i]?.construct?.slice(0, 12) || short,
    question: likerts[i]?.text || question,
  });
  const isCivic = /社区|政务|垃圾分类|环保|低碳|公益|养老|医保|医疗|托育|公交|地铁|物业|公租房|惠民|社保|志愿/u.test(input);
  const isDigital = /软件|小程序|App|平台|系统|数字化|在线|互联网|电商|直播|算法/iu.test(input);
  const statusCategories: [string, string, string, string] = isCivic
    ? ['长期稳定参与使用', '经常按需使用', '仅偶尔尝试了解', '了解但尚未使用过']
    : isDigital
      ? ['高频深度使用', '常规按需使用', '偶尔浅层试用', '了解但尚未使用过']
      : ['经常使用该服务', '偶尔按需体验', '早先试用后暂停', '了解但尚未使用过'];
  const tierSpec: { construct: string; question: string; choices: [string, string, string, string] } = isCivic
    ? {
        construct: '可接受的月度配套支出',
        question: `若使用${subject}相关便民增值服务，您每月最多愿意承担多少费用？`,
        choices: ['零额外支出', '10 元及以下', '11–30 元', '30 元以上'],
      }
    : isDigital
      ? {
          construct: '每月可接受的服务支出',
          question: `在${subject}相关服务或功能上，您每月可接受的支出区间是？`,
          choices: ['仅用免费功能', '1–20 元', '21–50 元', '50 元以上'],
        }
      : {
          construct: '单次体验可接受的费用区间',
          question: `体验或消费${subject}时，您单次可接受的费用区间大致是？`,
          choices: ['20 元及以下', '21–50 元', '51–100 元', '100 元以上'],
        };

  return {
    id: `demo-${slug}`,
    slug,
    domainLabel: `${shortTitle}调查`,
    title: input.length >= 8 ? input : `${region}${subject}的使用体验与满意度调查`,
    shortTitle,
    subtitle: '教学模拟数据，不作为实际调查结论',
    region,
    groupConstruct: single?.construct || '使用频率分组',
    groupA: single?.choices[0]?.label?.slice(0, 18) || '经常使用者',
    groupB: single?.choices[1]?.label?.slice(0, 18) || '偶尔使用者',
    statusConstruct: '使用状态',
    statusCategories,
    scaleConstruct: `${shortTitle}体验量表`,
    dimensions: [
      aspect(0, '核心服务质量', `您对${subject}的核心服务质量满意吗？`),
      aspect(1, '环境与设施', `您对${subject}的环境和设施满意吗？`),
      aspect(2, '预约与信息获取', `您觉得了解${subject}的规则与使用方式方便吗？`),
      aspect(3, '配套与衔接保障', `您对${subject}的配套支持与响应服务满意吗？`),
      aspect(4, '综合体验与获得感', `您对${subject}的综合体验与长期价值满意吗？`),
    ],
    mechanismConstruct: isCivic ? '规则透明与分步指引支持度' : '规则透明与自主选择支持度',
    mechanismQuestion: isCivic
      ? `如果${subject}配备清晰分步指引并公开服务规则，您支持吗？`
      : `如果${subject}提供透明规则说明并保留本人自主选择权，您支持吗？`,
    overallSatConstruct: `${shortTitle}整体满意度`,
    overallSatQuestion: `总的来说，您对${subject}满意吗？`,
    conversionConstruct: '继续使用并推荐的意愿',
    conversionQuestion: `今后您愿意继续使用${subject}，并推荐给亲友吗？`,
    tierConstruct: tierSpec.construct,
    tierQuestion: tierSpec.question,
    tierChoices: tierSpec.choices,
    keywords: [shortTitle, '使用体验', '满意度', '持续使用意愿'],
    context: `${subject}能否留住使用者，取决于核心服务和配套细节；本研究据此设计问卷。`,
  };
}

/**
 * The topic the studios work on: the topic named in the command, else the project's title or questionnaire, laid
 * out on the survey structure.
 */
export function resolveActiveBlueprint(ctx: RouterContext, query = ''): DemoBlueprint {
  const cleanedQuery = query
    .replace(/^[/／]?(?:生成|启动|运行)?(?:国奖|铸造|标杆|教学模拟研究|全链条演示|\u0061typica|硅基推演|硅基深访|硅基访谈|硅基剧场|实时推演|绘图工坊|画图工坊|制图工坊|图表工坊|绘图|画图|制图|代码工坊|编程|代码|写作工坊|撰稿工坊|撰稿|润色|备赛路线|备赛|教练)\s*[·:：\-—]*\s*/iu, '')
    .replace(/^(?:五维|ipa|列联|卡方|帕累托|摘要|抽样|实证|对策|答辩)\s*[·:：\-—]*\s*/iu, '')
    .trim();
  const designRoom = ctx.light.rooms.find(r => r.room === 'design');
  const rawDesignDetail = designRoom?.checks[0]?.detail ?? '';
  const extractedFromLight = rawDesignDetail.startsWith('《') && rawDesignDetail.endsWith('》') ? rawDesignDetail.slice(1, -1).trim() : '';
  const projectTitle = ctx.projectTitle?.trim() || ctx.design?.title?.trim() || extractedFromLight || '';
  return decomposeStudioTopic(cleanedQuery.length >= 4 ? cleanedQuery : projectTitle, ctx.design);
}

export type SiliconTemplateKey = 'residents' | 'students' | 'seniors';

export type SiliconTheaterCardData = {
  topic: string;
  shortTitle: string;
  domainLabel: string;
  templateKey: SiliconTemplateKey;
  size: number;
  hasBoundDesign: boolean;
  questionCount: number;
  populationLabel: string;
  dimensions: string[];
};

export function inferSiliconTemplate(raw: string): SiliconTemplateKey {
  if (/老年|老人|银发|高龄|助餐|养老|社区食堂|退休/u.test(raw)) return 'seniors';
  if (/大学|高校|校园|本科|研究生|学生|青春|Z世代|二次元/u.test(raw)) return 'students';
  return 'residents';
}

export function buildSiliconTheaterCardData(ctx: RouterContext, query = ''): SiliconTheaterCardData {
  const bp = resolveActiveBlueprint(ctx, query);
  const hasBoundDesign = Boolean(ctx.design && ctx.design.questions.length > 0);
  const templateHint = `${query} ${ctx.design?.population ?? ''} ${ctx.design?.title ?? ''} ${bp.title}`;
  const defaultQuestionCount = hasBoundDesign
    ? ctx.design!.questions.length
    : DEMO_QUESTION_COUNT;
  return {
    topic: ctx.design?.title?.trim() || bp.title,
    shortTitle: bp.shortTitle,
    domainLabel: bp.domainLabel,
    templateKey: inferSiliconTemplate(templateHint),
    size: 24,
    hasBoundDesign,
    questionCount: defaultQuestionCount,
    populationLabel: ctx.design?.population?.trim() || `${bp.groupA} / ${bp.groupB}`,
    dimensions: bp.dimensions.map(d => d.short).slice(0, 5),
  };
}
