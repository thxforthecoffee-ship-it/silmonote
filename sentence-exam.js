// CSAT years refer to admission. Other papers use the calendar year of the sitting.
window.SentenceExam = (() => {
  const categories = {g1:'고1 학평',g2:'고2 학평',g3:'고3 모평',csat:'수능'};
  const code = q => q.exam_code || 'csat';
  const category = q => code(q).split('-')[0];
  const practice = q => code(q).endsWith('-practice');
  const series = q => categories[category(q)];
  const session = q => code(q) === 'csat' ? q.year + '학년도' :
    q.year + '년 ' + Number(code(q).split('-')[1]) + '월';
  const label = q => session(q) + ' ' + series(q) + (practice(q) ? ' · 표현 변형' : '');
  const source = q => category(q) === 'g3' ? session(q) + ' 시행 · ' + (Number(q.year)+1) + '학년도 대학수학능력시험 모의평가' :
    category(q) === 'csat' ? '대학수학능력시험 영어 영역 · 홀수형' : '전국연합학력평가 영어 영역';
  const key = q => q.year + ':' + code(q);
  const id = q => (code(q) === 'csat' ? '' : code(q) + '-') + q.year + '-' + q.number;
  return {categories, code, category, practice, series, session, label, source, key, id};
})();
