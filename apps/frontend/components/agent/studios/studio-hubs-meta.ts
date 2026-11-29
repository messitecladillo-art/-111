export type StudioTabId =
  | 'draw'
  | 'image'
  | 'crossref'
  | 'survey'
  | 'qa'
  | 'steering'
  | 'team'
  | 'corpus'
  | 'library';

export interface StudioHubSpec {
  id: 'visual' | 'data_collect' | 'writing' | 'defense' | 'library';
  icon: string;
  short: string;
  label: string;
  defaultTab: StudioTabId;
  subTabs: ReadonlyArray<{ id: StudioTabId; label: string }>;
}

/** 化繁为简：由原本 8 个杂乱工坊入口收敛为高内聚创作中心 */
export const STUDIO_HUBS: readonly StudioHubSpec[] = [
  {
    id: 'visual',
    icon: '✦',
    short: '视觉生图',
    label: '视觉配图 · 统计信息图 · 研究流程图',
    defaultTab: 'image',
    subTabs: [
      { id: 'image', label: '🎨 主题配图与统计图' },
      { id: 'draw', label: '◇ 架构流程图' },
    ],
  },
  {
    id: 'data_collect',
    icon: '☑',
    short: '问卷深访',
    label: '定量问卷快搭与自然深访语料生成',
    defaultTab: 'survey',
    subTabs: [{ id: 'survey', label: '问卷设计与深访语料' }],
  },
  {
    id: 'writing',
    icon: '✎',
    short: '文风润色',
    label: '写作润色与去套话 · 文献交叉引用 · 国奖图谱',
    defaultTab: 'steering',
    subTabs: [
      { id: 'steering', label: '🧼 文风润色与批注' },
      { id: 'crossref', label: '§ 文献交叉引用' },
      { id: 'corpus', label: '⊞ 国奖图谱' },
    ],
  },
  {
    id: 'defense',
    icon: '◈',
    short: '答辩协同',
    label: '原文标红问辩与 6 人小队协同',
    defaultTab: 'qa',
    subTabs: [
      { id: 'qa', label: '🔍 原文标红问辩' },
      { id: 'team', label: '◎ 6人小队分工' },
    ],
  },
  {
    id: 'library',
    icon: '⊞',
    short: '资料库',
    label: '数据图 · 学术三线表 · 流程框图 · 中国省市县风物志',
    defaultTab: 'library',
    subTabs: [{ id: 'library', label: '⊞ 打开全屏资料库' }],
  },
];

export const STUDIO_TABS: ReadonlyArray<{ id: StudioTabId; icon: string; label: string; short: string }> = [
  { id: 'image', icon: '✦', label: '主题配图与统计信息图', short: '视觉生图' },
  { id: 'draw', icon: '◇', label: '研究架构与流程图', short: '流程图' },
  { id: 'survey', icon: '☑', label: '定量问卷与深访语料', short: '问卷深访' },
  { id: 'steering', icon: '✎', label: '写作润色与批注精修', short: '文风润色' },
  { id: 'crossref', icon: '§', label: '智能文献交叉引用', short: '交叉引用' },
  { id: 'corpus', icon: '⊞', label: '国奖范式图谱', short: '国奖图谱' },
  { id: 'qa', icon: '◈', label: '原文标红与答辩问辩', short: '答辩问辩' },
  { id: 'team', icon: '◎', label: '6人小队协同', short: '团队6席' },
  { id: 'library', icon: '⊞', label: '研究资料与县域风物库', short: '资料库' },
];

export function hubForTab(tab: StudioTabId): StudioHubSpec {
  return STUDIO_HUBS.find(h => h.subTabs.some(st => st.id === tab)) ?? STUDIO_HUBS[0];
}
