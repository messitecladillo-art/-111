'use client';

import {useState} from 'react';
import type {ResultSnapshot} from '@/lib/research-quality';
import {vosviewerFile} from '@/lib/cooccurrence-figure';

export default function VosviewerDownload({result}:{result:ResultSnapshot}) {
  const [error,setError]=useState('');
  function download() {
    try {
      const json=JSON.stringify(vosviewerFile(result));
      const url=URL.createObjectURL(new Blob([json],{type:'application/json;charset=utf-8'}));
      const a=document.createElement('a');
      a.href=url;
      a.download=result.title.replace(/[<>:"/\\|?*]/gu,'-')+'.vosviewer.json';
      a.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
      setError('');
    } catch(e) {
      setError(e instanceof Error?e.message:'网络数据暂时不可导出。');
    }
  }
  return <><button type="button" onClick={download}>导出 VOSviewer 网络文件</button>{error&&<span role="alert">{error}</span>}</>;
}
