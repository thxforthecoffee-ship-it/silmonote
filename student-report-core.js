(function exposeReportCore(root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ReportCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createReportCore() {
  'use strict';

  const groups = Object.freeze([
    ['듣기', '1-17'],
    ['대의 파악', '18-24'],
    ['세부 정보', '25-28'],
    ['어법·어휘', '29-30'],
    ['빈칸 추론', '31-34'],
    ['무관한 문장', '35'],
    ['글의 순서', '36-37'],
    ['문장 삽입', '38-39'],
    ['요약문', '40'],
    ['장문 독해', '41-42'],
    ['장문 독해', '43-45']
  ].map(Object.freeze));

  function questionArray(value, label) {
    if (!Array.isArray(value) || value.some(q => !Number.isInteger(q) || q < 1 || q > 45)) {
      throw new Error((label || '평가') + ' 문항 번호는 1~45 사이의 정수여야 합니다.');
    }
    return [...new Set(value)].sort((a, b) => a - b);
  }

  function parse(value, label) {
    const name = label || '평가';
    const source = String(value == null ? '' : value)
      .normalize('NFKC')
      .replace(/[~～–—]/g, '-')
      .replace(/(\d)번(?=\s*(?:[-,;/\s]|$))/g, '$1')
      .trim();
    if (!source) return [];
    if (!/^\d{1,2}(?:\s*-\s*\d{1,2})?(?:(?:\s*[,/;]\s*|\s+)\d{1,2}(?:\s*-\s*\d{1,2})?)*$/.test(source)) {
      throw new Error(name + ' 문항 번호 형식을 확인하세요.');
    }
    const result = new Set();
    for (const token of source.replace(/\s*-\s*/g, '-').split(/[,/;\s]+/)) {
      const [start, end = start] = token.split('-').map(Number);
      if (start < 1 || end < start || end > 45) {
        throw new Error(name + ' 문항 번호는 1~45 사이의 올바른 범위여야 합니다.');
      }
      for (let q = start; q <= end; q += 1) result.add(q);
    }
    return [...result].sort((a, b) => a - b);
  }

  function compress(values) {
    const numbers = questionArray(values, '표시할');
    const ranges = [];
    for (let start = 0; start < numbers.length;) {
      let end = start;
      while (end + 1 < numbers.length && numbers[end + 1] === numbers[end] + 1) end += 1;
      ranges.push(start === end ? String(numbers[start]) : numbers[start] + '–' + numbers[end]);
      start = end + 1;
    }
    return ranges.join(', ') || '없음';
  }

  function calc(scopeArray, wrongArray, blankArray, threeArray) {
    const scope = questionArray(scopeArray, '평가 대상');
    const wrong = questionArray(wrongArray, '오답');
    const blank = questionArray(blankArray, '미응답');
    const three = questionArray(threeArray, '3점');
    const scopeSet = new Set(scope);
    const wrongSet = new Set(wrong);
    const blankSet = new Set(blank);
    const threeSet = new Set(three);
    if (!scope.length) throw new Error('평가 대상 문항을 입력하세요.');
    if ([...wrong, ...blank, ...three].some(q => !scopeSet.has(q))) {
      throw new Error('오답·미응답·3점 문항은 평가 대상에 포함되어야 합니다.');
    }
    if (wrong.some(q => blankSet.has(q))) {
      throw new Error('오답과 미응답에 중복 문항이 있습니다.');
    }

    function summarize(values) {
      const questions = questionArray(values, '집계할');
      if (questions.some(q => !scopeSet.has(q))) {
        throw new Error('집계할 문항은 평가 대상에 포함되어야 합니다.');
      }
      let c = 0, w = 0, b = 0, earned = 0, max = 0, wl = 0, bl = 0;
      for (const q of questions) {
        const points = threeSet.has(q) ? 3 : 2;
        max += points;
        if (wrongSet.has(q)) {
          w += 1;
          wl += points;
        } else if (blankSet.has(q)) {
          b += 1;
          bl += points;
        } else {
          c += 1;
          earned += points;
        }
      }
      return { c, w, b, earned, max, wl, bl, n: questions.length, rate: questions.length ? 100 * c / questions.length : null };
    }

    return {
      summary: summarize(scope),
      summarize,
      excluded: Array.from({ length: 45 }, (_, index) => index + 1).filter(q => !scopeSet.has(q)),
      rates: groups.map(([label, range]) => {
        const included = parse(range, label).filter(q => scopeSet.has(q));
        return { label, range: compress(included), ...summarize(included) };
      }).filter(group => group.n > 0)
    };
  }

  function minute(value) {
    if (value == null) return null;
    if (typeof value !== 'number' && typeof value !== 'string') {
      throw new Error('시간은 0~1440분 사이의 숫자로 입력하세요.');
    }
    const source = typeof value === 'string' ? value.trim() : value;
    if (source === '') return null;
    if (typeof source === 'string' && !/^(?:\d+|\d*\.\d+)$/.test(source)) {
      throw new Error('시간은 0~1440분 사이의 숫자로 입력하세요.');
    }
    const number = Number(source);
    if (!Number.isFinite(number) || number < 0 || number > 1440) {
      throw new Error('시간은 0~1440분 사이로 입력하세요.');
    }
    return number === 0 ? 0 : number;
  }

  function times(rows, scopeArray, data, limit) {
    const scope = questionArray(scopeArray, '평가 대상');
    const scopeSet = new Set(scope);
    if (!scope.length) throw new Error('평가 대상 문항을 입력하세요.');
    const timeLimit = minute(limit);
    if (timeLimit === null || timeLimit < 1) throw new Error('제한 시간은 1분 이상이어야 합니다.');
    if (!Array.isArray(rows) || !data || typeof data.summarize !== 'function') {
      throw new Error('시간 배분 입력을 확인하세요.');
    }
    const seen = new Set();
    const segments = [];
    for (const row of rows) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('시간 배분 입력을 확인하세요.');
      const range = String(row.range == null ? '' : row.range).trim();
      const plan = minute(row.plan);
      const actual = minute(row.actual);
      if (!range && plan === null && actual === null) continue;
      const qs = parse(range, '풀이 구간');
      if (!qs.length) throw new Error('시간을 기록한 구간의 문항 번호를 입력하세요.');
      if (qs.some(q => !scopeSet.has(q))) throw new Error('풀이 구간 문항은 평가 대상 범위 안에 있어야 합니다.');
      if (qs.some(q => seen.has(q))) throw new Error('풀이 구간에 중복 문항이 있습니다.');
      qs.forEach(q => seen.add(q));
      segments.push({ range, plan, actual, order: segments.length + 1, qs, ...data.summarize(qs) });
    }
    const uncovered = scope.filter(q => !seen.has(q));
    const complete = segments.length > 0 && uncovered.length === 0;
    const total = key => Math.round(segments.reduce((sum, row) => sum + (row[key] === null ? 0 : row[key]), 0) * 1e10) / 1e10;
    return {
      segments,
      complete,
      actualComplete: complete && segments.every(row => row.actual !== null),
      planComplete: complete && segments.every(row => row.plan !== null),
      actualTotal: total('actual'),
      planTotal: total('plan'),
      anyActual: segments.some(row => row.actual !== null),
      anyPlan: segments.some(row => row.plan !== null),
      uncovered
    };
  }

  return Object.freeze({ groups, parse, compress, calc, minute, times });
});
