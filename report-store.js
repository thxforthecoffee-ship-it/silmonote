/* Uses the existing AppAccess/RLS boundary. This module never grants access. */
(function exposeReportStore(root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ReportStore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function makeReportStore() {
  'use strict';

  const STUDENT_FIELDS = new Set([
    'exam_title', 'real_score', 'real_grade', 'one_line_review',
    'loss_listening', 'loss_main', 'loss_infer', 'loss_flow',
    'loss_grammar', 'loss_long', 'loss_easy', 'time_allocation'
  ]);

  function failure(message, code) {
    const error = new Error(message);
    if (code) error.code = code;
    return error;
  }

  function recordId(value) {
    if (typeof value !== 'string' || !/^[1-9]\d{0,18}$/.test(value) || BigInt(value) > 9223372036854775807n) {
      throw failure('기록 ID를 확인할 수 없습니다. 목록에서 다시 열어 주세요.', 'INVALID_RECORD_ID');
    }
    return value;
  }

  function analysisChanges(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw failure('저장할 분석 내용을 확인해 주세요.', 'INVALID_REPORT');
    }
    // Even a future model change must not send protected fields in a student write.
    return Object.fromEntries(Object.entries(value).filter(([key]) => STUDENT_FIELDS.has(key)));
  }

  function definiteInsertFailure(result) {
    const code = result?.error?.code;
    // A failed singular-return conversion can be ambiguous after a write.
    if (code === 'PGRST116') return false;
    if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) return true;
    return Number.isInteger(result?.status) && result.status >= 400 && result.status < 500;
  }

  function create({ client, access, model }) {
    if (!client || !access || !model) throw new TypeError('client, access and model are required');
    let initialized = false;
    let busy = false;
    let uncertainInsert = false;
    let currentId = null;
    let row = null;
    let identity = null;
    let profileName = '';

    function assertIdentity(auth) {
      if (!auth?.user?.id || typeof auth.isAdmin !== 'boolean') {
        throw failure('접근 권한을 확인하지 못했습니다. 다시 로그인해 주세요.', 'ACCESS_UNAVAILABLE');
      }
      access.assertCurrent(auth.version);
      if (identity) {
        access.assertCurrent(identity.version);
        if (auth.user.id !== identity.user.id || auth.isAdmin !== identity.isAdmin) {
          throw failure('로그인 계정 또는 권한이 변경되었습니다. 다시 열어 주세요.', 'SESSION_CHANGED');
        }
      }
    }

    function checkedRow(data, auth, id) {
      if (!data || data.deleted_at != null || (!auth.isAdmin && data.user_id !== auth.user.id)) {
        throw failure('이 기록은 휴지통으로 이동되었거나 접근할 수 없습니다.', 'RECORD_UNAVAILABLE');
      }
      if (!model.has(data)) {
        throw failure('이전 양식의 기록입니다. 기존 분석지에서 열어 주세요.', 'LEGACY_RECORD');
      }
      model.read(data); // Do not reinterpret malformed metadata as a legacy full exam.
      // loadActive selects '*'; the URL/query ID is the lossless bigint string.
      return { ...data, id };
    }

    function context(auth) {
      return {
        id: currentId,
        access: auth,
        row,
        input: row ? model.read(row).input : null,
        canEdit: !row || row.user_id === auth.user.id,
        profileName
      };
    }

    function unknownInsert(cause) {
      uncertainInsert = true;
      const error = failure('저장 결과를 확인하지 못했습니다. 중복 저장을 막기 위해 다시 저장하지 않았습니다. 기록 목록에서 저장 여부를 확인한 뒤 다시 열어 주세요.', 'INSERT_OUTCOME_UNKNOWN');
      if (cause) error.cause = cause;
      return error;
    }

    async function locked(work) {
      if (busy) throw failure('저장 작업이 진행 중입니다. 잠시 기다려 주세요.', 'STORE_BUSY');
      busy = true;
      try { return await work(); }
      finally { busy = false; }
    }

    async function initialize(id = null) {
      return locked(async () => {
        if (uncertainInsert) throw unknownInsert();
        initialized = false;
        const selectedId = id === null || id === undefined ? null : recordId(id);
        const loaded = selectedId ? await access.loadActive(client, 'score_reports', selectedId) : null;
        const auth = loaded ? loaded.access : await access.requireAccess(client);
        assertIdentity(auth);
        let nextRow = null;
        let nextName = '';
        if (loaded) {
          nextRow = checkedRow(loaded.data, auth, selectedId);
          nextName = typeof nextRow.user_name === 'string' ? nextRow.user_name : '';
        } else {
          const profile = await client.from('profiles').select('name').eq('id', auth.user.id).maybeSingle();
          assertIdentity(auth);
          // Name is display metadata, not an authorization claim.
          if (!profile.error && typeof profile.data?.name === 'string') nextName = profile.data.name;
        }
        assertIdentity(auth);
        identity = { user: { id: auth.user.id }, isAdmin: auth.isAdmin, version: auth.version };
        currentId = selectedId;
        row = nextRow;
        profileName = nextName;
        initialized = true;
        return context(auth);
      });
    }

    async function reload(auth, ownerOnly) {
      const loaded = await access.loadActive(client, 'score_reports', currentId, ownerOnly);
      assertIdentity(auth);
      assertIdentity(loaded.access);
      const next = checkedRow(loaded.data, loaded.access, currentId);
      if (ownerOnly && next.user_id !== auth.user.id) {
        throw failure('본인이 작성한 분석만 수정할 수 있습니다.', 'OWNER_ONLY');
      }
      row = next;
      return context(loaded.access);
    }

    async function save(input) {
      return locked(async () => {
        if (!initialized) throw failure('기록을 불러온 뒤 저장해 주세요.', 'NOT_INITIALIZED');
        if (uncertainInsert) throw unknownInsert();
        const auth = await access.requireAccess(client);
        assertIdentity(auth);

        if (currentId) {
          if (!row || row.user_id !== auth.user.id) {
            throw failure('본인이 작성한 분석만 수정할 수 있습니다.', 'OWNER_ONLY');
          }
          const fresh = await access.loadActive(client, 'score_reports', currentId, true);
          assertIdentity(auth);
          assertIdentity(fresh.access);
          const original = checkedRow(fresh.data, fresh.access, currentId);
          if (original.user_id !== auth.user.id) throw failure('본인이 작성한 분석만 수정할 수 있습니다.', 'OWNER_ONLY');
          const changes = analysisChanges(model.buildChanges(input, original));
          assertIdentity(auth);
          await access.updateActive(client, 'score_reports', currentId, changes, false, true);
          assertIdentity(auth);
          try { return await reload(auth, true); }
          catch (error) { error.recordId = currentId; throw error; }
        }

        const changes = analysisChanges(model.buildChanges(input, {}));
        const payload = { ...changes, user_id: auth.user.id, user_name: profileName || null, record_kind: 'analysis' };
        assertIdentity(auth);
        let result;
        try {
          result = await client.from('score_reports').insert([payload]).select('id::text').single();
        } catch (error) {
          throw unknownInsert(error);
        }
        if (result?.error) {
          if (!definiteInsertFailure(result)) throw unknownInsert(result.error);
          assertIdentity(auth);
          throw failure('저장하지 못했습니다. 입력 내용과 접근 권한을 확인한 뒤 다시 시도해 주세요.', 'INSERT_REJECTED');
        }
        let savedId;
        try { savedId = recordId(result?.data?.id); }
        catch (error) { throw unknownInsert(error); }
        // Keep a confirmed ID before checks/readback that may fail. A retry is an UPDATE.
        currentId = savedId;
        row = { ...payload, id: savedId };
        try {
          assertIdentity(auth);
          return await reload(auth, true);
        } catch (error) {
          error.recordId = currentId;
          throw error;
        }
      });
    }

    async function saveFeedback(value) {
      return locked(async () => {
        if (!initialized || !currentId) throw failure('분석 리포트를 먼저 저장해 주세요.', 'RECORD_REQUIRED');
        const auth = await access.requireAccess(client, true);
        assertIdentity(auth);
        if (!auth.isAdmin) throw failure('강사 권한이 있어야 피드백을 저장할 수 있습니다.', 'ADMIN_REQUIRED');
        if (typeof value !== 'string' || value.length > 1800) throw failure('강사 피드백은 1,800자 이내로 입력해 주세요.', 'INVALID_FEEDBACK');
        const loaded = await access.loadActive(client, 'score_reports', currentId);
        assertIdentity(auth);
        assertIdentity(loaded.access);
        checkedRow(loaded.data, loaded.access, currentId);
        await access.updateActive(client, 'score_reports', currentId, { teacher_comment: value.trim() || null }, true);
        assertIdentity(auth);
        return reload(auth, false);
      });
    }

    return Object.freeze({ initialize, save, saveFeedback });
  }

  return Object.freeze({ create });
});
