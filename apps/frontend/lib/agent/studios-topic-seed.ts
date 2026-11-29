/**
 * Zero-dependency topic seed & Silicon template selector extracted so `/agent` and
 * `AgentShell.tsx` never pull the 25.4 KB `studios-lite.ts` template catalog into the
 * initial synchronous bundle (< 1,024.0 KB Sub-1.0MB milestone).
 */

import type { Questionnaire } from '../questionnaire.ts';
import type { DemoBlueprint, DemoDimension } from './demo-study.ts';

export type SiliconTemplateKey = 'residents' | 'students' | 'seniors';

export function inferSiliconTemplate(raw: string): SiliconTemplateKey {
  if (/老年|老人|银发|高龄|助餐|养老|社区食堂|退休/u.test(raw)) return 'seniors';
  if (/大学|高校|校园|本科|研究生|学生|青春|Z世代|二次元/u.test(raw)) return 'students';
  return 'residents';
}

type StudiosLiteModule = typeof import('./studios-lite.ts');
let studiosLitePromise: Promise<StudiosLiteModule> | null = null;

function loadStudiosLite(): Promise<StudiosLiteModule> {
  if (!studiosLitePromise) {
    studiosLitePromise = import('./studios-lite.ts').catch(err => {
      studiosLitePromise = null;
      throw err;
    });
  }
  return studiosLitePromise;
}

export async function decomposeShellTopicAsync(
  rawTopic: string,
  design?: Questionnaire | null,
): Promise<DemoBlueprint> {
  const mod = await loadStudiosLite();
  return mod.decomposeStudioTopic(rawTopic, design);
}

export function seedTopicBlueprint(rawTopic: string, design?: Questionnaire | null): DemoBlueprint {
  const clean = (rawTopic || design?.title || '专题实证调研').trim() || '专题实证调研';
  const shortTitle = clean.slice(0, 14);
  const researchItems = (design?.questions ?? []).filter(q => q.purpose === 'research' && q.type === 'likert');
  const buildDim = (index: number, code: 'Q3' | 'Q4' | 'Q5' | 'Q6' | 'Q7'): DemoDimension => {
    const q = researchItems[index];
    return {
      code,
      short: q?.construct?.trim().slice(0, 12) || `核心评价维度${index + 1}`,
      question: q?.text?.trim() || `您对${shortTitle}的第 ${index + 1} 项服务体验满意吗？`,
    };
  };
  const dims: [DemoDimension, DemoDimension, DemoDimension, DemoDimension, DemoDimension] = [
    buildDim(0, 'Q3'),
    buildDim(1, 'Q4'),
    buildDim(2, 'Q5'),
    buildDim(3, 'Q6'),
    buildDim(4, 'Q7'),
  ];
  return {
    id: 'topic-seed',
    slug: 'topic-seed',
    title: clean,
    subtitle: '基于结构化问卷与分层样本的实证分析',
    region: '重点调研样本区',
    domainLabel: '专项实证调研',
    shortTitle,
    groupConstruct: '受访群体分组',
    groupA: '高频体验组',
    groupB: '常规体验组',
    statusConstruct: '使用体验频次',
    statusCategories: ['高频持续使用', '阶段性按需使用', '初步尝试体验', '了解但尚未使用'],
    scaleConstruct: `${shortTitle}体验量表`,
    dimensions: dims,
    mechanismConstruct: '规则透明与服务改进支持度',
    mechanismQuestion: `如果${shortTitle}进一步完善公开透明的服务指引，您支持吗？`,
    overallSatConstruct: `${shortTitle}整体满意度`,
    overallSatQuestion: `总的来说，您对${shortTitle}满意吗？`,
    conversionConstruct: '继续使用并推荐的意愿',
    conversionQuestion: `今后您愿意继续使用${shortTitle}，并推荐给亲友吗？`,
    tierConstruct: '可接受的投入区间',
    tierQuestion: '您对该服务可接受的合理投入区间是？',
    tierChoices: ['基础档', '标准档', '进阶档', '深度定制档'],
    keywords: [shortTitle, '使用体验', '满意度', '持续使用意愿'],
    context: `${shortTitle}的服务质量与配套体验共同影响受访者满意度与持续意愿。`,
  };
}
