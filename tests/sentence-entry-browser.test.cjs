// Local fixtures only. No network or live accounts.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const origin = 'https://practice.test/';

async function session(browser, admin) {
  const page = await browser.newPage();
  page.setDefaultTimeout(4500);
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin + '/' === origin && /^\/(main\.html|admin\.html|app-access\.js|sentence-[a-z-]+\.(html|css|js))$/.test(url.pathname)) {
      return route.fulfill({path:path.join(__dirname,'..',url.pathname)});
    }
    return route.fulfill({contentType:'application/javascript',body:''});
  });
  await page.addInitScript(isAdmin => {
    // Mixed-response fixture: 380 current questions, 76 archive rows, plus older editions.
    const items = [];
    function add(year, exam_code, numbers = [22,23,24]) {
      for (const number of numbers) items.push({year,exam_code,number});
    }
    for (let year=2026; year>=2017; year--) {
      for (const grade of ['g1','g2','g3']) {
        const months = grade === 'g3' ? ['06','09'] : ['03','06','09',year<2024?'11':'10'];
        for (const month of months) {
          const code = grade+'-'+month+'-';
          add(year,code+(grade==='g3' && year===2026?'original':'creative-v2'));
          if (year>=2025) add(year,code+'practice');
        }
      }
      const numbers=[20,22,23,24,31,32,33,34];
      add(year+1,year===2026?'csat':'csat-creative-v2',numbers);
      if (year>=2025) add(year,'csat',numbers);
    }
    add(2016,'g1-03-creative'); // No second edition, so deduplication alone would leak this session.
    add(2025,'g2-03-creative');
    add(2026,'csat-creative');
    const tables = {
      profiles:[{id:'a',name:'테스트 학생',is_approved:true}],
      english_sentence_items:items,
      english_sentence_attempts:[{id:'1',student_id:'a',year:2026,number:24,
        created_at:'2026-01-01T00:00:00Z',choice:3,correct_answer:2,reading_ms:11000,choice_ms:13000}]
    };
    window.reads = [];
    window.supabase = {createClient:()=>({
      auth:{onAuthStateChange(){},getUser:async()=>({data:{user:{id:isAdmin?'teacher':'a'}}})},
      rpc:async name=>({data:name==='is_admin' && isAdmin}),
      from(table){
        const data=tables[table] || [];
        return {
          select(columns){window.reads.push([table,columns]);return this;},
          eq(){return this;},is(){return this;},order(){return this;},
          range(){return this;},limit(){return this;},
          maybeSingle(){return {data:data[0]};},
          then(resolve){resolve({data});}
        };
      }
    })};
  },admin);
  return page;
}

async function checkRecords(page) {
  await page.waitForURL(url=>url.pathname==='/sentence-admin.html');
  await page.waitForSelector('#sentenceAttempts #attemptStudent');
  await page.waitForSelector('#attemptRows li');
  assert.match(await page.innerText('#attemptRows'),/테스트 학생[\s\S]*24번/);
  assert.doesNotMatch(await page.innerText('body'),/오답노트|승인 대기|전체 학생 제출 현황|분석지/);
  const reads = await page.evaluate(()=>window.reads);
  assert.deepEqual([...new Set(reads.map(([table])=>table))].sort(),['english_sentence_attempts','profiles']);
  assert.ok(reads.filter(([table])=>table==='profiles').every(([,cols])=>cols==='id,name'));
}

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium'});
  try {
    const teacher=await session(browser,true);
    for (const link of ['.training-link','#trainingFeedback']) {
      await teacher.goto(origin+'main.html');
      await teacher.waitForSelector('#adminLink');
      await teacher.click(link);
      await checkRecords(teacher);
    }
    const preview=new URL(await teacher.getByRole('link',{name:/문제 미리보기/}).getAttribute('href'),origin);
    assert.equal(preview.pathname,'/sentence-training.html');
    assert.equal(preview.searchParams.get('preview'),'1');
    await teacher.goto(preview.href);
    await teacher.waitForSelector('#setup #start');
    await teacher.click('[data-category="g2"]');
    await teacher.click('[data-archive="1"]');
    assert.equal(await teacher.innerText('#origin'),'기출 변형');
    await teacher.click('[data-archive="0"]');
    assert.equal(await teacher.innerText('#origin'),'기출 기반 문항');
    await teacher.click('#back');
    await checkRecords(teacher);
    for (const legacy of ['sentence-training.html?v=3','admin.html?v=3#sentenceAttempts']) {
      await teacher.goto(origin+legacy,{waitUntil:'commit'});
      await checkRecords(teacher);
    }
    const student=await session(browser,false);
    await student.goto(origin+'main.html');
    await student.waitForSelector('#historySearch:enabled');
    assert.match(await student.getAttribute('.training-link','href'),/^sentence-training\.html/);
    assert.match(await student.getAttribute('#trainingFeedback','href'),/^sentence-feedback\.html/);
    await student.click('.training-link');
    await student.waitForSelector('#setup #start');
    const visible = await student.evaluate(() => {
      const ids = new Set();
      for (const category of document.querySelectorAll('[data-category]')) {
        category.click();
        if (document.querySelector('[data-archive]')?.getClientRects().length) throw Error('Student archive toggle');
        const sitting = document.querySelector('#sitting');
        for (const option of sitting.options) {
          sitting.value = option.value;
          sitting.dispatchEvent(new Event('change'));
          for (const mode of document.querySelectorAll('[data-mode]:not([hidden])')) {
            mode.click();
            for (const button of document.querySelectorAll('#questions button')) ids.add(button.dataset.id);
          }
        }
      }
      return [...ids];
    });
    assert.equal(visible.length,380);
    assert.equal(visible.filter(id=>id.includes('-creative-v2-')).length,366);
    assert.equal(visible.filter(id=>id.startsWith('2027-')).length,8);
    assert.equal(visible.filter(id=>/^g3-0[69]-original-2026-/.test(id)).length,6);
    for (const exam of ['csat','g2-10-practice']) {
      await student.goto(origin+'sentence-training.html?preview=1&year=2026&number=24&exam='+exam);
      await student.waitForSelector('#setup #start');
      assert.ok(await student.isHidden('#collection'));
      assert.ok(visible.includes(await student.getAttribute('.question[aria-pressed=true]','data-id')));
    }
    await student.goto(origin+'sentence-admin.html');
    await student.getByText(/관리자 승인이 필요한/).waitFor();
    assert.equal(await student.isVisible('#sentenceAttempts'),false);
    assert.deepEqual(await student.evaluate(()=>window.reads),[]);
    console.log('Passed teacher links, isolated reads, preview, old links and student access.');
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
