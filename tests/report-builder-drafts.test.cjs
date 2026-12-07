/* Executes the real builder handlers against a synthetic DOM and in-memory store. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Record = require('../report-record.js');
const Core = require('../student-report-core.js');

class Element {
  constructor(tag) {
    this.tag = tag; this.children = []; this.listeners = {}; this.style = {};
    this.textContent = ''; this.className = ''; this.value = ''; this.id = '';
    this.validity = { badInput: false }; this.hidden = false; this.disabled = false;
  }
  append(...nodes) {
    for (const node of nodes) { node.remove(); this.children.push(node); node.parentElement = this; }
  }
  remove() {
    if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(node => node !== this);
    this.parentElement = null;
  }
  replaceChildren(...nodes) { for (const node of [...this.children]) node.remove(); this.append(...nodes); }
  setAttribute(name, value) { this[name] = value; }
  addEventListener(name, listener) { this.listeners[name] = listener; }
  focus() {}
  matches(selector) {
    if (selector.startsWith('.')) return this.className.split(' ').includes(selector.slice(1));
    if (selector === 'input[type=number]') return this.tag === 'input' && this.type === 'number';
    return this.tag === selector;
  }
  descendants() { return this.children.flatMap(node => [node, ...node.descendants()]); }
  querySelectorAll(selector) {
    return this.descendants().filter(node => selector.split(',').some(part => {
      const chain = part.trim().split(' ');
      return node.matches(chain.at(-1)) && (chain.length === 1 || node.parentElement?.closest(chain[0]));
    }));
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  closest(selector) { return this.matches(selector) ? this : this.parentElement?.closest(selector); }
  after(node) {
    const parent = this.parentElement;
    parent.children.splice(parent.children.indexOf(this) + 1, 0, node); node.parentElement = parent;
  }
}

async function setup(overrides = {}) {
  const directory = path.resolve(__dirname, '..');
  const html = fs.readFileSync(path.join(directory, 'report-builder.html'), 'utf8');
  const nodes = {}, root = new Element('document'), aside = new Element('aside');
  root.append(aside);
  for (const match of html.matchAll(/<([a-z][a-z0-9]*)\b([^>]*\bid="([^"]+)"[^>]*)>/g)) {
    const node = new Element(match[1]); node.id = match[3];
    node.type = match[2].match(/type="([^"]+)"/)?.[1] || '';
    node.hidden = /\bhidden\b/.test(match[2]);
    nodes[node.id] = node; root.append(node);
  }
  for (const id of ['title', 'scope', 'wrong', 'blank', 'limit', 'review', 'segments']) aside.append(nodes[id]);
  const feedbackLabel = new Element('label'); feedbackLabel.append(nodes.feedback); aside.append(feedbackLabel);
  nodes.reportError.append(new Element('h2'));
  const document = {
    getElementById: id => nodes[id], createElement: tag => new Element(tag),
    querySelector: selector => root.querySelector(selector), querySelectorAll: selector => root.querySelectorAll(selector)
  };
  const input = {
    title: '가상 시험', scope: '21-24', wrong: '21', blank: '', three: '21',
    limit: '10', review: '', segments: [{ range: '21-24', plan: '10', actual: '9' }], ...overrides
  };
  const fixture = {
    row: { ...Record.buildChanges(input, {}), id: '1', user_id: 'synthetic-admin', user_name: '가상 강사', teacher_comment: '저장된 피드백' },
    analysisWrites: [], feedbackWrites: []
  };
  const current = () => ({
    id: '1', access: { user: { id: 'synthetic-admin' }, isAdmin: true, version: 0 },
    row: structuredClone(fixture.row), input: Record.read(fixture.row).input, canEdit: true, profileName: '가상 강사'
  });
  const store = {
    initialize: async () => current(),
    save: async value => {
      fixture.analysisWrites.push(structuredClone(value));
      Object.assign(fixture.row, Record.buildChanges(value, fixture.row));
      return current();
    },
    saveFeedback: async value => {
      fixture.feedbackWrites.push(value); fixture.row.teacher_comment = value.trim() || null;
      return current();
    }
  };
  const sandbox = {
    document, URLSearchParams, location: { search: '?id=1' }, ReportCore: Core, ReportRecord: Record,
    ReportStore: { create: () => store }, AppAccess: { watch() {} },
    window: { supabase: { createClient: () => ({}) }, history: { replaceState() {} } }
  };
  vm.runInNewContext(fs.readFileSync(path.join(directory, 'report-builder.js'), 'utf8'), sandbox);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(nodes.report.hidden, false, nodes.accessStatus.textContent || nodes.error.textContent);
  const fill = (id, value) => {
    assert.equal(Boolean(nodes[id].readOnly), false, id + ' must be editable');
    nodes[id].value = value; aside.listeners.input({ target: nodes[id] });
  };
  const click = async id => {
    assert.equal(Boolean(nodes[id].disabled || nodes[id].hidden), false, id + ' must be enabled');
    await nodes[id].listeners.click();
  };
  return { nodes, fixture, fill, click };
}

test('analysis save preserves a feedback draft and feedback save clears only its own pending status', async () => {
  const { nodes, fixture, fill, click } = await setup();
  fill('feedback', '아직 저장하지 않은 강사 초안');
  fill('title', '분석 제목 수정');
  assert.match(nodes.reportStatus.textContent, /분석 및 강사 피드백 저장 전/);
  await click('saveReport');
  assert.equal(nodes.feedback.value, '아직 저장하지 않은 강사 초안');
  assert.equal(nodes.teacher.textContent, '아직 저장하지 않은 강사 초안');
  assert.match(nodes.reportStatus.textContent, /강사 피드백 저장 전/);
  assert.doesNotMatch(nodes.reportStatus.textContent, /분석/);
  assert.equal(fixture.row.teacher_comment, '저장된 피드백');
  assert.equal(fixture.row.exam_title, '분석 제목 수정');
  await click('saveFeedback');
  assert.equal(fixture.row.teacher_comment, '아직 저장하지 않은 강사 초안');
  assert.equal(nodes.reportStatus.textContent, '저장된 학생용 리포트');

  fill('title', '아직 저장하지 않은 분석 제목');
  fill('feedback', '두 번째 피드백');
  await click('saveFeedback');
  assert.equal(nodes.title.value, '아직 저장하지 않은 분석 제목');
  assert.equal(fixture.row.exam_title, '분석 제목 수정');
  assert.equal(fixture.row.teacher_comment, '두 번째 피드백');
  assert.match(nodes.reportStatus.textContent, /분석 저장 전/);
  assert.doesNotMatch(nodes.reportStatus.textContent, /강사 피드백/);
  await click('saveReport');
  assert.equal(nodes.feedback.value, '두 번째 피드백');
  assert.equal(fixture.row.exam_title, '아직 저장하지 않은 분석 제목');
  assert.equal(nodes.reportStatus.textContent, '저장된 학생용 리포트');
  assert.equal(fixture.analysisWrites.length, 2);
  assert.equal(fixture.feedbackWrites.length, 2);
  assert.deepEqual(fixture.row.loss_main.report_builder.three_point, [21]);
});

test('reports without point weights keep their layout and counts without displaying invented scores', async () => {
  const { nodes, fixture, click } = await setup({ three: null });
  assert.equal(nodes.three, undefined);
  assert.equal(nodes.report.hidden, false);
  assert.equal(nodes.kpis.children.length, 4);
  assert.equal(nodes.kpis.children[0].children[1].textContent, '—');
  assert.equal(nodes.kpis.children[1].children[1].textContent, '3개');
  assert.equal(nodes.kpis.children[1].children[2].textContent, '75% 정답률');
  assert.equal(nodes.loss.children.length, 2);
  assert.equal(nodes.loss.children[0].children[1].textContent, '—');
  assert.equal(nodes.times.children.length, 1);
  assert.equal(nodes.totals.children[1].children[1].textContent, '10분');
  await click('saveReport');
  assert.equal(fixture.row.loss_main.report_builder.three_point, null);
  assert.equal(fixture.row.real_score, null);
  assert.equal(fixture.row.real_grade, null);
  assert.equal(nodes.report.hidden, false);
});
