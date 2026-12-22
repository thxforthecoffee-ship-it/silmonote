// No live accounts or network requests. Run with CHROMIUM_PATH set if needed.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const origin = 'https://practice.test';

async function open(browser, admin, anchor) {
  const page = await browser.newPage({viewport:{width:1100,height:880}});
  page.setDefaultTimeout(4000);
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin && /^\/(admin.html|sentence-admin.html|sentence-exam.js|app-access.js|sentence-admin.js|sentence-admin.css)$/.test(url.pathname)) {
      return route.fulfill({path:path.join(__dirname,'..',url.pathname)});
    }
    return route.fulfill({contentType:'application/javascript',body:''});
  });
  await page.addInitScript(admin => {
    window.reads = [];
    window.writes = [];
    const profiles = [{id:'a',name:'학생 가'}, {id:'b',name:'학생 나'}];
    const attempts = Array.from({length:22},(_,i)=>({
      id:String(i+1), exam_code:i===2 ? 'g1-06-practice':'csat', student_id:i%2 ? 'b':'a', year:2026, number:i%2 ? 33:24,
      created_at:new Date(Date.UTC(2026,0,1,21,0,0) - i*1000).toISOString(),
      choice:[2,4,null][i%3],correct_answer:2,
      reading_ms:49800, context_ms:i%2?120000:null, choice_ms:17000,
      reason_ms:i===1?null:11000, submitted_at:i===1?null:'2026-01-01T21:01:00Z',
      teacher_feedback:null,feedback_version:0,feedback_at:null,
      reason_text:'<script>notHtml</script> 근거 ' + i,
      reason_png:document.createElement('canvas').toDataURL()
    }));
    window.updateElsewhere = () => Object.assign(attempts[0], {
      teacher_feedback:'다른 창에서 저장한 내용', feedback_at:'2026-01-02T00:05:00Z', feedback_version:3
    });
    window.supabase = {createClient:()=>({
      auth:{onAuthStateChange(){},getUser:async()=>({data:{user:{id:'demo'}}})},
      rpc:async()=>({data:admin}),
      from(table){
        const drill=table==='english_sentence_attempts';
        let result=table==='profiles'?profiles:drill?attempts:[], delayed=false, changes;
        const where={};
        return {
          select(fields){if(drill) window.reads.push(fields); return this;},
          order(){return this;}, is(){return this;},
          eq(key,value){where[key]=value;result=result.filter(row=>row[key]===value);delayed ||= key==='student_id' && value==='a';return this;},
          like(key,value){result=result.filter(row=>row[key].startsWith(value.slice(0,-1)));return this;},
          range(first,last){result=result.slice(first,last+1);return this;},
          or(filter){const cursor=filter.match(/^created_at\.lt\.([^,]+)/)[1]; result=result.filter(row=>row.created_at<cursor);return this;},
          limit(n){result=result.slice(0,n);return this;},
          single(){return {data:{...result[0]}};},
          update(data){changes=data;return this;},
          maybeSingle(){
            window.writes.push({where,changes});
            if (window.failSave) return {error:new Error('Network failure')};
            const row=result[0];
            if (!drill || !admin || result.length!==1 || !row.submitted_at) return {data:null};
            Object.assign(row,changes,{feedback_at:'2026-01-02T00:00:00Z',feedback_version:row.feedback_version+1});
            return {data:{...row}};
          },
          then(resolve){setTimeout(()=>resolve({data:result}),delayed?160:0);}
        };
      }
    })};
  },admin);
  await page.goto(origin + (anchor ? '/admin.html#sentenceAttempts' : '/admin.html'), {waitUntil:'commit'});
  if (anchor) await page.waitForURL(origin + '/sentence-admin.html');
  return page;
}

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
  try {
    const denied=await open(browser,false,true);
    await denied.getByText(/관리자 승인이 필요한/).waitFor();
    assert.equal(await denied.isVisible('#sentenceAttempts'),false);
    assert.deepEqual(await denied.evaluate(()=>window.reads),[]);
    const p=await open(browser,true,false);
    await p.waitForSelector('#openAttempts');
    assert.deepEqual(await p.evaluate(()=>window.reads),[]);
    const records=p.getByRole('link',{name:'핵심 문장 훈련 · 학생별 기록'});
    await records.click();
    await p.waitForSelector('#attemptRows li:nth-child(20)');
    assert.equal(new URL(p.url()).pathname,'/sentence-admin.html');
    const preview=p.getByRole('link',{name:/문제 미리보기/});
    assert.match(await preview.getAttribute('href'),/^sentence-training\.html/);
    assert.equal(await preview.getAttribute('target'),'_blank');
    assert.equal(await p.locator('#allSubmissionsList,#pendingStudentsList,#adminContent').count(),0);
    await p.click('#refreshAttempts');
    await p.waitForSelector('#attemptRows li:nth-child(20)');
    const rows=p.locator('#attemptRows li');
    assert.equal(await rows.count(),20);
    assert.match(await rows.first().innerText(),/학생 가[\s\S]*2026-01-02 06:00:00[\s\S]*24번[\s\S]*정답[\s\S]*49.8초[\s\S]*17초[\s\S]*11초/);
    assert.match(await rows.nth(1).innerText(),/33번[\s\S]*오답[\s\S]*선택 ④[\s\S]*2분[\s\S]*근거 미제출/);
    assert.match(await rows.nth(2).innerText(),/미응답/);
    assert.equal(await p.evaluate(()=>window.reads.some(q=>/reason_png|reason_text|teacher_feedback/.test(q))),false);
    assert.equal(await rows.nth(1).getByRole('button').count(),0);
    assert.match(await rows.first().innerText(),/피드백 대기/);
    await rows.first().getByRole('button').click();
    await p.waitForSelector('.attempt-reason img');
    assert.equal(await p.locator('.attempt-reason script').count(),0);
    assert.match(await p.innerText('.attempt-reason'),/<script>notHtml<\/script>/);
    const first=rows.first();
    const input=first.locator('textarea');
    const save=first.locator('.attempt-feedback button');
    const toggle=first.locator('.attempt-control button');
    assert.equal(await input.getAttribute('maxlength'),'2000');
    await input.fill('   ');
    assert.ok(await save.isDisabled());
    await input.fill('  두 번째 문장의 대조 표현을 찾아보세요.  ');
    await toggle.click();
    assert.match(await first.innerText(),/초안 있음/);
    await toggle.click();
    assert.match(await input.inputValue(),/두 번째 문장/);
    await save.click();
    await first.getByText(/저장했습니다/).waitFor();
    assert.match(await first.innerText(),/피드백 완료/);
    assert.deepEqual(await p.evaluate(()=>window.writes),[{
      where:{id:'1',student_id:'a',feedback_version:0}, changes:{teacher_feedback:'두 번째 문장의 대조 표현을 찾아보세요.'}
    }]);
    await toggle.click();
    await toggle.click();
    assert.equal(await input.inputValue(),'두 번째 문장의 대조 표현을 찾아보세요.');
    assert.ok(await save.isDisabled());
    await input.fill('수정 내용');
    await p.evaluate(()=>window.failSave=true);
    await save.click();
    await first.getByText(/저장을 확인하지/).waitFor();
    assert.equal(await input.inputValue(),'수정 내용');
    await p.evaluate(()=>window.failSave=false);
    await save.click();
    await first.getByText(/저장했습니다/).waitFor();
    assert.equal(await p.evaluate(()=>window.writes.at(-1).where.feedback_version),1);
    await p.evaluate(()=>window.updateElsewhere());
    await input.fill('충돌한 초안');
    await save.click();
    await first.getByText(/저장되지 않았습니다/).waitFor();
    assert.ok(await save.isDisabled());
    await toggle.click();
    await toggle.click();
    await first.getByText(/다른 창에서 저장한 내용/).waitFor();
    assert.equal(await input.inputValue(),'충돌한 초안');
    await save.click();
    await first.getByText(/저장했습니다/).waitFor();
    assert.equal(await p.evaluate(()=>window.writes.at(-1).where.feedback_version),3);
    await input.fill('학생 가의 미저장 초안');
    await p.click('#moreAttempts');
    await p.waitForSelector('#attemptRows li:nth-child(22)');
    assert.equal(await rows.count(),22);
    await p.selectOption('#attemptStudent','a');
    await p.selectOption('#attemptStudent','b');
    await p.waitForSelector('#attemptRows li:nth-child(11)');
    await p.waitForTimeout(200); // Let the simulated slow response for student A finish.
    assert.equal(await rows.count(),11);
    assert.doesNotMatch(await p.innerText('#attemptRows'),/학생 가/);
    await rows.nth(1).getByRole('button').click();
    assert.equal(await rows.nth(1).locator('textarea').inputValue(),'');
    await p.setViewportSize({width:360,height:760});
    assert.ok(await p.locator('#sentenceAttempts').evaluate(el=>el.scrollWidth<=el.clientWidth));
    await p.selectOption('#attemptStudent','a');
    await first.getByText('학생 가',{exact:true}).waitFor();
    await toggle.click();
    assert.equal(await input.inputValue(),'학생 가의 미저장 초안');
    await p.selectOption('#attemptExam','g1');
    await p.waitForSelector('#attemptRows li');
    assert.equal(await rows.count(),1);
    assert.match(await rows.first().innerText(),/고1 학평[\s\S]*2026년 6월[\s\S]*표현 변형/);
    const linked=await open(browser,true,true);
    await linked.waitForSelector('#attemptRows li');
    console.log('Admin access, timing, pagination, handwriting, feedback save/edit/conflict, draft isolation and mobile widths passed.');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
