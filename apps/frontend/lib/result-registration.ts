import {parseEditorContent,type EditorContent} from './editor-model.ts';
import {QUALITY_LIMITS,type ResultSnapshot} from './research-quality.ts';
import type {ReportFigure,ProjectVisualStyle} from './report-figure-schema.ts';
export type ResultRegistration={result:ResultSnapshot;figures?:ReportFigure[];visualStyle?:ProjectVisualStyle};
/** Legacy plain result deliveries remain readable; new deliveries carry one immutable figure/style bundle. */
export function normalizeResultRegistration(value:ResultRegistration|ResultSnapshot|null|undefined):ResultRegistration|null {
 return value ? ('result' in value ? value : {result:value}) : null;
}
function appendQualityResultInline(content:EditorContent,result:ResultSnapshot):EditorContent {
 const next:EditorContent={...content,version:content.version===1?2:content.version,quality:content.quality??{version:1,results:[],findings:[]}};
 const q=next.quality!,existing=q.results.find(r=>r.id===result.id);
 if(existing){if(JSON.stringify(existing)!==JSON.stringify(result))throw Error('结果标识已使用，请登记为新的结果版本。');return content;}
 if(q.results.length>=QUALITY_LIMITS.results)throw Error(`成果最多保留 ${QUALITY_LIMITS.results} 个结果，请先整理或另存作品。`);
 return parseEditorContent({...next,quality:{...q,results:[...q.results,result]}});
}
export function appendRegisteredResult(content:EditorContent,registration:ResultRegistration){
 const next=appendQualityResultInline(content,registration.result);
 if(!registration.figures?.length)return next;
 const figures=[...(next.figures??[])];
 for(const figure of registration.figures){const previous=figures.find(f=>f.id===figure.id);if(previous&&JSON.stringify(previous)!==JSON.stringify(figure))throw Error('图形标识已使用，请登记新版本。');if(!previous)figures.push(figure);}
 const visualStyle=next.visualStyle??registration.visualStyle;
 return parseEditorContent({...next,version:3,figures,visualStyle});
}
