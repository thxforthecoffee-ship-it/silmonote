/* Automatic report charts; no network calls or database writes. */
(function makeCharts(root){
'use strict';
const pct=(c,n)=>n?100*c/n:null;
const minute=v=>{if(v==null||String(v).trim()==='')return null;const s=String(v).trim().replace(/\s*분$/,'');if(!/^\d+(?:\.\d+)?$/.test(s))return null;const n=Number(s);return Number.isFinite(n)&&n>=0&&n<=1440?n:null;};
const limit=v=>{const n=minute(v);return n>0?n:70;};
const fmt=n=>n==null?'미기록':Number(n.toFixed(1))+'분';
const rate=n=>n==null?'자료 부족':Number(n.toFixed(1))+'%';
function existingRates(data,E){
 return E.domains.map(d=>{const a=E.assessed(E.lossForEdit(data,d.key)?.assessment,d.size);return {label:d.label,range:d.range,correct:a?.correct??0,incorrect:a?.incorrect??0,total:a?.total??0,rate:a?pct(a.correct,a.total):null};});
}
function times(rows,examLimit){
 const list=(Array.isArray(rows)?rows:[]).filter(r=>r&&typeof r==='object').map((r,i)=>({order:i+1,label:String(r.pageQuestion||r.page||r.question||r.range||'미지정 구간'),planned:minute(r.planned),actual:minute(r.time)})).filter(r=>r.label!=='미지정 구간'||r.planned!==null||r.actual!==null).map((r,i)=>({...r,order:i+1}));
 return {rows:list,limit:limit(examLimit),actualComplete:list.length>0&&list.every(r=>r.actual!==null),plannedComplete:list.length>0&&list.every(r=>r.planned!==null),actualTotal:list.reduce((s,r)=>s+(r.actual??0),0),plannedTotal:list.reduce((s,r)=>s+(r.planned??0),0)};
}
function training(input,E){
 const parse=(v,label)=>{const p=E.parseQuestions(v);if(!p.valid)throw Error(label+' 문항 번호를 확인하세요 (1~45, 쉼표·범위 사용).');return p.numbers;};
 const scope=parse(input.scope,'평가 대상'),wrong=parse(input.wrong,'오답'),blank=parse(input.blank,'미응답'),three=parse(input.three,'3점');
 if(!scope.length)throw Error('평가 대상 문항을 입력하세요.');
 const target=new Set(scope),w=new Set(wrong),b=new Set(blank),p3=new Set(three);
 if([...wrong,...blank,...three].some(q=>!target.has(q)))throw Error('오답·미응답·3점 문항은 평가 대상에 포함되어야 합니다.');
 if(wrong.some(q=>b.has(q)))throw Error('오답과 미응답에 같은 문항이 중복되어 있습니다.');
 const score=q=>p3.has(q)?3:2;
 const groups=[['듣기','1–17'],['대의 파악','18–24'],['세부 정보','25–28'],['어법·어휘','29–30'],['빈칸 추론','31–34'],['무관한 문장','35'],['글의 순서','36–37'],['문장 삽입','38–39'],['요약문','40'],['장문 독해','41–42'],['장문 독해','43–45']];
 const summarize=qs=>{let correct=0,incorrect=0,unanswered=0,earned=0,max=0,wrongLoss=0,blankLoss=0;for(const q of qs){const points=score(q);max+=points;if(w.has(q)){incorrect++;wrongLoss+=points;}else if(b.has(q)){unanswered++;blankLoss+=points;}else{correct++;earned+=points;}}return {correct,incorrect,unanswered,total:qs.length,earned,max,wrongLoss,blankLoss,rate:pct(correct,qs.length),answeredRate:pct(correct,correct+incorrect)};};
 return {...summarize(scope),excluded:Array.from({length:45},(_,i)=>i+1).filter(q=>!target.has(q)),scope,wrong,blank,groups:groups.map(([label,range])=>({label,range,...summarize(parse(range,label).filter(q=>target.has(q)))})).filter(d=>d.total)};
}
function el(doc,tag,cls,txt){const e=doc.createElement(tag);if(cls)e.className=cls;if(txt!=null)e.textContent=String(txt);return e;}
function bar(doc,host,value,cls){
 const track=el(doc,'div','rc-track');track.setAttribute('aria-hidden','true');const fill=el(doc,'span','rc-fill '+cls);fill.style.width=Math.max(0,Math.min(100,value))+'%';track.appendChild(fill);host.appendChild(track);
}
function renderRates(host,rows,trainingMode=false){
 const doc=host.ownerDocument;host.replaceChildren();
 if(!rows.some(r=>r.total)){host.appendChild(el(doc,'p','rc-note','확인된 정오답 수가 아직 없어 정답률을 산출하지 않았습니다.'));return;}
 host.appendChild(el(doc,'p','rc-note',trainingMode?'평가 대상 문항 기준 · 미응답은 분모에 포함하고 풀이 제외는 제외합니다.':'직접 입력한 정답·오답 기준 · 미풀이·미채점 문항 제외'));
 for(const r of rows){const row=el(doc,'div','rc-rate-row');const heading=el(doc,'div','rc-row-head');heading.append(el(doc,'span','',r.label+' ('+r.range+')'),el(doc,'strong','',rate(r.rate)));row.appendChild(heading);if(r.rate!=null)bar(doc,row,r.rate,'rc-correct');row.appendChild(el(doc,'div','rc-note',r.total?'정답 '+r.correct+' / 오답 '+r.incorrect+(trainingMode?' / 미응답 '+r.unanswered:'')+' · '+r.total+'문항':'자료 부족'));host.appendChild(row);}
}
function renderTimes(host,summary){
 const doc=host.ownerDocument;host.replaceChildren();
 if(!summary.rows.length){host.appendChild(el(doc,'p','rc-note','기록된 배정·소요 시간이 없습니다.'));return;}
 const max=Math.max(summary.limit,...summary.rows.flatMap(r=>[r.actual??0,r.planned??0]),1);
 host.appendChild(el(doc,'p','rc-note','제한 시간 '+fmt(summary.limit)+' · 배정 합계 '+(summary.plannedComplete?fmt(summary.plannedTotal):'부분 기록 '+fmt(summary.plannedTotal))+' · 실제 합계 '+(summary.actualComplete?fmt(summary.actualTotal):'부분 기록 '+fmt(summary.actualTotal))));
 for(const r of summary.rows){const row=el(doc,'div','rc-time-row');row.appendChild(el(doc,'div','rc-row-head',r.order+'. '+r.label));for(const [label,val,cls] of [['배정',r.planned,'rc-planned'],['실제',r.actual,'rc-actual']]){const line=el(doc,'div','rc-time-line');line.appendChild(el(doc,'span','rc-note',label));if(val!==null)bar(doc,line,100*val/max,cls);else line.appendChild(el(doc,'div','rc-missing','—'));line.appendChild(el(doc,'strong','',fmt(val)));row.appendChild(line);}host.appendChild(row);}
 if(summary.actualComplete){const diff=summary.limit-summary.actualTotal;host.appendChild(el(doc,'p','rc-note',diff<0?'제한 시간 초과 '+fmt(-diff):'남은 시간 '+fmt(diff)));}else host.appendChild(el(doc,'p','rc-note','실제 소요 시간이 모두 기록되지 않아 남은 시간을 확정하지 않습니다.'));
}
const api={minute,limit,times,training,existingRates,renderRates,renderTimes,rate,fmt};
if(typeof module==='object'&&module.exports)module.exports=api;else root.ReportCharts=api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
