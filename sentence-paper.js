// Personal exam booklets are parsed in memory. Never send the file or its text to the server.
(() => {
  'use strict';
  const libRoot = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@5.6.205/legacy/build/';
  function columns({w,h,a}) {
    return [0,1].map(side=>{
      const parts = a.filter(([x,y])=>Number(x >= w * (w===593 ? .485 : .5)) === side && y>h*.08 && y<h*.909)
        .sort((a,b)=>a[1]-b[1]);
      const lines = [];
      for (const item of parts) {
        let last = lines[lines.length-1];
        if (!last || item[1]-last.y>4) {
          last = {y:item[1],items:[]};
          lines.push(last);
        }
        last.items.push(item);
      }
      return lines.map(({items})=>{
        let end,line='';
        for (const [x,,width,s] of items.sort((a,b)=>a[0]-b[0])) {
          if (end != null) line += x-end>37 ? ' ____ ' : x-end>0.55 ? ' ' : '';
          end = x+width;
          line += s.replace(/[\ue9be-\ue9c2]/g,c=>'①②③④⑤'[c.charCodeAt(0)-0xe9be])
            .replace(/\udfa8/g,'’').replace(/[\ud800-\udfff]/g,' ');
        }
        return line.replace(/\u00ad/g,'-').trim();
      });
    });
  }
  const tidy = s=>s.replace(/\s+/g,' ').replace(/ +([.,?!:;])/g,'$1').trim();
  function extract(page,num) {
    const cols=columns(page);
    for (const [index,col] of cols.entries()) {
      const start=col.findIndex(l=>new RegExp('^'+num+'\\s*\\.').test(l));
      if (start<0) continue;
      let lines=col.slice(start);
      const stop=lines.findIndex((l,i)=>i>0 && /^(?:\[\s*)?\d{2}\s*(?:[.～~∼])/.test(l));
      if(stop>0) lines=lines.slice(0,stop);
      lines[0]=lines[0].replace(/^\d{2}\s*\.\s*/,'');
      if (/다음|가장|바로|것은|필자가/.test(lines[0])) {
        lines.shift();
        if (/것은|적절한|고르시오/.test(lines[0])) lines.shift();
      }
      if(index===0 && !lines.some(l=>l.includes('①')) && cols[1].some(l=>l.startsWith('①'))) {
        const next=cols[1].findIndex(l=>/^\d\d\./.test(l));
        if(next>0)lines.push(...cols[1].slice(0,next).filter(l=>!/^[0-9](?: [0-9])?$/.test(l)));
      }
      if(num>=31 && !lines.some(l=>l.includes('____'))) {
        const i=lines.findIndex(l=>/^[.,]/.test(l)||l==='because'||l==='in');
        if(i>0)lines[i]='____'+(/^[.,]/.test(lines[i])?'':' ')+lines[i];
      }
      const body=lines.join(' ').split(/[①②③④⑤]/);
      if (body.length!==6) continue;
      const choices=body.slice(1).map(s=>tidy(s.replace(/____/g,'')));
      let s=tidy(body[0].split(/\s*[*＊]/)[0].replace(/\[\s*3\s*점\s*\]/g,'').replace(/\b([a-z]{2,})- ([a-z])/g,'$1-$2'));
      if (num<31) s=tidy(s.replace(/____/g,''));
      return {s,choices};
    }
    return null;
  }
  function sentences(s) {
    return s.split(/(?<=[.!?]["”’)]?)\s+(?=["“‘'(A-Z0-9_])/).reduce((list,line)=>{
      const prev=list.at(-1);
      if(prev && /(?:\b[A-Z]|\b(?:Dr|Mr|Mrs|Prof|Ms|e\.g|i\.e|St))\.$/.test(prev)) list[list.length-1]+=' '+line;
      else list.push(line);
      return list;
    },[]);
  }

  // Compare the stem AND the ordered options. This rejects a different year,
  // a swapped even form, and PDFs where the text layer is incomplete.
  function signature({s,choices}) {
    const text = [s,...choices].map(t=>t.replace(/[^가-힣a-z0-9_]/gi,'').toLowerCase()).join('|');
    let check=0;
    for (const ch of text) check=(Math.imul(31,check)+ch.charCodeAt(0))>>>0;
    return text.length+'-'+check;
  }
  function unpack(item,raw) {
    const g=item.paper_guide;
    if (!raw || signature(raw)!==g.signature) return null;
    const restore = s => s.replace(/[a-zA-Z]+/g,word=>Object.hasOwn(g.spelling || {},word) ? g.spelling[word] : word);
    const lines=sentences(restore(raw.s));
    if (lines.length!==g.total || lines.findIndex(s=>s.includes('____'))+1!==(g.gap||0)) return null;
    const q = {...item, localLines:lines, choices:raw.choices.map(restore),context:[]};
    const get=n=>lines[n-1];
    q.reading = g.gap ? lines.slice(0,2) : g.focus.map(get);
    if (g.gap) {
      const positions=[g.gap-1,g.gap,g.gap+1].filter(get);
      q.context=positions.map(get);
      const extra=g.focus.filter(n=>!positions.includes(n)).map(n=>[n,get(n)]);
      q.clue_sentences={positions,extra,total:g.total,
        prompt:{ask:g.ask,predict:g.hint}};
    }
    return q;
  }
  const key=q=>q.year+':'+q.exam_code;
  let loaded=new Map(),activeKey;
  function clear() { loaded.clear(); activeKey=null; }
  function get(item) { return activeKey===key(item) ? loaded.get(item.number) : null; }
  async function open(file,items) {
    if (!items.length || file.size>40000000) throw Error('size');
    const pdfjs = await import(libRoot+'pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc=libRoot+'pdf.worker.min.mjs';
    const job=pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,
      enableXfa:false,disableFontFace:true,verbosity:0});
    const locked=new Promise((_,reject)=>{ job.onPassword=()=>reject(Error('locked')); });
    try {
      const doc=await Promise.race([job.promise,locked]), result=new Map();
      // A cover sheet may be present in only one edition.
      const pages=new Map();
      for (const item of items) {
        const p=item.paper_guide.page;
        for (const n of [p,p-1,p+1]) {
          if (n<1 || n>doc.numPages) continue;
          if(!pages.has(n)){
            const page=await doc.getPage(n);
            const [, ,w,h]=page.view;
            const content=await page.getTextContent({disableNormalization:true});
            const a=content.items.filter(t=>t.str?.trim()).map(t=>
              [+t.transform[4].toFixed(1),+(h-t.transform[5]).toFixed(1),+t.width.toFixed(1),t.str.trim()]);
            pages.set(n,{a,w,h});
          }
          const q=unpack(item,extract(pages.get(n),item.number));
          if(q){result.set(item.number,q);break;}
        }
      }
      if(!result.size) throw Error('mismatch');
      loaded=result;
      activeKey=key(items[0]);
      return result.size;
    } finally { await job.destroy(); }
  }
  const official='https://cdn2.kice.re.kr/27dae-suneung/27DaeSuneung_3.pdf';
  async function download(items) {
    const controller=new AbortController();
    const limit=setTimeout(()=>controller.abort(),13000);
    try {
      const result=await fetch(official,{credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal});
      if (!result.ok) throw Error('download');
      return open(await result.blob(),items);
    } finally { clearTimeout(limit); }
  }
  window.SentencePaper={official,get,open,download};
})();
