'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const D = require('../english-domain-core.js');
const R = require('../report-record.js');
const Review = require('../admin-review-core.js');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

function saved(partial = true, overrides = {}) {
  const input = partial ? {
    title: '독해 훈련', scope: '21-24,29-45', wrong: '21,22,23,33,37,41',
    blank: '30,34,38,39,40,42', three: '21,30,33,34,37,39,42', limit: '45', segments: []
  } : {
    title: '전체 시험', scope: '1-45', wrong: '1', blank: '2', three: '1-10', limit: '70', segments: []
  };
  return { id: '9007199254740993', type: 'score', user_id: 'student', record_kind: 'analysis', exam_date: '2026-12-06', exam_date_precision: 'exact', created_at: '2026-12-06T00:00:00Z', feedback: '', ...R.buildChanges({ ...input, ...overrides }) };
}
function clone(value) { return JSON.parse(JSON.stringify(value)); }

test('scoped and malformed builder metadata fail closed without changing legacy recognition', () => {
  assert.equal(D.isPartialReport(saved()), true);
  assert.equal(D.isPartialReport(saved(false)), false);
  assert.equal(D.isPartialReport({ real_score: '18', loss_main: { nums: '22' } }), false);
  const full = saved(false);
  for (const patch of [null, [], { version: 2 }, { ...full.loss_main.report_builder, wrong: [46] }, { ...full.loss_main.report_builder, unanswered: [1] }, { ...full.loss_main.report_builder, three_point: [1] }, { ...full.loss_main.report_builder, scope: Array(45).fill(1) }, { ...full.loss_main.report_builder, limit_minutes: 0 }]) {
    assert.equal(D.isPartialReport({ ...full, loss_main: { ...full.loss_main, report_builder: patch } }), true);
  }
  assert.equal(D.hasReportBuilder({ loss_main: Object.create({ report_builder: null }) }), false);
});

test('partial reports cannot inflate legacy domain denominators or create duplicate-exam ambiguity', () => {
  const legacy = { id: 'legacy', type: 'score', user_id: 'student', exam_title: '같은 시험', exam_date: '2026-12-06', loss_grammar: {}, loss_listening: { nums: '1' }, loss_main: { nums: '22', assessment: { version: 1, correct: 2, incorrect: 1 } } };
  const partial = { ...saved(), exam_title: legacy.exam_title, real_score: '18', real_grade: '9' };
  const snapshot = JSON.stringify([legacy, partial]);
  for (const domain of D.domains) {
    assert.deepEqual(D.aggregate([legacy, partial], domain), D.aggregate([legacy], domain));
    assert.deepEqual(D.deriveRates([legacy, partial], [], domain, [legacy, partial]), D.deriveRates([legacy], [], domain, [legacy]));
  }
  assert.deepEqual(D.questionRatesFromReports([legacy, partial], [legacy, partial]), D.questionRatesFromReports([legacy], [legacy]));
  assert.equal(JSON.stringify([legacy, partial]), snapshot);
});

test('full builders preserve answered-only domain counts and explicitly count blank questions as noncorrect', () => {
  const full = saved(false);
  const listening = D.domains[0];
  const aggregate = D.aggregate([full], listening);
  assert.deepEqual([aggregate.correct, aggregate.incorrect, aggregate.total], [15, 1, 16]);
  const derived = D.deriveRates([full], [], listening, [full]);
  assert.deepEqual([derived.correct, derived.incorrect, derived.total, derived.explicit], [15, 1, 16, 1]);
  const perQuestion = D.questionRatesFromReports([full]);
  assert.equal(perQuestion.total, 45);
  assert.equal(perQuestion.questions[0].incorrect, 1);
  assert.equal(perQuestion.questions[1].incorrect, 1);
  assert.equal(perQuestion.questions[2].correct, 1);
  const allBlank = saved(false, { wrong: '', blank: '1-45' });
  assert.equal(D.deriveRates([allBlank], [], listening, [allBlank]).total, 0);
  assert.equal(D.questionRatesFromReports([allBlank]).questions.every(q => q.incorrect === 1), true);
});

test('raw-score comparison excludes partial or corrupt records even when they contain a numeric score', () => {
  const exams = Array.from({ length: 6 }, (_, i) => ({ id: String(i), type: 'score', real_score: String(70 + i), exam_date: '2026-11-' + String(i + 1).padStart(2, '0'), exam_date_precision: 'exact' }));
  const partial = { ...saved(), real_score: '100' };
  const corrupt = { ...saved(false), real_score: '100', loss_main: { report_builder: { version: 99 } } };
  assert.deepEqual(Review.scoreWindow([...exams, partial, corrupt]), Review.scoreWindow(exams));
});

test('student and teacher submission lists show scoped score rather than a zero or raw score', () => {
  const main = read('main.html');
  const historyItem = new Function('ReportRecord', main.slice(main.indexOf('    function historyItem('), main.indexOf('    function renderHistory(')) + ';return historyItem;')(R);
  const admin = read('admin.html');
  const toItem = new Function('ReportRecord', 'getFeedbackStatus', admin.slice(admin.indexOf('function scoreExamDate('), admin.indexOf('async function fetchSubmissions(')) + ';return toItem;')(R, () => false);
  const partial = { ...saved(), real_score: '18', real_grade: '9' };
  assert.match(historyItem(partial, 'score').title, /지정 문항 훈련/);
  assert.match(historyItem(partial, 'score').badge, /18\/49점 · 등급 미산출/);
  const teacher = toItem(partial, 'score', new Map());
  assert.equal(teacher.typeLabel, '지정 문항 훈련');
  assert.equal(teacher.status, '18/49점 · 등급 미산출');
  const legacy = { id: '12', real_score: '80', real_grade: '2', record_kind: 'score_only' };
  assert.equal(toItem(legacy, 'score', new Map()).status, '80점 (2등급)');
  assert.match(admin, /teacher_comment,real_score,real_grade,loss_main,deleted_at/);
  assert.match(main, /href="report-builder\.html"/);
});

class Element {
  constructor(tag, text = '', className = '') { this.tag = tag; this.textContent = text; this.className = className; this.children = []; this.value = ''; this.selectedOptions = [{ textContent: '학생' }]; }
  appendChild(node) { this.children.push(node); return node; }
  replaceChildren(...nodes) { this.children = nodes; }
  text() { return String(this.textContent) + this.children.map(node => node.text()).join(' '); }
}
function reportContext(rows) {
  const nodes = new Map();
  const node = id => { if (!nodes.has(id)) nodes.set(id, new Element('div')); return nodes.get(id); };
  node('reportDateBasis').value = 'exam';
  const context = vm.createContext({
    EnglishDomains: D, ReportRecord: R, records: rows, identity: { isAdmin: false }, more: { note: false, score: false },
    $: node, element: (tag, text, cls) => new Element(tag, text, cls),
    present: value => value !== null && value !== undefined && String(value).trim() !== '',
    periodRecords: () => rows,
    reportDateKey: row => row.exam_date || '', reportDateLabel: row => row.exam_date || '',
    compareReport: (a, b) => b.exam_date.localeCompare(a.exam_date),
    examDateKey: value => value || '', dateKey: value => String(value || '').slice(0, 10),
    renderScoreTableCoverage: () => {}, renderDomains: () => {}, renderPlans: () => {}, renderAdminReview: () => {}, renderAccuracy: () => {}, renderTimeAllocation: () => {},
    capturedChart: null, renderScoreChart: rows => { context.capturedChart = rows; }
  });
  const html = read('history.html');
  vm.runInContext(html.slice(html.indexOf('function numericScore('), html.indexOf('function dateKey(')), context);
  vm.runInContext(html.slice(html.indexOf('function scoreDisplay('), html.indexOf('function reportSource(')), context);
  vm.runInContext(html.slice(html.indexOf('function scoreChartRecords('), html.indexOf('function renderScoreChart(')), context);
  return { context, node };
}

test('mixed history averages, latest score, chart and monthly rows exclude the scoped exercise', () => {
  const rows = [
    { id: '1', type: 'score', exam_title: '전체1', real_score: '80', exam_date: '2026-11-01', created_at: '2026-11-01' },
    { id: '2', type: 'score', exam_title: '전체2', real_score: '90', exam_date: '2026-11-02', created_at: '2026-11-02' },
    { ...saved(), real_score: '18', real_grade: '9' }
  ];
  const { context, node } = reportContext(rows);
  vm.runInContext('renderReport()', context);
  assert.equal(node('reportExams').textContent, '2건');
  assert.equal(node('reportAverage').textContent, '85.0점');
  assert.equal(node('reportLatest').textContent, '90점');
  assert.deepEqual(Array.from(context.capturedChart, row => row.id), ['1', '2']);
  assert.equal(node('monthRows').children.length, 1);
  assert.match(node('monthRows').text(), /85\.0점/);
  assert.match(node('reportCoverage').textContent, /지정 문항 훈련 1건/);
});

test('history ledger keeps partial score and safe exact-ID link without adding it to full-score count', () => {
  const rows = [{ ...saved(), real_score: '18', real_grade: '9' }];
  const html = read('history.html');
  const nodes = new Map();
  const node = id => { if (!nodes.has(id)) nodes.set(id, new Element('div')); return nodes.get(id); };
  node('type').value = 'all'; node('state').value = 'all';
  const context = vm.createContext({ ReportRecord: R, records: rows, identity: { isAdmin: true }, more: { note: false, score: false }, $: node,
    element: (tag, text, cls) => new Element(tag, text, cls), renderReport: () => {}, periodRecords: () => rows,
    compareReport: () => 0, reportDateLabel: r => r.exam_date, present: value => value != null && value !== '',
    text: value => String(value || ''), compare: () => 0, controls: () => {} });
  vm.runInContext(html.slice(html.indexOf('function render(){'), html.indexOf('async function fetchPage(')), context);
  vm.runInContext('render()', context);
  const cells = node('scoreRows').children[0].children;
  assert.equal(cells[2].textContent, '18/49점');
  assert.equal(cells[3].textContent, '등급 미산출');
  assert.equal(cells[1].children[0].href, 'score_view.html?id=9007199254740993');
  assert.equal(node('scores').textContent, 0);
  assert.equal(node('notes').textContent, 0);
  assert.match(node('coverage').textContent, /지정 문항 훈련 1건/);
});
