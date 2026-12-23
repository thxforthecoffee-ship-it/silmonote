// Run with node tests/sentence-training-browser.test.cjs. No network or real accounts.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const origin = 'https://training.test';

async function open(browser, approved) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(4000);
  await page.route('**/*', route => {
    const { origin: host, pathname } = new URL(route.request().url());
    if (host === 'https://cdn.jsdelivr.net') return route.fulfill({ contentType: 'text/javascript', body: '' });
    if (host !== origin) return route.abort();
    if (pathname === '/index.html') return route.fulfill({ contentType: 'text/html', body: 'Login' });
    if (!/^\/(?:sentence-training\.html|sentence-(?:training|ink|exam|paper)\.(?:js|css)|app-access\.js)$/.test(pathname)) return route.abort();
    return route.fulfill({ path: path.join(__dirname, '..', pathname) });
  });
  await page.addInitScript(approved => {
    const drills = [20, 24, 33].map(number => ({
      exam_code:'csat-creative-v2', year: 2026, number, reading: [`Opening ${number}.`, `Second ${number}.`],
      chunks: [
        [['S','Opening','첫 문장은'],['V',number+'.','여기까지입니다.']],
        [['S','Second','두 번째 문장은'],['V',number+'.','여기까지입니다.']]
      ],
      context: number === 33 ? ['Before gap.', 'Missing ____ here.', 'After gap.'] : [],
      clue_sentences: number === 33 ? {total:6,positions:[4,5,6],extra:[[3,'A crucial clue.']],
        prompt:{ask:'Identify the request.',predict:'Predict the missing idea.'}} : null,
      choices: [1, 2, 3, 4, 5].map(i => `Option ${i}`)
    }));
    // Include retired rows to exercise filtering even with an old menu response.
    drills.push({...drills[1],exam_code:'csat'});
    for (const exam_code of ['g1-03-practice','g2-06-practice','g3-06-practice',
        'g2-06-creative-v2','g3-09-original','g3-06-original']) {
      for (const number of [22,23,24]) drills.push({
        exam_code,year:2026,number,reading:[exam_code+' A'+number,exam_code+' B'+number],context:[],
        choices:[1,2,3,4,5].map(i=>exam_code+' option '+i),
        paper_url:'https://wdown.ebsi.co.kr/test.pdf#page=3'
      });
    }
    for (const number of [20,21,22]) drills.push({
      exam_code:'g1-03-creative',year:2017,number,reading:['A first line.','A second line.'],
      chunks:['첫 번째 / 문장','두 번째 / 문장'],context:[],choices:['A','B','C','D','E']
    });
    for (const first of drills.slice(-3)) {
      drills.push({...first,exam_code:'g1-03-creative-v2',reading:['The river rises.','The bank floods.']});
    }
    localStorage.setItem('silmonote:sentence:v1:test:2026-24','correct');
    localStorage.setItem('silmonote:sentence:v1:test:csat-creative-v2-2026-24','wrong');
    localStorage.setItem('silmonote:sentence:v1:another:2026-24','missed');
    localStorage.setItem('silmonote:theme','light');
    window.attempts = [];
    window.supabase = { createClient: () => ({
      auth: { onAuthStateChange() {}, getUser: async () => ({ data: { user: { id: 'test' } } }) },
      async rpc(name, params) {
        if (name === 'is_admin') return { data: false };
        if (name !== 'record_sentence_item') throw new Error('Unexpected RPC: ' + name);
        window.attempts.push(structuredClone(params));
        if (params.p_reason_ms == null) return { data: { locked: true } };
        const review = params.p_number === 33 ? {
          passage:[1,2,'A crucial clue.','Before gap.','Missing ____ here.','After gap.'],
          ko:{sentences:['시작','둘째','단서','앞','빈칸 해석','뒤'],options:['하나','둘','셋','넷','다섯']},
          keywords:[['gap','빈칸'],['crucial clue','결정적 단서']], focus:[3,4],
          inference:{evidence:[['crucial clue','First clue.'],['Before gap','Second clue.']],
            connect:'After grading only.',completed:['One ','inference','.']}
        } : params.p_exam_code === 'csat-creative-v2' ? {
          passage:['Introduction.',1,'Evidence.',2,'Conclusion.'],
          keywords:[['Opening','처음'],['evidence','근거'],['Second','두 번째']]
        } : params.p_exam_code.endsWith('-v2') ? {
          passage:[1,'A sample.',2],keywords:[['river','강'],['floods','범람하다']],relation:'인과 관계'
        } : undefined;
        return { data: { answer: 2, explanation: 'Test explanation.', review } };
      },
      from(table) {
        if (table === 'english_sentence_items') sessionStorage.setItem('requested', 'yes');
        const items = table === 'profiles' ? [{ id: 'test', is_approved: approved }] : drills;
        let rows = items;
        return {
          select(fields) {
            if (table === 'english_sentence_items' && /\*|answer|explanation|review_data/.test(fields)) {
              throw new Error('Answer fields requested before submission');
            }
            return this;
          },
          order() { return this; },
          eq(key, value) { rows = rows.filter(item => item[key] === value); return this; },
          single() { return { data: rows.length === 1 ? rows[0] : null }; },
          maybeSingle() { return this.single(); },
          then(resolve) { resolve({ data: rows.map(({ exam_code, year, number }) => ({ exam_code, year, number })) }); }
        };
      }
    }) };
  }, approved);
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'));
  await page.goto(origin + '/sentence-training.html', { waitUntil: 'commit' });
  return page;
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' });
  try {
    const pending = await open(browser, false);
    await pending.waitForURL('**/index.html?reason=pending');
    assert.equal(await pending.evaluate(() => sessionStorage.getItem('requested')), null);
    await pending.close();

    const p = await open(browser, true);
    const work = () => p.innerText('#work');
    const choose = i => p.locator(`#work label:has(input[value="${i}"])`).click();
    const draw = async target => {
      const canvas = p.locator(target + ' canvas.ink-surface');
      await canvas.scrollIntoViewIfNeeded();
      const {x, y, width, height} = await canvas.boundingBox();
      await p.mouse.move(x + width * .25, y + height * .35);
      await p.mouse.down();
      await p.mouse.move(x + width * .45, y + height * .55, { steps: 6 });
      await p.mouse.move(x + width * .75, y + height * .25, { steps: 7 });
      await p.mouse.up();
    };
    const grade = async (pattern, number, choice, times, handwritten = false) => {
      await p.waitForSelector('#reasoning');
      assert.ok(await p.isHidden('#result'));
      assert.equal(await p.locator('.full-review,.keyword,.prediction,.inference,.review-choices,.sentence-ko').count(),0);
      assert.doesNotMatch(await p.textContent('body'), /Test explanation/);
      const calls = await p.evaluate(() => window.attempts);
      const lock = calls.at(-1);
      assert.equal(lock.p_reason_ms, null);
      assert.deepEqual([lock.p_year, lock.p_number, lock.p_choice], [2026, number, choice]);
      assert.deepEqual([lock.p_reading_ms, lock.p_context_ms, lock.p_choice_ms], times);
      assert.ok(lock.p_id && !calls.slice(0, -1).some(c => c.p_id === lock.p_id));
      assert.equal(await p.inputValue('#reasonText'), '');
      await p.fill('#reasonText', '   ');
      assert.ok(await p.isDisabled('#submitReason'));
      assert.equal(await p.evaluate(() => window.attempts.length), calls.length);
      assert.ok(await p.isVisible('#reasoning'));
      if (handwritten) await draw('#reasonPad');
      else await p.fill('#reasonText', 'The two sentences contrast benefits and risks.');
      await p.clock.fastForward(7000);
      await p.click('#submitReason');
      await p.waitForSelector('#verdict');
      const submit = await p.evaluate(() => window.attempts.at(-1));
      for (const key of ['p_id', 'p_exam_code', 'p_year', 'p_number', 'p_choice', 'p_reading_ms', 'p_context_ms', 'p_choice_ms']) {
        assert.equal(submit[key], lock[key]);
      }
      assert.equal(submit.p_reason_ms, 7000);
      if (handwritten) assert.match(submit.p_reason_png, /^data:image\/png;base64,iVBOR/);
      else assert.match(submit.p_reason_text, /benefits and risks/);
      assert.match(await p.innerText('#verdict'), pattern);
      if (number === 33) {
        assert.equal(await p.textContent('.inference-line'),'Missing ____ here.');
        assert.deepEqual(await p.locator('.inference-clue strong').allTextContents(),['crucial clue','Before gap']);
        assert.match(await p.innerText('.inference-end'),/After grading only\.[\s\S]*② Option 2[\s\S]*One inference\./);
        await p.click('.inference-head button');
        assert.equal(await p.textContent('.inference-line'),'Missing Option 2 here.');
        await p.click('.inference-head button');
        assert.equal(await p.textContent('.inference-line'),'Missing ____ here.');
        await p.click('details.reason summary');
        assert.equal(await p.locator('.sentence-ko:visible,.option-ko:visible').count(),0);
        const sentence = p.locator('.passage .lookup').nth(4);
        await sentence.click();
        assert.equal(await p.locator('.sentence-ko:visible').innerText(),'빈칸 해석');
        await sentence.press('Enter');
        assert.equal(await p.locator('.sentence-ko:visible').count(),0);
        await p.click('.passage-tools button');
        assert.equal(await p.locator('.sentence-ko:visible').count(),6);
        await p.click('.passage-tools button');
        assert.equal(await p.locator('.sentence-ko:visible').count(),0);
        await p.click('.review-choices button');
        assert.equal(await p.locator('.option-ko:visible').count(),5);
        assert.equal(await p.textContent('.right-choice .option-ko'),'둘');
        assert.equal(await p.locator('.own-choice').count(),choice===1?1:0);
        await p.click('.review-choices button');
      } else assert.equal(await p.locator('.inference').count(),0);
      assert.match(await p.innerText('#review'), /Test explanation/);
    };
    const checkChoices = async () => {
      assert.equal(await p.locator('#work input[type=radio]').count(), 5);
      assert.equal(await p.locator('.gloss').count(), 0);
      assert.equal(await p.locator('.context-group,.full-review,.prediction,.inference,.blank-position,.review-choices,.sentence-ko').count(),0);
      assert.doesNotMatch(await work(), /Opening|Second|Before gap|Missing|After gap|Test explanation/);
    };
    await p.waitForSelector('#setup #start');
    assert.ok(await p.isHidden('#collection'));
    assert.equal(await p.locator('#questions small').count(),0);
    assert.deepEqual(await p.evaluate(() => Object.keys(localStorage).filter(
      key => key.startsWith('silmonote:sentence:v1:test:'))),[]);
    assert.equal(await p.evaluate(() => localStorage.getItem('silmonote:sentence:v1:another:2026-24')),'missed');
    assert.equal(await p.evaluate(() => localStorage.getItem('silmonote:theme')),'light');
    await p.click('#start');
    await p.waitForSelector('#work');
    const toggles = p.locator('.gloss-toggle');
    assert.equal(await toggles.count(), 2);
    assert.equal(await p.locator('.gloss-meaning').count(), 0);
    await p.click('#workTools [data-tool="pen"]');
    const line = p.locator('.sentence-body > p').last();
    const box = await line.boundingBox();
    await p.mouse.move(box.x+10, box.y+10);
    await p.mouse.down();
    await p.mouse.move(box.x+40, box.y+10, {steps:6});
    await p.mouse.up();
    const inkOnSecond = () => line.evaluate(el => {
      const surface = document.querySelector('#work canvas');
      const area = surface.getBoundingClientRect(), rect = el.getBoundingClientRect();
      const pixel = surface.getContext('2d').getImageData(
        (rect.x-area.x+25)*surface.width/area.width, (rect.y-area.y+10)*surface.height/area.height, 1, 1);
      return pixel.data[3] > 0;
    });
    assert.ok(await inkOnSecond());
    await toggles.first().click();
    assert.ok(await inkOnSecond());
    assert.deepEqual(await p.locator('.gloss-original').allTextContents(), ['Opening','24.']);
    assert.deepEqual(await p.locator('.gloss-meaning').allTextContents(), ['첫 문장은','여기까지입니다.']);
    assert.equal(await toggles.last().getAttribute('aria-expanded'), 'false');
    await toggles.last().click();
    await toggles.first().click();
    assert.ok(await inkOnSecond());
    assert.equal(await toggles.first().getAttribute('aria-expanded'), 'false');
    assert.match(await work(), /두 번째 문장은/);
    assert.doesNotMatch(await work(), /첫 문장은/);
    await p.clock.fastForward(59000);
    assert.match(await work(), /Opening 24\.[\s\S]*Second 24\./);
    assert.doesNotMatch(await work(), /Option/);
    await p.clock.runFor(1000);
    await checkChoices();
    await choose(2);
    await p.clock.fastForward(59000);
    assert.ok(await p.isVisible('#training'));
    await p.clock.runFor(1000);
    await grade(/정답/, 24, 2, [60000, null, 60000]);
    assert.equal(await p.evaluate(() => localStorage.getItem('silmonote:sentence:v2:test:csat-creative-v2-2026-24')),'correct');
    assert.equal(await p.textContent('.passage'),'Introduction. Opening 24. Evidence. Second 24. Conclusion.');
    assert.deepEqual(await p.locator('.focus-sentence').allTextContents(), ['Opening 24.','Second 24.']);
    assert.equal(await p.locator('.keyword:enabled').count(),3);
    await p.locator('.keyword').nth(1).click();
    assert.equal(await p.textContent('.located'),'Evidence');
    await p.locator('.keyword').nth(1).click();
    assert.equal(await p.locator('.located').count(),0);

    await p.click('#retry');
    await p.waitForSelector('#work');
    assert.equal(await p.locator('.gloss-meaning').count(), 0);
    assert.doesNotMatch(await p.textContent('body'), /Test explanation/);
    await p.clock.fastForward(121000); // Resume after both deadlines while backgrounded.
    await grade(/미응답/, 24, null, [60000, null, 60000]);

    await p.click('#list');
    await p.click('[data-mode="blank"]');
    await p.click('button[data-year="2026"][data-number="33"]');
    await p.click('#start');
    await p.waitForSelector('#work');
    await p.clock.fastForward(119000);
    assert.match(await work(), /Opening 33\.[\s\S]*Second 33\./);
    assert.equal(await p.locator('.prediction').count(),0);
    assert.doesNotMatch(await work(), /Before gap|Option/);
    await p.clock.runFor(1000);
    await p.clock.fastForward(119000);
    assert.match(await work(), /Before gap\.[\s\S]*Missing[\s\S]*After gap\./);
    assert.match(await work(),/추론 단서[\s\S]*A crucial clue/);
    assert.equal(await p.textContent('.with-gap .blank-position'),'끝에서 두 번째 문장 · 전체 6문장');
    assert.match(await p.textContent('.blank-position + p'),/Missing/);
    assert.deepEqual(await p.locator('.with-gap .prediction span').allTextContents(),
      ['Identify the request.','Predict the missing idea.']);
    assert.doesNotMatch(await p.textContent('body'),/After grading only/);
    assert.equal(await p.locator('.gloss').count(), 0);
    assert.doesNotMatch(await work(), /Opening|Second|Option/);
    await p.clock.runFor(1000);
    await checkChoices();
    await p.clock.fastForward(60000);
    await grade(/미응답/, 33, null, [120000, 120000, 60000]);
    assert.deepEqual(await p.locator('.focus-sentence').allTextContents(), ['A crucial clue.','Before gap.']);
    assert.equal(await p.textContent('.filled-answer'),'Option 2');
    assert.equal(await p.locator('.keyword:enabled').count(),2);

    await p.click('#retry');
    await p.clock.fastForward(14000);
    await p.click('#advance');
    assert.match(await work(), /Before gap/);
    await p.clock.fastForward(23000);
    await p.click('#advance');
    await checkChoices();
    await choose(1);
    await p.click('#workTools [data-tool="pen"]');
    await draw('#work');
    await p.click('#workTools [data-tool="select"]');
    assert.equal(await p.locator('#work input:checked').inputValue(), '1');
    await p.clock.fastForward(5000);
    await p.click('#advance');
    await grade(/오답/, 33, 1, [14000, 23000, 5000], true);
    await p.click('#list');
    await p.click('[data-category="g3"]');
    await p.selectOption('#sitting','2026:g3-06-original');
    assert.deepEqual(await p.locator('#questions button').allTextContents(),['22번 요지','23번 주제','24번 제목']);
    assert.ok(await p.isHidden('#types'));
    assert.equal(await p.innerText('#origin'),'기출 원문');
    await p.click('#start');
    for (const number of [22,23,24]) {
      await p.waitForSelector('#work');
      assert.match(await p.innerText('#source'),/2026년 6월 고3 모평/);
      assert.match(await work(),new RegExp('g3-06-original A'+number));
      assert.equal(await p.locator('.paper-link').count(),0);
      await p.clock.fastForward(15000);
      await p.click('#advance');
      await checkChoices();
      assert.doesNotMatch(await work(),/original A/);
      await choose(2);
      await p.clock.fastForward(9000);
      await p.click('#advance');
      await grade(/정답/,number,2,[15000,null,9000]);
      assert.equal(await p.evaluate(()=>window.attempts.at(-1).p_exam_code),'g3-06-original');
      assert.ok(await p.isVisible('.paper-link'));
      if (number < 24) await p.click('#next');
    }
    assert.ok(await p.isHidden('#next'));
    await p.click('#list');
    assert.equal(await p.locator('#questions .correct').count(),3);
    await p.selectOption('#sitting','2026:g3-09-original');
    assert.equal(await p.locator('#questions .correct').count(),0);
    for (const cat of ['g1','g2']) {
      await p.click('[data-category="'+cat+'"]');
      assert.equal(await p.locator('#questions button').count(),3);
      assert.equal(await p.locator('#questions .correct').count(),0);
    }
    await p.click('[data-category="csat"]');
    assert.equal(await p.innerText('#origin'),'기출 기반 문항');
    assert.equal(await p.locator('#questions .missed').count(),1);
    await p.click('[data-mode="claim"]');
    assert.match(await p.innerText('#questions'),/20번 주장/);
    await p.click('[data-category="g1"]');
    assert.deepEqual(await p.locator('#questions button').allTextContents(),['20번 요지','21번 주제','22번 제목']);
    assert.equal(await p.innerText('#origin'),'기출 기반 문항');
    assert.match(await p.innerText('#sitting option:checked'),/기출 기반 문항$/);
    assert.ok(await p.isHidden('#collection'));
    assert.equal(await p.locator('#sitting option[value$="-practice"]').count(),0);
    await p.click('#start');
    await p.locator('#work .gloss-toggle').first().click();
    assert.match(await work(),/첫 번째/);
    assert.match(await p.innerText('#source'),/기출 기반 문항/);
    const repeated = p.locator('[data-word=the]');
    await repeated.nth(1).click();
    assert.equal(await repeated.first().getAttribute('aria-pressed'),'false');
    assert.match(await p.innerText('#wordCue'),/첫 번째/);
    await repeated.first().click();
    assert.equal(await p.locator('.sentence.has-clue').count(),2);
    await p.click('#wordCount');
    await p.click('[data-word=river]');
    await p.click('[data-word=rises]');
    await repeated.first().click();
    assert.match(await p.innerText('#wordCue'),/다른 문장/);
    assert.equal(await p.locator('.sentence.has-clue').count(),1);
    await p.click('[data-word=rises]');
    await p.click('[data-word=floods]');
    assert.equal(await p.locator('.word-pick[aria-pressed=true]').count(),2);
    assert.doesNotMatch(await work(),/인과 관계/);
    await p.click('#advance');
    assert.match(await work(),/글의 요지/);
    assert.ok(await p.isHidden('#wordGuide'));
    assert.doesNotMatch(await work(),/river|floods/);
    await choose(1);
    await p.click('#advance');
    assert.match(await p.innerText('#pickedWords'),/제시문 1.*river.*제시문 2.*floods/);
    assert.ok(await p.isDisabled('#submitReason'));
    await p.fill('#reasonText','판단 근거');
    await p.click('#submitReason');
    await p.waitForSelector('#verdict');
    assert.equal(await p.evaluate(()=>window.attempts.at(-1).p_exam_code),'g1-03-creative-v2');
    assert.match(await p.evaluate(()=>window.attempts.at(-1).p_reason_text),/river.*floods\n판단 근거/);
    assert.match(await p.innerText('.word-trace'),/인과 관계/);
    assert.match(await p.innerText('#review .full-review'),/기출 기반 문항/);
    await p.click('#retry');
    assert.equal(await p.locator('.word-pick[aria-pressed=true]').count(),0);
    console.log('Passed separate sessions, 22–24 sequence, access, phase timing, locked answers and delayed grading.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
