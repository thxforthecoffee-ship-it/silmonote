(function(){
'use strict';

const $ = id => document.getElementById(id);
const { parse, compress, calc, minute, times: analyzeTimes } = ReportCore;
const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};
const pct = n => n == null ? '—' : Number(n.toFixed(1)) + '%';
const mins = n => n == null ? '미기록' : Number(n.toFixed(1)) + '분';
const url = "https://eseybtzpccvlddpsgwgb.supabase.co";
    const key = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVzZXlidHpwY2N2bGRkcHNnd2diIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODQ1ODgxODgsImV4cCI6MjEwMDE2NDE4OH0.Is4V1cqZgt98NVH47CzhOwPliYWuI68SGm-KkDe5FLY";
    const supabaseClient = window.supabase.createClient(url, key);


let context = null;
let recordId = new URLSearchParams(location.search).get('id');
let busy = false;
let analysisDirty = false;
let feedbackDirty = false;
let reportValid = false;
let latestInput = null;
const teacherHint = el('p', 'hint', '선생님이 작성한 피드백은 저장 후 리포트에 반영됩니다.');
$('feedback').closest('label').after(teacherHint);
const store = ReportStore.create({client: supabaseClient, access: AppAccess, model: ReportRecord});
AppAccess.watch(supabaseClient);

function track(value, cls = '') {
  const node = el('div', 'track' + (value === null ? ' empty' : ''));
  node.setAttribute('aria-hidden', 'true');
  if (value !== null) {
    const fill = el('span', 'fill ' + cls);
    fill.style.width = Math.max(0, Math.min(100, value)) + '%';
    node.append(fill);
  }
  return node;
}

function kpi(label, value, subtitle, cls = '') {
  const node = el('div', 'kpi ' + cls);
  node.append(el('span', '', label), el('strong', '', value), el('span', '', subtitle));
  return node;
}

function updateSegmentLabels() {
  document.querySelectorAll('.seg').forEach((row, i) => {
    row.querySelector('.seg-range').setAttribute('aria-label', (i + 1) + '차 풀이 문항 범위');
    row.querySelector('.seg-plan').setAttribute('aria-label', (i + 1) + '차 배정 시간');
    row.querySelector('.seg-actual').setAttribute('aria-label', (i + 1) + '차 실제 소요 시간');
    row.querySelector('button').setAttribute('aria-label', (i + 1) + '차 구간 삭제');
  });
}

function addSegment(range = '', plan = '', actual = '') {
  const row = el('div', 'tinputs seg');
  for (const [name, type, value, placeholder] of [
    ['range', 'text', range, '문항'], ['plan', 'number', plan, '배정'], ['actual', 'number', actual, '실제']
  ]) {
    const input = el('input', 'seg-' + name);
    input.type = type; input.value = value; input.placeholder = placeholder; input.autocomplete = 'off';
    if (type === 'number') {
      input.min = '0'; input.max = '1440'; input.step = '0.5'; input.inputMode = 'decimal';
    } else { input.maxLength = 180; input.spellcheck = false; }
    row.append(input);
  }
  const remove = el('button', '', '×');
  remove.type = 'button';
  remove.addEventListener('click', () => {
    const next = row.nextElementSibling?.querySelector('input') || row.previousElementSibling?.querySelector('input') || $('add');
    row.remove(); updateSegmentLabels(); analysisDirty = true; render(); next.focus();
  });
  row.append(remove); $('segments').append(row); updateSegmentLabels();
  return row;
}

function renderScope(scope, excluded) {
  $('scopeText').replaceChildren(el('span', '', '평가 대상: ' + compress(scope) + ' (' + scope.length + '문항)'));
  const reading = excluded.filter(q => q >= 18);
  const listening = excluded.filter(q => q <= 17);
  const details = [];
  if (reading.length) details.push('독해 제외: ' + compress(reading) + ' (' + reading.length + '문항)');
  if (listening.length === 17) details.push('듣기 1–17번은 평가 대상 밖');
  else if (listening.length) details.push('듣기 제외: ' + compress(listening));
  if (details.length) $('scopeText').append(el('span', '', details.join(' · ')));
}

function renderRates(rows) {
  $('rates').replaceChildren();
  for (const r of rows) {
    const row = el('div', 'chart-row');
    const label = el('strong', '', r.label);
    label.append(el('span', 'range', r.range + '번'));
    const counts = el('span', 'counts', '정 ' + r.c + ' · 오 ' + r.w + ' · 미 ' + r.b);
    counts.setAttribute('aria-label', '정답 ' + r.c + '개, 오답 ' + r.w + '개, 미응답 ' + r.b + '개');
    row.append(label, track(r.rate), el('span', 'pct', pct(r.rate)), counts);
    $('rates').append(row);
  }
}

function renderTime(summary, limit) {
  const { segments, actualComplete, planComplete, actualTotal, planTotal, anyActual, anyPlan, uncovered } = summary;
  $('times').replaceChildren();
  const scale = Math.max(1, ...segments.flatMap(row => [row.plan ?? 0, row.actual ?? 0]));
  for (const r of segments) {
    const card = el('div', 'time-card');
    const head = el('div', 'time-title');
    head.append(el('strong', '', r.order + '차 · ' + compress(r.qs) + '번'), el('span', '', (r.earned === null ? '점수 미산출' : r.earned + '/' + r.max + '점') + ' · 미응답 ' + r.b + '개'));
    card.append(head);
    for (const [label, value, cls] of [['배정', r.plan, 'planned'], ['실제', r.actual, '']]) {
      const row = el('div', 'time-row');
      row.append(el('span', '', label), track(value === null ? null : 100 * value / scale, cls), el('strong', '', mins(value)));
      card.append(row);
    }
    $('times').append(card);
  }
  if (!segments.length) $('times').append(el('p', 'hint', '기록된 풀이 구간이 없습니다.'));
  $('totals').replaceChildren();
  for (const [label, value] of [
    ['제한 시간', mins(limit)],
    ['배정 시간 합계', anyPlan ? mins(planTotal) + (planComplete ? '' : ' (일부)') : '미기록'],
    ['실제 시간 합계', anyActual ? mins(actualTotal) + (actualComplete ? '' : ' (일부)') : '미기록']
  ]) {
    const cell = el('div'); cell.append(el('span', '', label), el('strong', '', value)); $('totals').append(cell);
  }
  const notes = [];
  if (actualComplete) notes.push(actualTotal > limit ? '제한 시간보다 ' + mins(actualTotal - limit) + ' 더 사용했습니다.' : '기록된 실제 시간 기준, 남은 시간은 ' + mins(limit - actualTotal) + '입니다.');
  else notes.push('구간별 실제 소요 시간을 기록하면 배정 시간과 비교할 수 있습니다.');
  if (uncovered.length) notes.push('시간 구간 미지정: ' + compress(uncovered) + '번.');
  if (planComplete && Math.abs(planTotal - limit) > 0.000001) notes.push('배정 시간 합계가 제한 시간과 ' + mins(Math.abs(planTotal - limit)) + ' 차이 납니다.');
  $('timeNote').textContent = notes.join(' ');
}

function renderAdvice(data) {
  const { summary: s, rates } = data;
  const low = [...rates].filter(r => r.rate < 100).sort((a, b) => a.rate - b.rate).slice(0, 3);
  let message = low.length
    ? '먼저 다시 풀어볼 영역: ' + low.map(r => r.label + ' ' + r.range + '번 (' + pct(r.rate) + ', ' + r.n + '문항)').join(' / ') + '. '
    : '평가 대상 문항을 모두 맞혔습니다. 정답의 근거를 짧게 정리하며 풀이 과정을 점검해 보세요. ';
  if (s.b) message += '미응답 ' + s.b + '문항' + (s.bl === null ? '' : '(' + s.bl + '점)') + '은 시간 제한 없이 다시 풀어 보고, 다음 시험에서 풀이 순서와 시간을 함께 점검해 보세요.';
  else if (s.w) message += '오답은 정답의 근거와 선택한 답이 맞지 않는 이유를 나란히 정리해 보세요.';
  $('auto').textContent = message;
}

function inputValues() {
  return {
    title: $('title').value, scope: $('scope').value, wrong: $('wrong').value,
    blank: $('blank').value, limit: $('limit').value,
    review: $('review').value,
    segments: [...document.querySelectorAll('.seg')].map(row => ({
      range: row.querySelector('.seg-range').value,
      plan: row.querySelector('.seg-plan').value,
      actual: row.querySelector('.seg-actual').value
    }))
  };
}

function applyAccess() {
  const canEdit = Boolean(context?.canEdit);
  for (const input of document.querySelectorAll('aside input, aside textarea')) {
    input.readOnly = busy || (input.id === 'feedback' ? !(context?.access.isAdmin && recordId) : !canEdit);
  }
  for (const button of document.querySelectorAll('.seg button')) button.disabled = !canEdit || busy;
  $('add').hidden = !canEdit;
  $('saveReport').hidden = !canEdit;
  $('reset').hidden = Boolean(recordId) || !canEdit;
  $('saveFeedback').hidden = !(context?.access.isAdmin && recordId);
  $('saveReport').disabled = !canEdit || !reportValid || busy;
  $('saveFeedback').disabled = busy;
  $('print').disabled = !reportValid || busy;
  $('print2').disabled = !reportValid || busy;
  $('builderTitle').textContent = canEdit ? '시험 기록 입력' : '리포트 확인';
  $('backLink').href = context?.access.isAdmin ? 'admin.html' : 'main.html';
  teacherHint.textContent = context?.access.isAdmin
    ? (recordId ? '수정 후 피드백 저장을 누르면 학생 리포트에 반영됩니다.' : '기록을 먼저 저장한 뒤 강사 피드백을 작성할 수 있습니다.')
    : '선생님이 작성한 피드백을 확인하는 공간입니다.';
}

function render() {
  if (!context) return;
  latestInput = null;
  try {
    for (const input of document.querySelectorAll('input[type=number]')) {
      if (input.validity.badInput) throw Error('시간은 숫자로 입력해 주세요.');
    }
    const input = inputValues();
    const changes = ReportRecord.buildChanges(input, context.row || {});
    const result = ReportRecord.read({...context.row, ...changes});
    const { data, clock } = result;
    const s = data.summary;
    const limit = result.config.limit_minutes;
    const full = !ReportRecord.isPartial({...context.row, ...changes});
    const name = context.row?.user_name || context.profileName || '';
    $('exam').textContent = [input.title.trim(), name, s.n + '문항', mins(limit)].filter(Boolean).join(' · ');
    $('kpis').replaceChildren(
      kpi('획득 점수', s.earned === null ? '—' : s.earned + '/' + s.max, s.max === null ? '배점 정보 없음' : pct(100 * s.earned / s.max) + ' 득점률', 'score'),
      kpi('정답', s.c + '개', pct(s.rate) + ' 정답률'),
      kpi('오답', s.w + '개', s.wl === null ? '점수 미산출' : '−' + s.wl + '점'),
      kpi('미응답', s.b + '개', s.bl === null ? '점수 미산출' : '−' + s.bl + '점')
    );
    renderScope(result.config.scope, data.excluded);
    renderRates(data.rates);
    $('loss').replaceChildren();
    for (const [label, count, points] of [['오답으로 인한 손실', s.w, s.wl], ['미응답으로 인한 손실', s.b, s.bl]]) {
      const card = el('div', 'loss-card');
      card.append(el('span', '', label + ' (' + count + '문항)'), el('strong', '', points === null ? '—' : '−' + points + '점'));
      $('loss').append(card);
    }
    $('answerRate').textContent = '응답 문항 정답률 ' + pct(s.c + s.w ? 100 * s.c / (s.c + s.w) : null) + ' · 전체 평가 대상 정답률 ' + pct(s.rate) + '. 제외 문항은 정답률과 감점에 포함하지 않습니다.';
    renderTime(clock, limit);
    renderAdvice(data);
    $('teacher').textContent = $('feedback').value.trim() || '등록된 강사 피드백이 없습니다.';
    $('studentMemo').textContent = input.review.trim();
    $('studentMemoSection').hidden = !input.review.trim();
    $('error').textContent = '';
    $('reportError').hidden = true;
    $('report').hidden = false;
    reportValid = true;
    latestInput = input;
    $('dataTag').textContent = full ? '전체 시험 · ' + changes.real_grade + '등급' : '지정 문항 훈련 · 등급 미산출';
    document.querySelectorAll('.data-label').forEach(node => {
      node.textContent = full ? '45문항 · 100점 만점 · ' + changes.real_grade + '등급' : '평가 대상 ' + s.n + '문항 · 등급 미산출';
    });
    const pending = [analysisDirty && '분석', feedbackDirty && '강사 피드백'].filter(Boolean);
    $('reportStatus').textContent = pending.length ? '입력 내용 미리보기 · ' + pending.join(' 및 ') + ' 저장 전' : recordId ? '저장된 학생용 리포트' : '학생용 리포트 · 실시간 자동 생성';
  } catch (error) {
    const message = error.message || '입력값을 확인해 주세요.';
    $('error').textContent = message;
    $('reportErrorText').textContent = message;
    $('reportError').hidden = false;
    $('report').hidden = true;
    reportValid = false;
    $('reportStatus').textContent = '입력 확인 필요';
  }
  applyAccess();
}

function populate(input) {
  for (const key of ['title', 'scope', 'wrong', 'blank', 'limit', 'review']) $(key).value = input?.[key] ?? (key === 'limit' ? '70' : '');
  $('segments').replaceChildren();
  for (const row of input?.segments || []) addSegment(row.range, row.plan, row.actual);
  if (!input?.segments?.length) addSegment();
}

async function initialize() {
  try {
    context = await store.initialize(recordId);
    recordId = context.id;
    populate(context.input);
    $('feedback').value = context.row?.teacher_comment || '';
    document.querySelector('aside').inert = false;
    $('accessStatus').textContent = context.profileName ? context.profileName + '님의 기록' : '';
    $('dataTag').textContent = recordId ? '저장된 리포트' : '새 리포트';
    if (recordId) render();
    else {
      $('reportError').hidden = false;
      $('reportError').querySelector('h2').textContent = '시험 기록을 입력해 주세요';
      $('reportErrorText').textContent = '시험명과 문항 정보를 입력하면 리포트가 이곳에 표시됩니다.';
      $('reportStatus').textContent = '학생용 리포트 · 입력 대기';
      applyAccess();
    }
  } catch (error) {
    if (error.code === 'LEGACY_RECORD' && recordId) {
      location.replace('score_view.html?id=' + encodeURIComponent(recordId));
      return;
    }
    $('accessStatus').textContent = error.message || '기록을 불러오지 못했습니다.';
    $('dataTag').textContent = '기록 확인 필요';
  }
}

async function saveAnalysis() {
  if (busy || !context?.canEdit) return;
  render();
  if (!latestInput || !reportValid) return;
  busy = true;
  $('saveStatus').textContent = '기록을 저장하고 있습니다…';
  applyAccess();
  try {
    const result = await store.save(latestInput);
    context = result;
    recordId = result.id;
    window.history.replaceState(null, '', 'report-builder.html?id=' + encodeURIComponent(recordId));
    analysisDirty = false;
    populate(result.input);
    if (!feedbackDirty) $('feedback').value = result.row.teacher_comment || '';
    $('saveStatus').textContent = feedbackDirty
      ? '분석을 저장했습니다. 강사 피드백 초안은 피드백 저장을 눌러 주세요.'
      : '저장했습니다. 다음에 기록 목록에서 같은 리포트를 열 수 있습니다.';
    render();
  } catch (error) {
    if (error.recordId) {
      recordId = error.recordId;
      window.history.replaceState(null, '', 'report-builder.html?id=' + encodeURIComponent(recordId));
    }
    $('saveStatus').textContent = error.message || '저장하지 못했습니다. 입력한 내용은 화면에 남아 있습니다.';
  } finally { busy = false; applyAccess(); }
}

async function saveTeacherFeedback() {
  if (busy || !context?.access.isAdmin || !recordId) return;
  busy = true;
  $('saveStatus').textContent = '피드백을 저장하고 있습니다…';
  applyAccess();
  try {
    const result = await store.saveFeedback($('feedback').value);
    context = result;
    $('feedback').value = result.row.teacher_comment || '';
    feedbackDirty = false;
    $('saveStatus').textContent = analysisDirty
      ? '강사 피드백을 저장했습니다. 분석 수정 내용은 아직 저장 전입니다.'
      : '강사 피드백을 저장했습니다.';
    render();
  } catch (error) { $('saveStatus').textContent = error.message || '피드백을 저장하지 못했습니다.'; }
  finally { busy = false; applyAccess(); }
}

function printReport() { render(); if (reportValid) window.print(); }
// Student input never writes teacher feedback; that has a separate administrator-only operation.
document.querySelector('aside').addEventListener('input', event => {
  if (event.target.id === 'feedback') feedbackDirty = true;
  else analysisDirty = true;
  $('saveStatus').textContent = '';
  render();
});
$('add').addEventListener('click', () => {
  if (!context?.canEdit || busy) return;
  const row = addSegment(); analysisDirty = true; render(); row.querySelector('input').focus();
});
$('reset').addEventListener('click', () => {
  if (recordId || !context?.canEdit || busy) return;
  populate(null); $('feedback').value = ''; analysisDirty = false; feedbackDirty = false; render();
});
$('saveReport').addEventListener('click', saveAnalysis);
$('saveFeedback').addEventListener('click', saveTeacherFeedback);
$('print').addEventListener('click', printReport);
$('print2').addEventListener('click', printReport);
initialize();

})();
