/* Independent assignment items; legacy instruction remains readable. */
(function taskItemsModule(root){
 "use strict";
 const MAX=50;
 function legacyParts(text){
  const raw=String(text??"").replace(/\r\n?/g,"\n").trim();if(!raw)return [];
  const lines=raw.split("\n"),numbered=/^\s*\d+[.)]\s*/,weekday=/^\s*(?:월|화|수|목|금|토|일)요일(?:\s|[:：]|$)/;
  if(!lines.some(l=>numbered.test(l)))return lines.map(l=>l.trim()).filter(Boolean);
  const pre=[],sections=[];let current=null;
  for(const line of lines){if(numbered.test(line)){current={heading:line.trim(),rest:[]};sections.push(current);}else if(current)current.rest.push(line);else pre.push(line);}
  const out=[];
  for(const sec of sections){
   const groups=[];let g=null,lead=[];
   for(const line of sec.rest){if(weekday.test(line)){g=[line];groups.push(g);}else if(g)g.push(line);else lead.push(line);}
   const head=[sec.heading,...lead].join("\n").trim();
   if(groups.length){for(const group of groups)out.push(head+"\n"+group.join("\n").trim());}
   else out.push(head);
  }
  const prefix=pre.join("\n").trim();if(prefix&&out.length)out[0]=prefix+"\n"+out[0];
  // If an older text contains too many lines, preserve it intact rather than truncating.
  return out.length>MAX?[raw]:out;
 }
 function itemsFor(task){
  if(Array.isArray(task?.task_items)&&task.task_items.length){
   const seen=new Set();
   return task.task_items.map(x=>{
    if(!x||typeof x.id!=="string"||!x.id||seen.has(x.id)||typeof x.text!=="string"||!x.text.trim()||typeof x.completed!=="boolean")throw Error("과제 항목 형식이 올바르지 않습니다.");
    seen.add(x.id);return {id:x.id,text:x.text,completed:x.completed};
   });
  }
  const parts=legacyParts(task?.instruction);
  const values=parts.length?parts:[String(task?.title??"").trim()].filter(Boolean);
  return values.map((text,i)=>({id:"legacy-"+(i+1),text,completed:task?.completed===true}));
 }
 function summarize(items){return {total:items.length,done:items.filter(x=>x.completed).length};}
 function updateItem(items,id,desired){
  if(typeof desired!=="boolean"||!items.some(x=>x.id===id))throw Error("과제 항목을 다시 확인해 주세요.");
  return items.map(x=>x.id===id?{...x,completed:desired}:{...x});
 }
 function prepare(rows,task,title,makeId=()=>root.crypto.randomUUID()){
  const old=new Map((task?itemsFor(task):[]).map(x=>[x.id,x]));
  const normalized=rows.map(x=>({id:x.id,text:String(x.text??"").trim()})).filter(x=>x.text);
  if(normalized.length>MAX)throw Error("최대 50개의 과제를 등록할 수 있습니다.");
  const instruction=normalized.map(x=>x.text).join("\n\n");
  if([...instruction].length>1000)throw Error("과제 내용은 전체 1,000자 이하로 입력해 주세요.");
  const list=normalized.length?normalized:[{id:task&&old.size===1?[...old.keys()][0]:null,text:title}];
  const seen=new Set(),items=list.map(x=>{
   const prior=old.get(x.id);
   const id=prior&&!seen.has(prior.id)?prior.id:makeId();
   if(seen.has(id))throw Error("중복 과제 항목이 있습니다.");
   seen.add(id);return {id,text:x.text,completed:Boolean(prior&&prior.text===x.text&&prior.completed)};
  });
  const summary=summarize(items);return {instruction,task_items:items,completed:summary.total>0&&summary.done===summary.total};
 }
 const api={legacyParts,itemsFor,summarize,updateItem,prepare,MAX};
 if(typeof module==="object"&&module.exports)module.exports=api;else root.WeeklyTaskItems=api;
})(typeof globalThis==='undefined'?this:globalThis);
