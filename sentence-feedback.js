(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const make = (tag, text, style) => {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    if (style) el.className = style;
    return el;
  };
  const table = 'english_sentence_attempts';
  const fields = 'id,exam_code,year,number,submitted_at,choice,correct_answer,teacher_feedback,feedback_at';
  const number = n => '①②③④⑤'[n-1] || '미응답';
  const params = new URLSearchParams(location.search);
  const attempt = params.get('attempt');
  const waiting = !attempt && params.get('waiting') === '1';
  const sort = waiting ? 'created_at' : 'feedback_at';
  const stamp = new Intl.DateTimeFormat('sv-SE', {
    timeZone:'Asia/Seoul', year:'numeric', month:'2-digit', day:'2-digit',
    hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23'
  });
  const when = value => stamp.format(new Date(value));
  const pageSize = 10;
  let client, access, cursor, loading = false, generation = 0;

  function own(fields) {
    return client.from(table).select(fields).eq('student_id', access.user.id).not('submitted_at','is',null);
  }

  // Handwriting is loaded only on demand. A link identifies an attempt, never its owner.
  function evidence(item, token) {
    const detail = make('details');
    const summary = make('summary', '내가 쓴 선택 이유와 근거');
    const body = make('div', null, 'proof');
    body.setAttribute('role', 'status');
    detail.append(summary,body);
    let loaded = false, pending = false;
    detail.ontoggle = async () => {
      if (!detail.open || loaded || pending || generation !== token) return;
      pending = true;
      body.textContent = '작성한 근거를 불러오고 있습니다.';
      try {
        AppAccess.assertCurrent(access.version);
        const [proof, question] = await Promise.all([
          own('reason_text,reason_png').eq('id',item.id).single(),
          client.from('english_sentence_items').select('choices,paper_url').eq('exam_code',SentenceExam.code(item))
            .eq('year',item.year).eq('number',item.number).single()
        ]);
        AppAccess.assertCurrent(access.version);
        if (generation !== token) return;
        if (proof.error || !proof.data) throw Error();
        body.replaceChildren();
        const choices = question.data?.choices;
        if (choices?.length === 5 && item.choice) {
          const picked = make('p',null,'picked');
          picked.append(make('b','내 답 ' + number(item.choice)),make('span',choices[item.choice-1]));
          body.append(picked);
        } else if (item.exam_code === 'csat' && item.year === 2027 &&
                   question.data?.paper_url?.startsWith('https://cdn2.kice.re.kr/27dae-suneung/27DaeSuneung_3.pdf#page=')) {
          const link = make('a','평가원 문제지에서 선택지 확인 ↗','paper-link');
          link.href = question.data.paper_url;
          link.rel = 'noopener noreferrer';
          link.target = '_blank';
          body.append(link);
        }
        if (proof.data.reason_text) body.append(make('p',proof.data.reason_text,'writing'));
        const ink = proof.data.reason_png;
        if (ink) {
          const img = make('img');
          img.alt = '내가 손글씨로 작성한 근거';
          img.onerror = () => img.replaceWith(make('p','손글씨를 표시하지 못했습니다.'));
          if (/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(ink)) {
            img.src = ink;
            body.append(img);
          } else body.append(make('p','손글씨를 표시하지 못했습니다.'));
        }
        loaded = true;
      } catch {
        body.textContent = '근거를 불러오지 못했습니다. 접었다가 다시 열어 주세요.';
      } finally { pending = false; }
    };
    return detail;
  }

  function card(item, token) {
    const article = make('article',null,'panel');
    const title = make('h2', SentenceExam.label(item) + ' · ' + item.number + '번 · ' + SentenceExam.type(item));
    if (SentenceExam.creative(item) && !SentenceExam.revised(item)) title.append(' · 초판');
    const correct = item.choice === item.correct_answer;
    title.append(!item.choice ? make('b','미응답','missed') :
      correct ? make('b','정답','correct') : make('b','오답','wrong'));
    article.append(title, make('p', '제출 ' + when(item.submitted_at) + ' · 내 답 ' + number(item.choice) +
      ' · 정답 ' + number(item.correct_answer), 'meta'));
    if (item.feedback_at && item.teacher_feedback) {
      const comment = make('div', null, 'comment');
      const head = make('div', null, 'row');
      const time = make('time', when(item.feedback_at));
      time.dateTime = item.feedback_at;
      head.append(make('h3','선생님 피드백'),time);
      comment.append(head,make('p', item.teacher_feedback));
      article.append(comment);
    } else {
      article.append(make('p','피드백 대기 중입니다. 선생님이 저장하면 여기에서 확인할 수 있어요.','waiting'));
    }
    const detail = evidence(item, token);
    article.append(detail);
    if (attempt) detail.open = true;
    return article;
  }

  async function load(append = false) {
    if (loading) return;
    loading = true;
    if (!append) {
      generation++;
      cursor = null;
      $('entries').replaceChildren();
    }
    $('more').hidden = true;
    $('refresh').disabled = true;
    $('status').className = '';
    $('status').textContent = '훈련 기록을 불러오고 있습니다.';
    try {
      const session = await AppAccess.requireAccess(client);
      if (access && access.user.id !== session.user.id) throw Error();
      if (session.isAdmin) {
        location.replace('sentence-admin.html');
        return;
      }
      access = session;
      $('all').hidden = !attempt;
      $('filters').hidden = !!attempt;
      $('filters').children[waiting ? 1 : 0].setAttribute('aria-current','page');
      let query = own(fields + ',created_at');
      if (attempt) {
        if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(attempt)) {
          $('status').textContent = '훈련 기록을 찾을 수 없습니다.';
          return;
        }
        query = query.eq('id',attempt);
      } else {
        query = waiting ? query.is('feedback_at',null) : query.not('feedback_at','is',null);
        query = query.order(sort,{ascending:false}).order('id',{ascending:false});
        if (cursor) {
          const at = cursor[sort];
          query = query.or(sort + '.lt.' + at + ',and(' + sort + '.eq.' + at + ',id.lt.' + cursor.id + ')');
        }
      }
      const {data,error} = await query.limit(pageSize + 1);
      AppAccess.assertCurrent(access.version);
      if (error || !Array.isArray(data)) throw Error();
      const page = data.slice(0,pageSize);
      $('entries').append(...page.map(row => card(row,generation)));
      cursor = data.length > pageSize ? page[page.length-1] : null;
      $('more').hidden = !cursor;
      if (!$('entries').childElementCount) {
        $('status').className = 'empty';
        $('status').textContent = attempt ? '훈련 기록을 찾을 수 없습니다.' :
          waiting ? '피드백을 기다리는 풀이가 없습니다.' : '아직 받은 피드백이 없습니다. 제출한 풀이는 ‘피드백 대기 중’에서 볼 수 있어요.';
      } else {
        $('status').textContent = attempt ? '이 풀이의 기록 · 한국 시간' :
          (waiting ? '최근 풀이순' : '최근 피드백순') + ' · 한국 시간';
      }
    } catch {
      $('status').textContent = '기록을 불러오지 못했습니다. 새로고침해 주세요.';
      $('status').className = 'error';
      $('more').hidden = !append;
    } finally {
      $('refresh').disabled = false;
      loading = false;
    }
  }

  $('refresh').onclick = () => load();
  $('more').onclick = () => load(true);
  try {
    client = window.supabase.createClient('https://eseybtzpccvlddpsgwgb.supabase.co', 'sb_publishable_gDNXV1WrDkXMIA9KbOVGIw_r0wUHk-A');
    AppAccess.watch(client);
    load();
  } catch {
    $('status').textContent = '연결을 확인한 후 다시 열어 주세요.';
    $('refresh').disabled = false;
    $('refresh').onclick = () => location.reload();
  }
})();
