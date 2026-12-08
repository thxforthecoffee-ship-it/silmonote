/* Weekly assignment validation and comparison: no network or write access. */
(function weeklyCore(root){
"use strict";
const GROUPS=[["듣기","1-17"],["대의 파악","18-24"],["세부 정보","25-28"],["어법·어휘","29-30"],["빈칸 추론","31-34"],["무관한 문장","35"],["글의 순서","36-37"],["문장 삽입","38-39"],["요약문","40"],["장문 독해 (41–42)","41-42"],["장문 독해 (43–45)","43-45"]];
function parse(v){
 const s=String(v??"").normalize("NFKC").replace(/[~～–—]/g,"-").replace(/번/g,"").trim();
 if(!s||!(/^\d{1,2}(?:\s*-\s*\d{1,2})?(?:(?:\s*[,/;]\s*|\s+)\d{1,2}(?:\s*-\s*\d{1,2})?)*$/).test(s))throw Error("문항 범위를 확인하세요. 예: 21-24,29-34");
 const a=new Set();for(const part of s.replace(/\s*-\s*/g,"-").split(/[,/;\s]+/)){const [n,m=n]=part.split("-").map(Number);if(n<1||m>45||m<n)throw Error("문항은 1~45번만 입력하세요.");for(let q=n;q<=m;q++)a.add(q);}
 return [...a].sort((a,b)=>a-b);
}
function compact(a){const v=[...new Set(a)].sort((a,b)=>a-b),s=[];for(let i=0;i<v.length;){let j=i;while(j+1<v.length&&v[j+1]===v[j]+1)j++;s.push(i===j?String(v[i]):v[i]+"–"+v[j]);i=j+1;}return s.join(", ");}
function kstDate(value=new Date()){const d=new Date(value);if(!Number.isFinite(d.getTime()))return "";const p=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Seoul",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(d).filter(x=>x.type!=="literal").map(x=>[x.type,x.value]));return p.year+"-"+p.month+"-"+p.day;}
function validDate(s){return /^\d{4}-\d{2}-\d{2}$/.test(s||"")&&Number.isFinite(Date.parse(s+"T00:00:00Z"))&&new Date(s+"T00:00:00Z").toISOString().slice(0,10)===s;}
function dateShift(s,days){if(!validDate(s))throw Error("날짜를 확인하세요.");const d=new Date(s+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);}
function sunday(s){return validDate(s)&&new Date(s+"T00:00:00Z").getUTCDay()===0;}
function nextSunday(s=kstDate()){const d=new Date(s+"T00:00:00Z");return dateShift(s,(7-d.getUTCDay())%7);}
function month(s){if(!validDate(s))throw Error("날짜를 확인하세요.");return s.slice(0,7)+"-01";}
function previousMonth(s){const d=new Date(month(s)+"T00:00:00Z");d.setUTCMonth(d.getUTCMonth()-1);return d.toISOString().slice(0,10);}
function normalizePlan(lines){
 if(typeof lines!=="string"||lines.length>3000)throw Error("풀이 전략을 확인하세요.");
 const rows=lines.trim().split(/\r?\n/).filter(x=>x.trim());if(!rows.length||rows.length>15)throw Error("1~15개 풀이 구간을 입력하세요.");
 let total=0;const seen=new Set(),steps=rows.map(row=>{const match=row.match(/^(.+?)\s*[|/]\s*(\d+(?:\.\d+)?)\s*(?:분)?\s*$/);if(!match)throw Error("한 줄에 문항 범위 / 배정 시간을 입력하세요. 예: 41-45 / 10");const qs=parse(match[1]),minutes=Number(match[2]);if(!(minutes>0&&minutes<=1440))throw Error("배정 시간은 양수여야 합니다.");for(const q of qs){if(seen.has(q))throw Error("풀이 구간에 중복 문항이 있습니다.");seen.add(q);}total+=minutes;return {range:compact(qs),minutes};});
 if(total>1440)throw Error("총 제한 시간은 1440분 이하여야 합니다.");
 return {scope:compact([...seen]),limit:Math.round(total*1e8)/1e8,steps,plan_text:steps.map(s=>s.range+" / "+s.minutes).join("\n")};
}
function signature(p){return JSON.stringify([p.scope,p.limit,p.steps.map(s=>[compact(parse(s.range)),s.minutes])]);}
function reportInfo(row){
 try{
 const m=row?.loss_main?.report_builder;if(!m||m.version!==1||!Array.isArray(m.scope)||!Array.isArray(m.wrong)||!Array.isArray(m.unanswered)||!m.scope.length)return null;
 const valid=a=>a.every(q=>Number.isInteger(q)&&q>=1&&q<=45)&&new Set(a).size===a.length;
 if(![m.scope,m.wrong,m.unanswered].every(valid))return null;const scope=new Set(m.scope),wrong=new Set(m.wrong),blank=new Set(m.unanswered);
 if([...wrong,...blank].some(q=>!scope.has(q))||[...wrong].some(q=>blank.has(q)))return null;
 const date=validDate(row.exam_date)&&row.exam_date_precision!=="month"?row.exam_date:row.created_at?kstDate(row.created_at):"";
 if(!date)return null;
 let sig=null;try{const p=normalizePlan((row.time_allocation||[]).map(r=>{if(r.planned===null||r.planned===undefined||r.planned==="")throw Error("no plan");return (r.page||r.range)+" / "+r.planned;}).join("\n"));if(p.scope===compact(m.scope)&&p.limit===Number(m.limit_minutes))sig=signature(p);}catch(_){}
 return {date,scope,wrong,blank,sig,created:row.created_at||"",title:row.exam_title||"",id:String(row.id??"")};
 }catch(_){return null;}
}
function rates(records,common){
 return GROUPS.map(([label,range])=>{const qs=parse(range).filter(q=>common.has(q));let n=0,c=0;for(const r of records)for(const q of qs){if(r.scope.has(q)){n++;if(!r.wrong.has(q)&&!r.blank.has(q))c++;}}return {label,n,c,rate:n?100*c/n:null};}).filter(r=>r.n>0||GROUPS.find(x=>x[0]===r.label)&&parse(GROUPS.find(x=>x[0]===r.label)[1]).some(q=>common.has(q)));
}
function compare(current,previous,rows,asOf=kstDate()){
 const p=normalizePlan(current.plan_text),q=previous?normalizePlan(previous.plan_text):null;
 const start=current.strategy_month,old=previous?.strategy_month;
 const match=(plan,m)=>rows.map(reportInfo).filter(r=>r&&r.sig===signature(plan)&&r.date>=m&&r.date<=asOf&&r.date.slice(0,7)===m.slice(0,7));
 const c=match(p,start),b=q?match(q,old):[];
 const common=new Set(parse(p.scope).filter(x=>!q||parse(q.scope).includes(x)));
 const cur=rates(c,common),prev=rates(b,common);
 return {changed:q?signature(p)!==signature(q):null,currentCount:c.length,previousCount:b.length,rows:cur.map((r,i)=>({label:r.label,current:r,previous:prev[i]||{n:0,c:0,rate:null}})),scope:compact([...common])};
}
const RULES=[[/일부|지역적인 예시|전체 주제/,"부분 정보와 전체 주제 구분"],[/단어|낱말|치환|Paraphrasing|어휘/,"핵심 표현·바꿔 쓴 표현 확인"],[/비교|마지막 판단|매력적 오답/,"선택지 끝까지 비교"],[/정답 근거|단서문|근거 문장/,"정답 근거 문장 확인"],[/역접|연결어|전개|흐름|지시어/,"연결어·지시어 및 글의 흐름 확인"],[/시간 부족|시간|서둘러/,"구간별 제한 시간 지키기"],[/확대 해석|상식|사견/,"지문 안의 근거만으로 판단"],[/해석|구문/,"핵심 문장 구조 확인"]];
function guidance(rows,notes,before){
 const reports=rows.map(reportInfo).filter(r=>r&&r.date<before).sort((a,b)=>b.date.localeCompare(a.date)||b.created.localeCompare(a.created));
 const recent=reports[0],weak=recent?rates([recent],recent.scope).filter(r=>r.n&&r.rate<100).sort((a,b)=>a.rate-b.rate||b.n-a.n).slice(0,2):[];
 const counters=new Map();
 for(const row of notes.filter(r=>{const d=validDate(r.test_date)?r.test_date:r.created_at?kstDate(r.created_at):"";return d&&d<before&&r.p1_result==="오답 (X)";}).sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))).slice(0,12)){
 const reasons=[row.p2_reasons_a,row.p2_reasons_b,row.p3_checks].flatMap(v=>Array.isArray(v)?v:[]).filter(x=>typeof x==="string");
 const hits=new Set();for(const s of reasons)for(const [re,label]of RULES)if(re.test(s))hits.add(label);
 for(const key of hits)counters.set(key,(counters.get(key)||0)+1);
 }
 return {weak,reasons:[...counters].sort((a,b)=>b[1]-a[1]).slice(0,2).map(([label,count])=>({label,count})),source:recent?recent.date:null};
}
const api={parse,compact,kstDate,validDate,dateShift,sunday,nextSunday,month,previousMonth,normalizePlan,signature,reportInfo,rates,compare,guidance};
if(typeof module==="object"&&module.exports)module.exports=api;else root.WeeklyCore=api;
})(typeof globalThis!=='undefined'?globalThis:this);
