(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const node = (tag, text, name) => {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    if (name) el.className = name;
    return el;
  };
  const prompts = {
    주장:'다음 글에서 필자가 주장하는 바로 가장 적절한 것은?',
    요지:'다음 글의 요지로 가장 적절한 것은?',
    주제:'다음 글의 주제로 가장 적절한 것은?',
    제목:'다음 글의 제목으로 가장 적절한 것은?'
  };
  const choose = {title:'정답 선택', seconds:60};
  const plans = {
    main:[{title:'핵심 두 문장', field:'reading', seconds:60}, choose],
    blank:[{title:'첫 두 문장', field:'reading', seconds:120},
           {title:'빈칸 문맥과 추론 단서', field:'context', seconds:120}, choose]
  };
  plans.claim = plans.main;
  const exam = window.SentenceExam;
  const blank = q => q.number >= 31 && q.number <= 34;
  const idOf = exam.id;
  const title = q => exam.label(q) + ' · ' + q.number + '번 · ' + exam.type(q);
  const symbols = '①②③④⑤';
  const labels = {correct:'정답', wrong:'오답', missed:'미응답'};
  const table = 'english_sentence_items';
  let client, access, menu, current, mode = 'main', busy = false;
  const selected = {};
  let round = null;
  let timer;
  let workInk, reasonInk, reflection;

  const storageKey = q => 'silmonote:sentence:v2:' + access.user.id + ':' + idOf(q);
  function clearRetiredBadges() {
    // Old result badges are kept on the device, separate from the submission.
    const prefix = 'silmonote:sentence:v1:' + access.user.id + ':';
    try {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith(prefix)) localStorage.removeItem(key);
      }
    } catch { /* Storage may be disabled. The current version ignores all v1 badges. */ }
  }

  function studentItem(q) {
    return exam.revised(q) || (exam.code(q) === 'csat' && q.year >= 2027) ||
      /^g3-0[69]-original$/.test(exam.code(q));
  }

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
      if (!access.isAdmin) {
        clearRetiredBadges();
        $('collection').remove();
      }
      if (access.isAdmin) {
        if (new URLSearchParams(location.search).get('preview') !== '1') {
          location.replace('sentence-admin.html');
          return;
        }
        $('back').href = 'sentence-admin.html';
        $('back').textContent = '학생별 훈련 기록';
        $('privacy').textContent = '관리자 체험 모드입니다. 풀이와 근거는 학생 기록에 저장되지 않습니다.';
      }
      const {data,error} = await client.from(table).select('exam_code,year,number,paper_guide')
        .order('year',{ascending:false}).order('exam_code',{ascending:false}).order('number');
      AppAccess.assertCurrent(access.version);
      if (error) throw error;
      // Filter before resolving bookmarks, including obsolete preview links.
      const items = data || [];
      menu = exam.latest(access.isAdmin ? items : items.filter(studentItem));
      if (!menu.length) return showError('현재 열려 있는 훈련 문항이 없습니다.');
      for (const button of document.querySelectorAll('[data-category]')) {
        button.disabled = !menu.some(q => exam.category(q) === button.dataset.category);
        button.onclick = () => { if (!busy) selectCategory(button.dataset.category); };
      }
      for (const button of document.querySelectorAll('[data-mode]')) {
        button.onclick = () => { if (!busy) renderMenu(button.dataset.mode); };
      }
      $('sitting').onchange = () => {
        if (busy) return;
        sessions[category] = $('sitting').value;
        renderMenu(mode);
      };
      const params = new URLSearchParams(location.search);
      const requested = menu.find(q => exam.baseCode(exam.code(q)) === exam.baseCode(params.get('exam') || '') &&
        q.year === Number(params.get('year')) && q.number === Number(params.get('number')));
      if (requested) {
        const key = exam.key(requested);
        sessions[exam.category(requested)] = key;
        archives[exam.category(requested)] = exam.archive(requested);
        selected[key + ':' + questionMode(requested)] = requested;
        selectCategory(exam.category(requested));
        renderMenu(questionMode(requested));
      } else {
        selectCategory(menu.some(q => exam.category(q)==='csat') ? 'csat' : exam.category(menu[0]));
      }
      screen('setup');
    } catch {
      showError('훈련 문항을 불러오지 못했습니다. 로그인과 네트워크 연결을 확인해 주세요.');
    }
  }

  let category;
  const sessions = {}, archives = {};
  const questionMode = q => blank(q) ? 'blank' : exam.type(q) === '주장' ? 'claim' : 'main';
  const questions = key => menu.filter(q => exam.key(q) === sessions[category] && questionMode(q) === key)
    .sort((a,b) => a.number - b.number);

  function selectCategory(next) {
    category = next;
    for (const button of document.querySelectorAll('[data-category]')) {
      button.setAttribute('aria-pressed', button.dataset.category === category);
    }
    const candidates = menu.filter(q => exam.category(q) === category);
    if (access.isAdmin) {
      const hasNew = candidates.some(q => !exam.archive(q));
      archives[category] ??= !hasNew;
      $('collection').hidden = !hasNew || !candidates.some(exam.archive);
      for (const button of document.querySelectorAll('[data-archive]')) {
        const archive = button.dataset.archive === '1';
        button.setAttribute('aria-pressed',String(archive === archives[category]));
        button.onclick = () => {
          if (busy || archive === archives[category]) return;
          archives[category] = archive;
          delete sessions[category];
          selectCategory(category);
        };
      }
    }
    const exams = new Map(candidates.filter(q => !access.isAdmin || exam.archive(q) === archives[category]).map(q => [exam.key(q),q]));
    const options = [];
    for (const [key,q] of exams) {
      const suffix = category === 'csat' && !exam.creative(q) ? ' 수능 · 홀수형' : ' · ' + exam.form(q);
      options.push(new Option(exam.sitting(q, exam.creative(q)) + suffix,key));
    }
    $('sitting').replaceChildren(...options);
    sessions[category] ||= options[0].value;
    $('sitting').value = sessions[category];
    renderMenu('main');
  }

  function renderMenu(key) {
    const available = ['main','claim','blank'].filter(type => questions(type).length);
    mode = available.includes(key) ? key : available[0];
    const list = questions(mode);
    const slot = sessions[category] + ':' + mode;
    selected[slot] ||= list[0];
    $('types').hidden = available.length < 2;
    for (const b of document.querySelectorAll('[data-mode]')) {
      b.hidden = !available.includes(b.dataset.mode);
      b.setAttribute('aria-pressed', b.dataset.mode === mode);
    }
    const isPractice = exam.practice(list[0]);
    $('origin').textContent = exam.form(list[0]);
    const main = questions('main');
    if (main.length) document.querySelector('[data-mode="main"]').textContent = main[0].number + '~' + main.at(-1).number + '번';
    $('paper').textContent = exam.source(list[0]);
    $('adaptation').hidden = !isPractice && !exam.creative(list[0]);
    $('adaptation').textContent = isPractice ? '원문의 뜻과 선택지 순서를 유지하면서 일부 어휘를 더 쉬운 표현으로 바꿨어요.' : '기출의 소재와 출제 유형을 참고해 지문과 선택지를 새로 만들었어요.';
    const steps = [...plans[mode], {title:'근거 작성'}];
    $('flow').replaceChildren(...steps.map((step, i) => {
      const item = node('li');
      item.append(node('b',i+1),node('span',step.field === 'context' ? '문맥과 단서' : step.title),node('strong',step.seconds ? step.seconds/60 + '분' : '제한 없음'));
      return item;
    }));
    $('questions').style.setProperty('--columns',list.length);
    $('questions').replaceChildren(...list.map(q => {
      const b = node('button',null,'question');
      b.type = 'button';
      b.dataset.year = q.year;
      b.dataset.number = q.number;
      b.dataset.id = idOf(q);
      const last = lastResult(q);
      const label = q.number + '번' + (blank(q) ? '' : ' ' + exam.type(q));
      b.append(node('span',label));
      if (Object.hasOwn(labels,last)) b.append(node('small',labels[last],last));
      b.setAttribute('aria-label', exam.label(q) + ' ' + label + (labels[last] ? ', 최근 ' + labels[last] : ''));
      b.onclick = () => {
        if (busy) return;
        selected[slot] = q;
        updatePicker();
      };
      return b;
    }));
    updatePicker();
  }

  const selection = () => selected[sessions[category] + ':' + mode];
  function updatePicker() {
    const q = selection();
    for (const b of document.querySelectorAll('.question')) {
      b.setAttribute('aria-pressed', b.dataset.id === idOf(q));
    }
    $('booklet').hidden = !q.paper_guide;
    if (q.paper_guide) {
      $('original').href = SentencePaper.official + '#page=' + q.paper_guide.page;
      const ready = SentencePaper.get(q);
      $('fileStatus').textContent = ready ? '원문 준비 완료 · 이 창에서 바로 풀 수 있어요.' :
        '시작할 때 평가원 PDF에서 지문과 선택지를 읽습니다. 준비가 끝난 뒤 시간이 시작돼요.';
      $('fileLabel').hidden = !!ready;
    }
    $('start').textContent = q.number + '번 ' + exam.type(q) + ' 시작하기 →';
  }

  const bookletItems = q => menu.filter(item => item.paper_guide && exam.key(item) === exam.key(q));
  $('file').onchange = async () => {
    const file = $('file').files[0];
    $('file').value = '';
    if (!file || busy) return;
    const q = selection();
    busy = $('setup').inert = true;
    $('fileStatus').textContent = '기기에서 확인하고 있어요. 파일은 전송하지 않습니다.';
    try {
      await SentencePaper.open(file,bookletItems(q));
      updatePicker();
      if (!SentencePaper.get(q)) throw Error();
    } catch {
      $('fileStatus').textContent = '이 문항이 보이지 않아요. 평가원의 2027학년도 영어 홀수형 PDF를 선택해 주세요.';
    } finally {
      busy = $('setup').inert = false;
    }
  };

  async function loadQuestion(q) {
    if (busy || round || reflection) return;
    busy = true;
    $('start').disabled = true;
    $('start').textContent = '준비 중…';
    $('setup').inert = $('result').inert = true;
    let downloadFailed = false;
    try {
      if (q.paper_guide && !SentencePaper.get(q)) {
        downloadFailed = true;
        $('start').textContent = '평가원 원문 준비 중…';
        await SentencePaper.download(bookletItems(q));
        if (!SentencePaper.get(q)) throw Error();
        downloadFailed = false;
      }
      const {data, error} = await client.from(table)
        .select('exam_code,year,number,reading,context,choices,paper_url,chunks,clue_sentences')
        .eq('exam_code',exam.code(q))
        .eq('year', q.year).eq('number', q.number).single();
      AppAccess.assertCurrent(access.version);
      if (error || !data || idOf(data) !== idOf(q)) throw Error();
      current = q.paper_guide ? {...data,...SentencePaper.get(q)} : data;
      if (current.reading?.length !== 2 || (blank(q) && !(current.context?.length >= 2)) ||
          current.choices?.length !== 5) throw Error();
      selected[sessions[category] + ':' + mode] = q;
      start();
    } catch {
      if (downloadFailed) {
        toMenu();
        selected[sessions[category] + ':' + mode] = q;
      } else showError('해당 문항을 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.');
    } finally {
      busy = false;
      $('setup').inert = $('result').inert = false;
      $('start').disabled = false;
      updatePicker();
      if (downloadFailed) {
        $('fileStatus').textContent = '자동으로 열지 못했어요. 위 문제지를 저장하고 아래에서 PDF를 선택하세요. 파일은 서버에 전송하지 않아요.';
        $('booklet').scrollIntoView({block:'center'});
      }
    }
  }

  function start() {
    if (round || reflection || !current) return;
    AppAccess.assertCurrent(access.version);
    $('review').replaceChildren();
    $('verdict').textContent = '';
    $('source').textContent = title(current);
    screen('training');
    round = {index:0, plan:plans[mode], selected:null, times:{}, words:new Map()};
    enterStage(Date.now());
    timer = setInterval(tick, 100);
  }

  // The English line stays in place when its own phrase-by-phrase reading opens.
  function readingHelp(sentence, i) {
    const parts = current.chunks?.[i];
    if (typeof parts === 'string' && parts.trim() && sentence.includes('____') === parts.includes('____')) {
      const block = node('details',null,'gloss ordered-gloss');
      block.append(node('summary','해석 보기','gloss-toggle'));
      const line = node('p');
      for (const part of parts.split(/\s*\/\s*/)) line.append(node('span',part));
      block.append(line);
      block.ontoggle = () => {
        block.firstChild.setAttribute('aria-expanded',String(block.open));
        block.firstChild.textContent = block.open ? '해석 접기' : '해석 보기';
        workInk?.resize?.();
      };
      return block;
    }
    const roles = {S:'주어',V:'서술어',M:'수식어구',C:'연결어'};
    if (!Array.isArray(parts) || !parts.length ||
        !parts.every(p => Array.isArray(p) && p.length === 3 && Object.hasOwn(roles,p[0]) &&
          typeof p[1] === 'string' && typeof p[2] === 'string' && p[2].trim()) ||
        parts.map(p => p[1]).join(' ') !== sentence ||
        parts.some(([,en,ko]) => en.includes('____') !== ko.includes('____'))) return null;
    const host = node('div',null,'gloss');
    const toggle = node('button','해석 보기','gloss-toggle');
    toggle.type = 'button';
    const list = node('ol',null,'gloss-list');
    list.hidden = true;
    list.id = 'reading-guide-' + i;
    list.setAttribute('aria-label',(i+1) + '번 문장 영어 어순 해석');
    toggle.setAttribute('aria-expanded','false');
    toggle.setAttribute('aria-label',(i+1) + '번 문장 해석 보기');
    toggle.setAttribute('aria-controls',list.id);
    toggle.onclick = () => {
      if (!round || round.index !== 0 || Date.now() >= round.end) return tick();
      list.hidden = !list.hidden;
      toggle.textContent = list.hidden ? '해석 보기' : '해석 접기';
      toggle.setAttribute('aria-label',(i+1) + '번 문장 ' + toggle.textContent);
      toggle.setAttribute('aria-expanded',String(!list.hidden));
      if (!list.hidden && !list.childElementCount) {
        for (const [role,en,ko] of parts) {
          const chunk = node('li',null,'part-' + role);
          const source = node('span',en,'gloss-original');
          source.lang = 'en';
          chunk.append(node('b',roles[role]),source,node('span',ko,'gloss-meaning'));
          list.append(chunk);
        }
      }
      workInk?.resize?.();
    };
    host.append(toggle,list);
    return host;
  }

  // The pre-choice prompt contains questions only. The explanation belongs
  // to the graded response and is never requested with the question.
  const hasText = value => typeof value === 'string' && value.trim().length > 0;
  function predictionPrompt() {
    const prompt = current.clue_sentences?.prompt;
    if (!hasText(prompt?.ask) || !hasText(prompt.predict)) return null;
    const box = node('aside',null,'prediction');
    box.setAttribute('aria-label','빈칸 추론 안내');
    box.append(node('b','빈칸이 묻는 것'),node('span',prompt.ask),
      node('b','먼저 추론해 보기'),node('span',prompt.predict));
    return box;
  }

  // Use the sentence's place in the passage, even when excerpts are reordered.
  function positionName(n, total) {
    if (n === 1) return '첫 문장';
    if (n === total) return '마지막 문장';
    if (n === 2) return '두 번째 문장';
    if (n === total-1) return '끝에서 두 번째 문장';
    const ordinal = ['','','','세','네','다섯','여섯','일곱','여덟','아홉','열'];
    return ordinal[n] ? ordinal[n] + ' 번째 문장' : n + '번째 문장';
  }

  // Let the reader choose clues before seeing any answers. These markings are
  // deliberately independent of the terms returned only after submission.
  function paintWords() {
    if (!round) return;
    const count = round.words.size;
    const marked = new Set([...round.words.values()].map(p => p.line));
    $('wordCount').textContent = count ? count + '/3 · 초기화' : '0/3';
    $('wordCount').disabled = count === 0;
    let hint = '두 문장에서 핵심어를 하나씩 눌러 보세요.';
    if (marked.size > 1) {
      hint = blank(current) ? '두 단서가 빈칸의 내용과 어떻게 이어지나요?' :
        '두 단서가 어떻게 연결되나요? 한 문장으로 묶어 보세요.';
    } else if (blank(current)) {
      hint = count ? '다른 문장에서도 빈칸에 필요한 단서를 찾아보세요.' : '빈칸을 추론할 근거가 될 단어를 눌러 보세요.';
    } else if (count) {
      hint = (marked.has(1) ? '두 번째' : '첫 번째') + ' 문장에서도 단서를 찾아보세요.';
    }
    $('wordCue').textContent = hint;
    for (const el of $('work').querySelectorAll('.word-pick')) {
      const active = round.words.has(el.dataset.pick);
      el.setAttribute('aria-pressed', String(active));
      el.setAttribute('aria-disabled', String(!active && count >= 3));
    }
    for (const row of $('work').querySelectorAll('.sentence')) {
      row.classList.toggle('has-clue', marked.has(Number(row.dataset.line)));
    }
  }
  $('wordCount').onclick = () => {
    if (!round) return;
    round.words.clear();
    paintWords();
  };

  function addWords(line, text, position) {
    let start = 0;
    for (const match of text.matchAll(/[A-Za-z]+(?:['’‐-][A-Za-z]+)*/g)) {
      const word = match[0];
      line.append(text.slice(start,match.index));
      const btn = node('button',word,'word-pick');
      btn.dataset.word = word.toLowerCase();
      // The same word can carry different meanings in two sentences.
      btn.dataset.pick = position + ':' + btn.dataset.word;
      btn.type = 'button';
      btn.onclick = () => {
        if (!round || Date.now() >= round.end) return;
        const key = btn.dataset.pick;
        if (round.words.has(key)) round.words.delete(key);
        else if (round.words.size < 3) {
          if (round.words.size === 2 && [...round.words.values()].every(p => p.line === position)) {
            $('wordCue').textContent = '마지막 한 단어는 다른 문장에서 골라 보세요.';
            return;
          }
          round.words.set(key, {line:position, word});
        }
        else {
          $('wordCue').textContent = '최대 3개까지예요. 고른 단어를 다시 누르면 해제돼요.';
          return;
        }
        paintWords();
      };
      line.append(btn);
      start = match.index + word.length;
    }
    line.append(text.slice(start));
  }

  function renderSentences(parent, sentences, answer = null, positions = []) {
    sentences.forEach((sentence, i) => {
      const row = node('div', null, 'sentence');
      const position = positions[i] ?? i+1;
      row.dataset.line = position;
      const line = node('p');
      line.lang = 'en';
      const [before, after] = sentence.split('____');
      if (answer) line.append(before);
      else addWords(line,before,position);
      if (after !== undefined) {
        const gap = answer ? node('mark', current.choices[answer - 1]) : node('span', null, 'gap');
        if (!answer) {
          gap.append(node('span', 'blank', 'sr'));
          row.classList.add('with-gap');
        }
        line.append(gap);
        if (answer) line.append(after);
        else addWords(line,after,position);
      }
      const body = node('div',null,'sentence-body');
      if (!answer && after !== undefined && blank(current)) {
        const position = positions[i] ?? (sentences === current.reading ? i+1 : null);
        const total = current.clue_sentences?.total;
        if (Number.isInteger(position) && position > 0) {
          const caption = node('small',null,'blank-position');
          caption.append(node('b',positionName(position,total)));
          if (Number.isInteger(total) && total >= position) caption.append(' · 전체 ' + total + '문장');
          body.append(caption);
        }
      }
      body.append(line);
      if (!answer && sentences === current.reading) {
        const help = readingHelp(sentence,i);
        if (help) body.append(help);
      }
      if (!answer && after !== undefined && blank(current)) {
        const prompt = predictionPrompt();
        if (prompt) body.append(prompt);
      }
      row.append(node('span', String(positions[i] ?? i+1).padStart(2,'0'), 'num'), body);
      parent.append(row);
    });
  }

  function renderContext() {
    const {positions = [], extra = []} = current.clue_sentences || {};
    const work = $('work');
    const groups = [{label:'빈칸과 앞뒤 문장', sentences:current.context, positions}];
    if (extra.length) {
      groups.push({label:'추론 단서', sentences:extra.map(t => t[1]), positions:extra.map(t => t[0])});
      // If the opening already contained the blank, surface new evidence first.
      if (current.reading.some(s => s.includes('____'))) groups.reverse();
    }
    for (const group of groups) {
      const section = node('div',null,'context-group');
      if (groups.length > 1) section.append(node('h2',group.label));
      renderSentences(section,group.sentences,null,group.positions);
      work.append(section);
    }
  }

  function renderOptions() {
    const field = node('fieldset');
    field.append(node('legend', prompts[exam.type(current)] || '다음 빈칸에 들어갈 말로 가장 적절한 것을 고르시오.'));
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
      if (!['주장','요지'].includes(exam.type(current))) content.lang = 'en';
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
    $('wordGuide').hidden = !step.field;
    if (!step.field) $('wordCue').textContent = '';
    if (step.field) {
      if (step.field === 'context') renderContext();
      else renderSentences($('work'),current.reading);
      paintWords();
      $('tip').textContent = step.field === 'context' && current.clue_sentences
        ? '번호는 원문에서의 문장 순서입니다. 다음 단계에서는 선택지만 보입니다.'
        : '다음 단계로 넘어가면 문장과 필기가 사라집니다.';
      $('advance').textContent = plan[index+1].field ? '문맥과 단서 보기 →' : '선택지 보기 →';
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
    const {data, error} = await client.rpc('record_sentence_item', {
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
    $('pickedWords').replaceChildren();
    $('reasonStatus').textContent = '';
    $('submitReason').disabled = true;
  }

  function lockChoice(timeout) {
    const {selected:pick, times} = round;
    const groups = new Map();
    for (const {line,word} of round.words.values()) {
      if (!groups.has(line)) groups.set(line, []);
      groups.get(line).push(word);
    }
    const words = [...groups].sort(([a],[b]) => a - b).map(([n,list]) =>
      (blank(current) ? n + '번 문장' : '제시문 ' + n) + ' · ' + list.join(', '));
    stop();
    const attempt = {
      pick, timeout, started:Date.now(),
      prefix:words.length ? '내가 고른 핵심어 · ' + words.join(' / ') + '\n' : '',
      elapsed:times.reading + (times.context || 0) + times.choice,
      fields:{
        p_id:crypto.randomUUID(), p_owner:access.user.id,
        p_exam_code:exam.code(current), p_year:current.year, p_number:current.number, p_choice:pick,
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
    $('pickedWords').hidden = !words.length;
    $('pickedWords').textContent = attempt.prefix;
    $('reasonText').maxLength = 2000-attempt.prefix.length;
    $('reasonPrompt').textContent = pick
      ? (blank(current) ? '어떤 단서들이 빈칸에 필요한 내용을 가리켰나요? 두 단서를 연결해 설명해 보세요.'
        : '각 문장에서 찾은 두 단서를 연결해 보세요. 한쪽만 설명하는 선택지는 왜 제외했나요?')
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
      // Marking a word alone never satisfies the written-reason requirement.
      if (attempt.prefix) evidence.text = (attempt.prefix + evidence.text).trim();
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

  function choicesReview(translations, answer, pick) {
    const box = node('div',null,'review-choices');
    const list = node('ol');
    list.id = 'review-options';
    list.hidden = true;
    const hasKorean = Array.isArray(translations) && translations.length === current.choices.length &&
      translations.every(hasText);
    const label = hasKorean ? '선택지 해석' : '전체 선택지';
    const button = node('button',label+' 보기','gloss-toggle');
    button.type = 'button';
    button.setAttribute('aria-controls',list.id);
    button.setAttribute('aria-expanded','false');
    button.onclick = () => {
      list.hidden = !list.hidden;
      button.setAttribute('aria-expanded',String(!list.hidden));
      button.textContent = label + (list.hidden ? ' 보기' : ' 접기');
    };
    current.choices.forEach((choice,i) => {
      const right = i+1 === answer, chosen = i+1 === pick;
      const row = node('li',null,right ? 'right-choice' : chosen ? 'own-choice' : null);
      const body = node('div');
      if (right || chosen) body.append(node('b',right && chosen ? '내 답 · 정답' : right ? '정답' : '내 답'));
      const source = node('p',choice);
      if (!['주장','요지'].includes(exam.type(current))) source.lang = 'en';
      body.append(source);
      if (hasKorean) body.append(node('p',translations[i],'option-ko'));
      row.append(node('span',symbols[i]),body);
      list.append(row);
    });
    box.append(button,list);
    return box;
  }

  function passageTranslations(text, translations) {
    const lines = [...text.children];
    if (!Array.isArray(translations) || lines.length !== translations.length || !translations.every(hasText)) return null;
    const tools = node('div',null,'passage-tools');
    const toggle = node('button','전체 해석 보기','gloss-toggle');
    toggle.type = 'button';
    text.id = 'graded-passage';
    toggle.setAttribute('aria-controls',text.id);
    toggle.setAttribute('aria-expanded','false');
    tools.append(node('span','문장을 누르면 그 문장의 해석이 보여요.'),toggle);
    const meanings = lines.map((line,i) => {
      const ko = node('span',null,'sentence-ko');
      ko.lang = 'ko';
      ko.hidden = true;
      ko.id = 'sentence-ko-' + i;
      line.after(ko);
      line.classList.add('lookup');
      line.setAttribute('role','button');
      line.setAttribute('aria-expanded','false');
      line.setAttribute('aria-controls',ko.id);
      line.tabIndex = 0;
      const show = () => {
        setOpen(i,ko.hidden);
        updateToggle();
      };
      line.onclick = () => {
        if (window.getSelection()?.isCollapsed !== false) show();
      };
      line.onkeydown = e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (!e.repeat) show();
        }
      };
      return ko;
    });
    function setOpen(i,open) {
      meanings[i].textContent = open ? translations[i] : '';
      meanings[i].hidden = !open;
      lines[i].setAttribute('aria-expanded',String(open));
    }
    function updateToggle() {
      const all = meanings.every(el => !el.hidden);
      toggle.textContent = all ? '전체 해석 접기' : '전체 해석 보기';
      toggle.setAttribute('aria-expanded',String(all));
    }
    toggle.onclick = () => {
      const open = meanings.some(el => el.hidden);
      lines.forEach((line,i) => setOpen(i,open));
      updateToggle();
    };
    return tools;
  }

  // Only a graded response carries this material. Insert text nodes exclusively.
  function fullReview(data, answer, explanation) {
    if (!data) return null;
    const {passage, keywords, focus} = data;
    if (!Array.isArray(passage) || ![1,2].every(n => passage.filter(s => s === n).length === 1) ||
        !passage.every(s => s === 1 || s === 2 || (typeof s === 'string' && s.trim())) ||
        !Array.isArray(keywords) || keywords.length < 2 || keywords.length > 3 ||
        !keywords.every(pair => Array.isArray(pair) && pair.length === 2 &&
          pair.every(t => typeof t === 'string' && t.trim()))) return null;

    const sentences = passage.map(s => typeof s === 'number' ? current.reading[s-1] : s);
    const positions = focus || [passage.indexOf(1)+1,passage.indexOf(2)+1];
    if (!Array.isArray(positions) || positions.length !== 2 || new Set(positions).size !== 2 ||
        !positions.every(i => Number.isInteger(i) && i >= 1 && i <= sentences.length)) return null;

    const block = node('div',null,'full-review');
    const top = node('div',null,'review-title');
    top.append(node('h2','핵심 키워드'),node('small','누르면 지문에서 찾을 수 있어요.'));
    const cards = node('div',null,'keyword-cards');
    const heading = node('div',null,'review-title');
    const title = node('h2','전체 지문');
    title.append(node('small',exam.creative(current) ? exam.form(current) : exam.practice(current) ? '학습용 변형' : exam.series(current) + ' 원문'));
    const order = [...positions].sort((a,b) => a-b);
    heading.append(title,node('span','핵심 문장 ' + order.join('·') + '번 / 총 ' + sentences.length + '문장','focus-key'));
    const text = node('p',null,'passage');
    text.lang = 'en';
    const matches = keywords.map(() => []);
    const phrases = keywords.map(([phrase]) => phrase.toLowerCase());
    const pattern = new RegExp('(?:' + [...phrases].sort((a,b) => b.length - a.length).map(phrase =>
      phrase.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|') + ')(?![a-z])','gi');
    function annotate(parent, value) {
      let offset = 0;
      for (const hit of value.matchAll(pattern)) {
        const end = hit.index + hit[0].length;
        if (/[a-z]/i.test(value.charAt(hit.index-1))) continue;
        const i = phrases.indexOf(hit[0].toLowerCase());
        if (i < 0) continue;
        const phrase = node('strong',hit[0],'key-hit');
        matches[i].push(phrase);
        parent.append(value.slice(offset,hit.index),phrase);
        offset = end;
      }
      parent.append(value.slice(offset));
    }
    sentences.forEach((line,i) => {
      if (i) text.append(' ');
      const key = positions.includes(i+1);
      const el = node(key ? 'mark' : 'span',null,key ? 'focus-sentence' : null);
      if (key) el.dataset.position = i+1;
      const [before,after] = line.split('____');
      annotate(el,before);
      if (after !== undefined) {
        el.append(node('strong',current.choices[answer-1],'filled-answer'));
        annotate(el,after);
      }
      text.append(el);
    });
    keywords.forEach(([en,ko],i) => {
      const button = node('button',null,'keyword');
      button.type = 'button';
      button.setAttribute('aria-pressed','false');
      const term = node('strong',en);
      term.lang = 'en';
      const intended = matches[i].find(hit => Number(hit.closest('mark')?.dataset.position) === positions[i]);
      const role = intended ? positions[i] + '번 문장' :
        (data.relation ? ['핵심어 1','핵심어 2','연결 단서'][i] : (i ? '정답 단서' : '중심 소재'));
      button.append(node('b',role),term,node('span',ko));
      button.disabled = !matches[i].length;
      button.onclick = () => {
        const active = button.getAttribute('aria-pressed') === 'false';
        for (const card of cards.children) card.setAttribute('aria-pressed',String(active && card === button));
        matches.forEach((hits, j) => hits.forEach(hit => hit.classList.toggle('located',active && i === j)));
        if (active) {
          const target = intended || matches[i].find(hit => hit.closest('mark')) || matches[i][0];
          const rect = target.getBoundingClientRect();
          if (rect.top < 0 || rect.bottom > innerHeight-20) target.scrollIntoView({block:'center'});
        }
      };
      cards.append(button);
    });
    block.append(top,cards);
    if (hasText(data.relation)) {
      const trace = node('section',null,'word-trace');
      const label = node('h3','핵심어의 관계');
      label.append(node('span',data.relation));
      trace.append(label);
      if (explanation) trace.append(node('p',explanation));
      if (!blank(current)) {
        const answerText = data.ko?.options?.[answer-1] || current.choices[answer-1];
        trace.append(node('h3','두 단서로 추론한 ' + exam.type(current)),node('p',answerText,'deduction'));
      }
      block.append(trace);
    }
    block.append(heading);
    const controls = passageTranslations(text,data.ko?.sentences);
    if (controls) block.append(controls);
    block.append(text);
    return block;
  }

  function inferenceReview(guide, answer) {
    const lesson = guide?.inference;
    const prompt = current.clue_sentences?.prompt;
    if (!blank(current) || !hasText(prompt?.ask) || !hasText(lesson?.connect) ||
        !Array.isArray(lesson.completed) || lesson.completed.length !== 3 ||
        !lesson.completed.every(part => typeof part === 'string') ||
        !Array.isArray(lesson.evidence) || lesson.evidence.length !== 2 ||
        !Array.isArray(guide.passage) || !Array.isArray(guide.focus)) return null;
    const lines = guide.passage.map(s => typeof s === 'number' ? current.reading[s-1] : s);
    const gapIndex = lines.findIndex(s => hasText(s) && s.includes('____'));
    if (gapIndex < 0 || !lesson.evidence.every((pair,i) => {
      const line = lines[guide.focus[i]-1];
      return Array.isArray(pair) && pair.length === 2 && pair.every(hasText) &&
        hasText(line) && line.includes(pair[0]);
    })) return null;

    const section = node('section',null,'inference');
    section.append(node('h2','빈칸과 근거 연결'));
    const question = node('div',null,'inference-question');
    const head = node('div',null,'inference-head');
    const toggle = node('button','정답 넣기');
    toggle.type = 'button';
    toggle.setAttribute('aria-pressed','false');
    head.append(node('b','빈칸 · ' + positionName(gapIndex+1,lines.length)),toggle);
    const original = node('p',null,'inference-line');
    original.lang = 'en';
    const [before,after] = lines[gapIndex].split('____');
    const slot = node('strong','____','gap');
    original.append(before,slot,after);
    toggle.onclick = () => {
      const fill = toggle.getAttribute('aria-pressed') !== 'true';
      slot.className = fill ? 'inserted' : 'gap';
      slot.textContent = fill ? current.choices[answer-1] : '____';
      toggle.setAttribute('aria-pressed',String(fill));
      toggle.textContent = fill ? '빈칸 보기' : '정답 넣기';
    };
    question.append(head,original,node('p',prompt.ask));
    section.append(question);
    lesson.evidence.forEach(([quote,meaning],i) => {
      const position = guide.focus[i];
      const row = node('div',null,'inference-clue');
      const phrase = node('strong',quote);
      phrase.lang = 'en';
      row.append(node('b',position + '번 문장'),phrase,node('p',meaning));
      section.append(row);
    });
    const conclusion = node('div',null,'inference-end');
    const translated = node('p');
    const [start,meaning,end] = lesson.completed;
    translated.append(start,node('strong',meaning),end);
    const solution = node('div',symbols[answer-1] + ' ' + current.choices[answer-1],'inference-solution');
    solution.lang = 'en';
    conclusion.append(node('b','두 근거를 연결하면'),node('p',lesson.connect),solution,translated);
    section.append(conclusion);
    return section;
  }

  function finish({answer, explanation, review:guide}, {pick, timeout, elapsed, fields}, evidence) {
    if (current.localLines && guide) {
      // Only the student's open booklet supplies the exam text.
      guide.passage = guide.passage.map((s,i) => typeof s === 'number' ? s : current.localLines[i]);
      if (guide.inference) guide.inference.evidence = guide.focus.map(n =>
        [current.localLines[n-1],guide.ko.sentences[n-1]]);
    }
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
    review.append(choicesReview(guide?.ko?.options,answer,pick));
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
      link.href = 'sentence-feedback.html?v=6&attempt=' + encodeURIComponent(fields.p_id);
      review.append(link);
    }
    const inference = inferenceReview(guide,answer);
    if (inference) review.append(inference);
    const reason = node(inference ? 'details' : 'div', null, 'reason');
    reason.append(inference ? node('summary','판단 근거 더 보기') : node('h2','판단 근거'), node('p',explanation));
    const explained = inference && guide.inference.connect === explanation;
    const complete = fullReview(guide,answer,explained ? null : explanation);
    if (!explained && !(complete && hasText(guide?.relation))) review.append(reason);
    if (complete) review.append(complete);
    else {
      // Older question sets may only include excerpts.
      const recap = node('div', null, 'recap');
      recap.append(node('h2', blank(current) ? '정답을 넣어 다시 읽기' : '핵심 두 문장 다시 읽기'));
      renderSentences(recap, [...new Set([...current.reading, ...current.context])], answer);
      review.append(recap);
    }
    if (current.paper_url) {
      try {
        const paper = new URL(current.paper_url);
        if (paper.protocol === 'https:' && ['wdown.ebsi.co.kr','cdn.kice.re.kr','cdn2.kice.re.kr','naltam.com'].includes(paper.hostname)
            && paper.pathname.toLowerCase().endsWith('.pdf')) {
          const link = node('a','원문 문제지에서 비교하기 ↗','paper-link');
          link.href = paper.href;
          link.rel = 'noopener noreferrer';
          link.target = '_blank';
          review.append(link);
        }
      } catch { /* A missing source must never prevent displaying the result. */ }
    }
    $('verdict').focus({preventScroll:true});
    const list = questions(mode);
    const following = list[list.findIndex(q => idOf(q) === idOf(current)) + 1];
    $('next').hidden = !following;
    if (following) $('next').textContent = following.number + '번 ' + exam.type(following) + ' 풀기 →';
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
  $('start').onclick = () => loadQuestion(selection());
  $('list').onclick = toMenu;
  $('retry').onclick = start;
  $('next').onclick = () => {
    const list = questions(mode);
    const index = list.findIndex(q => idOf(q) === idOf(current));
    if (index >= 0 && list[index+1]) loadQuestion(list[index+1]);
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
