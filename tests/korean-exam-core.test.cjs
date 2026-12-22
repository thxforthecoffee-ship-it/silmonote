const assert=require('node:assert/strict'),E=require('../korean-exam-core.js'),K=require('../korean-core.js');
const base={exam_title:'가상 시험',test_date:'2026-10-31',content:{exam_analysis_version:2,exam_mode:E.CURRENT,elective:'화법과 작문',score:'0',max_score:'100',grade:'',standard_score:'',percentile:'',actual_minutes:'80',question_reviews:[]}};
const run=(patch={})=>K.validate('score',{...base,content:{...base.content,...patch}}).content;
assert.equal(run().score,0);assert.equal(run().grade,'');assert.equal(run().exam_analysis_version,2);assert.equal(run().standard_score,'');assert.deepEqual(run().question_reviews,[]);
assert.throws(()=>run({elective:''}),/선택과목/);assert.throws(()=>run({max_score:'80'}),/100점/);assert.throws(()=>run({percentile:'101'}));assert.throws(()=>run({standard_score:'201'}));assert.throws(()=>run({actual_minutes:'-1'}));
assert.equal(run({exam_mode:E.OTHER,elective:'',max_score:'80',score:'50'}).score,50);
const q={number:'35',area:'미분류',result:'오답',chosen:'1',correct:'2',reason:'내 생각',evidence:'해설 문단',next_action:'조건 확인'};
assert.equal(run({question_reviews:[q]}).question_reviews[0].area,'미분류');assert.throws(()=>run({question_reviews:[q,q]}),/중복/);assert.throws(()=>run({question_reviews:[{...q,number:'46'}]}));assert.throws(()=>run({question_reviews:[{...q,number:'1.5'}]}));assert.throws(()=>run({question_reviews:[{...q,chosen:'6'}]}));assert.throws(()=>run({question_reviews:[{...q,result:'미응답'}]}));assert.throws(()=>run({question_reviews:[{...q,reason:'a'.repeat(1001)}]}));
assert.equal(run({question_reviews:[{...q,result:'미응답',chosen:'',correct:''}]}).question_reviews[0].correct,'');
assert.deepEqual(run({question_reviews:[{number:'',area:'미분류',result:'오답',chosen:'',correct:'',reason:'',evidence:'',next_action:''}]}).question_reviews,[]);
assert.throws(()=>run({question_reviews:Array.from({length:30},(_,i)=>({...q,number:String(i+1),reason:'가'.repeat(1000),evidence:'가'.repeat(1000)}))}),/너무 깁니다/);
const legacy=K.validate('score',{exam_title:'이전 기록',content:{score:50,max_score:80,grade:'',exam_format:'예전 자유기록',legacy_custom:'유지'}});assert.equal(legacy.content.exam_format,'예전 자유기록');assert.equal(legacy.content.legacy_custom,'유지');assert.equal(legacy.content.exam_analysis_version,undefined);
assert.equal(run({question_reviews:[{...q,reason:'<img src=x>'}]}).question_reviews[0].reason,'<img src=x>');

const old={score:50,max_score:80,grade:'',exam_format:'예전 시험',legacy_custom:'그대로'};const defaults=E.formDefaults(old,true);assert.equal(defaults.exam_mode,E.OTHER);const round=K.validate('score',{exam_title:'이전 시험',content:{...defaults,exam_analysis_version:2,question_reviews:[]}});assert.equal(round.content.max_score,80);assert.equal(round.content.exam_format,'예전 시험');assert.equal(round.content.legacy_custom,'그대로');assert.equal(E.formDefaults({},false).exam_mode,E.CURRENT);console.log('PASS legacy record validation and exam defaults');
