'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Record = require('../report-record.js');

function sample(overrides = {}) {
  return {
    title: '지정 독해 훈련', scope: '21-24,29-45', wrong: '21,22,23,33,37,41',
    blank: '30,34,38,39,40,42', three: '21,30,33,34,37,39,42', limit: '45',
    segments: [
      { range: '41-45', plan: '10', actual: '' },
      { range: '21-24', plan: '10', actual: '' },
      { range: '29-34', plan: '15', actual: '' },
      { range: '35-40', plan: '10', actual: '' }
    ],
    review: '핵심 주장과 세부 정보를 구분하기',
    ...overrides
  };
}
function full(overrides = {}) {
  return sample({ scope: '1-45', wrong: '', blank: '', three: '1-10', limit: '70', segments: [], ...overrides });
}
function saved(input = sample()) {
  return { id: '9007199254740993', ...Record.buildChanges(input) };
}

test('assigned exercise round-trips scope, blanks, weighted score, times and review', () => {
  const changes = Record.buildChanges(sample());
  assert.equal(changes.real_score, null);
  assert.equal(changes.real_grade, null);
  assert.equal(Record.has(changes), true);
  assert.equal(Record.isPartial(changes), true);
  assert.equal(Record.scoreLabel(changes), '18/49점');
  const { config, data, clock, input } = Record.read(changes);
  assert.deepEqual([data.summary.earned, data.summary.max, data.summary.c, data.summary.w, data.summary.b], [18, 49, 9, 6, 6]);
  assert.deepEqual(config.unanswered, [30, 34, 38, 39, 40, 42]);
  assert.deepEqual(config.wrong, [21, 22, 23, 33, 37, 41]);
  assert.equal(clock.planTotal, 45);
  assert.equal(clock.actualComplete, false);
  assert.equal(input.review, sample().review);
  assert.equal(input.limit, '45');
  assert.deepEqual(Record.buildChanges(input, { id: 'existing', ...changes }), changes);
});

test('only a full 45-question 100-point record writes a score and recomputed grade', () => {
  const allRight = Record.buildChanges(full());
  assert.equal(allRight.real_score, '100');
  assert.equal(allRight.real_grade, '1');
  assert.equal(Record.isPartial(allRight), false);
  assert.equal(Record.scoreLabel(allRight), '100/100점');
  const eighty = Record.buildChanges(full({ wrong: '1-6,11', real_grade: '9' }));
  assert.equal(eighty.real_score, '80');
  assert.equal(eighty.real_grade, '2');
  const zero = Record.buildChanges(full({ wrong: '1-45' }));
  assert.equal(zero.real_score, '0');
  assert.equal(zero.real_grade, '9');
  const differentMaximum = Record.buildChanges(full({ three: '' }));
  assert.equal(differentMaximum.real_score, null);
  assert.equal(differentMaximum.real_grade, null);
  assert.equal(Record.isPartial(differentMaximum), true);
});

test('returned changes never contain ownership, teacher feedback or protected metadata', () => {
  const existing = saved();
  Object.assign(existing, { user_id: 'owner', teacher_comment: 'teacher only', record_kind: 'analysis', exam_date: '2026-12-01', created_at: 'keep' });
  const changes = Record.buildChanges(sample({ teacher_comment: 'forbidden', user_id: 'other', record_kind: 'score_only', exam_date: '2026-01-01' }), existing);
  assert.deepEqual(Object.keys(changes).sort(), [
    'exam_title', 'real_score', 'real_grade', 'one_line_review', 'time_allocation',
    'loss_listening', 'loss_main', 'loss_infer', 'loss_flow', 'loss_grammar', 'loss_long', 'loss_easy'
  ].sort());
  assert.deepEqual(Object.keys(changes.loss_main.report_builder).sort(), ['version', 'scope', 'wrong', 'unanswered', 'three_point', 'limit_minutes'].sort());
  for (const key of ['user_id', 'teacher_comment', 'record_kind', 'exam_date', 'created_at', 'teacher_area', 'teacher_status']) assert.equal(Object.hasOwn(changes, key), false);
});

test('legacy-compatible loss fields contain wrong answers only and preserve unknown data', () => {
  const existing = saved();
  existing.loss_main.reason = '원래 이유';
  existing.loss_main.unknown = { nested: ['keep'] };
  existing.loss_grammar.custom = 'keep grammar';
  const snapshot = JSON.stringify(existing);
  const changes = Record.buildChanges(sample(), existing);
  assert.equal(changes.loss_main.reason, '원래 이유');
  assert.deepEqual(changes.loss_main.unknown, { nested: ['keep'] });
  assert.equal(changes.loss_grammar.custom, 'keep grammar');
  assert.equal(changes.loss_main.nums, '22, 23');
  assert.deepEqual(changes.loss_main.assessment, { version: 1, correct: 1, incorrect: 2 });
  assert.equal(changes.loss_infer.nums, '21, 33');
  assert.deepEqual(changes.loss_infer.assessment, { version: 1, correct: 2, incorrect: 2 });
  assert.equal(changes.loss_grammar.nums, '');
  assert.deepEqual(changes.loss_grammar.assessment, { version: 1, correct: 1, incorrect: 0 });
  assert.equal(changes.loss_listening.assessment, null);
  for (const [key, value] of Object.entries(changes)) if (key.startsWith('loss_')) assert.equal(value.assessment_status, 'unassessed');
  assert.equal(JSON.stringify(existing), snapshot);
});

test('EnglishDomains legacy migration preservation is retained by mergeLoss', () => {
  const old = { loss_long: { nums: '29', reason: '분류가 모호한 원문', custom: 7 }, loss_long2: { nums: '41', reason: '장문 원문', custom: 8 } };
  const changes = Record.buildChanges(sample(), old);
  assert.deepEqual(changes.loss_grammar.legacy_unclassified, old.loss_long);
  assert.equal(changes.loss_long.reason, '장문 원문');
  assert.equal(changes.loss_long.custom, 8);
});

test('legacy records are recognized and cannot be silently converted during edit', () => {
  const legacy = { id: 'old', exam_title: '이전 시험', real_score: '80', loss_main: { nums: '22' } };
  assert.equal(Record.has(legacy), false);
  assert.equal(Record.isPartial(legacy), false);
  assert.equal(Record.scoreLabel(legacy), null);
  assert.throws(() => Record.read(legacy), /문항 정보/);
  assert.throws(() => Record.buildChanges(sample(), legacy), /기존 수정 화면/);
  const inherited = { loss_main: Object.create({ report_builder: { version: 1 } }) };
  assert.equal(Record.has(inherited), false);
});

test('malformed new-format metadata is retained as new format and fails closed', () => {
  const cases = [
    null,
    [],
    { version: 2 },
    { ...saved().loss_main.report_builder, wrong: [46] },
    { ...saved().loss_main.report_builder, unanswered: [21] },
    { ...saved().loss_main.report_builder, scope: ['21'] },
    { ...saved().loss_main.report_builder, limit_minutes: '45' },
    { ...saved().loss_main.report_builder, limit_minutes: 0 },
    { ...saved().loss_main.report_builder, three_point: undefined }
  ];
  for (const metadata of cases) {
    const row = saved();
    row.loss_main.report_builder = metadata;
    assert.equal(Record.has(row), true);
    assert.throws(() => Record.read(row), /리포트 정보/);
    assert.equal(Record.isPartial(row), true);
    assert.equal(Record.scoreLabel(row), '자료 확인 필요');
  }
  const brokenTimes = saved();
  brokenTimes.time_allocation = { page: '41-45' };
  assert.throws(() => Record.read(brokenTimes), /시간 배분/);
  assert.equal(Record.isPartial(brokenTimes), true);
});

test('explicit zero and missing time remain distinct after JSON save and edit', () => {
  const input = sample();
  input.segments[0].actual = '0';
  input.segments[2].actual = '12.5';
  input.segments[3].plan = '0';
  const row = JSON.parse(JSON.stringify(saved(input)));
  assert.equal(row.time_allocation[0].time, 0);
  assert.equal(row.time_allocation[1].time, null);
  assert.equal(row.time_allocation[3].planned, 0);
  const result = Record.read(row);
  assert.equal(result.input.segments[0].actual, '0');
  assert.equal(result.input.segments[1].actual, '');
  assert.equal(result.input.segments[3].plan, '0');
  assert.equal(result.clock.actualTotal, 12.5);
  assert.equal(result.clock.actualComplete, false);
  assert.deepEqual(Record.buildChanges(result.input, row).time_allocation, row.time_allocation);
});

test('damaged timing does not reclassify valid full-exam scores but still blocks report display', () => {
  const Domains = require('../english-domain-core.js');
  const row = saved(full());
  row.time_allocation = { page: '1-45', time: 'invalid' };
  assert.equal(Record.isPartial(row), false);
  assert.equal(Record.isPartial(row), Domains.isPartialReport(row));
  assert.throws(() => Record.read(row), /시간 배분/);
  assert.equal(Record.scoreLabel(row), '자료 확인 필요');
  const invalidLimit = saved(full());
  invalidLimit.loss_main.report_builder.limit_minutes = 0;
  assert.equal(Record.isPartial(invalidLimit), true);

  const helper = Domains.isPartialReport;
  try {
    Domains.isPartialReport = undefined;
    assert.equal(Record.isPartial(row), false);
    row.loss_main.report_builder.limit_minutes = 0;
    assert.equal(Record.isPartial(row), true);
    assert.equal(Record.isPartial(saved()), true);
  } finally {
    Domains.isPartialReport = helper;
  }
});

test('stored range alias works without inventing missing values or trusting saved order', () => {
  const row = saved();
  row.time_allocation = [{ order: 99, range: '41-45', planned: 0, time: 0 }];
  const result = Record.read(row);
  assert.equal(result.clock.segments[0].order, 1);
  assert.equal(result.clock.segments[0].plan, 0);
  assert.equal(result.clock.segments[0].actual, 0);
  assert.equal(result.clock.complete, false);
  assert.equal(result.clock.actualComplete, false);
  assert.equal(result.clock.uncovered.length, 16);
});

test('save validation rejects bad title, question outcomes, score points and time blocks', () => {
  for (const title of ['', '  ', 'a'.repeat(201), 123]) assert.throws(() => Record.buildChanges(sample({ title })), /시험명/);
  assert.equal(Record.buildChanges(sample({ title: '  제목  ' })).exam_title, '제목');
  assert.throws(() => Record.buildChanges(sample({ scope: '' })), /평가 대상/);
  assert.throws(() => Record.buildChanges(sample({ wrong: '21-' })), /형식/);
  assert.throws(() => Record.buildChanges(sample({ wrong: '18' })), /평가 대상/);
  assert.throws(() => Record.buildChanges(sample({ blank: '21' })), /중복/);
  assert.throws(() => Record.buildChanges(sample({ three: '18' })), /평가 대상/);
  assert.throws(() => Record.buildChanges(sample({ limit: '1e2' })), /시간/);
  assert.throws(() => Record.buildChanges(sample({ segments: [...sample().segments, { range: '41', plan: '', actual: '' }] })), /중복/);
  assert.throws(() => Record.buildChanges(sample({ segments: [{ range: '', actual: '0' }] })), /문항 번호/);
  assert.throws(() => Record.buildChanges(sample({ segments: {} })), /시간 배분/);
  assert.throws(() => Record.buildChanges(sample({ review: { private: true } })), /총평/);
});

test('new-form values and stored rows are not mutated by save or read', () => {
  const input = sample();
  const beforeInput = JSON.stringify(input);
  const row = saved();
  const beforeRow = JSON.stringify(row);
  Record.read(row);
  Record.buildChanges(input, row);
  assert.equal(JSON.stringify(row), beforeRow);
  assert.equal(JSON.stringify(input), beforeInput);
});

test('omitted weights on a new record remain unknown through save and reload', () => {
  const input = sample();
  delete input.three;
  const row = JSON.parse(JSON.stringify({ id: 'new', ...Record.buildChanges(input) }));
  assert.equal(row.loss_main.report_builder.three_point, null);
  assert.equal(row.real_score, null);
  assert.equal(row.real_grade, null);
  assert.equal(Record.scoreLabel(row), '점수 미산출');
  assert.equal(Record.isPartial(row), true);
  const result = Record.read(row);
  assert.deepEqual([result.data.summary.c, result.data.summary.w, result.data.summary.b, result.data.summary.n], [9, 6, 6, 21]);
  assert.equal(result.data.summary.rate, 100 * 9 / 21);
  for (const value of [result.data.summary, ...result.data.rates, result.data.summarize([21, 24]), ...result.clock.segments]) {
    for (const key of ['earned', 'max', 'wl', 'bl']) assert.equal(value[key], null);
  }
  assert.equal(result.clock.planTotal, 45);
  assert.equal(result.input.three, null);
  assert.equal(Record.buildChanges(result.input, row).loss_main.report_builder.three_point, null);
  assert.equal(Record.buildChanges(input, row).loss_main.report_builder.three_point, null);
  const fullInput = full();
  delete fullInput.three;
  const unknownFull = Record.buildChanges(fullInput);
  assert.equal(unknownFull.real_score, null);
  assert.equal(unknownFull.real_grade, null);
  assert.equal(Record.isPartial(unknownFull), true);
});

test('omitted form field preserves existing known weights for unchanged and subset scopes', () => {
  const existing = saved();
  const input = sample();
  delete input.three;
  const changes = Record.buildChanges(input, existing);
  assert.deepEqual(changes.loss_main.report_builder.three_point, existing.loss_main.report_builder.three_point);
  assert.equal(Record.scoreLabel(changes), '18/49점');
  assert.deepEqual(Record.read(changes).data.summary, Record.read(existing).data.summary);

  const subset = sample({ scope: '21-24', wrong: '21,22,23', blank: '', segments: [] });
  delete subset.three;
  const narrowed = Record.buildChanges(subset, existing);
  assert.deepEqual(narrowed.loss_main.report_builder.three_point, [21]);
  assert.equal(Record.scoreLabel(narrowed), '2/9점');

  const expanded = sample({ scope: '21-24,29', wrong: '21,22,23', blank: '', segments: [] });
  delete expanded.three;
  const widened = Record.buildChanges(expanded, { id: 'existing-subset', ...narrowed });
  assert.equal(widened.loss_main.report_builder.three_point, null);
  assert.equal(Record.scoreLabel(widened), '점수 미산출');
});

test('an existing empty known weight array is distinct from unknown null', () => {
  const known = saved(full({ three: '' }));
  const input = full();
  delete input.three;
  const changes = Record.buildChanges(input, known);
  assert.deepEqual(changes.loss_main.report_builder.three_point, []);
  assert.equal(Record.scoreLabel(changes), '90/90점');
  assert.equal(Record.read(changes).input.three, '');
  const unknown = Record.buildChanges({ ...input, three: null }, known);
  assert.equal(unknown.loss_main.report_builder.three_point, null);
  assert.equal(Record.scoreLabel(unknown), '점수 미산출');
});
