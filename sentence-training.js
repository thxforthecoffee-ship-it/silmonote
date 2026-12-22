(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const node = (tag, text, name) => {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    if (name) el.className = name;
    return el;
  };
  const types = {20:'주장', 22:'요지', 23:'주제', 24:'제목'};
  const prompts = {
    20:'다음 글에서 필자가 주장하는 바로 가장 적절한 것은?',
    22:'다음 글의 요지로 가장 적절한 것은?',
    23:'다음 글의 주제로 가장 적절한 것은?',
    24:'다음 글의 제목으로 가장 적절한 것은?'
  };
  const choose = {title:'정답 선택', seconds:60};
  const plans = {
    main:[{title:'핵심 두 문장', field:'reading', seconds:60}, choose],
    blank:[{title:'첫 두 문장', field:'reading', seconds:120},
           {title:'빈칸 앞뒤 문맥', field:'context', seconds:120}, choose]
  };
  const blank = q => q.number >= 31 && q.number <= 34;
  const idOf = q => q.year + '-' + q.number;
  const title = q => q.year + '학년도 수능 영어 · ' + q.number + '번 · ' + (types[q.number] || '빈칸추론');
  const symbols = '①②③④⑤';
  const labels = {correct:'정답', wrong:'오답', missed:'미응답'};
  const table = 'english_sentence_drills';
  let client, access, menu, current, mode = 'main', busy = false;
  const selected = {};
  let round = null;
  let timer;
  let workInk, reasonInk, reflection;

  const storageKey = q => 'silmonote:sentence:v1:' + access.user.id + ':' + idOf(q);
  function lastResult(q, result) {
    try {
      if (result) localStorage.setItem(storageKey(q), result);
      return localStorage.getItem(storageKey(q));
    } catch {
      // A browser that blocks local storage can still submit to the teacher.
      return null;
    }
  }

  function screen(name) {
    for (const id of ['setup', 'training', 'reasoning', 'result']) $(id).hidden = id !== name;
    $('back').hidden = name === 'training' || name === 'reasoning';
    $('exit').hidden = !$('back').hidden;
    $('status').hidden = true;
    $('reload').hidden = true;
    $('alert').textContent = '';
    window.scrollTo(0, 0);
  }

  function showError(message) {
    $('status').hidden = false;
    $('status').textContent = message;
    $('reload').hidden = false;
    window.scrollTo(0, 0);
  }

  async function init() {
    try {
      client = window.supabase.createClient('https://eseybtzpccvlddpsgwgb.supabase.co', 'sb_publishable_gDNXV1WrDkXMIA9KbOVGIw_r0wUHk-A');
      AppAccess.watch(client);
      access = await AppAccess.requireAccess(client);
      $('feedbackHome').hidden = access.isAdmin;
      if (access.isAdmin) {
        if (new URLSearchParams(location.search).get('preview') !== '1') {
          location.replace('sentence-admin.html');
          return;
        }
        $('back').href = 'sentence-admin.html';
        $('back').textContent = '학생별 훈련 기록';
        $('privacy').textContent = '관리자 체험 모드입니다. 풀이와 근거는 학생 기록에 저장되지 않습니다.';
      }
      const {data, error} = await client.from(table).select('year,number')
        .order('year', {ascending:false}).order('number', {ascending:true});
      AppAccess.assertCurrent(access.version);
      if (error) throw error;
      if (!data?.length) return showError('현재 열려 있는 훈련 문항이 없습니다.');
      menu = data;
      // Start with the latest title question. Each mode remembers its own selection.
      selected.main = menu.find(q => q.number === 24);
      for (const b of document.querySelectorAll('[data-mode]')) {
        b.disabled = !questions(b.dataset.mode).length;
        b.onclick = () => { if (!busy) renderMenu(b.dataset.mode); };
      }
      renderMenu(questions('main').length ? 'main' : 'blank');
      screen('setup');
    } catch {
      showError('훈련 문항을 불러오지 못했습니다. 로그인과 네트워크 연결을 확인해 주세요.');
    }
  }

  const questions = key => menu.filter(q => blank(q) === (key === 'blank'));
  function renderMenu(key) {
    mode = key;
    const list = questions(mode);
    selected[mode] ||= list[0];
    for (const button of document.querySelectorAll('[data-mode]')) {
      button.setAttribute('aria-pressed', button.dataset.mode === mode);
    }
    const steps = [...plans[mode], {title:'근거 작성'}];
    $('flow').replaceChildren(...steps.map((step, i) => {
      const item = node('li');
      item.append(node('b', i+1), node('span', step.field === 'context' ? '빈칸 문맥' : step.title), node('strong', step.seconds ? step.seconds/60 + '분' : '제한 없음'));
      return item;
    }));
    $('questions').replaceChildren();
    for (const year of new Set(list.map(q => q.year))) {
      const row = node('div', null, 'year');
      row.append(node('h3', year + '학년도'));
      for (const q of list.filter(item => item.year === year)) {
        const button = node('button', null, 'question');
        button.type = 'button';
        button.dataset.year = year;
        button.dataset.number = q.number;
        const last = lastResult(q);
        const label = q.number + '번' + (types[q.number] ? ' ' + types[q.number] : '');
        button.append(node('span', label));
        if (Object.hasOwn(labels, last)) button.append(node('small', labels[last], last));
        button.setAttribute('aria-label', year + '학년도 ' + label + (labels[last] ? ', 최근 ' + labels[last] : ''));
        button.onclick = () => {
          if (busy) return;
          selected[mode] = q;
          updatePicker();
        };
        row.append(button);
      }
      $('questions').append(row);
    }
    updatePicker();
  }

  function updatePicker() {
    const q = selected[mode];
    for (const b of document.querySelectorAll('.question')) {
      b.setAttribute('aria-pressed', idOf(b.dataset) === idOf(q));
    }
    $('start').textContent = q.year + '학년도 ' + q.number + '번 시작하기 →';
  }

  async function loadQuestion(q) {
    if (busy || round || reflection) return;
    busy = true;
    $('start').disabled = true;
    $('start').textContent = '준비 중…';
    $('setup').inert = $('result').inert = true;
    try {
      const {data, error} = await client.from(table)
        .select('year,number,reading,context,choices')
        .eq('year', q.year).eq('number', q.number).single();
      AppAccess.assertCurrent(access.version);
      if (error || !data || idOf(data) !== idOf(q) || data.reading?.length !== 2 ||
          (blank(q) && !(data.context?.length >= 2)) || data.choices?.length !== 5) throw Error();
      current = data;
      selected[mode] = q;
      start();
    } catch {
      showError('해당 문항을 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.');
    } finally {
      busy = false;
      $('setup').inert = $('result').inert = false;
      $('start').disabled = false;
      updatePicker();
    }
  }

  function start() {
    if (round || reflection || !current) return;
    AppAccess.assertCurrent(access.version);
    $('review').replaceChildren();
    $('verdict').textContent = '';
    $('source').textContent = title(current);
    screen('training');
    round = {index:0, plan:plans[mode], selected:null, times:{}};
    enterStage(Date.now());
    timer = setInterval(tick, 100);
  }

  function renderSentences(parent, sentences, answer = null) {
    sentences.forEach((sentence, i) => {
      const row = node('div', null, 'sentence');
      const line = node('p');
      line.lang = 'en';
      const [before, after] = sentence.split('____');
      line.append(before);
      if (after !== undefined) {
        const gap = answer ? node('mark', current.choices[answer - 1]) : node('span', null, 'gap');
        if (!answer) {
          gap.append(node('span', 'blank', 'sr'));
          row.classList.add('with-gap');
        }
        line.append(gap, after);
      }
      row.append(node('span', String(i+1).padStart(2, '0'), 'num'), line);
      parent.append(row);
    });
  }

  function renderOptions() {
    const field = node('fieldset');
    field.append(node('legend', prompts[current.number] || '다음 빈칸에 들어갈 말로 가장 적절한 것을 고르시오.'));
    current.choices.forEach((text, i) => {
      const option = node('label', null, 'option');
      const input = node('input');
      input.type = 'radio';
      input.name = 'choice';
      input.value = i+1;
      input.onchange = () => {
        if (!round || Date.now() >= round.end) return tick();
        round.selected = i+1;
        $('advance').disabled = false;
      };
      const content = node('span', text);
      if (current.number >= 23) content.lang = 'en';
      option.append(input, node('b', i+1), content);
      field.append(option);
    });
    $('work').append(field);
  }

  function enterStage(startTime) {
    const {index, plan} = round;
    const step = plan[index];
    round.start = startTime;
    round.end = startTime + step.seconds * 1000;
    $('stage').replaceChildren(node('span', (index+1) + '/' + (plan.length+1)), step.title);
    workInk?.destroy();
    $('work').replaceChildren();
    $('advance').disabled = !step.field;
    if (step.field) {
      renderSentences($('work'), current[step.field]);
      const overlap = step.field === 'context' && current.context[0].includes('____');
      $('tip').textContent = overlap
        ? '첫 문장에 빈칸이 있어 같은 두 문장을 다시 보여 드립니다.'
        : '다음 단계로 넘어가면 문장과 필기가 사라집니다.';
      $('advance').textContent = plan[index+1].field ? '빈칸 문맥 보기 →' : '선택지 보기 →';
    } else {
      renderOptions();
      $('tip').textContent = '선택 모드에서 답을 고르세요. 시간이 끝나면 답이 확정됩니다.';
      $('advance').textContent = '답 확정하고 근거 쓰기 →';
    }
    workInk = window.SentenceInk?.mount({target:$('work'), toolbar:$('workTools')});
    $('alert').textContent = '';
    window.scrollTo(0, 0);
    $('stage').focus({preventScroll:true});
    paintTimer(Date.now());
  }

  function paintTimer(now) {
    const remaining = Math.max(0, round.end - now);
    const seconds = Math.ceil(remaining / 1000);
    const value = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    if ($('clock').textContent !== value) {
      $('clock').textContent = value;
      $('training').classList.toggle('urgent', seconds <= 10);
      if (seconds === 10) $('alert').textContent = '10초 남았습니다.';
    }
    $('track').firstElementChild.style.transform = 'scaleX(' + remaining / (round.end - round.start) + ')';
  }

  // A throttled tab must not extend either deadline. Carry elapsed time over
  // automatic transitions, but give a full new period after an early advance.
  function recordStage(end) {
    const step = round.plan[round.index];
    round.times[step.field || 'choice'] = Math.min(step.seconds * 1000, Math.max(0, end-round.start));
  }

  function tick() {
    if (!round) return;
    const now = Date.now();
    while (now >= round.end) {
      recordStage(round.end);
      if (++round.index === round.plan.length) return lockChoice(true);
      enterStage(round.end);
    }
    paintTimer(now);
  }

  function advance() {
    if (!round) return;
    const now = Date.now();
    if (now >= round.end) return tick();
    const last = round.index === round.plan.length-1;
    if (last && round.selected === null) return;
    recordStage(now);
    if (last) return lockChoice(false);
    round.index++;
    enterStage(now);
  }

  function stop() {
    clearInterval(timer);
    round = null;
    workInk?.destroy();
    workInk = null;
    $('work').replaceChildren();
    if ($('confirmExit').open) $('confirmExit').close('resume');
  }

  // Keep one id per attempt so a late lock request or network retry cannot
  // duplicate an attempt. A lock never returns the key, only a completed reason does.
  async function sendAttempt(attempt, evidence) {
    AppAccess.assertCurrent(access.version);
    const {data, error} = await client.rpc('record_sentence_attempt', {
      ...attempt.fields,
      p_reason_text:evidence?.text || null,
      p_reason_png:evidence?.png || null,
      p_reason_ms:evidence?.ms ?? null
    });
    AppAccess.assertCurrent(access.version);
    if (error || !data) throw Error('save');
    return data;
  }

  function updateReason() {
    $('submitReason').disabled = busy || !reflection ||
      (!$('reasonText').value.trim() && !reasonInk?.hasInk());
  }

  function clearReason() {
    reflection = null;
    reasonInk?.destroy();
    reasonInk = null;
    $('reasonText').value = '';
    $('lockedChoice').replaceChildren();
    $('reasonStatus').textContent = '';
    $('submitReason').disabled = true;
  }

  function lockChoice(timeout) {
    const {selected:pick, times} = round;
    stop();
    const attempt = {
      pick, timeout, started:Date.now(),
      elapsed:times.reading + (times.context || 0) + times.choice,
      fields:{
        p_id:crypto.randomUUID(), p_owner:access.user.id,
        p_year:current.year, p_number:current.number, p_choice:pick,
        p_reading_ms:times.reading, p_context_ms:times.context ?? null, p_choice_ms:times.choice
      }
    };
    reflection = attempt;
    screen('reasoning');
    $('reasonSource').textContent = title(current);
    const count = plans[mode].length + 1;
    $('reasonTitle').replaceChildren(node('span', count + '/' + count), pick ? '선택한 이유와 근거' : '어디에서 막혔나요?');
    $('lockedChoice').replaceChildren(
      node('b', timeout ? '시간 종료' : '확정한 답'),
      node('span', pick ? symbols[pick-1] + ' ' + current.choices[pick-1] : '미응답')
    );
    $('reasonPrompt').textContent = pick
      ? '어떤 표현이 결정적인 단서였나요? 그 단서가 선택한 답과 어떻게 이어지는지 적어 보세요.'
      : '마지막까지 고민한 선택지나 답을 정하기 어려웠던 이유를 적어 보세요.';
    $('reasonText').value = '';
    $('reasonStatus').className = '';
    $('reasonStatus').textContent = access.isAdmin ? '관리자 체험 · 학생 기록에 저장되지 않습니다.' : '답과 풀이 시간을 저장하고 있어요.';
    reasonInk = window.SentenceInk?.mount({
      target:$('reasonPad'), toolbar:$('reasonTools'), pad:true, onChange:updateReason
    });
    $('reasonPad').hidden = !reasonInk;
    updateReason();
    $('reasonTitle').focus({preventScroll:true});
    if (!access.isAdmin) {
      sendAttempt(attempt, null).then(() => {
        if (reflection === attempt && !attempt.tried)
          $('reasonStatus').textContent = '답이 확정되었습니다. 근거를 제출하면 선생님도 볼 수 있어요.';
      }).catch(() => {
        if (reflection === attempt && !attempt.tried) {
          $('reasonStatus').className = 'error';
          $('reasonStatus').textContent = '답 저장을 확인하지 못했습니다. 근거 제출 시 함께 다시 저장합니다.';
        }
      });
    }
  }

  async function submitReason() {
    if (!reflection || busy) return;
    const attempt = reflection;
    const ms = Math.min(2147483647, Math.max(0, Date.now() - attempt.started));
    busy = true;
    attempt.tried = true;
    $('reasoning').querySelector('.reason-editor').inert = true;
    $('exit').disabled = $('submitReason').disabled = true;
    $('reasonStatus').className = '';
    $('reasonStatus').textContent = '제출하고 있어요…';
    try {
      const evidence = {text:$('reasonText').value.trim(), png:reasonInk?.toPNG() || null, ms};
      if (!evidence.text && !evidence.png) {
        $('reasonStatus').textContent = '선택 이유를 입력하거나 손글씨로 적어 주세요.';
        return;
      }
      const data = await sendAttempt(attempt, evidence);
      if (attempt !== reflection) return;
      if (!Number.isInteger(data.answer) || data.answer < 1 || data.answer > 5 || !data.explanation) throw Error('grade');
      clearReason();
      finish(data, attempt, data.saved_ms == null ? evidence :
        {text:data.saved_text, png:data.saved_png, ms:data.saved_ms});
    } catch {
      $('reasonStatus').className = 'error';
      $('reasonStatus').textContent = '제출을 확인하지 못했습니다. 작성 내용은 유지됩니다. 연결을 확인하고 다시 제출해 주세요.';
    } finally {
      busy = false;
      $('reasoning').querySelector('.reason-editor').inert = false;
      $('exit').disabled = false;
      updateReason();
    }
  }

  $('reasonText').oninput = updateReason;
  $('submitReason').onclick = submitReason;

  function finish({answer, explanation}, {pick, timeout, elapsed, fields}, evidence) {
    const verdict = pick === null ? 'missed' : pick === answer ? 'correct' : 'wrong';
    lastResult(current, verdict);
    screen('result');
    const total = Math.ceil(elapsed / 1000);
    const time = (total >= 60 ? Math.floor(total / 60) + '분 ' : '') + (total % 60) + '초';
    $('resultSource').textContent = title(current);
    $('verdict').className = verdict;
    $('verdict').textContent = ({missed:'시간 종료 · 미응답', correct:'정답입니다', wrong:'오답입니다'})[verdict];
    $('verdict').append(node('small', (timeout && pick ? '자동 확정 · ' : '') + '풀이 ' + time));
    const review = $('review');
    const answerLine = (label, num, style) => {
      const row = node('div', null, 'answer ' + style);
      row.append(node('b', label), node('span', num ? symbols[num-1] + ' ' + current.choices[num-1] : '미응답'));
      return row;
    };
    review.replaceChildren();
    if (verdict !== 'correct') review.append(answerLine('내 답', pick, verdict));
    review.append(answerLine(verdict === 'correct' ? '내 답 · 정답' : '정답', answer, 'correct'));
    const own = node('details', null, 'evidence');
    own.append(node('summary', '내가 쓴 근거 · ' + Math.ceil(evidence.ms / 1000) + '초'));
    if (evidence.text) own.append(node('p', evidence.text));
    if (evidence.png) {
      const img = node('img');
      img.alt = '손글씨로 작성한 근거';
      img.src = evidence.png;
      own.append(img);
    }
    review.append(own);
    if (!access.isAdmin) {
      const link = node('a', '이 풀이의 선생님 피드백 확인 →', 'feedback-link');
      link.href = 'sentence-feedback.html?attempt=' + encodeURIComponent(fields.p_id);
      review.append(link);
    }
    const reason = node('div', null, 'reason');
    reason.append(node('h2', '판단 근거'), node('p', explanation));
    review.append(reason);
    // The blank may be in the opening itself. Show overlapping sentences once.
    const recap = node('div', null, 'recap');
    recap.append(node('h2', blank(current) ? '정답을 넣어 다시 읽기' : '핵심 두 문장 다시 읽기'));
    renderSentences(recap, [...new Set([...current.reading, ...current.context])], answer);
    review.append(recap);
    $('verdict').focus({preventScroll:true});
    $('next').hidden = questions(mode).length < 2;
  }

  function toMenu() {
    stop();
    clearReason();
    current = null;
    $('review').replaceChildren();
    renderMenu(mode);
    screen('setup');
    document.querySelector('.question[aria-pressed=true]').focus({preventScroll:true});
  }

  $('advance').onclick = advance;
  $('start').onclick = () => loadQuestion(selected[mode]);
  $('list').onclick = toMenu;
  $('retry').onclick = start;
  $('next').onclick = () => {
    const list = questions(mode);
    const index = list.findIndex(q => idOf(q) === idOf(current));
    loadQuestion(list[(index + 1) % list.length]);
  };
  $('reload').onclick = () => location.reload();
  $('exit').onclick = () => {
    if (busy) return;
    $('exitMessage').textContent = reflection
      ? '작성 중인 근거가 사라집니다.' + (access.isAdmin ? '' : ' 이미 저장된 답과 풀이 시간은 그대로 남습니다.')
      : '답을 확정하기 전에는 기록이 남지 않습니다. 선택하는 동안에도 시간은 계속 흘러갑니다.';
    $('confirmExit').returnValue = 'resume';
    $('confirmExit').showModal();
  };
  $('confirmExit').onclose = () => {
    if ((round || reflection) && $('confirmExit').returnValue === 'exit') toMenu();
  };
  document.addEventListener('visibilitychange', tick);
  window.addEventListener('focus', tick);
  document.addEventListener('keydown', e => {
    if (!round || $('confirmExit').open || e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
    if (Date.now() >= round.end) return tick();
    if (round.index === round.plan.length - 1 && /^[1-5]$/.test(e.key)) {
      const input = $('work').querySelectorAll('input')[Number(e.key)-1];
      input.focus();
      input.click();
    }
  });
  init();
})();
