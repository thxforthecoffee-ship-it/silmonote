(function ui(root){
"use strict";
const C=root.WeeklyCore,$=id=>document.getElementById(id), mode=document.body.dataset.mode;
const client=root.supabase.createClient("https://eseybtzpccvlddpsgwgb.supabase.co","eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVzZXlidHpwY2N2bGRkcHNnd2diIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODQ1ODgxODgsImV4cCI6MjEwMDE2NDE4OH0.Is4V1cqZgt98NVH47CzhOwPliYWuI68SGm-KkDe5FLY");
root.AppAccess.watch(client);
let access=null, student=null, people=[], plans=[], tasks=[], materials=[], scores=[], notes=[], editing=null,busy=false,loading=false,epoch=0,loadedStudent=null;
const fmt=n=>n==null?"—":Number(n.toFixed(1))+"%";
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;};
const button=(label,fn,cls)=>{const b=el("button",label,cls);b.type="button";b.addEventListener("click",fn);return b;};
const status=(message="",error=false)=>{$("status").textContent=message;$("status").classList.toggle("error",error);};
const fail=e=>status(e?.message||"처리하지 못했습니다. 다시 시도해 주세요.",true);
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
 const p=panel(task.title);p.append(el("p",task.release_sunday+" ~ "+C.dateShift(task.release_sunday,6),"date"),item(task.material_name,"모의고사 PDF",[button("다운로드",()=>download(task),"primary")]));host.append(p);
 if(plan){const strategy=C.normalizePlan(plan.plan_text),p2=panel("풀이 전략 · "+strategy.limit+"분");appendPlan(p2,strategy);host.append(p2);}
 const guide=panel("풀이 시 주의할 점"),g=C.guidance(scores,notes,task.release_sunday);
 if(task.instruction)guide.append(el("p",task.instruction,"notice"));
 for(const r of g.reasons)guide.append(el("p",r.label+" · 오답노트 "+r.count+"건","notice"));
 for(const r of g.weak)guide.append(el("p",r.label+" "+fmt(r.rate)+" ("+r.c+"/"+r.n+")","notice"));
 if(!g.reasons.length&&!g.weak.length&&!task.instruction)guide.append(el("p","분석할 이전 기록이 없습니다.","muted"));
 host.append(guide);
 if(plan){const prev=plans.find(p=>p.strategy_month===C.previousMonth(plan.strategy_month)),p3=panel("월별 유형별 정답률");comparison(p3,plan,prev);host.append(p3);}
}
function renderMaterials(host,rows){host.replaceChildren();if(!rows.length){host.append(el("p","등록된 교재가 없습니다.","muted"));return;}for(const m of rows)host.append(item(m.title,m.release_date+" · "+m.material_name,[button("다운로드",()=>download(m))]));}
const zoomLabel=s=>({pending:"신청 접수",confirmed:"확인 완료",closed:"종료"})[s]||s;
async function studentZoom(){const rows=await list("weekly_zoom_requests",access.user.id);await check();const host=$("zoomList");host.replaceChildren();if(!rows.length)host.append(el("p","신청 내역이 없습니다.","muted"));for(const r of rows)host.append(item(r.preferred_at,zoomLabel(r.status)+(r.message?" · "+r.message:"")));}
async function guard(action){if(busy||loading)return;busy=true;const buttons=[...document.querySelectorAll("button,input,select,textarea")];const states=buttons.map(b=>b.disabled);buttons.forEach(b=>b.disabled=true);status("처리 중…");try{await action();}catch(e){fail(e);}finally{busy=false;buttons.forEach((b,i)=>b.disabled=states[i]);}}
async function loadStudent(){const tab=new URLSearchParams(location.search).get("tab")||"task";const owner=access.user.id;$("workspace").hidden=false;if(tab==="zoom"){$("zoomPanel").hidden=false;await studentZoom();$("zoomForm").addEventListener("submit",e=>{e.preventDefault();guard(async()=>{await check();const preferred_at=trim("zoomTime"),message=$("zoomMessage").value.trim();unwrap(await client.from("weekly_zoom_requests").insert({student_id:owner,preferred_at,message}),"줌강의 신청");$("zoomForm").reset();await studentZoom();status("신청했습니다.");});});}else if(tab==="materials"){$("materialsPanel").hidden=false;const rows=await list("weekly_student_materials",owner,"*","student_id","release_date");await check();renderMaterials($("materialList"),rows);}else{$("taskPanel").hidden=false;[plans,tasks,scores,notes]=await Promise.all([list("weekly_student_plans",owner,"*","student_id","strategy_month"),list("weekly_student_tasks",owner,"*","student_id","release_sunday"),list("score_reports",owner,"*","user_id"),list("notes",owner,"*","user_id")]);await check();const t=$("taskSelect");t.replaceChildren(el("option","이번 주 과제 없음"));t.firstChild.value="";for(const task of tasks){const o=el("option",task.release_sunday+" · "+task.title);o.value=task.id;t.append(o);}const today=C.kstDate(),current=tasks.find(x=>x.release_sunday<=today&&C.dateShift(x.release_sunday,6)>=today);t.value=current?.id||"";t.addEventListener("change",renderTask);renderTask();}}
async function approvedPeople(){const all=[];for(let n=0;n<10000;n+=250){const r=unwrap(await client.from("profiles").select("id,name,is_approved").eq("is_approved",true).order("name").order("id").range(n,n+249),"학생 목록 조회");all.push(...r.filter(x=>x.id!==access.user.id));if(r.length<250)return all;}throw Error("학생 목록 범위를 확인하세요.");}
function drawPlan(){const month=$("planMonth").value+"-01",p=plans.find(x=>x.strategy_month===month);$("planText").value=p?.plan_text||"";previewPlan();const prev=plans.find(x=>x.strategy_month===C.previousMonth(month));comparison($("adminCompare"),p,prev);}
function previewPlan(){try{const p=C.normalizePlan($("planText").value);$("planPreview").textContent="총 "+p.limit+"분 · "+p.scope+"번";}catch(e){$("planPreview").textContent=$("planText").value.trim()?e.message:"한 줄에 문항 범위 / 배정 시간(분)";}}
function clearTask(){editing=null;$("taskDate").disabled=false;$("taskDate").value=C.nextSunday();$("taskTitle").value="";$("taskPdf").value="";$("taskInstruction").value="";$("fileHint").textContent="PDF 최대 20MB";}
function editTask(t){editing=t;$("taskDate").value=t.release_sunday;$("taskDate").disabled=true;$("taskTitle").value=t.title;$("taskInstruction").value=t.instruction||"";$("taskPdf").value="";$("fileHint").textContent="현재: "+t.material_name+" · 변경 시 새 PDF 선택";$("taskForm").scrollIntoView({block:"center",behavior:"smooth"});}
function drawTasks(){const host=$("taskList");host.replaceChildren();if(!tasks.length)host.append(el("p","등록된 과제가 없습니다.","muted"));for(const t of tasks){const future=t.release_sunday>C.kstDate();host.append(item(t.title,t.release_sunday+" · "+(future?"예약":"공개"),[button("PDF",()=>download(t)),...(future?[button("수정",()=>editTask(t))]:[])]));}}
async function fetchAdminStudent(owner){const ticket=++epoch;loading=true;loadedStudent=null;$("studentAdmin").hidden=true;if(!owner){loading=false;return;}try{await check(true);const values=await Promise.all([list("weekly_student_plans",owner,"*","student_id","strategy_month"),list("weekly_student_tasks",owner,"*","student_id","release_sunday"),list("weekly_student_materials",owner,"*","student_id","release_date"),list("score_reports",owner,"*","user_id"),list("notes",owner,"*","user_id")]);await check(true);if(ticket!==epoch||owner!==student)return;[plans,tasks,materials,scores,notes]=values;loadedStudent=owner;$("studentAdmin").hidden=false;drawPlan();clearTask();drawTasks();renderMaterials($("adminMaterials"),materials);}finally{if(ticket===epoch)loading=false;}}
async function upload(file){if(!file||!file.size||file.size>20*1024*1024||!(/\.pdf$/i).test(file.name))throw Error("20MB 이하 PDF 파일을 선택하세요.");const bytes=new Uint8Array(await file.slice(0,5).arrayBuffer());if(String.fromCharCode(...bytes)!=="%PDF-")throw Error("올바른 PDF 파일을 선택하세요.");const a=await check(true),path=a.user.id+"/"+crypto.randomUUID()+".pdf";unwrap(await client.storage.from("weekly-study-pdfs").upload(path,file,{contentType:"application/pdf",upsert:false,cacheControl:"60"}),"파일 업로드");return {material_path:path,material_name:file.name.slice(0,200)};}
async function refreshAdminZoom(){await check(true);const rows=unwrap(await client.from("weekly_zoom_requests").select("*").order("created_at",{ascending:false}).order("id",{ascending:false}).limit(100),"신청 목록 조회");await check(true);const host=$("adminZoom");host.replaceChildren();if(!rows.length)host.append(el("p","신청 내역이 없습니다.","muted"));for(const r of rows){const name=people.find(x=>x.id===r.student_id)?.name||"학생",buttons=[];for(const [s,l] of [["confirmed","확인"],["closed","종료"]])if(r.status!==s)buttons.push(button(l,()=>guard(async()=>{await check(true);const result=unwrap(await client.from("weekly_zoom_requests").update({status:s}).eq("id",r.id).select("id").maybeSingle(),"신청 상태 수정");if(!result)throw Error("신청 상태를 수정하지 못했습니다.");await refreshAdminZoom();status("상태를 저장했습니다.");})));host.append(item(name+" · "+r.preferred_at,zoomLabel(r.status)+(r.message?" · "+r.message:""),buttons));}}
function selected(){if(!student||student!==loadedStudent)throw Error("학생 선택을 확인하세요.");return student;}
async function loadAdmin(){
 people=await approvedPeople();await check(true);$("workspace").hidden=false;
 for(const p of people){const o=el("option",p.name||"이름 없음");o.value=p.id;$("studentSelect").append(o);}
 $("planMonth").value=C.kstDate().slice(0,7);$("materialDate").value=C.kstDate();
 $("studentSelect").addEventListener("change",async()=>{student=$("studentSelect").value;status("기록 불러오는 중…");try{await fetchAdminStudent(student);status("");}catch(e){fail(e);}});
 $("planMonth").addEventListener("change",()=>{try{drawPlan();}catch(e){fail(e);}});$("planText").addEventListener("input",previewPlan);
 $("clearTask").addEventListener("click",clearTask);
 $("planForm").addEventListener("submit",e=>{e.preventDefault();guard(async()=>{const owner=selected(),date=$("planMonth").value+"-01";if(!C.validDate(date))throw Error("적용 월을 확인하세요.");const plan=C.normalizePlan($("planText").value),old=plans.find(x=>x.strategy_month===date);await check(true);
 let q=old?client.from("weekly_student_plans").update({plan_text:plan.plan_text}).eq("student_id",owner).eq("strategy_month",date):client.from("weekly_student_plans").insert({student_id:owner,strategy_month:date,plan_text:plan.plan_text});
 const saved=unwrap(await q.select("*").maybeSingle(),"월간 전략 저장");if(!saved)throw Error("이미 공개된 월간 전략은 변경할 수 없습니다.");plans=await list("weekly_student_plans",owner,"*","student_id","strategy_month");drawPlan();status("월간 전략을 저장했습니다.");});});
 $("taskForm").addEventListener("submit",e=>{e.preventDefault();guard(async()=>{const owner=selected(),date=$("taskDate").value,title=trim("taskTitle"),instruction=$("taskInstruction").value.trim(),month=C.month(date);if(!C.sunday(date)||date<C.kstDate())throw Error("현재 또는 미래 일요일을 선택하세요.");if(!plans.some(p=>p.strategy_month===month))throw Error("해당 월의 풀이 전략을 먼저 저장하세요.");if(!editing&&tasks.some(t=>t.release_sunday===date))throw Error("이미 해당 일요일 과제가 있습니다. 목록에서 수정하세요.");const file=$("taskPdf").files[0],material=file?await upload(file):editing?{material_path:editing.material_path,material_name:editing.material_name}:null;if(!material)throw Error("모의고사 PDF를 선택하세요.");await check(true);const values={title,instruction,...material};let q=editing?client.from("weekly_student_tasks").update(values).eq("student_id",owner).eq("id",editing.id):client.from("weekly_student_tasks").insert({student_id:owner,release_sunday:date,strategy_month:month,...values});const saved=unwrap(await q.select("id").maybeSingle(),"과제 예약 저장");if(!saved)throw Error("예약을 저장하지 못했습니다. 공개된 과제는 수정할 수 없습니다.");tasks=await list("weekly_student_tasks",owner,"*","student_id","release_sunday");clearTask();drawTasks();status("과제를 예약했습니다. 일요일부터 학생에게 표시됩니다.");});});
 $("materialForm").addEventListener("submit",e=>{e.preventDefault();guard(async()=>{const owner=selected(),title=trim("materialTitle"),date=$("materialDate").value;if(!C.validDate(date))throw Error("공개일을 확인하세요.");const material=await upload($("materialPdf").files[0]);await check(true);unwrap(await client.from("weekly_student_materials").insert({student_id:owner,title,release_date:date,...material}),"교재 등록");materials=await list("weekly_student_materials",owner,"*","student_id","release_date");$("materialForm").reset();$("materialDate").value=C.kstDate();renderMaterials($("adminMaterials"),materials);status("교재를 등록했습니다.");});});
 $("refreshZoom").addEventListener("click",()=>guard(async()=>{await refreshAdminZoom();status("");}));await refreshAdminZoom();
}
async function init(){try{access=await check(mode==="admin");if(mode==="admin")await loadAdmin();else await loadStudent();status("");}catch(e){fail(e);}}
init();
})(window);
