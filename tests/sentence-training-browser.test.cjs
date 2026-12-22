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
    if (!/^\/(?:sentence-training\.(?:html|js|css)|app-access\.js)$/.test(pathname)) return route.abort();
    return route.fulfill({ path: path.join(__dirname, '..', pathname) });
  });
  await page.addInitScript(approved => {
    const drills = [20, 24, 33].map(number => ({
      year: 2026, number, reading: [`Opening ${number}.`, `Second ${number}.`],
      context: number === 33 ? ['Before gap.', 'Missing ____ here.', 'After gap.'] : [],
      choices: [1, 2, 3, 4, 5].map(i => `Option ${i}`), answer: 2, explanation: 'Test explanation.'
    }));
    window.supabase = { createClient: () => ({
      auth: { onAuthStateChange() {}, getUser: async () => ({ data: { user: { id: 'test' } } }) },
      rpc: async name => ({ data: name === 'is_admin' ? false : null }),
      from(table) {
        if (table === 'english_sentence_drills') sessionStorage.setItem('requested', 'yes');
        const items = table === 'profiles' ? [{ id: 'test', is_approved: approved }] : drills;
        let rows = items;
        return {
          select() { return this; }, order() { return this; },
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
    const verdict = async pattern => {
      await p.waitForSelector('#verdict');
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
    await verdict(/정답/);

    await p.click('#retry');
    await p.waitForSelector('#work');
    await p.clock.fastForward(121000); // Resume after both deadlines while backgrounded.
    await verdict(/미응답/);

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
    await verdict(/미응답/);

    await p.click('#retry');
    await p.click('#advance');
    assert.match(await work(), /Before gap/);
    await p.click('#advance');
    await checkChoices();
    await choose(1);
    await p.click('#advance');
    await verdict(/오답/);
    console.log('Sentence training access, phase timing and grading passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
