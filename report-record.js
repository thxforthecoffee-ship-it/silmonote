/* Versioned student-report data stored in existing JSON columns. No access grants or writes. */
(function exposeReportRecord(root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./student-report-core.js'), require('./english-domain-core.js'), require('./score-entry-core.js'));
  } else {
    root.ReportRecord = factory(root.ReportCore, root.EnglishDomains, root.ScoreEntry);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function createReportRecord(Core, Domains, Scores) {
  'use strict';

  const own = (value, key) => value != null && Object.prototype.hasOwnProperty.call(value, key);
  const questionText = values => values.length ? Core.compress(values) : '';

  function has(row) {
    return Boolean(row && own(row.loss_main, 'report_builder'));
  }

  function dependencies() {
    if (!Core || !Domains || !Scores) throw new Error('리포트 계산 파일을 불러오지 못했습니다. 새로고침해 주세요.');
  }

  function normalizeConfig(value) {
    dependencies();
    if (!value || typeof value !== 'object' || Array.isArray(value) || value.version !== 1) {
      throw new Error('지원하지 않거나 손상된 리포트 형식입니다.');
    }
    for (const key of ['scope', 'wrong', 'unanswered']) {
      if (!own(value, key) || !Array.isArray(value[key])) throw new Error('리포트 문항 정보가 올바르지 않습니다.');
    }
    if (!own(value, 'three_point') || (value.three_point !== null && !Array.isArray(value.three_point))) {
      throw new Error('리포트 배점 정보가 올바르지 않습니다.');
    }
    if (!own(value, 'limit_minutes') || typeof value.limit_minutes !== 'number') {
      throw new Error('리포트 제한 시간 정보가 올바르지 않습니다.');
    }
    // calc validates integer question IDs, assigned scope, and conflicting outcomes.
    const pointsKnown = Array.isArray(value.three_point);
    const counted = Core.calc(value.scope, value.wrong, value.unanswered, pointsKnown ? value.three_point : []);
    // Null means weights were not supplied. Counts remain useful, but no default
    // two-point totals may escape through report, domain, or segment summaries.
    const withoutPoints = summary => ({ ...summary, earned: null, max: null, wl: null, bl: null });
    const data = pointsKnown ? counted : {
      ...counted,
      summary: withoutPoints(counted.summary),
      rates: counted.rates.map(withoutPoints),
      summarize: questions => withoutPoints(counted.summarize(questions))
    };
    const limit = Core.minute(value.limit_minutes);
    if (limit === null || limit < 1) throw new Error('제한 시간은 1~1440분으로 입력해 주세요.');
    const sorted = values => [...new Set(values)].sort((a, b) => a - b);
    const config = {
      version: 1,
      scope: sorted(value.scope),
      wrong: sorted(value.wrong),
      unanswered: sorted(value.unanswered),
      three_point: pointsKnown ? sorted(value.three_point) : null,
      limit_minutes: limit
    };
    return { config, data };
  }

  function storedSegments(value) {
    if (value == null) return [];
    if (!Array.isArray(value)) throw new Error('저장된 시간 배분 형식을 확인해 주세요.');
    return value.map(row => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('저장된 시간 배분 형식을 확인해 주세요.');
      return {
        range: row.page == null || row.page === '' ? (row.range == null ? '' : row.range) : row.page,
        plan: row.planned == null ? '' : row.planned,
        actual: row.time == null ? '' : row.time
      };
    });
  }

  function formSegments(segments) {
    return segments.map(row => ({
      range: Core.compress(row.qs),
      plan: row.plan === null ? '' : String(row.plan),
      actual: row.actual === null ? '' : String(row.actual)
    }));
  }

  function read(row) {
    dependencies();
    if (!has(row)) throw new Error('이 기록에는 새 리포트 형식의 문항 정보가 없습니다.');
    try {
      const { config, data } = normalizeConfig(row.loss_main.report_builder);
      const clock = Core.times(storedSegments(row.time_allocation), config.scope, data, config.limit_minutes);
      const input = {
        title: typeof row.exam_title === 'string' ? row.exam_title : '',
        scope: questionText(config.scope),
        wrong: questionText(config.wrong),
        blank: questionText(config.unanswered),
        three: config.three_point === null ? null : questionText(config.three_point),
        limit: String(config.limit_minutes),
        segments: formSegments(clock.segments),
        review: typeof row.one_line_review === 'string' ? row.one_line_review : ''
      };
      return { config, data, clock, input };
    } catch (error) {
      throw new Error('저장된 리포트 정보를 확인해 주세요. ' + (error && error.message ? error.message : '문항 또는 시간 정보가 올바르지 않습니다.'));
    }
  }

  function isPartial(row) {
    if (!has(row)) return false;
    try {
      if (typeof Domains.isPartialReport === 'function') return Domains.isPartialReport(row);
      const summary = normalizeConfig(row.loss_main.report_builder).data.summary;
      return summary.n !== 45 || summary.max !== 100;
    } catch (_) {
      return true;
    }
  }

  function scoreLabel(row) {
    if (!has(row)) return null;
    try {
      const summary = read(row).data.summary;
      if (summary.earned === null || summary.max === null) return '점수 미산출';
      return summary.earned + '/' + summary.max + '점';
    } catch (_) {
      return '자료 확인 필요';
    }
  }

  function buildChanges(input, existing = {}) {
    dependencies();
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('시험 기록 입력을 확인해 주세요.');
    if (existing && existing.id && !has(existing)) {
      throw new Error('이전 양식의 기록은 기존 수정 화면에서 수정해 주세요. 새 리포트 양식으로 자동 변환하지 않습니다.');
    }
    if (typeof input.title !== 'string') throw new Error('시험명은 1~200자로 입력해 주세요.');
    const title = input.title.trim();
    if (!title || title.length > 200) throw new Error('시험명은 1~200자로 입력해 주세요.');
    if (input.review != null && typeof input.review !== 'string') throw new Error('한 줄 총평을 글로 입력해 주세요.');
    const scope = Core.parse(input.scope, '평가 대상');
    const wrong = Core.parse(input.wrong, '오답');
    const unanswered = Core.parse(input.blank, '미응답');
    let three = null;
    if (own(input, 'three') && input.three !== undefined) {
      // Existing API callers may still provide known weights; the form omits this
      // field. Explicit null must stay unknown when a saved input is round-tripped.
      three = input.three === null ? null : Core.parse(input.three, '3점');
    } else if (has(existing)) {
      const previous = normalizeConfig(existing.loss_main.report_builder).config;
      const previousScope = new Set(previous.scope);
      if (Array.isArray(previous.three_point) && scope.every(question => previousScope.has(question))) {
        const nextScope = new Set(scope);
        three = previous.three_point.filter(question => nextScope.has(question));
      }
    }
    const { config, data } = normalizeConfig({
      version: 1, scope, wrong, unanswered, three_point: three, limit_minutes: Core.minute(input.limit)
    });
    const segments = input.segments == null ? [] : input.segments;
    const clock = Core.times(segments, config.scope, data, config.limit_minutes);
    const completeExam = data.summary.n === 45 && data.summary.max === 100;
    const changes = {
      exam_title: title,
      real_score: completeExam ? String(data.summary.earned) : null,
      real_grade: completeExam ? Scores.requiredGrade(data.summary.earned) : null,
      one_line_review: input.review == null ? '' : input.review.trim()
    };
    const scopeSet = new Set(config.scope);
    const wrongSet = new Set(config.wrong);
    for (const domain of Domains.domains) {
      const questions = Domains.questionMap[domain.key].filter(q => scopeSet.has(q));
      const counts = data.summarize(questions);
      const loss = Domains.mergeLoss(existing || {}, domain.key, {
        nums: questions.filter(q => wrongSet.has(q)).join(', '),
        assessment: counts.c + counts.w > 0 ? { version: 1, correct: counts.c, incorrect: counts.w } : null,
        assessment_status: 'unassessed'
      });
      if (!own(loss, 'reason')) loss.reason = '';
      changes['loss_' + domain.key] = loss;
    }
    changes.loss_main.report_builder = config;
    changes.time_allocation = clock.segments.map(row => ({
      order: row.order,
      page: Core.compress(row.qs),
      planned: row.plan,
      time: row.actual,
      feel: ''
    }));
    return changes;
  }

  return Object.freeze({ has, read, isPartial, scoreLabel, buildChanges });
});
