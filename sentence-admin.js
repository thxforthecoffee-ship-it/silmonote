// This screen reads only the roster and sentence attempts.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const panel = $('sentenceAttempts');
  const students = $('attemptStudent');
  const exams = $('attemptExam');
  const rows = $('attemptRows');
  const status = $('attemptStatus');
  const more = $('moreAttempts');
  const table = 'english_sentence_attempts';
  const pageSize = 20;
  const fields = 'id,student_id,created_at,exam_code,year,number,choice,correct_answer,reading_ms,context_ms,choice_ms,reason_ms,submitted_at,feedback_at';
  const feedbackFields = 'teacher_feedback,feedback_at,feedback_version';
  // Unsaved text survives closing a row or changing students, only in this page.
  const drafts = new Map();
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
  let supabaseClient;
  const active = token => !panel.hidden && token === generation;
  async function requireAdmin() {
    try {
      return await AppAccess.requireAccess(supabaseClient,true);
    } catch (error) {
      generation++;
      panel.hidden = true;
      rows.replaceChildren();
      students.replaceChildren();
      names.clear();
      drafts.clear();
      $('accessStatus').textContent = error.message || '관리자 권한을 확인하지 못했습니다.';
      throw error;
    }
  }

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

  function feedbackEditor(box, item, data, showState, isCurrent) {
    const editor = node('div', null, 'attempt-feedback');
    const title = node('label', '선생님 피드백');
    const input = node('textarea');
    input.id = title.htmlFor = 'feedback-' + item.id;
    input.rows = 4;
    input.maxLength = 2000;
    input.placeholder = '학생이 찾은 근거와 선택지를 연결한 과정에 대해 피드백을 남겨 주세요.';
    const help = node('small', '저장하면 이 풀이를 제출한 학생만 바로 확인할 수 있습니다.');
    help.id = input.id + '-help';
    input.setAttribute('aria-describedby', help.id);
    const actions = node('div', null, 'feedback-actions');
    const save = node('button', '', 'btn');
    save.type = 'button';
    const message = node('span', '', 'feedback-message');
    message.setAttribute('role', 'status');
    const latest = node('p', '', 'feedback-latest');
    const draft = drafts.get(item.id);
    let saved = data.teacher_feedback || '', version = data.feedback_version;
    let busy = false, stale = false;
    item.feedback_at = data.feedback_at;
    input.value = draft?.text ?? saved;
    const notify = (text, error = false) => {
      message.textContent = text;
      message.classList.toggle('feedback-error', error);
    };
    function sync() {
      const text = input.value.trim();
      if (text === saved) drafts.delete(item.id);
      else drafts.set(item.id, {text:input.value, version:drafts.get(item.id)?.version ?? version});
      input.readOnly = busy;
      save.disabled = busy || stale || !text || text === saved || input.value.length > input.maxLength;
      save.textContent = busy ? '저장 중…' : saved ? '수정 저장' : '피드백 저장';
      showState();
    }
    input.oninput = () => {
      if (!stale) notify(input.value.length + ' / 2,000자');
      sync();
    };
    if (draft && draft.version !== version && draft.text.trim() !== saved) {
      latest.textContent = '현재 학생에게 보이는 피드백\n' + saved;
      notify('저장된 내용이 바뀌었습니다. 아래 초안과 비교한 뒤 저장해 주세요.', true);
    } else if (draft && draft.text.trim() !== saved) {
      notify('저장하지 않은 초안을 불러왔습니다.');
    } else if (item.feedback_at) {
      notify(stamp.format(new Date(item.feedback_at)) + ' 저장');
    }
    save.onclick = async () => {
      if (save.disabled || !isCurrent()) return;
      const text = input.value.trim();
      busy = true;
      sync();
      notify('피드백을 저장하는 중입니다.');
      try {
        const access = await requireAdmin();
        if (!isCurrent()) return;
        const {data:updated, error} = await supabaseClient.from(table)
          .update({teacher_feedback:text}).eq('id',item.id).eq('student_id',item.student_id)
          .eq('feedback_version',version).select(feedbackFields).maybeSingle();
        AppAccess.assertCurrent(access.version);
        if (!isCurrent()) return;
        if (error) throw error;
        if (!updated) {
          stale = true;
          notify('저장되지 않았습니다. 접었다가 다시 열어 최신 피드백과 초안을 확인해 주세요.', true);
          return;
        }
        if (updated.feedback_version !== version+1 || !updated.feedback_at || updated.teacher_feedback !== text) throw Error();
        saved = input.value = updated.teacher_feedback;
        version = updated.feedback_version;
        item.feedback_at = updated.feedback_at;
        latest.textContent = '';
        notify('저장했습니다. 학생이 지금 확인할 수 있습니다.');
      } catch {
        if (isCurrent()) notify('저장을 확인하지 못했습니다. 입력한 내용은 유지됩니다. 다시 시도해 주세요.', true);
      } finally {
        busy = false;
        if (isCurrent()) sync();
      }
    };
    sync();
    actions.append(message, save);
    editor.append(title, help, latest, input, actions);
    box.append(editor);
  }

  function addReason(container, item, token) {
    if (!item.submitted_at) {
      container.append(node('span', '근거 미제출', 'attempt-pending'));
      return;
    }
    const control = node('div', null, 'attempt-control');
    const state = node('small', '', 'feedback-state');
    const showState = () => {
      state.textContent = drafts.has(item.id) ? '초안 있음' : item.feedback_at ? '피드백 완료' : '피드백 대기';
      state.classList.toggle('feedback-done', !!item.feedback_at && !drafts.has(item.id));
    };
    showState();
    const toggle = node('button', '근거 보기', 'btn btn-view');
    toggle.type = 'button';
    const box = node('div', null, 'attempt-reason');
    box.id = 'reason-' + item.id;
    box.hidden = true;
    toggle.setAttribute('aria-controls', box.id);
    toggle.setAttribute('aria-expanded', 'false');
    control.append(toggle, state);
    container.append(control, box);
    let request = 0;
    toggle.onclick = async () => {
      const seq = ++request;
      box.hidden = !box.hidden;
      toggle.setAttribute('aria-expanded', String(!box.hidden));
      toggle.textContent = box.hidden ? '근거 보기' : '접기';
      box.replaceChildren();
      if (box.hidden) return;
      const progress = node('span', '학생의 풀이 근거를 불러오는 중입니다.');
      progress.setAttribute('role','status');
      box.append(progress);
      try {
        const access = await requireAdmin();
        if (!active(token) || seq !== request) return;
        const {data, error} = await supabaseClient.from(table).select('reason_text,reason_png,' + feedbackFields)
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
        feedbackEditor(box, item, data, showState, () => active(token) && seq === request && box.isConnected);
      } catch {
        if (active(token) && seq === request) {
          progress.textContent = '근거를 불러오지 못했습니다. 접었다가 다시 열어 주세요.';
          box.replaceChildren(progress);
        }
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
    what.append(node('strong',SentenceExam.series(item) + ' · ' + item.number + '번'),
      node('small',SentenceExam.sitting(item)),
      node('small',SentenceExam.type(item) + (SentenceExam.practice(item) ? ' · 표현 변형' : ' · ' + SentenceExam.form(item) + (SentenceExam.creative(item) && !SentenceExam.revised(item) ? ' (초판)' : ''))));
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

  async function load({append = false, refresh = false, initialAccess} = {}) {
    const token = append ? generation : ++generation;
    if (!active(token)) return;
    const student = students.value, category = exams.value;
    if (!append) {
      rows.replaceChildren();
      cursor = null;
    }
    if (refresh) students.disabled = exams.disabled = true;
    more.hidden = true;
    status.textContent = '훈련 기록을 불러오는 중입니다.';
    try {
      const access = initialAccess || await requireAdmin();
      if (!active(token)) return;
      let query = supabaseClient.from(table).select(fields)
        .order('created_at', {ascending:false}).order('id', {ascending:false});
      if (student) query = query.eq('student_id', student);
      if (category === 'csat') query = query.like('exam_code','csat%');
      else if (category) query = query.like('exam_code',category + '-%');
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
      if (active(token)) students.disabled = exams.disabled = false;
    }
  }

  async function init() {
    try {
      supabaseClient = window.supabase.createClient('https://eseybtzpccvlddpsgwgb.supabase.co', 'sb_publishable_gDNXV1WrDkXMIA9KbOVGIw_r0wUHk-A');
      AppAccess.watch(supabaseClient);
      const access = await requireAdmin();
      AppAccess.assertCurrent(access.version);
      students.onchange = exams.onchange = () => load();
      $('refreshAttempts').onclick = () => load({refresh:true});
      more.onclick = () => load({append:true});
      $('accessStatus').textContent = '';
      panel.hidden = false;
      load({refresh:true, initialAccess:access});
    } catch {
      if (!supabaseClient || !$('accessStatus').textContent) $('accessStatus').textContent = '연결을 확인한 뒤 새로고침해 주세요.';
    }
  }
  init();
})();
