import { validateQuality, wordBlocks, buildSectionNoteParagraph, addQualityObjects, assertFindingReferences, buildMarkdownBooktabsWordTable, buildPptxRichSpans, ensureXmlDescr, insertMath, parseMarkdownFlowSegments, richRuns, sanitizeExportAltText, smoothBodyMethodLead, textRuns, type SvgPreviewRenderer, type WordContext } from "./quality-export.ts";
import { blockLabel, reportLabels } from "./report-numbering.ts";
import { figureInk, resolveFrameInk } from './figure-palette.ts';
import { EDITOR_LIMITS, parseEditorContent, type EditorContent } from "./editor-model.ts";
import {addFrameToWord} from './report-frame-export.ts';
import { DEFAULT_REPORT_OPTIONS, parseReportFormatOptions, reportExportOptions, reportHeadingLevel, reportPart, type ReportFormatOptions } from './report-format.ts';
import { formatReference, referenceNumbers, unfinishedCited, unfinishedReference } from './references.ts';
import { A4_PAGE_PX, coverHasEmbeddedTitle, pageArtBytes } from './page-art.ts';
import { isExhibitNote } from './report-tables.ts';
import type { ReportBlock, ResultSnapshot } from './research-quality.ts';
import { normalizeAcademicPunctuation } from './typography.ts';

export function pptxSlideRichText(
  rawText: string,
  baseRun: { fontFace: string; lang: string; fontSize: number; color: string },
) {
  const lines = rawText.split(/\r?\n/);
  const lineSpansMatrix = lines.map(line => buildPptxRichSpans(line));
  const hasBold = lineSpansMatrix.some(spans => spans.some(s => s.bold));
  if (!hasBold) {
    return lineSpansMatrix.map(spans => spans.map(s => s.text).join("")).join("\n");
  }
  const runs: Array<{ text: string; options: Record<string, unknown> }> = [];
  lineSpansMatrix.forEach((lineSpans, lineIdx) => {
    const isLastLine = lineIdx === lineSpansMatrix.length - 1;
    if (!lineSpans.length) {
      runs.push({
        text: "",
        options: { ...baseRun, ...(isLastLine ? {} : { breakLine: true }) },
      });
      return;
    }
    lineSpans.forEach((span, spanIdx) => {
      const isLastSpan = spanIdx === lineSpans.length - 1;
      runs.push({
        text: span.text,
        options: {
          ...baseRun,
          ...(span.bold ? { bold: true } : {}),
          ...(!isLastLine && isLastSpan ? { breakLine: true } : {}),
        },
      });
    });
  });
  return runs;
}

function cleanPptxPlainMultiline(rawText: string): string {
  return rawText
    .split(/\r?\n/)
    .map(line => buildPptxRichSpans(line).map(s => s.text).join(""))
    .join("\n");
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export type DocxCoverMetadata = {
  competitionName?: string;
  teamName?: string;
};
export type DocxExportContent = EditorContent & {
  coverTypography?: DocxCoverMetadata;
  coverMeta?: DocxCoverMetadata;
};

const COVER_BLIND_INSTITUTION_RX = /[\u4e00-\u9fa5A-Za-z0-9]{1,16}(?:大学|学院|学校|校区|附中|中学|研究院|研究所|学部|教务处|委员会)/u;
const COVER_TEAM_PREFIX_RX = /^(?:参赛团队|参赛队伍|队伍名称|团队名称|团队|队伍)\s*[:：]\s*/u;
const COVER_PERSONAL_LABEL_RX = /^(?:姓名|队长|成员|负责人)\s*[:：]/u;
const COVER_PERSONAL_NAME_RX = /^[王李张刘陈杨黄赵吴周孙徐马朱胡林郭何高罗][\u3400-\u9fff]{1,2}$/u;
const COVER_PLACEHOLDER_TEAM_RX = /测试数据|测试样本|模拟样本|模拟数据|教学模拟|示例队名|样例队名/u;

function normalizeConfirmedCoverText(raw: string): string {
  return normalizeAcademicPunctuation(
    raw
      .replace(/[\u0000-\u001f\u007f]/gu, ' ')
      .replace(/\u300c/gu, '“')
      .replace(/\u300d/gu, '”')
      .replace(/\u300e/gu, '‘')
      .replace(/\u300f/gu, '’')
      .replace(/[\u3010\u3011[\]{}]/gu, '')
      .replace(/\s+/gu, ' ')
      .trim(),
  ).trim();
}

function resolveConfirmedCompetitionName(raw?: string): string {
  if (typeof raw !== 'string') return '';
  return normalizeConfirmedCoverText(raw);
}

function resolveConfirmedBlindSafeTeamName(raw?: string): string {
  if (typeof raw !== 'string') return '';
  const stripped = normalizeConfirmedCoverText(raw.replace(COVER_TEAM_PREFIX_RX, ''));
  if (
    !stripped
    || COVER_PERSONAL_LABEL_RX.test(stripped)
    || (COVER_PERSONAL_NAME_RX.test(stripped) && !/[队组团社]$/u.test(stripped))
    || COVER_PLACEHOLDER_TEAM_RX.test(stripped)
    || COVER_BLIND_INSTITUTION_RX.test(stripped)
  ) {
    return '';
  }
  return stripped;
}

function extractTransientCoverMetadata(
  inputContent: DocxExportContent,
  explicitMeta?: DocxCoverMetadata,
): { cleanContent: EditorContent; competitionName: string; teamName: string } {
  const isObj = Boolean(inputContent && typeof inputContent === 'object' && !Array.isArray(inputContent));
  const rawCompetitionName =
    explicitMeta?.competitionName
    ?? (isObj ? inputContent.coverTypography?.competitionName : undefined)
    ?? (isObj ? inputContent.coverMeta?.competitionName : undefined);
  const rawTeamName =
    explicitMeta?.teamName
    ?? (isObj ? inputContent.coverTypography?.teamName : undefined)
    ?? (isObj ? inputContent.coverMeta?.teamName : undefined);
  let cleanContent: EditorContent = inputContent;
  if (isObj && (Object.hasOwn(inputContent, 'coverTypography') || Object.hasOwn(inputContent, 'coverMeta'))) {
    const { coverTypography: _ct, coverMeta: _cm, ...rest } = inputContent;
    void _ct;
    void _cm;
    cleanContent = rest;
  }
  return {
    cleanContent,
    competitionName: resolveConfirmedCompetitionName(rawCompetitionName),
    teamName: resolveConfirmedBlindSafeTeamName(rawTeamName),
  };
}

export function fileName(title: string) { return title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").slice(0, 80) || "未命名研究"; }
export async function buildDocx(
  inputContent: DocxExportContent,
  inputOptions: ReportFormatOptions = inputContent.reportFormat?.options ?? DEFAULT_REPORT_OPTIONS,
  renderSvg?: SvgPreviewRenderer,
  coverMetadata?: DocxCoverMetadata,
): Promise<Blob> {
  const { cleanContent, competitionName: confirmedCompetitionName, teamName: confirmedTeamName } = extractTransientCoverMetadata(inputContent, coverMetadata);
  assertFindingReferences(cleanContent);
  const content = parseEditorContent(cleanContent);
  await resolveFrameInk(figureInk(content));
  await validateQuality(content);
  const options=parseReportFormatOptions(inputOptions);
  const report=content.report.filter(section=>options.part==='appendix'?reportPart(section.title)==='appendix':reportPart(section.title)!=='appendix');
  if(!report.length)throw Error(options.part==='appendix'?'请先添加独立的“附录”章节，再单独导出附录。':'报告正文至少需要一个章节。');
  // An appendix-only export prints no list, but a number it cites must still belong to a finished entry.
  if(options.part==='appendix'&&unfinishedCited(content,report))throw Error(`附录引用的第 ${unfinishedCited(content,report)} 条参考文献尚未填写题名，请补全后再导出。`);
  // Structured references become the numbered list of the references section; a list also typed into that section would be numbered twice.
  const cited = referenceNumbers(content);
  if (cited.order.length && options.part !== 'appendix') {
    const listSection = content.report.find(s => reportPart(s.title) === 'references');
    if (!listSection) throw Error('已录入参考文献，但报告中没有“参考文献”一节，请先插入该节。');
    if (listSection.body.trim()) throw Error('参考文献一节中仍有手写条目，请在参考文献面板中转为文献条目，或清空该节正文后再导出。');
    const blank = cited.order.findIndex(unfinishedReference);
    if (blank >= 0) throw Error(`第 ${blank + 1} 条参考文献尚未填写题名，请补全或删除后再导出。`);
  }
  const { Document, Packer, Paragraph, TextRun, AlignmentType, BorderStyle, Footer, Header, ImageRun, HorizontalPositionRelativeFrom, VerticalPositionRelativeFrom, TextWrappingType, PageNumber, NumberFormat, SectionType, TableOfContents, StyleLevel, TabStopType, LeaderType } = await import("docx");
  const {default:JSZip}=await import('jszip');
  // Chinese in 宋体 / 黑体; Latin letters and numbers in Times New Roman, as competition templates set them.
  const font=(eastAsia:string)=>({ascii:'Times New Roman',hAnsi:'Times New Roman',eastAsia,cs:'Times New Roman',hint:'eastAsia'});
  const bodyRun={font:font('宋体'),size:24,sizeComplexScript:24,color:'000000'};
  const compactRun={...bodyRun,size:21,sizeComplexScript:21};
  const smallRun={...bodyRun,size:18,sizeComplexScript:18};
  const headingRun=(level:number)=>({font:font(level<=2?'黑体':'宋体'),size:level===1?30:level===2?28:24,sizeComplexScript:level===1?30:level===2?28:24,bold:level<=3,color:'000000'});
  const headingSpacing=(level:number)=>({line:300,before:level===1?240:level===2?180:120,after:level===1?120:level===2?80:level===3?40:0});
  const bodyParagraph={alignment:AlignmentType.BOTH,spacing:{before:120,after:0,line:300},indent:{firstLineChars:options.firstLineChars*100},widowControl:true};
  const flush={indent:{firstLine:0,firstLineChars:0}};
  const styles=[
    {id:'Normal',name:'Normal',run:bodyRun,paragraph:bodyParagraph},
    {id:'Title',name:'Title',basedOn:'Normal',next:'Normal',run:{...bodyRun,size:32,sizeComplexScript:32,bold:true},paragraph:{alignment:AlignmentType.CENTER,spacing:{line:240,beforeAutoSpacing:true,afterAutoSpacing:true},...flush,keepNext:true}},
    ...[1,2,3,4,5].map(level=>({id:`Heading${level}`,name:`heading ${level}`,basedOn:'Normal',next:'Normal',quickFormat:true,run:headingRun(level),paragraph:{alignment:level===1?AlignmentType.CENTER:AlignmentType.LEFT,spacing:headingSpacing(level),...flush,keepNext:true,keepLines:true,outlineLevel:level-1}})),
    {id:'ReportSpecialHeading',name:'摘要与参考文献名称',basedOn:'Normal',next:'Normal',run:{...bodyRun,font:font('黑体'),size:28,sizeComplexScript:28},paragraph:{alignment:AlignmentType.CENTER,spacing:{line:300,before:120,after:0},...flush,keepNext:true}},
    {id:'ReportReference',name:'参考文献正文',basedOn:'Normal',run:bodyRun,paragraph:{...bodyParagraph,...flush}},
    // Numbered entries hang: "[1]" at the margin, compact 10.5pt single-spaced so 12-15 entries stay strictly on one page.
    {id:'ReportReferenceItem',name:'参考文献条目',basedOn:'ReportReference',run:compactRun,paragraph:{alignment:AlignmentType.BOTH,spacing:{line:240,before:0,after:20},indent:{left:567,hanging:567,firstLine:0,firstLineChars:0},keepLines:true}},
    {id:'ReportCaption',name:'图表题',basedOn:'Normal',run:bodyRun,paragraph:{alignment:AlignmentType.CENTER,spacing:{line:300,before:120,after:0},...flush}},
    // Figure captions sit below the figure and table captions above the table; the names drive the lists of figures and tables.
    {id:'ReportFigureCaption',name:'图题',basedOn:'ReportCaption',next:'Normal',run:bodyRun,paragraph:{alignment:AlignmentType.CENTER,spacing:{line:300,before:60,after:120},...flush}},
    {id:'ReportTableCaption',name:'表题',basedOn:'ReportCaption',next:'Normal',run:bodyRun,paragraph:{alignment:AlignmentType.CENTER,spacing:{line:300,before:240,after:60},...flush,keepNext:true}},
    {id:'ReportFigure',name:'图',basedOn:'Normal',run:bodyRun,paragraph:{alignment:AlignmentType.CENTER,spacing:{line:240,before:240,after:0},...flush,keepNext:true}},
    {id:'ReportTableText',name:'表内文字',basedOn:'Normal',run:{...bodyRun,size:21,sizeComplexScript:21},paragraph:{alignment:AlignmentType.CENTER,spacing:{line:240,before:10,after:10},...flush}},
    {id:'ReportSource',name:'资料来源',basedOn:'Normal',run:smallRun,paragraph:{alignment:AlignmentType.LEFT,spacing:{line:240,before:40,after:120},...flush}},
    {id:'ReportNote',name:'注释',basedOn:'Normal',run:smallRun,paragraph:{alignment:AlignmentType.LEFT,spacing:{line:260,before:120,after:120},...flush}},
    {id:'ReportEquation',name:'公式',basedOn:'Normal',run:bodyRun,paragraph:{spacing:{line:240,before:60,after:60},...flush}},
    {id:'ReportCoverTitle',name:'封面标题',basedOn:'Normal',next:'ReportCoverSubtitle',run:{...bodyRun,font:font('黑体'),size:44,sizeComplexScript:44,bold:true},paragraph:{alignment:AlignmentType.CENTER,spacing:{line:400,before:4200,after:360},...flush}},
    {id:'ReportCoverSubtitle',name:'封面副标题',basedOn:'Normal',run:{...bodyRun,size:28,sizeComplexScript:28},paragraph:{alignment:AlignmentType.CENTER,spacing:{line:360,before:120,after:0},...flush}},
    ...[1,2,3].map(level=>({id:`TOC${level}`,name:`toc ${level}`,basedOn:'Normal',run:compactRun,paragraph:{alignment:AlignmentType.LEFT,tabStops:[{type:TabStopType.RIGHT,position:8300,leader:LeaderType.DOT}],spacing:{line:276,before:20,after:20},indent:{left:(level-1)*210,firstLine:0,firstLineChars:0}}})),
  ];
  const page={size:{width:11906,height:16838},margin:{top:1440,bottom:1440,left:1803,right:1803,header:720,footer:720,gutter:0}};
  const sections:ConstructorParameters<typeof Document>[0]['sections'][number][]=[];
  const sectionKinds:('cover'|'body'|'appendix'|'preliminary')[]=[];
  const sectionHeaderRole:('cover'|'preliminary'|'body')[]=[];
  const footer=()=>new Footer({children:[new Paragraph({alignment:AlignmentType.CENTER,indent:{firstLine:0,firstLineChars:0},spacing:{before:0,after:0,line:240},children:[new TextRun({...bodyRun,children:[PageNumber.CURRENT]})]})]});
  // A whole-page image behind the text, placed at the page's top-left corner: the cover, or the frame in the header.
  const pageImage=(art:NonNullable<EditorContent['coverImage']|EditorContent['frameImage']>,name:string,title:string,description:string)=>new ImageRun({type:art.mime==='image/png'?'png':'jpg',data:pageArtBytes(art),transformation:{width:A4_PAGE_PX.width,height:A4_PAGE_PX.height},altText:{title,description,name},floating:{horizontalPosition:{relative:HorizontalPositionRelativeFrom.PAGE,offset:0},verticalPosition:{relative:VerticalPositionRelativeFrom.PAGE,offset:0},behindDocument:true,allowOverlap:true,lockAnchor:true,layoutInCell:false,wrap:{type:TextWrappingType.NONE}}});
  // Hold the raster frameImage (and optional running title) in ONE header XML part, then explicitly attach its rId
  // to every subsequent non-cover section in document.xml so WPS/LibreOffice never drop frames across section breaks.
  const cleanRunningTitle=sanitizeExportAltText(content.title,'').slice(0,42);
  const enableRunningText=(options.includeCover||options.includeToc)&&!content.reportFrame&&cleanRunningTitle.length>0;
  let frameHeaderPlaced=false;
  let runningHeaderPlaced=false;
  const makeRunningHeaderParagraph=(extraChildren:InstanceType<typeof ImageRun>[]=[])=>new Paragraph({
    ...flush,
    alignment:AlignmentType.RIGHT,
    spacing:{before:0,after:40,line:240},
    ...(enableRunningText?{border:{bottom:{style:BorderStyle.SINGLE,size:4,color:'CBD5E1',space:4}}}:{}),
    children:[
      ...extraChildren,
      ...(enableRunningText?textRuns(TextRun,cleanRunningTitle,{font:font('宋体'),size:18,sizeComplexScript:18,color:'595959'}):[]),
    ],
  });
  const sectionHeader=(kind:'cover'|'preliminary'|'body')=>{
    if(kind==='cover')return undefined;
    if(content.frameImage){
      if(frameHeaderPlaced)return undefined;
      frameHeaderPlaced=true;
      return {default:new Header({children:[makeRunningHeaderParagraph([pageImage(content.frameImage,'frame-image','页框','页面四周的装饰页框')])]})};
    }
    if(kind==='body'&&enableRunningText&&!runningHeaderPlaced){
      runningHeaderPlaced=true;
      return {default:new Header({children:[makeRunningHeaderParagraph()]})};
    }
    return undefined;
  };
  function addSection(children:ConstructorParameters<typeof Document>[0]["sections"][number]["children"],kind:'cover'|'preliminary'|'body',restart?:number){
    sectionKinds.push(kind==='body'&&options.part==='appendix'?'appendix':kind);
    sectionHeaderRole.push(kind);
    const headers=sectionHeader(kind);
    sections.push({...(headers?{headers}:{}),properties:{type:SectionType.NEXT_PAGE,page:{...page,...(kind==='cover'||!options.numberPages?{}:{pageNumbers:{formatType:kind==='preliminary'?NumberFormat.UPPER_ROMAN:NumberFormat.DECIMAL,...(restart===undefined?{}:{start:restart})}})}},footers:{default:kind==='cover'||!options.numberPages?new Footer({children:[]}):footer()},children});
  }
  const title=()=>new Paragraph({style:'Title',children:textRuns(TextRun,normalizeAcademicPunctuation(content.title),{...bodyRun,size:32,sizeComplexScript:32,bold:true})});
  const coverEyebrowText=confirmedCompetitionName
    ?(options.part==='appendix'?`${confirmedCompetitionName} · 独立附录卷`:confirmedCompetitionName)
    :'';
  const coverTeamSignature=confirmedTeamName?`参赛团队：${confirmedTeamName}`:'';
  if(options.includeCover&&content.coverImage){
    const rawCoverTitle=content.title.trim()||'专题调查报告';
    const coverAlt=sanitizeExportAltText(content.subtitle?`报告封面“${rawCoverTitle}——${content.subtitle}”`:`报告封面“${rawCoverTitle}”`,'调查研究报告封面');
    const embeddedCoverTitle=coverHasEmbeddedTitle(content.coverImage)||/(?:封面技能|题名字形在图中|图文一体)/u.test(content.coverImage.note);
    if(embeddedCoverTitle){
      // Integrated artwork with lettering drawn directly in the image: keep single empty paragraph.
      addSection([new Paragraph({...flush,spacing:{before:0,after:0,line:240},children:[pageImage(content.coverImage,'cover-image','封面',coverAlt)]})],'cover');
    }else{
      // Non-embedded editorial cover: print only confirmed competition/team metadata; omit them cleanly when absent.
      const coverBgImage=pageImage(content.coverImage,'cover-image','封面',coverAlt);
      const coverChildren:InstanceType<typeof Paragraph>[]=[
        ...(coverEyebrowText?[
          new Paragraph({
            ...flush,
            alignment:AlignmentType.CENTER,
            spacing:{before:240,after:260,line:280},
            children:[
              coverBgImage,
              ...textRuns(TextRun,coverEyebrowText,{font:font('黑体'),size:26,sizeComplexScript:26,color:'334155'}),
            ],
          }),
        ]:[]),
        new Paragraph({
          style:'ReportCoverTitle',
          spacing:{before:coverEyebrowText?240:760,after:180,line:420},
          children:[
            ...(coverEyebrowText?[]:[coverBgImage]),
            ...textRuns(TextRun,normalizeAcademicPunctuation(content.title),{font:font('黑体'),size:42,sizeComplexScript:42,bold:true,color:'0F172A'}),
          ],
        }),
        ...(content.subtitle?[
          new Paragraph({
            style:'ReportCoverSubtitle',
            spacing:{before:60,after:140,line:340},
            children:textRuns(TextRun,normalizeAcademicPunctuation(content.subtitle),{font:font('宋体'),size:26,sizeComplexScript:26,color:'1E293B'}),
          }),
        ]:[]),
        ...(coverTeamSignature?[
          new Paragraph({
            ...flush,
            alignment:AlignmentType.CENTER,
            spacing:{before:5200,after:0,line:300},
            children:textRuns(TextRun,coverTeamSignature,{font:font('宋体'),size:26,sizeComplexScript:26,color:'1E293B'}),
          }),
        ]:[]),
      ];
      addSection(coverChildren,'cover');
    }
    // The artwork is the whole page: no page frame is printed over it.
    sectionKinds[sectionKinds.length-1]='preliminary';
  }
  else if(options.includeCover){
    addSection([
      ...(coverEyebrowText?[
        new Paragraph({
          ...flush,
          alignment:AlignmentType.CENTER,
          spacing:{before:600,after:0,line:300},
          children:textRuns(TextRun,coverEyebrowText,{font:font('黑体'),size:26,sizeComplexScript:26,color:'334155'}),
        }),
      ]:[]),
      new Paragraph({style:'ReportCoverTitle',spacing:{before:coverEyebrowText?2600:4200,after:320,line:400},children:textRuns(TextRun,normalizeAcademicPunctuation(content.title))}),
      ...(content.subtitle?[new Paragraph({style:'ReportCoverSubtitle',children:textRuns(TextRun,normalizeAcademicPunctuation(content.subtitle))})]:[]),
      ...(coverTeamSignature?[
        new Paragraph({
          ...flush,
          alignment:AlignmentType.CENTER,
          spacing:{before:3800,after:0,line:300},
          children:textRuns(TextRun,coverTeamSignature,{font:font('宋体'),size:28,sizeComplexScript:28,color:'1E293B'}),
        }),
      ]:[]),
    ],'cover');
  }
  // Numbers come from the whole draft, so the main text and a separately exported appendix agree.
  const ctx:WordContext={labels:reportLabels(content.report),math:[],where:'',section:'',citations:cited.numbers};
  const exported=(kind:'figure'|'table')=>report.some(s=>(s.blocks??[]).some(b=>blockLabel(ctx.labels,s.id,b.id)?.kind===kind));
  let bodyStarted=false,tocInserted=false,preliminaryStarted=false;
  function toc(){
    if(!options.includeToc||tocInserted)return;
    const children:Array<ConstructorParameters<typeof Document>[0]["sections"][number]["children"][number]>=[new Paragraph({style:'ReportSpecialHeading',text:'目录'}),new TableOfContents('目录',{hyperlink:true,headingStyleRange:'1-3'})];
    if(exported('table'))children.push(new Paragraph({style:'ReportSpecialHeading',pageBreakBefore:true,text:'表目录'}),new TableOfContents('表目录',{hyperlink:true,stylesWithLevels:[new StyleLevel('表题',1)]}));
    // The list of figures starts a page of its own, as the contents and the list of tables do; all stay within the counted front matter.
    if(exported('figure'))children.push(new Paragraph({style:'ReportSpecialHeading',pageBreakBefore:true,text:'图目录'}),new TableOfContents('图目录',{hyperlink:true,stylesWithLevels:[new StyleLevel('图题',1)]}));
    addSection(children,'preliminary',preliminaryStarted?undefined:1);preliminaryStarted=true;tocInserted=true;
  }
  for(const section of report){
    const part=reportPart(section.title),preliminary=part==='abstract'&&!bodyStarted;
    if(!preliminary)toc();
    ctx.where=section.title||'未命名章节';ctx.section=section.id;
    const headingStyle=part==='abstract'||part==='references'?'ReportSpecialHeading':`Heading${reportHeadingLevel(section.title)||1}`;
    const children:Array<ConstructorParameters<typeof Document>[0]["sections"][number]["children"][number]>=[...(!options.includeCover&&!sections.length?[title()]:[]),new Paragraph({style:headingStyle,children:textRuns(TextRun,normalizeAcademicPunctuation(section.title||'未命名章节'))})];
    // A chapter heading followed directly by its first section has no body; do not emit a blank paragraph.
    const rawBodyLines=section.body?section.body.split(/\r\n|\r|\n/):[];
    const flowSegments=parseMarkdownFlowSegments(rawBodyLines);
    const hasMarkdownTableOrHeading=flowSegments.some(seg=>seg.kind==='table'||seg.kind==='heading');
    const generatedAppendix=part==='appendix'&&!section.blocks?.length&&/^appendix-(?:data|ai|claims)-[a-f0-9]{64}$/.test(section.id)&&!hasMarkdownTableOrHeading;
    const sectionBlocks=section.blocks??[];
    // Partition section.blocks into cohesive exhibit groups (exhibit + any immediately attached exhibit notes)
    // so each cited chart/table/formula weaves cleanly right after the first body paragraph referencing it.
    type BlockCluster={id:string;citeable:boolean;items:ReportBlock[];tokens:string[]};
    const clusters:BlockCluster[]=[];
    for(let bIdx=0;bIdx<sectionBlocks.length;bIdx++){
      const blk=sectionBlocks[bIdx];
      if(isExhibitNote(sectionBlocks,bIdx)&&clusters.length){
        clusters[clusters.length-1].items.push(blk);
        continue;
      }
      const citeable=blk.kind==='chart'||blk.kind==='table'||blk.kind==='formula';
      const tokens:string[]=[];
      if(citeable){
        const kindTag=blk.kind==='chart'?'图':blk.kind==='table'?'表':'式';
        tokens.push(`[[${kindTag}:${blk.id}]]`);
        const lbl=blockLabel(ctx.labels,section.id,blk.id);
        if(lbl?.reference){
          tokens.push(lbl.reference);
          const compactRef=lbl.reference.replace(/\s+/gu,'');
          if(compactRef!==lbl.reference)tokens.push(compactRef);
        }
      }
      clusters.push({id:blk.id,citeable,items:[blk],tokens});
    }
    const emittedClusters=new Set<number>();
    const sectionUsedResults:ResultSnapshot[]=[];
    const weaveCtx:WordContext={...ctx,usedResults:sectionUsedResults,deferNotes:true};
    const matchCitedClusters=(rawLine:string):number[]=>{
      if(!clusters.length||!rawLine.trim())return [];
      const normLine=normalizeAcademicPunctuation(rawLine);
      const compactLine=normLine.replace(/\s+/gu,'');
      const matched:number[]=[];
      for(let cIdx=0;cIdx<clusters.length;cIdx++){
        if(emittedClusters.has(cIdx))continue;
        const cl=clusters[cIdx];
        if(!cl.citeable||!cl.tokens.length)continue;
        if(cl.tokens.some(tok=>rawLine.includes(tok)||normLine.includes(tok)||compactLine.includes(tok))){
          matched.push(cIdx);
        }
      }
      return matched;
    };
    if(generatedAppendix){
      const records=section.body.split('\n\n');
      for(const [index,record] of records.entries()){
        const runs=[];
        for(const [i,line] of record.split('\n').entries()){
          if(i)runs.push(new TextRun({break:1}));
          runs.push(...await richRuns(line,ctx));
        }
        if(index===records.length-1&&section.source)runs.push(new TextRun({break:1}),...textRuns(TextRun,`来源 / 说明：${normalizeAcademicPunctuation(section.source)}`));
        children.push(new Paragraph({style:'ReportReference',children:runs}));
      }
    }else{
      const lastWritten=rawBodyLines.findLastIndex(line=>line.trim().length>0);
      const attachSource=part==='appendix'&&!!section.source&&!section.blocks?.length&&lastWritten>=0&&rawBodyLines[lastWritten].length<=500;
      const defaultProseStyle=part==='references'||(part==='appendix'&&/^appendix-(?:data|ai|claims)-[a-f0-9]{64}$/.test(section.id))?'ReportReference':'Normal';
      for(const seg of flowSegments){
        if(seg.kind==='heading'){
          children.push(new Paragraph({style:`Heading${seg.level}`,keepNext:true,keepLines:true,children:await richRuns(seg.text,ctx)}));
        }else if(seg.kind==='table'){
          children.push(await buildMarkdownBooktabsWordTable(seg,ctx));
        }else{
          const i=seg.lineIndex;
          const line=seg.line;
          const heading=part==='body'&&line.length<=100?reportHeadingLevel(line):null;
          // "关键词：" opens the keyword line in bold, as abstracts set it.
          const keywords=part==='abstract'?/^(关键词[:：])\s*/.exec(line):null;
          const bodyLine=part==='body'&&!heading&&!/写作提示/u.test(line)?smoothBodyMethodLead(line):line;
          const keepWithOptions=/^[○□]/.test(rawBodyLines[i+1]??'');
          // A questionnaire item stays on the page of the options printed under it.
          children.push(new Paragraph({style:heading?`Heading${heading}`:defaultProseStyle,...(keepWithOptions||attachSource&&i>=lastWritten?{keepNext:true}:{}),children:keywords?[new TextRun({text:keywords[1],bold:true,font:font('黑体')}),...await richRuns(line.slice(keywords[0].length),ctx)]:await richRuns(bodyLine,ctx)}));
          if(!heading&&!keepWithOptions&&sectionBlocks.length){
            const citedIndices=matchCitedClusters(line);
            for(const cIdx of citedIndices){
              emittedClusters.add(cIdx);
              children.push(...await wordBlocks(clusters[cIdx].items,content,renderSvg,weaveCtx));
            }
          }
        }
      }
    }
    if(part==='references')cited.order.forEach((entry,i)=>children.push(new Paragraph({style:'ReportReferenceItem',children:[new TextRun(`[${i+1}]\t`),...textRuns(TextRun,normalizeAcademicPunctuation(formatReference(entry)))]})));
    if(sectionBlocks.length){
      const remainingBlocks:ReportBlock[]=[];
      for(let cIdx=0;cIdx<clusters.length;cIdx++){
        if(!emittedClusters.has(cIdx))remainingBlocks.push(...clusters[cIdx].items);
      }
      if(remainingBlocks.length)children.push(...await wordBlocks(remainingBlocks,content,renderSvg,weaveCtx));
      const sectionNotePara=await buildSectionNoteParagraph(sectionUsedResults,ctx);
      if(sectionNotePara)children.push(sectionNotePara);
    }
    if(section.source&&!generatedAppendix)children.push(new Paragraph({style:'ReportSource',...(part==='appendix'&&section.source.length<=500?{keepLines:true}:{}),children:textRuns(TextRun,`来源 / 说明：${normalizeAcademicPunctuation(section.source)}`)}));
    if(preliminary){addSection(children,'preliminary',preliminaryStarted?undefined:1);preliminaryStarted=true;}
    else if(part==='body'&&bodyStarted){const index=sections.length-1;sections[index]={...sections[index],children:[...sections[index].children,...children]};}
    else {addSection(children,'body',bodyStarted?undefined:1);bodyStarted=true;}
  }
  if(!bodyStarted)toc();
  const doc=new Document({creator:'',lastModifiedBy:'',title:'',description:'',features:{updateFields:true},styles:{default:{document:{run:bodyRun,paragraph:bodyParagraph}},paragraphStyles:styles},sections});
  // Word's half-line spacing is a line-relative measure, not an approximation in points.
  // docx exposes twips but not beforeLines, so set this exact OOXML attribute after packing.
  const archive=await JSZip.loadAsync(await Packer.toArrayBuffer(doc));
  // Never stack VML reportFrame on top of a raster frameImage header.
  if(content.reportFrame&&!content.frameImage)await addFrameToWord(archive,content.reportFrame,sectionKinds);
  const rawSettingsXml=await archive.file('word/settings.xml')?.async('string');
  if(rawSettingsXml){
    let settingsXml=/<w:updateFields\b/.test(rawSettingsXml)
      ?rawSettingsXml.replace(/<w:updateFields(?:\s+[^>]*)?\/>/g,'<w:updateFields w:val="true"/>')
      :rawSettingsXml.replace(/(<w:compat\b|<\/w:settings>)/,'<w:updateFields w:val="true"/>$1');
    if(!/<w:themeFontLang\b/.test(settingsXml)){
      settingsXml=settingsXml.replace('</w:settings>','<w:themeFontLang w:val="en-US" w:eastAsia="zh-CN"/></w:settings>');
    }
    archive.file('word/settings.xml',settingsXml);
  }
  const rawFontTableXml=await archive.file('word/fontTable.xml')?.async('string');
  if(rawFontTableXml&&!/<w:font\s+w:name="宋体"/.test(rawFontTableXml)){
    const cjkFontEntries=[
      '<w:font w:name="宋体"><w:altName w:val="SimSun,Songti SC,Noto Serif CJK SC"/><w:charset w:val="86"/><w:family w:val="auto"/><w:pitch w:val="variable"/></w:font>',
      '<w:font w:name="黑体"><w:altName w:val="SimHei,Heiti SC,Noto Sans CJK SC"/><w:charset w:val="86"/><w:family w:val="auto"/><w:pitch w:val="variable"/></w:font>',
      '<w:font w:name="Times New Roman"><w:altName w:val="Liberation Serif,Nimbus Roman"/><w:charset w:val="00"/><w:family w:val="roman"/><w:pitch w:val="variable"/></w:font>',
    ].join('');
    const fontTableXml=/<\/w:fonts>/.test(rawFontTableXml)
      ?rawFontTableXml.replace('</w:fonts>',`${cjkFontEntries}</w:fonts>`)
      :rawFontTableXml.replace(/<w:fonts\b([^>]*)\/>/,`<w:fonts$1>${cjkFontEntries}</w:fonts>`);
    archive.file('word/fontTable.xml',fontTableXml);
  }
  const styleXml=await archive.file('word/styles.xml')!.async('string');
  archive.file('word/styles.xml',styleXml.replace(/<w:style\b[\s\S]*?<\/w:style>/g,block=>{
    // A style that sets its own space before (table text, captions, figures, notes, contents, the cover) states that
    // it is not line-relative: an inherited beforeLines would otherwise win over its points, as Word resolves them.
    const styleIdMatch=/w:styleId="([^"]+)"/.exec(block);
    const styleId=styleIdMatch?.[1]??'';
    if(!/^(?:Normal|ReportReference|ReportSpecialHeading|ReportCaption|Heading[1-5])$/.test(styleId)){
      return block.replace(/<w:spacing\b([^>]*\sw:before="[^"]*"[^>]*)\/>/,(_match,attrs:string)=>`<w:spacing${attrs} w:beforeLines="0"/>`);
    }
    const beforeLines=styleId==='Heading1'?100:styleId==='Heading2'?80:50;
    return block.replace(/<w:spacing\b([^>]*)\/>/,(_match,attrs:string)=>`<w:spacing${attrs.replace(/\s+w:before="[^"]*"/g,'')} w:beforeLines="${beforeLines}"/>`);
  }));
  // Restrict <w:noWrap/> strictly to short atomic cells (<= 8 visible chars, never wide [lo, hi] CI brackets).
  const shortNumericCellRe=/^(?:[−+-]?\d+(?:\.\d+)?(?:\*{1,3}|%)?|<0\.\d+\*{0,3}|—)$/u;
  // A paragraph that sets its own space before in points states that it is not line-relative, as its style would say.
  for(const name of Object.keys(archive.files).filter(n=>/^word\/(?:document|footer\d+|header\d+)\.xml$/.test(n))){
    let xml=await archive.file(name)!.async('string');
    xml=xml.replace(/<w:spacing\b(?![^>]*w:beforeLines)([^>]*\sw:before="[^"]*"[^>]*?)\/>/g,(_m,attrs:string)=>`<w:spacing${attrs} w:beforeLines="0"/>`);
    xml=xml.replace(/<w:fldChar\s+w:fldCharType="begin"\s*\/>/g,'<w:fldChar w:fldCharType="begin" w:dirty="true"/>');
    xml=ensureXmlDescr(xml,'docx');
    if(name==='word/document.xml'){
      // Propagate the shared headerReference (frameImage / running title) explicitly to every body/non-cover section
      // so WPS Writer and LibreOffice never drop page frames or running headers across section breaks.
      if(content.frameImage||(enableRunningText&&!content.reportFrame)){
        const sharedHeaderRef=/<w:headerReference\b[^>]*w:type="default"[^>]*\/>/.exec(xml)?.[0]??'';
        if(sharedHeaderRef){
          let secIdx=0;
          xml=xml.replace(/<w:sectPr\b([^>]*?)(?:\/>|>([\s\S]*?)<\/w:sectPr>)/g,(full,attrs:string,inside='')=>{
            const role=sectionHeaderRole[secIdx++]??'body';
            const shouldAttach=content.frameImage?role!=='cover':role==='body';
            if(!shouldAttach||/<w:headerReference\b/.test(inside))return full;
            return `<w:sectPr${attrs}>${sharedHeaderRef}${inside}</w:sectPr>`;
          });
        }
      }
      xml=xml.replace(
        /<w:sdtPr><w:alias w:val="(目录|表目录|图目录)"\/><\/w:sdtPr>/g,
        '<w:sdtPr><w:alias w:val="$1"/><w:docPartObj><w:docPartGallery w:val="Table of Contents"/><w:docPartUnique/></w:docPartObj></w:sdtPr>',
      );
      xml=xml.replace(/<w:tbl>[\s\S]*?<\/w:tbl>/g,(tblXml)=>{
        if(tblXml.includes('ReportEquation')||tblXml.includes('<w:tblHeader'))return tblXml;
        const trMatches=tblXml.match(/<w:tr[\s>]/g);
        if(!trMatches||trMatches.length<2)return tblXml;
        return tblXml.replace(/<w:tr(\s[^>]*)?>([\s\S]*?)<\/w:tr>/,(firstRow,trAttrs='',rowInner:string)=>
          /<w:trPr>/.test(rowInner)
            ?firstRow.replace('<w:trPr>','<w:trPr><w:tblHeader/>')
            :`<w:tr${trAttrs}><w:trPr><w:tblHeader/></w:trPr>${rowInner}</w:tr>`,
        );
      });
      // Keep short atomic numeric cells (<= 8 visible chars, excluding [lo, hi] CI brackets) on one line without blowing past A4 right margins.
      xml=xml.replace(/<w:tr[\s>][\s\S]*?<\/w:tr>/g,(rowXml)=>{
        if(rowXml.includes('<w:tblHeader/>'))return rowXml;
        return rowXml.replace(/<w:tc>([\s\S]*?)<\/w:tc>/g,(cellXml,inner:string)=>{
          if(inner.includes('<w:tc>')||inner.includes('<w:noWrap'))return cellXml;
          const rawTxt=[...inner.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map(m=>m[1]).join('').trim();
          const visibleTxt=rawTxt.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
          if(!visibleTxt||visibleTxt.length>8||/[\[\]]/.test(visibleTxt)||!shortNumericCellRe.test(visibleTxt))return cellXml;
          return cellXml.replace('<w:tcMar>','<w:noWrap/><w:tcMar>');
        });
      });
    }
    archive.file(name,xml);
  }
  if(ctx.math.length){
    // docx cannot write Office Math, so formulas travel as placeholder runs and are swapped in here.
    const documentXml=insertMath(await archive.file('word/document.xml')!.async('string'),ctx.math);
    if(documentXml.includes('§§OMML'))throw Error('公式写入失败，请检查公式后重试。');
    archive.file('word/document.xml',documentXml);
  }
    return new Blob([await archive.generateAsync({type:'arraybuffer',compression:'DEFLATE'})],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
}

export type DualVolumeDocxResult = {
  mainDocx: Blob;
  appendixDocx: Blob;
  mainFilename: string;
  appendixFilename: string;
};

export async function buildDualVolumeDocx(
  mainContent: DocxExportContent,
  appendixContent: DocxExportContent,
  inputOptions?: Partial<Omit<ReportFormatOptions, 'part'>>,
  renderSvg?: SvgPreviewRenderer,
  coverMetadata?: DocxCoverMetadata,
): Promise<DualVolumeDocxResult> {
  const mainMeta = extractTransientCoverMetadata(mainContent, coverMetadata);
  const appendixMeta = extractTransientCoverMetadata(appendixContent, coverMetadata);
  const sharedCoverMeta: DocxCoverMetadata = {
    competitionName: mainMeta.competitionName || appendixMeta.competitionName || undefined,
    teamName: mainMeta.teamName || appendixMeta.teamName || undefined,
  };
  const baseDefaults = mainMeta.cleanContent.reportFormat?.options ?? DEFAULT_REPORT_OPTIONS;
  const baseOptions = parseReportFormatOptions({
    part: 'main',
    includeCover: inputOptions?.includeCover ?? baseDefaults.includeCover,
    includeToc: inputOptions?.includeToc ?? baseDefaults.includeToc,
    firstLineChars: inputOptions?.firstLineChars ?? baseDefaults.firstLineChars,
    numberPages: inputOptions?.numberPages ?? baseDefaults.numberPages,
  });

  const mainDocx = await buildDocx(
    mainMeta.cleanContent,
    reportExportOptions(baseOptions, 'main'),
    renderSvg,
    sharedCoverMeta,
  );

  const appendixOnlySections = appendixMeta.cleanContent.report.filter(
    sec => reportPart(sec.title) === 'appendix',
  );
  const mainNonAppendixSections = mainMeta.cleanContent.report.filter(
    sec => reportPart(sec.title) !== 'appendix',
  );
  const baseSubtitle = normalizeAcademicPunctuation(appendixMeta.cleanContent.subtitle || mainMeta.cleanContent.subtitle || '').trim();
  const volumeLabel = '独立附录与可复现材料卷';
  const mergedSubtitle = baseSubtitle
    ? baseSubtitle.includes(volumeLabel)
      ? baseSubtitle
      : `${baseSubtitle} · ${volumeLabel}`.slice(0, 240)
    : volumeLabel;

  const canShareNumberingContext =
    mainNonAppendixSections.length + appendixOnlySections.length <= EDITOR_LIMITS.sections;
  const appendixExportContent: EditorContent = {
    ...(canShareNumberingContext ? mainMeta.cleanContent : appendixMeta.cleanContent),
    subtitle: mergedSubtitle,
    report: canShareNumberingContext
      ? [...mainNonAppendixSections, ...appendixOnlySections]
      : appendixOnlySections,
  };
  if (appendixExportContent.coverImage && coverHasEmbeddedTitle(appendixExportContent.coverImage)) {
    delete appendixExportContent.coverImage;
  }

  const appendixDocx = await buildDocx(
    appendixExportContent,
    reportExportOptions(baseOptions, 'appendix'),
    renderSvg,
    sharedCoverMeta,
  );

  const safeTitle = fileName(mainContent.title || appendixContent.title || '参赛调查报告');
  return {
    mainDocx,
    appendixDocx,
    mainFilename: `${safeTitle}_参赛调查报告正本卷.docx`,
    appendixFilename: `${safeTitle}_独立附录与可复现材料卷.docx`,
  };
}
export async function buildPptx(content: EditorContent, renderSvg?:SvgPreviewRenderer): Promise<Blob> {
  assertFindingReferences(content);
  content=parseEditorContent(content);
  await resolveFrameInk(figureInk(content));
  await validateQuality(content);
  const { default: PptxGenJS } = await import("pptxgenjs");
  const { default: JSZip } = await import("jszip");
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.author = ""; pptx.company = ""; pptx.subject = ""; pptx.title = cleanPptxPlainMultiline(normalizeAcademicPunctuation(content.title));
  pptx.theme = { headFontFace: "Microsoft YaHei", bodyFontFace: "Microsoft YaHei" };
  const reportInk = figureInk(content);
  const accent = (typeof reportInk === 'string' ? reportInk : reportInk.primary).slice(1);
  // PowerPoint uses the run language for Chinese punctuation and line breaking.
  const chineseText = { fontFace: "Microsoft YaHei", lang: "zh-CN" };
  const slideAltMaps: Map<string, string>[] = [];
  for (const [index, item] of content.slides.entries()) {
    const slide = pptx.addSlide();
    const altMap = new Map<string, string>();
    slideAltMaps.push(altMap);
    slide.background = { color: "FFFFFF" };
    if(item.objects!==undefined){
      const sources=await addQualityObjects(slide,pptx,item.objects,content,renderSvg,altMap);
      if(item.notes||sources)slide.addNotes(cleanPptxPlainMultiline([item.notes,sources].filter(Boolean).join("\n\n")));
      continue;
    }
    const accentName = `slide-${index + 1}-accent`;
    altMap.set(accentName, "幻灯片侧边装饰色条");
    slide.addShape(pptx.ShapeType.rect, { objectName: accentName, x: 0, y: 0, w: 0.15, h: 7.5, line: { transparency: 100 }, fill: { color: accent } });
    const cover = item.layout === "cover";
    const two = item.layout === "two-column";
    const cleanTitle = cleanPptxPlainMultiline(normalizeAcademicPunctuation(item.title));
    const titleName = `slide-${index + 1}-title`;
    altMap.set(titleName, sanitizeExportAltText(cleanTitle ? `幻灯片标题“${cleanTitle}”` : "幻灯片页面标题", "幻灯片页面标题"));
    slide.addText(cleanTitle, { ...chineseText, objectName: titleName, x: .65, y: cover ? 1.8 : .55, w: 12, h: cover ? 1.8 : 1.25, fontSize: cover ? 34 : 28, bold: true, color: accent, margin: 0, breakLine: false, fit: "shrink" });
    const bodyFontSize = cover ? 22 : 21;
    const bodyInput = pptxSlideRichText(item.body, { ...chineseText, fontSize: bodyFontSize, color: "263340" });
    const bodyName = `slide-${index + 1}-body`;
    altMap.set(bodyName, "幻灯片正文内容");
    slide.addText(bodyInput, { ...chineseText, objectName: bodyName, x: .68, y: cover ? 4 : 2.05, w: two ? 7.1 : 11.95, h: cover ? 2.4 : 4.55, fontSize: bodyFontSize, color: "263340", margin: 0, valign: "top", fit: "shrink", paraSpaceAfter: 14, lineSpacingMultiple: 1.25 });
    if (two) {
      const asideBgName = `slide-${index + 1}-aside-bg`;
      const asideName = `slide-${index + 1}-aside`;
      altMap.set(asideBgName, "幻灯片双栏对照底衬色块");
      altMap.set(asideName, "幻灯片侧栏补充说明");
      slide.addShape(pptx.ShapeType.rect, { objectName: asideBgName, x: 8.35, y: 2.05, w: 4.2, h: 4.55, line: { transparency: 100 }, fill: { color: "F0F4F6" } });
      const asideInput = pptxSlideRichText(item.aside, { ...chineseText, fontSize: 18, color: "34495E" });
      slide.addText(asideInput, { ...chineseText, objectName: asideName, x: 8.6, y: 2.3, w: 3.7, h: 4.05, fontSize: 18, color: "34495E", margin: 0, valign: "top", fit: "shrink" });
    }
    const pageNumName = `slide-${index + 1}-pagenum`;
    altMap.set(pageNumName, `第 ${index + 1} 页页码标识`);
    slide.addText(String(index + 1).padStart(2, "0"), { ...chineseText, objectName: pageNumName, x: 12, y: 7.02, w: .6, h: .22, fontSize: 10, color: "64748B", margin: 0, align: "right" });
    if (item.notes) slide.addNotes(cleanPptxPlainMultiline(item.notes));
  }
  const rawBuffer = await pptx.write({ outputType: "arraybuffer", compression: true }) as ArrayBuffer;
  const archive = await JSZip.loadAsync(rawBuffer);
  for (const name of Object.keys(archive.files)) {
    const m = /^ppt\/slides\/slide(\d+)\.xml$/.exec(name);
    if (!m) continue;
    const slideIndex = Number(m[1]) - 1;
    const slideXml = await archive.file(name)!.async("string");
    archive.file(name, ensureXmlDescr(slideXml, "pptx", slideAltMaps[slideIndex]));
  }
  return new Blob([await archive.generateAsync({ type: "arraybuffer", compression: "DEFLATE" })], { type: "application/vnd.openxmlformats-officedocument.presentationml.presentation" });
}
