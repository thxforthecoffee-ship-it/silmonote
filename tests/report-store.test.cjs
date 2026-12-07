const test = require('node:test');
const assert = require('node:assert/strict');
const Store = require('../report-store.js');

const bigId = '9007199254740993';
const copy = value => structuredClone(value);
function record(id = bigId, owner = 'student') {
  return { id, user_id: owner, user_name: '학생', exam_title: '기존 훈련', real_score: null, real_grade: null, teacher_comment: '기존 피드백', loss_main: { old_field: 'keep', report_builder: { version: 1 } }, time_allocation: [], deleted_at: null };
}

function harness({ admin = false, actor = 'student', existing = [], insertResult, insertThrow, onInsert, onLoad, onUpdate } = {}) {
  const state = { actor, admin, epoch: 0, rows: new Map(existing.map(r => [String(r.id), copy(r)])), writes: [], loads: [], requires: [], inserts: 0, profileQueries: [] };
  const model = {
    has: row => Object.hasOwn(row.loss_main || {}, 'report_builder'),
    read: row => {
      if (row.loss_main.report_builder.version !== 1) throw Error('잘못된 리포트 데이터');
      return { input: { title: row.exam_title } };
    },
    buildChanges: (input, original) => ({ exam_title: input.title, real_score: null, real_grade: null, one_line_review: input.review || '', loss_main: { ...original.loss_main, report_builder: { version: 1 } }, time_allocation: [{ order: 1, page: '41-45', planned: 10, time: null }], ...input.inject })
  };
  const auth = () => ({ user: { id: state.actor }, isAdmin: state.admin, version: state.epoch });
  const access = {
    assertCurrent: v => { if (v !== state.epoch) throw Error('로그인 상태가 변경되었습니다.'); },
    requireAccess: async (_client, adminOnly = false) => {
      state.requires.push(adminOnly);
      if (adminOnly && !state.admin) throw Error('강사 권한 필요');
      return auth();
    },
    loadActive: async (_client, table, id, ownerOnly = false) => {
      state.loads.push({ table, id, ownerOnly });
      if (onLoad) await onLoad(state);
      const row = state.rows.get(id);
      if (!row || row.deleted_at || ((!state.admin || ownerOnly) && row.user_id !== state.actor)) throw Error('기록 접근 불가');
      return { data: copy(row), access: auth() };
    },
    updateActive: async (_client, table, id, changes, adminOnly = false, ownerOnly = false) => {
      if (adminOnly && !state.admin) throw Error('강사 권한 필요');
      const row = state.rows.get(id);
      if (!row || ((!state.admin || ownerOnly) && row.user_id !== state.actor)) throw Error('기록 접근 불가');
      if (!state.admin && Object.hasOwn(changes, 'teacher_comment')) throw Error('학생 피드백 수정 금지');
      if (onUpdate) await onUpdate(state, changes);
      state.writes.push({ table, id, changes: copy(changes), adminOnly, ownerOnly });
      Object.assign(row, copy(changes));
      return { id };
    }
  };
  const client = {
    from(table) {
      if (table === 'profiles') {
        const query = { select(fields) { state.profileQueries.push(fields); return query; }, eq(key, value) { assert.equal(key, 'id'); assert.equal(value, state.actor); return query; }, async maybeSingle() { return { data: { name: '확인한 이름' }, error: null }; } };
        return query;
      }
      assert.equal(table, 'score_reports');
      return { insert(rows) {
        assert.equal(rows.length, 1);
        const payload = copy(rows[0]);
        state.inserts++;
        state.writes.push({ insert: true, changes: payload });
        return { select(fields) {
          assert.equal(fields, 'id::text');
          return { async single() {
            if (insertThrow) throw Error('Network connection lost');
            if (onInsert) await onInsert(state, payload);
            if (insertResult) return typeof insertResult === 'function' ? insertResult(state, payload) : insertResult;
            state.rows.set(bigId, { ...payload, id: bigId, teacher_comment: null, deleted_at: null });
            return { data: { id: bigId }, error: null };
          } };
        } };
      } };
    }
  };
  return { state, model, access, client, store: Store.create({ client, access, model }) };
}

test('new report uses verified owner/name, keeps bigint IDs and reads the saved record back', async () => {
  const h = harness();
  const initial = await h.store.initialize(null);
  assert.equal(initial.row, null); assert.equal(initial.canEdit, true); assert.equal(initial.profileName, '확인한 이름');
  const saved = await h.store.save({ title: '범위 훈련', review: '학습 메모' });
  assert.equal(saved.id, bigId); assert.equal(saved.row.id, bigId); assert.equal(saved.input.title, '범위 훈련');
  const payload = h.state.writes[0].changes;
  assert.equal(payload.user_id, 'student'); assert.equal(payload.user_name, '확인한 이름'); assert.equal(payload.record_kind, 'analysis');
  assert.equal(payload.real_score, null); assert.equal(payload.real_grade, null);
  for (const key of ['teacher_comment', 'exam_date', 'deleted_at', 'id']) assert.equal(Object.hasOwn(payload, key), false);
  assert.equal(h.state.loads.at(-1).ownerOnly, true);
});

test('analysis updates preserve protected columns and recheck ownership against fresh data', async () => {
  const h = harness({ existing: [record()] });
  await h.store.initialize(bigId);
  const saved = await h.store.save({ title: '수정 훈련', inject: { teacher_comment: '위조', user_id: 'other', record_kind: 'score_only', exam_date: '2026-01-01' } });
  const write = h.state.writes[0];
  assert.equal(write.ownerOnly, true); assert.equal(write.adminOnly, false);
  for (const key of ['teacher_comment', 'user_id', 'record_kind', 'exam_date']) assert.equal(Object.hasOwn(write.changes, key), false);
  assert.equal(saved.row.teacher_comment, '기존 피드백'); assert.equal(saved.row.user_id, 'student');
  assert.equal(saved.row.loss_main.old_field, 'keep');
  assert.equal(h.state.loads.filter(x => x.ownerOnly).length, 2);
});

test('admin can read another student and write only the dedicated feedback update', async () => {
  const h = harness({ admin: true, actor: 'teacher', existing: [record()] });
  const initial = await h.store.initialize(bigId);
  assert.equal(initial.canEdit, false);
  await assert.rejects(h.store.save({ title: '학생 성적 덮어쓰기' }), { code: 'OWNER_ONLY' });
  assert.equal(h.state.writes.length, 0);
  const saved = await h.store.saveFeedback('  정답의 근거를 설명해 보세요.  ');
  assert.deepEqual(h.state.writes[0].changes, { teacher_comment: '정답의 근거를 설명해 보세요.' });
  assert.equal(h.state.writes[0].adminOnly, true); assert.equal(saved.row.exam_title, '기존 훈련');
  assert.equal(saved.row.user_id, 'student'); assert.equal(saved.canEdit, false);
});

test('student cannot save teacher feedback or open another student report', async () => {
  const h = harness({ existing: [record()] });
  await h.store.initialize(bigId);
  await assert.rejects(h.store.saveFeedback('학생 작성 강사 피드백'), /강사 권한/);
  assert.equal(h.state.writes.length, 0);
  const other = harness({ existing: [record(bigId, 'other')] });
  await assert.rejects(other.store.initialize(bigId), /접근 불가/);
});

test('session changes before a save or during the fresh read block all writes', async () => {
  const h = harness({ existing: [record()] });
  await h.store.initialize(bigId);
  h.state.epoch++;
  await assert.rejects(h.store.save({ title: '변경' }), /로그인 상태/);
  assert.equal(h.state.writes.length, 0);
  const race = harness({ existing: [record()], onLoad: state => { if (state.loads.length === 2) state.epoch++; } });
  await race.store.initialize(bigId);
  await assert.rejects(race.store.save({ title: '변경' }), /로그인 상태/);
  assert.equal(race.state.writes.length, 0);
});

test('ambiguous insert outcomes block retry instead of creating another row', async () => {
  for (const options of [{ insertThrow: true }, { insertResult: { data: null, error: null } }, { insertResult: { data: null, error: { message: 'Failed to fetch', code: '' }, status: 0 } }]) {
    const h = harness(options);
    await h.store.initialize(null);
    await assert.rejects(h.store.save({ title: '저장 확인 필요' }), { code: 'INSERT_OUTCOME_UNKNOWN' });
    await assert.rejects(h.store.save({ title: '재시도' }), { code: 'INSERT_OUTCOME_UNKNOWN' });
    assert.equal(h.state.inserts, 1);
  }
});

test('a definite constraint/policy rejection may be corrected and retried', async () => {
  const h = harness({ insertResult: state => state.inserts === 1 ? { data: null, error: { code: '42501' } } : { data: { id: bigId }, error: null }, onInsert: (state, payload) => { if (state.inserts > 1) state.rows.set(bigId, { ...payload, id: bigId }); } });
  await h.store.initialize(null);
  await assert.rejects(h.store.save({ title: '훈련' }), { code: 'INSERT_REJECTED' });
  const saved = await h.store.save({ title: '훈련 수정' });
  assert.equal(saved.id, bigId); assert.equal(h.state.inserts, 2);
});

test('confirmed insert ID survives failed readback and a retry becomes an owner-only update', async () => {
  let failed = false;
  const h = harness({ onLoad: () => { if (!failed) { failed = true; throw Error('readback connection lost'); } } });
  await h.store.initialize(null);
  await assert.rejects(h.store.save({ title: '저장된 훈련' }), error => error.recordId === bigId);
  const saved = await h.store.save({ title: '다시 확인한 훈련' });
  assert.equal(h.state.inserts, 1); assert.equal(saved.id, bigId);
  assert.equal(h.state.writes.at(-1).ownerOnly, true);
});

test('failed updates leave the record and feedback intact', async () => {
  const h = harness({ existing: [record()], onUpdate: () => { throw Error('write rejected'); } });
  await h.store.initialize(bigId);
  await assert.rejects(h.store.save({ title: '저장 실패' }), /write rejected/);
  assert.equal(h.state.rows.get(bigId).exam_title, '기존 훈련');
  assert.equal(h.state.rows.get(bigId).teacher_comment, '기존 피드백');
});

test('invalid IDs and legacy/corrupt records do not reach editing or mutate data', async () => {
  for (const id of ['', '0', '-1', 123, '1.5', '01', '9223372036854775808']) {
    const h = harness();
    await assert.rejects(h.store.initialize(id), { code: 'INVALID_RECORD_ID' });
    assert.equal(h.state.loads.length, 0);
  }
  const legacy = record(); delete legacy.loss_main.report_builder;
  const h = harness({ existing: [legacy] });
  await assert.rejects(h.store.initialize(bigId), { code: 'LEGACY_RECORD' });
  await assert.rejects(h.store.save({ title: '변경' }), { code: 'NOT_INITIALIZED' });
  const corrupt = record(); corrupt.loss_main.report_builder.version = 9;
  await assert.rejects(harness({ existing: [corrupt] }).store.initialize(bigId), /잘못된 리포트/);
});
