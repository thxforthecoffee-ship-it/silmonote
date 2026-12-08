/* Structured monthly strategy editor. Existing plan_text format is preserved. */
(function editorModule(root) {
  "use strict";
  const LIMIT=15;
  const empty=()=>({range:"",minutes:""});
  function toPlan(rows,core){
    if(!Array.isArray(rows)||rows.length>LIMIT)throw Error("최대 15개 구간을 입력할 수 있습니다.");
    const lines=[];
    rows.forEach((row,i)=>{
      const range=String(row.range??"").trim(),minutes=String(row.minutes??"").trim();
      if(!range&&!minutes)return;
      if(!range||!minutes)throw Error((i+1)+"번째 구간의 문항 범위와 배정 시간을 모두 입력하세요.");
      const questions=core.parse(range);
      if(!/^\d+(?:\.\d+)?$/.test(minutes))throw Error((i+1)+"번째 배정 시간을 숫자로 입력하세요.");
      lines.push(core.compact(questions)+" / "+minutes);
    });
    if(!lines.length)throw Error("풀이 구간을 한 개 이상 입력하세요.");
    return core.normalizePlan(lines.join("\n"));
  }
  function create({document,core,host,preview,add,copy,save,lockedNote,confirmCopy=()=>root.confirm("현재 입력한 내용을 지난달 전략으로 바꿀까요? 저장 전에는 언제든 수정할 수 있습니다.")}){
    let rows=[],locked=false,previous=null;
    const el=(tag,cls,text)=>{
      const n=document.createElement(tag);
      if(cls)n.className=cls;
      if(text!==undefined)n.textContent=text;
      return n;
    };
    const btn=(label,aria,fn)=>{
      const b=el("button","plan-icon",label);
      b.type="button";b.setAttribute("aria-label",aria);b.title=aria;
      b.addEventListener("click",fn);return b;
    };
    function controls(){
      add.disabled=locked||rows.length>=LIMIT;
      copy.disabled=locked||!previous;
      copy.title=previous?"지난달에 저장한 풀이 순서와 시간을 복사합니다.":"지난달에 등록된 전략이 없습니다.";
      save.disabled=locked;
      lockedNote.hidden=!locked;
      [...host.children].forEach((row,i)=>{
        const cells=row.querySelectorAll("input,button");
        cells[0].readOnly=locked;cells[1].readOnly=locked;
        cells[2].disabled=locked||i===0;cells[3].disabled=locked||i===rows.length-1;cells[4].disabled=locked;
      });
    }
    function updatePreview(){
      const any=rows.some(r=>r.range.trim()||r.minutes.trim());
      preview.classList.remove("error");
      if(!any){preview.textContent="총 배정 시간 — · 평가 대상 —";return;}
      try{
        const p=toPlan(rows,core);
        preview.textContent="총 "+p.limit+"분 · "+core.parse(p.scope).length+"문항";
      }catch(e){
        preview.textContent=e.message;preview.classList.add("error");
      }
    }
    function focusRow(index){
      const row=host.children[index];row?.querySelector("input")?.focus();
    }
    function render(focus=null){
      host.replaceChildren();
      rows.forEach((data,i)=>{
        const row=el("div","plan-row");
        const index=el("span","plan-index",String(i+1).padStart(2,"0"));
        const range=el("input","plan-range");
        range.type="text";range.maxLength=180;range.autocomplete="off";range.spellcheck=false;
        range.placeholder="예: 41-45";range.value=data.range;
        range.setAttribute("aria-label",(i+1)+"차 문항 범위");
        const minutes=el("input","plan-minutes");
        minutes.type="text";minutes.inputMode="decimal";minutes.maxLength=12;minutes.autocomplete="off";
        minutes.placeholder="10";minutes.value=data.minutes;
        minutes.setAttribute("aria-label",(i+1)+"차 배정 시간(분)");
        range.addEventListener("input",()=>{data.range=range.value;updatePreview();});
        minutes.addEventListener("input",()=>{data.minutes=minutes.value;updatePreview();});
        const actions=el("div","plan-row-actions");
        actions.append(
          btn("↑",(i+1)+"차 위로 이동",()=>{if(locked||i===0)return;[rows[i-1],rows[i]]=[rows[i],rows[i-1]];render(i-1);}),
          btn("↓",(i+1)+"차 아래로 이동",()=>{if(locked||i>=rows.length-1)return;[rows[i],rows[i+1]]=[rows[i+1],rows[i]];render(i+1);}),
          btn("×",(i+1)+"차 삭제",()=>{if(locked)return;rows.splice(i,1);if(!rows.length)rows.push(empty());render(Math.min(i,rows.length-1));})
        );
        row.append(index,range,minutes,actions);host.append(row);
      });
      controls();updatePreview();if(focus!==null)focusRow(focus);
    }
    function fromText(text){
      return text?core.normalizePlan(text).steps.map(s=>({range:s.range,minutes:String(s.minutes)})):Array.from({length:4},empty);
    }
    function setPlan(text,{isLocked=false,previousText=null}={}){
      const newRows=fromText(text||"");
      const oldPlan=previousText?core.normalizePlan(previousText).plan_text:null;
      rows=newRows;locked=Boolean(isLocked);previous=oldPlan;render();
    }
    add.addEventListener("click",()=>{if(locked||rows.length>=LIMIT)return;rows.push(empty());render(rows.length-1);});
    copy.addEventListener("click",()=>{
      if(locked||!previous)return;
      if(rows.some(r=>r.range.trim()||r.minutes.trim())&&!confirmCopy())return;
      rows=fromText(previous);render(0);
    });
    setPlan("");
    return {setPlan,read:()=>toPlan(rows,core),setLocked:value=>{locked=Boolean(value);controls();},controls};
  }
  const api={toPlan,create};
  if(typeof module==="object"&&module.exports)module.exports=api;
  else root.WeeklyPlanEditor=api;
})(typeof globalThis==='undefined'?this:globalThis);
