const test=require('node:test'),assert=require('node:assert/strict');
const R=require('../student-report-core.js'),W=require('../weekly-core.js');
test('questions 35–39 are a single sequence/insertion category without double counting',()=>{
 const scope=[35,36,37,38,39],data=R.calc(scope,[37],[38,39],[]);
 assert.equal(data.rates.length,1);
 const row=data.rates[0];assert.equal(row.label,'순서 및 삽입');
 assert.deepEqual([row.c,row.w,row.b,row.n,row.rate],[2,1,2,5,40]);
 assert.equal(data.summary.earned,4);
 assert.equal(R.calc([36,38],[36],[],[]).rates[0].rate,50);
 const all=R.calc(Array.from({length:45},(_,i)=>i+1),[],[],[]);
 assert.equal(all.rates.reduce((n,r)=>n+r.n,0),45);
});
test('monthly comparison uses the same combined category',()=>{
 const plan={strategy_month:'2026-12-01',plan_text:'35-39 / 10'};
 const row={exam_date:'2026-12-06',loss_main:{report_builder:{version:1,scope:[35,36,37,38,39],wrong:[37],unanswered:[38,39],limit_minutes:10}},time_allocation:[{page:'35-39',planned:10}]};
 const result=W.compare(plan,null,[row],'2026-12-11');
 assert.equal(result.currentCount,1);assert.equal(result.rows.length,1);
 assert.equal(result.rows[0].label,'순서 및 삽입');assert.equal(result.rows[0].current.rate,40);
});
