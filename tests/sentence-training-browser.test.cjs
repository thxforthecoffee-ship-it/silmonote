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
    if (!/^\/(?:sentence-training\.html|sentence-(?:training|ink)\.(?:js|css)|app-access\.js)$/.test(pathname)) return route.abort();
    return route.fulfill({ path: path.join(__dirname, '..', pathname) });
  });
  await page.addInitScript(approved => {
    const drills = [20, 24, 33].map(number => ({
      year: 2026, number, reading: [`Opening ${number}.`, `Second ${number}.`],
      context: number === 33 ? ['Before gap.', 'Missing ____ here.', 'After gap.'] : [],
      choices: [1, 2, 3, 4, 5].map(i => `Option ${i}`)
    }));
    window.attempts = [];
    window.supabase = { createClient: () => ({
      auth: { onAuthStateChange() {}, getUser: async () => ({ data: { user: { id: 'test' } } }) },
      async rpc(name, params) {
        if (name === 'is_admin') return { data: false };
        if (name !== 'record_sentence_attempt') throw new Error('Unexpected RPC: ' + name);
        window.attempts.push(structuredClone(params));
        return { data: params.p_reason_ms == null ? { locked: true } : { answer: 2, explanation: 'Test explanation.' } };
      },
      from(table) {
        if (table === 'english_sentence_drills') sessionStorage.setItem('requested', 'yes');
        const items = table === 'profiles' ? [{ id: 'test', is_approved: approved }] : drills;
        let rows = items;
        return {
          select(fields) {
            if (table === 'english_sentence_drills' && /\*|answer|explanation/.test(fields)) {
              throw new Error('Answer fields requested before submission');
            }
            return this;
          },
          order() { return this; },
          eq(key, value) { rows = rows.filter(item => item[key] === value); return this; },
          single() { return { data: rows.length === 1 ? rows[0] : null }; },
          maybeSingle() { return this.single(); },
          then(resolve) { resolve({ data: rows.map(({ year, number }) => ({ year, number })) }); }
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
      for (const key of ['p_id', 'p_year', 'p_number', 'p_choice', 'p_reading_ms', 'p_context_ms', 'p_choice_ms']) {
        assert.equal(submit[key], lock[key]);
      }
      assert.equal(submit.p_reason_ms, 7000);
      if (handwritten) assert.match(submit.p_reason_png, /^data:image\/png;base64,iVBOR/);
      else assert.match(submit.p_reason_text, /benefits and risks/);
      assert.match(await p.innerText('#verdict'), pattern);
      assert.match(await p.innerText('#review'), /Test explanation/);
    };
    const checkChoices = async () => {
      assert.equal(await p.locator('#work input[type=radio]').count(), 5);
      assert.doesNotMatch(await work(), /Opening|Second|Before gap|Missing|After gap|Test explanation/);
    };
    await p.click('#start');
    await p.waitForSelector('#work');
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

    await p.click('#retry');
    await p.waitForSelector('#work');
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
    assert.doesNotMatch(await work(), /Before gap|Option/);
    await p.clock.runFor(1000);
    await p.clock.fastForward(119000);
    assert.match(await work(), /Before gap\.[\s\S]*Missing[\s\S]*After gap\./);
    assert.doesNotMatch(await work(), /Opening|Second|Option/);
    await p.clock.runFor(1000);
    await checkChoices();
    await p.clock.fastForward(60000);
    await grade(/미응답/, 33, null, [120000, 120000, 60000]);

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
    console.log('Sentence training access, phase timing, locked answers and delayed grading passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
