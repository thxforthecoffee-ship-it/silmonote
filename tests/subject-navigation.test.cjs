const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');

test('student, instructor and report pages have no retired subject routes', () => {
  const files = fs.readdirSync(root);
  for (const name of ['korean.html','korean-analysis.html','korean-notes.html']) {
    assert.ok(!files.includes(name), name);
  }
  for (const name of files.filter(file => /\.(html|js)$/.test(file))) {
    const source = fs.readFileSync(path.join(root, name), 'utf8');
    assert.doesNotMatch(source, /korean(?:-analysis|-notes)?\.html/i, name);
    if (name.endsWith('.html')) {
      assert.doesNotMatch(source, /국어|과목 선택|korean(?:-exam-core|-core)?\.(js|css)/i, name);
    }
  }
});

test('the training screen does not embed the dashboard or query general submissions', () => {
  const screen = fs.readFileSync(path.join(root, 'sentence-admin.html'), 'utf8');
  assert.match(screen, /학생별 핵심 문장 훈련 기록/);
  assert.doesNotMatch(screen, /오답노트|승인 대기|allSubmissionsList|pendingStudentsList/);
  const code = fs.readFileSync(path.join(root, 'sentence-admin.js'), 'utf8');
  assert.doesNotMatch(code, /['"](?:notes|score_reports)['"]/);
});
