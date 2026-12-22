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
    if (url.origin === origin && /^\/(admin.html|app-access.js|sentence-admin.js|sentence-admin.css)$/.test(url.pathname)) {
      return route.fulfill({path:path.join(__dirname,'..',url.pathname)});
    }
    return route.fulfill({contentType:'application/javascript',body:''});
  });
  await page.addInitScript(admin => {
    window.reads = [];
    const profiles = [{id:'a',name:'학생 가'}, {id:'b',name:'학생 나'}];
    const attempts = Array.from({length:22},(_,i)=>({
      id:String(i+1), student_id:i%2 ? 'b':'a', year:2026, number:i%2 ? 33:24,
      created_at:new Date(Date.UTC(2026,0,1,21,0,0) - i*1000).toISOString(),
      choice:[2,4,null][i%3],correct_answer:2,
      reading_ms:49800, context_ms:i%2?120000:null, choice_ms:17000,
      reason_ms:i===1?null:11000, submitted_at:i===1?null:'2026-01-01T21:01:00Z',
      reason_text:'<script>notHtml</script> 근거 ' + i,
      reason_png:document.createElement('canvas').toDataURL()
    }));
    window.supabase = {createClient:()=>({
      auth:{onAuthStateChange(){},getUser:async()=>({data:{user:{id:'demo'}}})},
      rpc:async()=>({data:admin}),
      from(table){
        const drill=table==='english_sentence_attempts';
        let result=table==='profiles'?profiles:drill?attempts:[], delayed=false;
        return {
          select(fields){if(drill) window.reads.push(fields); return this;},
          order(){return this;}, is(){return this;},
          eq(key,value){result=result.filter(row=>row[key]===value);delayed ||= key==='student_id' && value==='a';return this;},
          range(first,last){result=result.slice(first,last+1);return this;},
          or(filter){const cursor=filter.match(/^created_at\.lt\.([^,]+)/)[1]; result=result.filter(row=>row.created_at<cursor);return this;},
          limit(n){result=result.slice(0,n);return this;},
          single(){return {data:result[0]};},
          then(resolve){setTimeout(()=>resolve({data:result}),delayed?160:0);}
        };
      }
    })};
  },admin);
  await page.goto(origin + '/admin.html' + (anchor?'#sentenceAttempts':''));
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
    await p.waitForSelector('#sentenceAttempts');
    assert.deepEqual(await p.evaluate(()=>window.reads),[]);
    await p.click('#sentenceAttempts summary');
    await p.waitForSelector('#attemptRows li:nth-child(20)');
    const rows=p.locator('#attemptRows li');
    assert.equal(await rows.count(),20);
    assert.match(await rows.first().innerText(),/학생 가[\s\S]*2026-01-02 06:00:00[\s\S]*24번[\s\S]*정답[\s\S]*49.8초[\s\S]*17초[\s\S]*11초/);
    assert.match(await rows.nth(1).innerText(),/33번[\s\S]*오답[\s\S]*선택 ④[\s\S]*2분[\s\S]*근거 미제출/);
    assert.match(await rows.nth(2).innerText(),/미응답/);
    assert.equal(await p.evaluate(()=>window.reads.some(q=>/reason_png|reason_text/.test(q))),false);
    await rows.first().getByRole('button').click();
    await p.waitForSelector('.attempt-reason img');
    assert.equal(await p.locator('.attempt-reason script').count(),0);
    assert.match(await p.innerText('.attempt-reason'),/<script>notHtml<\/script>/);
    await p.click('#moreAttempts');
    await p.waitForSelector('#attemptRows li:nth-child(22)');
    assert.equal(await rows.count(),22);
    await p.selectOption('#attemptStudent','a');
    await p.selectOption('#attemptStudent','b');
    await p.waitForSelector('#attemptRows li:nth-child(11)');
    await p.waitForTimeout(200); // Let the simulated slow response for student A finish.
    assert.equal(await rows.count(),11);
    assert.doesNotMatch(await p.innerText('#attemptRows'),/학생 가/);
    await p.setViewportSize({width:360,height:760});
    assert.ok(await p.locator('#sentenceAttempts').evaluate(el=>el.scrollWidth<=el.clientWidth));
    const linked=await open(browser,true,true);
    await linked.waitForSelector('#attemptRows li');
    console.log('Admin access, KST, pagination, handwriting, student isolation and mobile widths passed.');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
