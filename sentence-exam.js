// CSAT years refer to admission. Other papers use the calendar year of the sitting.
window.SentenceExam = (() => {
  const categories = {g1:'고1 학평',g2:'고2 학평',g3:'고3 모평',csat:'수능'};
  const code = q => q.exam_code || 'csat';
  const category = q => code(q).split('-')[0];
  const practice = q => code(q).endsWith('-practice');
  // Keep old bookmarks and exam groups stable, but never reuse a grade or a
  // student's local result when the same question appears in a new edition.
  const baseCode = value => value.replace(/-creative-v2$/, '-creative');
  const creative = q => baseCode(code(q)).endsWith('-creative');
  const revised = q => code(q).endsWith('-creative-v2');
  const archive = q => practice(q) || (code(q)==='csat' && q.year<2027);
  const form = q => creative(q) ? '기출 기반 문항' : practice(q) ? '기출 변형' : '기출 원문';
  const series = q => categories[category(q)];
  const session = q => category(q) === 'csat' ? q.year + '학년도' :
    q.year + '년 ' + Number(code(q).split('-')[1]) + '월';
  const label = q => session(q) + ' ' + series(q) + (practice(q) ? ' · 표현 변형' : creative(q) ? ' · ' + form(q) : '');
  const sitting = (q, compact = false) => category(q)==='g3'
    ? (Number(q.year)+1)+'학년도 '+Number(code(q).split('-')[1])+'월'+(compact ? '' : ' ('+q.year+'년)')
    : session(q);
  const source = q => creative(q) ? sitting(q)+' '+series(q)+'의 핵심 개념과 전개 방식을 살려 새로 쓴 학습 문항입니다.' : category(q) === 'g3' ? session(q) + ' 시행 · ' + (Number(q.year)+1) + '학년도 대학수학능력시험 모의평가' :
    category(q) === 'csat' ? '대학수학능력시험 영어 영역 · 홀수형' : '전국연합학력평가 영어 영역';
  const key = q => q.year + ':' + baseCode(code(q));
  function latest(rows) {
    const choices = new Map();
    for (const row of rows) {
      const slot = key(row) + ':' + row.number;
      if (revised(row) || !choices.has(slot)) choices.set(slot,row);
    }
    return [...choices.values()];
  }
  const id = q => (code(q) === 'csat' ? '' : code(q) + '-') + q.year + '-' + q.number;
  // Older papers used a different order and occasionally asked for two titles.
  const exceptions = {
    "2017:g1-03-creative":{"20":"요지","21":"주제","22":"제목"},
    "2017:g1-06-creative":{"21":"요지","22":"주제","23":"제목"},
    "2017:g1-09-creative":{"21":"요지","22":"주제","23":"제목"},
    "2017:g1-11-creative":{"20":"요지","21":"주제","22":"제목"},
    "2017:g2-03-creative":{"20":"요지","21":"주제","22":"제목"},
    "2017:g2-06-creative":{"21":"주제","22":"제목","23":"제목"},
    "2017:g2-11-creative":{"20":"요지","21":"주제","22":"제목"},
    "2017:g3-06-creative":{"21":"요지","22":"주제","23":"제목"},
    "2017:g3-09-creative":{"21":"요지","22":"주제","23":"제목"},
    "2018:csat-creative":{"21":"요지","22":"주제","23":"제목"},
    "2018:g1-03-creative":{"22":"주제","23":"요지","24":"제목"},
    "2018:g1-06-creative":{"21":"요지","22":"주제","23":"제목"},
    "2018:g1-09-creative":{"21":"요지","22":"주제","23":"제목"},
    "2018:g1-11-creative":{"21":"요지","22":"주제","23":"제목"},
    "2018:g2-03-creative":{"21":"요지","22":"주제","23":"제목"},
    "2018:g2-06-creative":{"21":"주제","22":"제목","23":"제목"},
    "2018:g2-09-creative":{"20":"요지","22":"주제","23":"제목"},
    "2018:g2-11-creative":{"21":"요지","22":"주제","23":"제목"},
    "2018:g3-06-creative":{"21":"요지","22":"주제","23":"제목"},
    "2019:g1-03-creative":{"20":"주제","22":"요지","23":"제목"},
    "2019:g2-03-creative":{"21":"요지","22":"주제","23":"제목"},
    "2019:g2-06-creative":{"20":"요지","23":"주제","24":"제목"}
  };
  const standard = {20:'주장',22:'요지',23:'주제',24:'제목'};
  const type = q => exceptions[key(q)]?.[q.number] || standard[q.number] || '빈칸추론';
  return {type, latest, revised, baseCode, creative, archive, form, sitting, categories, code, category, practice, series, session, label, source, key, id};
})();
