/* Automatic report charts; no network calls or database writes. */
(function makeCharts(root){
'use strict';
const pct=(c,n)=>n?100*c/n:null;
const minute=v=>{if(v==null||String(v).trim()==='')return null;const s=String(v).trim().replace(/\s*분$/,'');if(!/^\d+(?:\.\d+)?$/.test(s))return null;const n=Number(s);return Number.isFinite(n)&&n>=0&&n<=1440?n:null;};
const limit=v=>{const n=minute(v);return n>0?n:70;};
const limitFromRows=rows=>limit((Array.isArray(rows)?rows:[]).find(r=>r&&minute(r.exam_limit)>0)?.exam_limit);
const fmt=n=>n==null?'미기록':Number(n.toFixed(1))+'분';
const rate=n=>n==null?'자료 부족':Number(n.toFixed(1))+'%';
function existingRates(data,E){
 return E.domains.map(d=>{const a=E.assessed(E.lossForEdit(data,d.key)?.assessment,d.size);return {label:d.label,range:d.range,correct:a?.correct??0,incorrect:a?.incorrect??0,total:a?.total??0,rate:a?pct(a.correct,a.total):null};});
}
function times(rows,examLimit){
 const list=(Array.isArray(rows)?rows:[]).filter(r=>r&&typeof r==='object').map((r,i)=>({order:i+1,label:String(r.pageQuestion||r.page||r.question||r.range||'미지정 구간'),planned:minute(r.planned),actual:minute(r.time),feel:String(r.feel||'')})).filter(r=>r.label!=='미지정 구간'||r.planned!==null||r.actual!==null).map((r,i)=>({...r,order:i+1}));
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
 const max=Math.max(...summary.rows.flatMap(r=>[r.actual??0,r.planned??0]),1);
 const anyPlanned=summary.rows.some(r=>r.planned!==null),anyActual=summary.rows.some(r=>r.actual!==null);
 const totalText=(complete,any,total)=>complete?fmt(total):any?'부분 기록 '+fmt(total):'미기록';
 host.appendChild(el(doc,'p','rc-note','제한 시간 '+fmt(summary.limit)+' · 배정 합계 '+totalText(summary.plannedComplete,anyPlanned,summary.plannedTotal)+' · 실제 합계 '+totalText(summary.actualComplete,anyActual,summary.actualTotal)));
 for(const r of summary.rows){const row=el(doc,'div','rc-time-row');row.appendChild(el(doc,'div','rc-row-head',r.order+'. '+r.label));for(const [label,val,cls] of [['배정',r.planned,'rc-planned'],['실제',r.actual,'rc-actual']]){if(label==='배정'&&!anyPlanned)continue;const line=el(doc,'div','rc-time-line');line.appendChild(el(doc,'span','rc-note',label));if(val!==null)bar(doc,line,100*val/max,cls);else line.appendChild(el(doc,'div','rc-missing','—'));line.appendChild(el(doc,'strong','',fmt(val)));row.appendChild(line);}host.appendChild(row);}
 if(summary.actualComplete){const diff=summary.limit-summary.actualTotal;host.appendChild(el(doc,'p','rc-note',diff<0?'제한 시간 초과 '+fmt(-diff):'남은 시간 '+fmt(diff)));}else host.appendChild(el(doc,'p','rc-note','실제 소요 시간이 모두 기록되지 않아 남은 시간을 확정하지 않습니다.'));
}
function renderStudentPrint(host,data,E){
 const doc=host.ownerDocument;host.replaceChildren();
 const rates=existingRates(data,E),clock=times(data.time_allocation,limitFromRows(data.time_allocation));
 const page=(number,title)=>{const p=el(doc,'section','rc-print-page');p.appendChild(el(doc,'p','rc-print-kicker','실모기록  /  학생용 영어 분석 리포트  ·  '+number));p.appendChild(el(doc,'h1','rc-print-title',title));p.appendChild(el(doc,'p','rc-note',[data.exam_title||'모의고사',data.user_name,data.exam_date].filter(Boolean).join('  ·  ')));host.appendChild(p);return p;};
 const panel=(p,title)=>{const box=el(doc,'section','rc-panel');box.appendChild(el(doc,'h2','',title));p.appendChild(box);return box;};
 const p1=page('01','성취도 분석');
 const kpis=el(doc,'div','rc-kpis');for(const [label,value] of [['원점수',data.real_score==null||data.real_score===''?'미기록':data.real_score+'점'],['영어 등급',data.real_grade?data.real_grade+'등급':'미기록'],['확인 문항',rates.reduce((n,r)=>n+r.total,0)+'문항']]){const k=el(doc,'div','rc-kpi');k.append(el(doc,'span','rc-note',label),el(doc,'strong','',value));kpis.appendChild(k);}p1.appendChild(kpis);
 const ratePanel=panel(p1,'영역별 정답률'),rateHost=el(doc,'div');ratePanel.appendChild(rateHost);renderRates(rateHost,rates);
 const weak=rates.filter(r=>r.total&&r.incorrect>0).sort((a,b)=>a.rate-b.rate||b.incorrect-a.incorrect).slice(0,2);
 if(weak.length){const box=panel(p1,'우선 복습할 영역');for(const w of weak){const d=E.domains.find(d=>d.label===w.label);box.appendChild(el(doc,'p','rc-print-text',w.label+' · 확인 '+w.total+'문항 중 오답 '+w.incorrect+'문항. '+(d?.plan||'')));}box.appendChild(el(doc,'p','rc-note','확인된 문항을 기준으로 제안한 복습 순서입니다.'));}
 const p2=page('02','시험 운영 및 다음 학습');
 const timePanel=panel(p2,'구간별 시간 배분'),timeHost=el(doc,'div');timePanel.appendChild(timeHost);renderTimes(timeHost,clock);
 const feedback=panel(p2,'학습 피드백');
 for(const [label,value] of [['한 줄 총평',data.one_line_review],['어려웠던 문항',data.hard_questions],['다음 회차 목표',data.next_goal],['강사 피드백',data.feedback]])if(typeof value==='string'&&value.trim()){feedback.appendChild(el(doc,'h3','rc-print-label',label));feedback.appendChild(el(doc,'p','rc-print-text',value));}
 if(feedback.children.length===1)feedback.appendChild(el(doc,'p','rc-note','아직 작성된 학습 피드백이 없습니다.'));
 const reasons=E.domains.map(d=>({label:d.label,loss:E.lossForEdit(data,d.key)})).filter(r=>r.loss&&r.loss.reason&&String(r.loss.reason).trim());
 if(reasons.length){const box=panel(p2,'유형별 오답 원인');for(const r of reasons){box.appendChild(el(doc,'h3','rc-print-label',r.label+(r.loss.nums?' · '+r.loss.nums+'번':'')));box.appendChild(el(doc,'p','rc-print-text',r.loss.reason));}}
}
const api={minute,limit,limitFromRows,times,training,existingRates,renderRates,renderTimes,renderStudentPrint,rate,fmt};
if(typeof module==='object'&&module.exports)module.exports=api;else root.ReportCharts=api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
