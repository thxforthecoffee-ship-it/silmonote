(function ui(root){
"use strict";
const C=root.WeeklyCore,T=root.WeeklyTaskItems,$=id=>document.getElementById(id), mode=document.body.dataset.mode;
const client=root.supabase.createClient("https://eseybtzpccvlddpsgwgb.supabase.co","eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVzZXlidHpwY2N2bGRkcHNnd2diIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODQ1ODgxODgsImV4cCI6MjEwMDE2NDE4OH0.Is4V1cqZgt98NVH47CzhOwPliYWuI68SGm-KkDe5FLY");
root.AppAccess.watch(client);
let access=null, student=null, people=[], plans=[], tasks=[], materials=[], scores=[], notes=[], editing=null,busy=false,loading=false,epoch=0,loadedStudent=null,planEditor=null;
const fmt=n=>n==null?"—":Number(n.toFixed(1))+"%";
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;};
const button=(label,fn,cls)=>{const b=el("button",label,cls);b.type="button";b.addEventListener("click",fn);return b;};
const status=(message="",error=false)=>{$("status").textContent=message;$("status").classList.toggle("error",error);};
const fail=(e,feedback)=>{const message=e?.message||"처리하지 못했습니다. 다시 시도해 주세요.";status(message,true);const target=feedback||document.activeElement?.closest("form")?.querySelector("[data-feedback]")||$("taskFeedback");if(target){target.textContent=message;target.classList.add("error");}};
const trim=(id,max=200)=>{const v=$(id).value.trim();if(!v||v.length>max)throw Error("필수 입력을 확인하세요.");return v;};
async function check(admin=false){const a=await root.AppAccess.requireAccess(client,admin);if(access&&a.user.id!==access.user.id)throw Error("로그인 계정이 변경되었습니다.");root.AppAccess.assertCurrent(a.version);return a;}
function unwrap(r,label){if(r.error)throw Error(label+"에 실패했습니다. "+(r.error.code==="23505"?"이미 등록된 날짜 또는 자료입니다.":"권한 또는 연결을 확인해 주세요."));return r.data;}
async function list(table,owner,fields="*",key="student_id",order="created_at"){
 const all=[];for(let offset=0;offset<10000;offset+=250){let q=client.from(table).select(fields).eq(key,owner);if(table==="score_reports"||table==="notes")q=q.is("deleted_at",null);const rows=unwrap(await q.order(order,{ascending:false}).order(table==="weekly_student_plans"?"strategy_month":"id",{ascending:false}).range(offset,offset+249),"기록 조회");if(!Array.isArray(rows))throw Error("기록 형식을 확인해 주세요.");if(rows.some(r=>r[key]!==owner))throw Error("학생 조회 범위가 일치하지 않습니다.");all.push(...rows);if(rows.length<250)return all;}throw Error("기록이 많아 전체 집계를 완료하지 못했습니다.");
}
async function download(row){
 try{await check(mode==="admin");const blob=unwrap(await client.storage.from("weekly-study-pdfs").download(row.material_path),"PDF 다운로드");if(!blob)throw Error("첨부 파일을 찾을 수 없습니다.");const u=URL.createObjectURL(blob),a=el("a");a.href=u;a.download=row.material_name||"교재.pdf";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000);}catch(e){fail(e);}
}
function panel(title){const p=el("section",undefined,"panel");p.append(el("h2",title));return p;}
function item(title,detail,actions=[]){const d=el("div",undefined,"item"),t=el("div",undefined,"item-text");t.append(el("strong",title),el("p",detail,"muted"));d.append(t,...actions);return d;}
function appendPlan(host,p){const grid=el("div",undefined,"strategy");p.steps.forEach((step,i)=>{const r=el("div",undefined,"step");r.append(el("span",String(i+1).padStart(2,"0")),el("strong",step.range+"번"),el("strong",step.minutes+"분"));grid.append(r);});host.append(grid);}
function comparison(host,current,previous,asOf=C.kstDate()){
 host.replaceChildren();if(!current){host.append(el("p","등록된 월간 전략이 없습니다.","muted"));return;}
 const result=C.compare(current,previous,scores,asOf);
 if(previous)host.append(el("p",(result.changed?"전략 변경":"동일 전략")+" · "+previous.strategy_month.slice(0,7)+" → "+current.strategy_month.slice(0,7),"muted"));
 else host.append(el("p",current.strategy_month.slice(0,7)+" · 이전 월 전략 미등록","muted"));
 host.append(el("p","비교 문항: "+(result.scope||"공통 문항 없음")+" · 이전 "+result.previousCount+"회 / 현재 "+result.currentCount+"회","muted"));
 if(previous&&result.changed){const detail=el("details");detail.append(el("summary","이전 풀이 전략"));appendPlan(detail,C.normalizePlan(previous.plan_text));host.append(detail);}
 const legend=el("div",undefined,"legend");if(previous)legend.append(el("span","이전 월","old"));legend.append(el("span","현재 월"));host.append(legend);
 if(!result.rows.length){host.append(el("p","비교할 공통 평가 문항이 없습니다.","muted"));return;}
 for(const r of result.rows){const line=el("div",undefined,"chart-row"),bars=el("div",undefined,"chart-pair"),values=el("div",undefined,"chart-pair");line.append(el("strong",r.label));
 for(const [value,old] of (previous?[[r.previous,true],[r.current,false]]:[[r.current,false]])){const bar=el("div",undefined,"chart-bar");bar.setAttribute("aria-label",(old?"이전 ":"현재 ")+fmt(value.rate)+" ("+value.c+"/"+value.n+")");if(value.rate!==null){const fill=el("span",undefined,"chart-fill"+(old?" old":""));fill.style.width=value.rate+"%";bar.append(fill);}bars.append(bar);values.append(el("span",fmt(value.rate)+" · "+value.c+"/"+value.n,"chart-value"));}
 line.append(bars,values);host.append(line);}
 host.append(el("p","배정 시간·풀이 순서·평가 범위가 일치하는 기록만 집계 · 미응답 포함 · 시험일 미입력 시 제출일 기준","muted"));
}
function renderTask(){
 const host=$("taskDetail");host.replaceChildren();const task=tasks.find(r=>r.id===$("taskSelect").value);
 if(!task){$("taskEmpty").hidden=false;$("taskEmpty").textContent="이번 주 등록된 과제가 없습니다.";return;}$("taskEmpty").hidden=true;
 const plan=plans.find(p=>p.strategy_month===task.strategy_month);
 const p=panel(task.title);p.append(el("p",task.release_sunday+" ~ "+C.dateShift(task.release_sunday,6),"date"));if(task.material_path)p.append(item(task.material_name,"모의고사 PDF",[button("다운로드",()=>download(task),"primary")]));else p.append(el("p","모의고사 PDF 미첨부","muted"));host.append(p);
 if(plan){const strategy=C.normalizePlan(plan.plan_text),p2=panel("풀이 전략 · "+strategy.limit+"분");appendPlan(p2,strategy);host.append(p2);}else{const p2=panel("풀이 전략");p2.append(el("p","아직 등록된 풀이 전략이 없습니다.","muted"));host.append(p2);}
 const guide=panel("과제"),g=C.guidance(scores,notes,task.release_sunday);
 const items=T.itemsFor(task),sum=T.summarize(items);
 guide.append(el("p","강사 확인 "+sum.done+" / "+sum.total+"개","muted"));
 for(const entry of items)guide.append(taskCheckRow(entry,{readOnly:true}));
 if(g.reasons.length||g.weak.length){
  const details=el("div",undefined,"task-reference");details.append(el("h3","학습 참고"));
  for(const r of g.reasons)details.append(el("p",r.label+" · 오답노트 "+r.count+"건","muted"));
  for(const r of g.weak)details.append(el("p",r.label+" "+fmt(r.rate)+" ("+r.c+"/"+r.n+")","muted"));guide.append(details);
 }
 host.append(guide);
 if(plan){const prev=plans.find(p=>p.strategy_month===C.previousMonth(plan.strategy_month)),p3=panel("월별 유형별 정답률");comparison(p3,plan,prev);host.append(p3);}
}
function renderMaterials(host,rows){host.replaceChildren();if(!rows.length){host.append(el("p","등록된 교재가 없습니다.","muted"));return;}for(const m of rows)host.append(item(m.title,m.release_date+" · "+m.material_name,[button("다운로드",()=>download(m))]));}
const zoomLabel=s=>({pending:"신청 접수",confirmed:"확인 완료",closed:"종료"})[s]||s;
async function studentZoom(){const rows=await list("weekly_zoom_requests",access.user.id);await check();const host=$("zoomList");host.replaceChildren();if(!rows.length)host.append(el("p","신청 내역이 없습니다.","muted"));for(const r of rows)host.append(item(r.preferred_at,zoomLabel(r.status)+(r.message?" · "+r.message:"")));}
async function guard(action,feedback){if(busy||loading){status("학생 기록을 불러오는 중이거나 저장 중입니다.",true);return;}busy=true;document.querySelectorAll("[data-feedback]").forEach(n=>{n.textContent="";n.classList.remove("error");});const buttons=[...document.querySelectorAll("button,input,select,textarea")];const states=buttons.map(b=>b.disabled);buttons.forEach(b=>b.disabled=true);status("처리 중…");try{await action();}catch(e){fail(e,feedback);}finally{busy=false;buttons.forEach((b,i)=>b.disabled=states[i]);if(mode==="admin"){if(!editing)$("taskDate").disabled=false;planEditor?.controls();}}}
async function loadStudent(){const tab=new URLSearchParams(location.search).get("tab")||"task";const owner=access.user.id;$("workspace").hidden=false;if(tab==="zoom"){$("zoomPanel").hidden=false;await studentZoom();$("zoomForm").addEventListener("submit",e=>{e.preventDefault();guard(async()=>{await check();const preferred_at=trim("zoomTime"),message=$("zoomMessage").value.trim();unwrap(await client.from("weekly_zoom_requests").insert({student_id:owner,preferred_at,message}),"줌강의 신청");$("zoomForm").reset();await studentZoom();status("신청했습니다.");});});}else if(tab==="materials"){$("materialsPanel").hidden=false;const rows=await list("weekly_student_materials",owner,"*","student_id","release_date");await check();renderMaterials($("materialList"),rows);}else{$("taskPanel").hidden=false;[plans,tasks,scores,notes]=await Promise.all([list("weekly_student_plans",owner,"*","student_id","strategy_month"),list("weekly_student_tasks",owner,"*","student_id","release_sunday"),list("score_reports",owner,"*","user_id"),list("notes",owner,"*","user_id")]);await check();const t=$("taskSelect");t.replaceChildren(el("option","이번 주 과제 없음"));t.firstChild.value="";for(const task of tasks){const o=el("option",task.release_sunday+" · "+task.title);o.value=task.id;t.append(o);}const today=C.kstDate(),current=tasks.find(x=>x.release_sunday<=today&&C.dateShift(x.release_sunday,6)>=today);t.value=current?.id||tasks[0]?.id||"";t.addEventListener("change",renderTask);renderTask();}}
async function approvedPeople(){const all=[];for(let n=0;n<10000;n+=250){const r=unwrap(await client.from("profiles").select("id,name,is_approved").eq("is_approved",true).order("name").order("id").range(n,n+249),"학생 목록 조회");all.push(...r.filter(x=>x.id!==access.user.id));if(r.length<250)return all;}throw Error("학생 목록 범위를 확인하세요.");}
function currentPlanLocked(){const month=$("planMonth").value+"-01";return plans.some(p=>p.strategy_month===month)&&tasks.some(t=>t.strategy_month===month&&t.release_sunday<=C.kstDate());}
function drawPlan(){const month=$("planMonth").value+"-01";if(!C.validDate(month))throw Error("적용 월을 확인하세요.");const p=plans.find(x=>x.strategy_month===month),prev=plans.find(x=>x.strategy_month===C.previousMonth(month));planEditor.setPlan(p?.plan_text||"",{isLocked:currentPlanLocked(),previousText:prev?.plan_text||null});comparison($("adminCompare"),p,prev);}
function clearTask(){editing=null;$("taskDate").disabled=false;$("taskDate").value=C.dateShift(C.kstDate(),-new Date(C.kstDate()+"T00:00:00Z").getUTCDay());$("taskTitle").value="";$("taskPdf").value="";setTaskRows([]);$("fileHint").textContent="선택 사항 · PDF 최대 20MB";}
function editTask(t){editing=t;$("taskDate").value=t.release_sunday;$("taskDate").disabled=true;$("taskTitle").value=t.title;setTaskRows(T.itemsFor(t));$("taskPdf").value="";$("fileHint").textContent=t.material_name?"현재: "+t.material_name+" · 변경 시 새 PDF 선택":"미첨부 · PDF 추가 가능";$("taskForm").scrollIntoView({block:"center",behavior:"smooth"});}
function addTaskRow(entry={id:null,text:""}){
 const host=$("taskRows");if(host.children.length>=T.MAX){fail(Error("최대 50개의 과제를 등록할 수 있습니다."),$("taskFeedback"));return;}
 const row=el("div",undefined,"task-edit-row");row.dataset.itemId=entry.id||"";
 const input=el("textarea");input.rows=2;input.maxLength=1000;input.placeholder="예: 월요일 21–23번 심화 오답노트";input.value=entry.text;input.setAttribute("aria-label","개별 과제 내용");
 const remove=button("삭제",()=>{if(busy)return;row.remove();if(!host.children.length)addTaskRow();},"task-remove");
 row.append(input,remove);host.append(row);return input;
}
function setTaskRows(entries){const host=$("taskRows");host.replaceChildren();for(const entry of entries)addTaskRow(entry);if(!entries.length)addTaskRow();}
function readTaskRows(){return [...$("taskRows").children].map(r=>({id:r.dataset.itemId||null,text:r.querySelector("textarea").value}));}
function taskCheckRow(entry,{readOnly=false,future=false,onChange}={}){
 const row=el("label",undefined,"task-check-row"),box=el("input"),text=el("span",entry.text,"task-check-text");
 box.type="checkbox";box.checked=entry.completed===true;box.disabled=readOnly||future;
 box.setAttribute("aria-label",entry.text+" · "+(entry.completed?"이행 완료":"미확인"));
 if(!readOnly)box.addEventListener("change",()=>onChange(box));
 row.append(text,box);return row;
}
async function changeCompletion(task,id,box){
 if(busy||loading){box.checked=T.itemsFor(task).find(x=>x.id===id)?.completed===true;return;}
 const desired=box.checked,owner=selected(),items=T.itemsFor(task);
 box.checked=items.find(x=>x.id===id)?.completed===true;
 await guard(async()=>{
  if(task.student_id!==owner||task.release_sunday>C.kstDate())throw Error("공개된 해당 학생 과제만 확인할 수 있습니다.");
  const next=T.updateItem(items,id,desired),sum=T.summarize(next);
  await check(true);
  const saved=unwrap(await client.from("weekly_student_tasks").update({task_items:next,completed:sum.total>0&&sum.done===sum.total}).eq("id",task.id).eq("student_id",owner).eq("task_revision",task.task_revision).select("*").maybeSingle(),"이행 여부 저장");
  if(!saved)throw Error("과제가 변경되었습니다. 새로고침 후 다시 확인해 주세요.");
  await check(true);Object.assign(task,saved);drawTasks();status("과제 이행 여부를 저장했습니다.");$("completionFeedback").textContent="저장 완료";
 },$("completionFeedback"));
}
function drawTasks(){
 const host=$("taskList");host.replaceChildren();
 const released=tasks.filter(t=>t.release_sunday<=C.kstDate()),all=released.flatMap(t=>T.itemsFor(t)),sum=T.summarize(all);
 $("completionSummary").textContent="공개 과제 "+sum.total+"개 · 이행 완료 "+sum.done+"개 · 미확인 "+(sum.total-sum.done)+"개";
 if(!tasks.length){host.append(el("p","등록된 과제가 없습니다.","muted"));return;}
 for(const t of tasks){
  const future=t.release_sunday>C.kstDate(),entries=T.itemsFor(t),progress=T.summarize(entries),group=el("section",undefined,"task-group");
  group.append(item(t.title,t.release_sunday+" · "+(future?"예약":"공개")+" · "+progress.done+"/"+progress.total+"개 확인",[
   ...(t.material_path?[button("PDF",()=>download(t))]:[]),button("수정",()=>editTask(t))
  ]));
  for(const entry of entries)group.append(taskCheckRow(entry,{future,onChange:box=>changeCompletion(t,entry.id,box)}));
  host.append(group);
 }
}
async function fetchAdminStudent(owner){const ticket=++epoch;loading=true;loadedStudent=null;$("studentAdmin").hidden=true;if(!owner){loading=false;return;}try{await check(true);const values=await Promise.all([list("weekly_student_plans",owner,"*","student_id","strategy_month"),list("weekly_student_tasks",owner,"*","student_id","release_sunday"),list("weekly_student_materials",owner,"*","student_id","release_date"),list("score_reports",owner,"*","user_id"),list("notes",owner,"*","user_id")]);await check(true);if(ticket!==epoch||owner!==student)return;[plans,tasks,materials,scores,notes]=values;loadedStudent=owner;$("studentAdmin").hidden=false;drawPlan();clearTask();drawTasks();renderMaterials($("adminMaterials"),materials);}finally{if(ticket===epoch)loading=false;}}
async function upload(file){if(!file||!file.size||file.size>20*1024*1024||!(/\.pdf$/i).test(file.name))throw Error("20MB 이하 PDF 파일을 선택하세요.");const bytes=new Uint8Array(await file.slice(0,5).arrayBuffer());if(String.fromCharCode(...bytes)!=="%PDF-")throw Error("올바른 PDF 파일을 선택하세요.");const a=await check(true),path=a.user.id+"/"+crypto.randomUUID()+".pdf";unwrap(await client.storage.from("weekly-study-pdfs").upload(path,file,{contentType:"application/pdf",upsert:false,cacheControl:"60"}),"파일 업로드");return {material_path:path,material_name:file.name.slice(0,200)};}
async function refreshAdminZoom(){await check(true);const rows=unwrap(await client.from("weekly_zoom_requests").select("*").order("created_at",{ascending:false}).order("id",{ascending:false}).limit(100),"신청 목록 조회");await check(true);const host=$("adminZoom");host.replaceChildren();if(!rows.length)host.append(el("p","신청 내역이 없습니다.","muted"));for(const r of rows){const name=people.find(x=>x.id===r.student_id)?.name||"학생",buttons=[];for(const [s,l] of [["confirmed","확인"],["closed","종료"]])if(r.status!==s)buttons.push(button(l,()=>guard(async()=>{await check(true);const result=unwrap(await client.from("weekly_zoom_requests").update({status:s}).eq("id",r.id).select("id").maybeSingle(),"신청 상태 수정");if(!result)throw Error("신청 상태를 수정하지 못했습니다.");await refreshAdminZoom();status("상태를 저장했습니다.");})));host.append(item(name+" · "+r.preferred_at,zoomLabel(r.status)+(r.message?" · "+r.message:""),buttons));}}
function selected(){if(!student||student!==loadedStudent)throw Error("학생 선택을 확인하세요.");return student;}
async function loadAdmin(){
 people=await approvedPeople();await check(true);$("workspace").hidden=false;
 for(const p of people){const o=el("option",p.name||"이름 없음");o.value=p.id;$("studentSelect").append(o);}
 $("planMonth").value=C.kstDate().slice(0,7);$("materialDate").value=C.kstDate();
 planEditor=root.WeeklyPlanEditor.create({document,core:C,host:$("planRows"),preview:$("planPreview"),add:$("addPlanRow"),copy:$("copyPreviousPlan"),save:$("savePlan"),lockedNote:$("planLockedNote")});
 $("studentSelect").addEventListener("change",async()=>{student=$("studentSelect").value;status("기록 불러오는 중…");try{await fetchAdminStudent(student);status("");}catch(e){fail(e);}});
 $("planMonth").addEventListener("change",()=>{try{$("planFeedback").textContent="";drawPlan();}catch(e){fail(e,$("planFeedback"));}});
 $("clearTask").addEventListener("click",clearTask);
 $("addTaskRow").addEventListener("click",()=>{if(!busy)addTaskRow()?.focus();});
 $("planForm").addEventListener("submit",e=>{e.preventDefault();guard(async()=>{const owner=selected(),date=$("planMonth").value+"-01";if(!C.validDate(date))throw Error("적용 월을 확인하세요.");if(currentPlanLocked())throw Error("이미 공개된 월간 전략은 변경할 수 없습니다.");const plan=planEditor.read(),old=plans.find(x=>x.strategy_month===date);await check(true);
 let q=old?client.from("weekly_student_plans").update({plan_text:plan.plan_text}).eq("student_id",owner).eq("strategy_month",date):client.from("weekly_student_plans").insert({student_id:owner,strategy_month:date,plan_text:plan.plan_text});
 const saved=unwrap(await q.select("*").maybeSingle(),"월간 전략 저장");if(!saved)throw Error("이미 공개된 월간 전략은 변경할 수 없습니다.");plans=await list("weekly_student_plans",owner,"*","student_id","strategy_month");drawPlan();status("월간 전략을 저장했습니다.");$("planFeedback").textContent="저장 완료";},$("planFeedback"));});
 $("taskForm").addEventListener("submit",e=>{e.preventDefault();guard(async()=>{const owner=selected(),date=$("taskDate").value,title=trim("taskTitle"),month=C.month(date),prepared=T.prepare(readTaskRows(),editing,title);if(!C.sunday(date))throw Error("일요일을 선택하세요. 이번 주 일요일은 즉시 공개됩니다.");if(!editing&&tasks.some(t=>t.release_sunday===date))throw Error("이미 해당 일요일 과제가 있습니다. 목록에서 수정하세요.");const file=$("taskPdf").files[0],material=file?await upload(file):editing?{material_path:editing.material_path,material_name:editing.material_name}:null;await check(true);const values={title,instruction:prepared.instruction,task_items:prepared.task_items,...(material||{material_path:null,material_name:null})};let q=editing?client.from("weekly_student_tasks").update({...values,completed:prepared.completed}).eq("student_id",owner).eq("id",editing.id).eq("task_revision",editing.task_revision):client.from("weekly_student_tasks").insert({student_id:owner,release_sunday:date,strategy_month:month,...values});const saved=unwrap(await q.select("id").maybeSingle(),"과제 예약 저장");if(!saved)throw Error("과제가 변경되었습니다. 새로고침 후 다시 확인해 주세요.");tasks=await list("weekly_student_tasks",owner,"*","student_id","release_sunday");clearTask();drawTasks();planEditor?.setLocked(currentPlanLocked());status(date<=C.kstDate()?"과제를 저장했습니다. 학생에게 공개되었습니다.":"과제를 저장했습니다. "+date+" 일요일부터 공개됩니다.");$("taskFeedback").textContent=date<=C.kstDate()?"저장 완료 · 학생에게 공개됨":"저장 완료 · "+date+" 공개 예정";});});
 $("materialForm").addEventListener("submit",e=>{e.preventDefault();guard(async()=>{const owner=selected(),title=trim("materialTitle"),date=$("materialDate").value;if(!C.validDate(date))throw Error("공개일을 확인하세요.");const material=await upload($("materialPdf").files[0]);await check(true);unwrap(await client.from("weekly_student_materials").insert({student_id:owner,title,release_date:date,...material}),"교재 등록");materials=await list("weekly_student_materials",owner,"*","student_id","release_date");$("materialForm").reset();$("materialDate").value=C.kstDate();renderMaterials($("adminMaterials"),materials);status("교재를 등록했습니다.");});});
 $("refreshZoom").addEventListener("click",()=>guard(async()=>{await refreshAdminZoom();status("");}));await refreshAdminZoom();
}
async function init(){try{access=await check(mode==="admin");if(mode==="admin")await loadAdmin();else await loadStudent();status("");}catch(e){fail(e);}}
init();
})(window);
