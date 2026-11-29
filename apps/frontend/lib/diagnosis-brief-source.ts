/** Deterministic, proposed brief source validation only. No evidence certification or control-plane mutation. */
import { PROJECT_STAGES, type ProjectStage } from '../data/control-plane-contract.generated.ts';
import { parseLiteratureEvidenceReference, type LiteratureEvidenceReference } from './topic-lab/evidence-reference.ts';

export type DiagnosisBriefInput = {title:string; problem:string; decisionOwner:string; population:string; geography:string; stage:ProjectStage; evidenceStatus:'none'|'proposed'|'partial'|'verified'};
export type DiagnosisBriefSource = {id:string; input:DiagnosisBriefInput; schemaVersion?:never; literature?:never}
  | {schemaVersion:2; id:string; input:DiagnosisBriefInput; literature:LiteratureEvidenceReference};

/** Exact canonical JSON, not a cryptographic hash. Kept in page memory, not a trust certificate. */
export function canonical(value: unknown, evidence = false): string {
  let nodes=0;
  function encode(v:unknown,depth:number):string {
    if(++nodes>(evidence?150000:20000)||depth>16)throw new Error('输入结构超出范围。');
    if(v===null||typeof v==='boolean')return JSON.stringify(v);
    if(typeof v==='string'){if(v.length>(evidence?1_200_000:300000))throw new Error('输入文本超出范围。');return JSON.stringify(v);}
    if(typeof v==='number'&&Number.isFinite(v))return JSON.stringify(v);
    if(!v||typeof v!=='object')throw new Error('输入必须为普通 JSON 数据。');
    if(Object.getOwnPropertySymbols(v).length)throw new Error('输入不能包含符号字段。');
    if(Array.isArray(v)){
      if(v.length>(evidence?100000:2000)||Object.keys(v).length!==v.length||Object.getOwnPropertyNames(v).length!==v.length+1)throw new Error('输入数组无效。');
      return '['+Array.from({length:v.length},(_,i)=>{const d=Object.getOwnPropertyDescriptor(v,String(i));if(!d||!Object.hasOwn(d,'value'))throw new Error('输入不能包含空项或访问器。');return encode(d.value,depth+1);}).join(',')+']';
    }
    if(Object.getPrototypeOf(v)!==Object.prototype)throw new Error('输入必须为普通对象。');
    if(Object.getOwnPropertyNames(v).length!==Object.keys(v).length)throw new Error('输入不能包含隐藏字段。');
    return '{'+Object.keys(v).sort().map(k=>{const d=Object.getOwnPropertyDescriptor(v,k);if(!d||!Object.hasOwn(d,'value'))throw new Error('输入不能包含访问器。');return JSON.stringify(k)+':'+encode(d.value,depth+1);}).join(',')+'}';
  }
  const text=encode(value,0);if(new TextEncoder().encode(text).length>(evidence?2_000_000:1_000_000))throw new Error('输入总大小超出范围。');return text;
}
function exactKeys(value:Record<string,unknown>,keys:string[],label:string){if(Reflect.ownKeys(value).length!==keys.length||keys.some(k=>!Object.hasOwn(value,k)))throw new Error(`${label} 字段缺失或包含未知字段。`);}
export function parseDiagnosisBriefSource(raw:unknown):DiagnosisBriefSource {
  if(!raw||typeof raw!=='object'||Object.getPrototypeOf(raw)!==Object.prototype||Object.getOwnPropertySymbols(raw).length)throw new Error('诊断来源无效。');
  const fields=Object.getOwnPropertyDescriptors(raw);
  if(Object.values(fields).some(field=>!field.enumerable||!Object.hasOwn(field,'value')))throw new Error('诊断来源不能包含隐藏字段或访问器。');
  const v2=fields.schemaVersion?.value===2;
  exactKeys(raw as Record<string,unknown>,v2?['schemaVersion','id','input','literature']:['id','input'],'诊断来源');
  const source=JSON.parse(canonical({id:fields.id.value,input:fields.input.value}));
  const input=source.input;
  if(!input||typeof input!=='object'||Array.isArray(input))throw new Error('诊断输入无效。');
  exactKeys(input,['title','problem','decisionOwner','population','geography','stage','evidenceStatus'],'诊断输入');
  function text(v:unknown,max:number,label:string){if(typeof v!=='string'||!v.trim()||v.length>max||/[\u0000-\u001f\u007f]/u.test(v.replace(/\r?\n|\t/g,'')))throw new Error(`${label} 为空、过长或含控制字符。`);}
  text(source.id,120,'来源版本');
  for(const [key,max] of [['title',120],['problem',1000],['decisionOwner',120],['population',200],['geography',120]] as const)text(input[key],max,key);
  if(!PROJECT_STAGES.includes(input.stage)||!['none','proposed','partial','verified'].includes(input.evidenceStatus))throw new Error('自报阶段或证据成熟度不支持。');
  return v2?{schemaVersion:2,...source,literature:parseLiteratureEvidenceReference(fields.literature.value)}:source as DiagnosisBriefSource;
}
