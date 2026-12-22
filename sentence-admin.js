// Loaded only on the admin dashboard. The database separately checks admin access.
window.SentenceAdmin = (() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const panel = $('sentenceAttempts');
  const students = $('attemptStudent');
  const rows = $('attemptRows');
  const status = $('attemptStatus');
  const more = $('moreAttempts');
  const table = 'english_sentence_attempts';
  const pageSize = 20;
  const fields = 'id,student_id,created_at,year,number,choice,correct_answer,reading_ms,context_ms,choice_ms,reason_ms,submitted_at';
  const types = {20:'주장', 22:'요지', 23:'주제', 24:'제목'};
  const stamp = new Intl.DateTimeFormat('sv-SE', {
    timeZone:'Asia/Seoul', year:'numeric', month:'2-digit', day:'2-digit',
    hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23'
  });
  const node = (tag, text, style) => {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    if (style) el.className = style;
    return el;
  };
  const choice = n => '①②③④⑤'[n-1] || '–';
  const duration = ms => {
    if (ms == null) return '–';
    if (ms > 0 && ms < 100) return '<0.1초';
    const tenths = Math.round(ms/100);
    const minutes = Math.floor(tenths/600);
    return (minutes ? minutes + '분 ' : '') + (tenths % 600)/10 + '초';
  };
  let names = new Map(), generation = 0, cursor = null;
  const active = token => panel.open && adminAuthorized && token === generation;

  async function roster(token) {
    const people = [];
    const size = 200;
    for (let start = 0; active(token); start += size) {
      const {data, error} = await supabaseClient.from('profiles').select('id,name')
        .order('name').order('id').range(start, start + size - 1);
      if (error || !data) throw Error();
      people.push(...data);
      if (data.length < size) break;
    }
    const result = new Map(), counts = new Map();
    for (const {name} of people) counts.set(name, (counts.get(name) || 0) + 1);
    for (const {id, name} of people) {
      const suffix = (!name || counts.get(name) > 1) ? ' · ' + id.slice(0, 6) : '';
      result.set(id, (name || '이름 없음') + suffix);
    }
    return result;
  }

  function addReason(container, item, token) {
    if (!item.submitted_at) {
      container.append(node('span', '근거 미제출', 'attempt-pending'));
      return;
    }
    const toggle = node('button', '근거 보기', 'btn btn-view');
    toggle.type = 'button';
    const box = node('div', null, 'attempt-reason');
    box.id = 'reason-' + item.id;
    box.hidden = true;
    box.setAttribute('role', 'status');
    toggle.setAttribute('aria-controls', box.id);
    toggle.setAttribute('aria-expanded', 'false');
    container.append(toggle, box);
    let request = 0;
    toggle.onclick = async () => {
      const seq = ++request;
      box.hidden = !box.hidden;
      toggle.setAttribute('aria-expanded', String(!box.hidden));
      toggle.textContent = box.hidden ? '근거 보기' : '접기';
      box.replaceChildren();
      if (box.hidden) return;
      box.textContent = '학생의 풀이 근거를 불러오는 중입니다.';
      try {
        const access = await requireAdmin();
        if (!active(token) || seq !== request) return;
        const {data, error} = await supabaseClient.from(table).select('reason_text,reason_png')
          .eq('id', item.id).eq('student_id', item.student_id).single();
        AppAccess.assertCurrent(access.version);
        if (!active(token) || seq !== request) return;
        if (error || !data) throw Error();
        box.replaceChildren(node('strong', '학생의 선택 이유와 근거'));
        if (data.reason_text) box.append(node('p', data.reason_text));
        if (data.reason_png) {
          if (!/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(data.reason_png)) throw Error();
          const img = node('img');
          img.alt = '학생이 손으로 작성한 풀이 근거';
          img.onerror = () => img.replaceWith(node('p', '손글씨를 표시할 수 없습니다.'));
          img.src = data.reason_png;
          box.append(img);
        }
        if (!data.reason_text && !data.reason_png) box.append(node('p', '작성한 내용이 없습니다.'));
      } catch {
        if (active(token) && seq === request) box.textContent = '근거를 불러오지 못했습니다. 접었다가 다시 열어 주세요.';
      }
    };
  }

  function render(item, token) {
    const entry = node('li');
    const who = node('div', null, 'attempt-who');
    const time = node('time', stamp.format(new Date(item.created_at)));
    time.dateTime = item.created_at;
    who.append(node('strong', names.get(item.student_id) || '학생 · ' + item.student_id.slice(0,6)), time);
    const what = node('div', null, 'attempt-what');
    what.append(node('strong', item.year + '학년도 ' + item.number + '번'), node('small', types[item.number] || '빈칸추론'));
    const result = node('div', null, 'attempt-result');
    const missed = item.choice == null;
    const correct = item.choice === item.correct_answer;
    const verdict = missed ? '미응답' : correct ? '정답' : '오답';
    const style = missed ? 'missed' : correct ? 'correct' : 'wrong';
    result.append(node('b', verdict, style), node('small', '선택 ' + choice(item.choice) + ' · 정답 ' + choice(item.correct_answer)));
    const timings = node('dl');
    const stages = [[item.context_ms == null ? '핵심 문장' : '첫 두 문장',item.reading_ms],
      ['빈칸 문맥',item.context_ms], ['답 선택',item.choice_ms], ['근거 작성',item.reason_ms]];
    for (const [label, ms] of stages) {
      const stage = node('div');
      stage.append(node('dt', label), node('dd', duration(ms)));
      timings.append(stage);
    }
    entry.append(who, what, result, timings);
    addReason(entry, item, token);
    return entry;
  }

  async function load({append = false, refresh = false} = {}) {
    const token = append ? generation : ++generation;
    if (!active(token)) return;
    const student = students.value;
    if (!append) {
      rows.replaceChildren();
      cursor = null;
    }
    if (refresh) students.disabled = true;
    more.hidden = true;
    status.textContent = '훈련 기록을 불러오는 중입니다.';
    try {
      const access = await requireAdmin();
      if (!active(token)) return;
      let query = supabaseClient.from(table).select(fields)
        .order('created_at', {ascending:false}).order('id', {ascending:false});
      if (student) query = query.eq('student_id', student);
      // Keyset paging keeps older attempts stable as new ones come in.
      if (cursor) query = query.or('created_at.lt.' + cursor.created_at + ',and(created_at.eq.' + cursor.created_at + ',id.lt.' + cursor.id + ')');
      const [profiles, {data, error}] = await Promise.all([refresh ? roster(token) : names, query.limit(pageSize+1)]);
      AppAccess.assertCurrent(access.version);
      if (!active(token)) return;
      if (error || !data) throw Error();
      if (refresh) {
        names = profiles;
        students.replaceChildren(new Option('전체 학생', ''));
        for (const [id, name] of names) students.add(new Option(name, id));
        if (student && !names.has(student)) students.add(new Option('이전 학생 · ' + student.slice(0,6), student));
        students.value = student;
      }
      const page = data.slice(0,pageSize);
      rows.append(...page.map(item => render(item, token)));
      cursor = data.length > pageSize ? page[page.length-1] : null;
      more.hidden = !cursor;
      status.textContent = rows.childElementCount
        ? rows.childElementCount + '건 표시 · 답 확정 시각 기준 최신순(한국 시간) · 재훈련 포함'
        : '아직 훈련 기록이 없습니다.';
    } catch {
      if (!active(token)) return;
      more.hidden = !append;
      status.textContent = '훈련 기록을 불러오지 못했습니다. 다시 시도해 주세요.';
    } finally {
      if (active(token)) students.disabled = false;
    }
  }

  function init() {
    students.onchange = () => load();
    $('refreshAttempts').onclick = () => load({refresh:true});
    more.onclick = () => load({append:true});
    panel.ontoggle = () => {
      if (panel.open) return load({refresh:true});
      generation++;
      rows.replaceChildren();
      status.textContent = '';
    };
    function openLinkedPanel() {
      if (location.hash !== '#sentenceAttempts') return;
      panel.open = true;
      panel.scrollIntoView({block:'start'});
    }
    window.addEventListener('hashchange', openLinkedPanel);
    if (panel.open) load({refresh:true});
    openLinkedPanel();
  }
  return {init};
})();
