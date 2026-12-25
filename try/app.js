// ぜにたんの体験ページ。アプリの第1章（100語）と、英文の正誤（無料の3テーマ・24文）を、このページの中だけで解く。
// 解いた結果はどこにも送らず、保存もしない（ページを閉じると消える）。
(() => {
  const data = JSON.parse(document.getElementById('data').textContent);
  const box = document.getElementById('app');
  const live = document.getElementById('live');
  const STORE = 'https://apps.apple.com/jp/app/id6851157411';
  const ROUND = 10;      // 1回の問題数
  const MEMORIZED = 3;   // 続けて何回正解したら「覚えた」か（アプリと同じ）
  const MARK = {
    ok: '<svg viewBox="0 0 22 22" aria-hidden="true"><path d="M3 12l5.5 6L19 4"/></svg>',
    ng: '<svg viewBox="0 0 22 22" aria-hidden="true"><path d="M4 4l14 14M18 4L4 18"/></svg>',
  };

  // 語ごとの記録: tried＝解いた回数、streak＝続けて正解した数、again＝まちがえて、まだ出し直していない
  const record = new Map(data.words.map((w) => [w.id, { tried: 0, streak: 0, again: false }]));
  const readTF = new Set();   // 解いた英文の番号
  let solved = 0;             // 解いた単語の数（のべ）

  // ---- 小さな道具 ----
  // 要素を作る: el('p', { class: 'x', text: '…' }, 子, 子…)
  function el(tag, props = {}, ...children) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'text') e.textContent = v;
      else if (k === 'click') e.addEventListener('click', v);
      else e.setAttribute(k, v);
    }
    if (tag === 'button') e.type = 'button';
    e.append(...children.filter(Boolean));
    return e;
  }
  function shuffle(list) {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  const smooth = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
  // 結果の画面は、出てから0.4秒はボタンを受けつけない（「結果を見る」の2度押しで飛ばないように）
  let lockedUntil = 0;
  box.addEventListener('click', (e) => {
    if (performance.now() < lockedUntil) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  // 画面を入れ替える。first は開いた直後だけ true（勝手に画面を動かさないため）
  function screen(nodes, first) {
    box.replaceChildren(...nodes.filter(Boolean));
    live.textContent = '';
    if (first) return;
    box.querySelector('[tabindex="-1"]')?.focus({ preventScroll: true });
    if (box.getBoundingClientRect().top < 0) box.scrollIntoView({ block: 'start', behavior: smooth() });
  }
  const bar = (rate) => {
    const i = el('i');
    i.style.width = `${rate * 100}%`;
    return el('div', { class: 'bar', 'aria-hidden': 'true' }, i);
  };
  const memorized = () => [...record.values()].filter((r) => r.streak >= MEMORIZED).length;

  // ---- ホーム ----
  function home(first) {
    const done = memorized();
    screen([
      el('h2', { text: 'ホーム', tabindex: '-1' }),
      el('div', { class: 'stat' },
        el('p', {}, el('b', { text: solved }), el('span', { text: '解いた単語' })),
        el('p', {}, el('b', { text: done }), el('span', { text: '覚えた語（3回続けて正解）' }))),
      el('ul', { class: 'chap' },
        el('li', {},
          el('p', {}, el('b', { text: data.chapters[0].name }), el('em', { text: `${done} / ${data.words.length}` })),
          bar(done / data.words.length))),
      el('button', { class: 'btn', text: `第1章を${ROUND}問解く`, click: () => startWords() }),
      el('button', { class: 'plainbtn', text: `英文の正誤を解く（${readTF.size} / ${data.tf.length}文）`, click: startTF }),
      el('ul', { class: 'chap locked' }, ...data.chapters.slice(1).map((c) =>
        el('li', { class: 'lock' }, el('p', {}, el('span', { text: c.name }), el('em', { text: 'アプリで' }))))),
    ], first);
  }

  // ---- 単語 ----
  // 出す語: まちがえた語 → まだ解いていない語（章の順）→ まだ覚えていない語 → 全部
  function pickWords() {
    const r = (w) => record.get(w.id);
    const again = data.words.filter((w) => r(w).again);
    const fresh = data.words.filter((w) => !r(w).tried);
    const rest = shuffle(data.words.filter((w) => r(w).tried && !r(w).again && r(w).streak < MEMORIZED));
    const known = shuffle(data.words.filter((w) => r(w).streak >= MEMORIZED));
    return shuffle([...again, ...fresh, ...rest, ...known].slice(0, ROUND));
  }
  // まちがいの選択肢: 同じ節 → 同じ章の順（アプリと同じ）。並べると正解が2つに見える語は避ける
  function choicesFor(word) {
    const ok = data.words.filter((w) => w.ja !== word.ja && !word.avoid.includes(w.id));
    const same = shuffle(ok.filter((w) => w.sec === word.sec));
    const other = shuffle(ok.filter((w) => w.sec !== word.sec));
    return shuffle([word.ja, ...[...same, ...other].slice(0, 3).map((w) => w.ja)]);
  }

  function startWords(list = pickWords()) {
    const missed = [];
    const step = (i) => {
      if (i === list.length) return wordResult(list.length, missed);
      const w = list[i];
      question({
        index: i, total: list.length, side: '第1章',
        head: el('h2', { class: 'word', lang: 'en', text: w.en, tabindex: '-1' }),
        choices: choicesFor(w), answer: w.ja, lines: w.note,
        onAnswer: (right) => {
          const r = record.get(w.id);
          solved++; r.tried++;
          r.streak = right ? r.streak + 1 : 0;
          r.again = !right;
          if (!right) missed.push(w);
        },
        next: () => step(i + 1),
      });
    };
    step(0);
  }

  function wordResult(total, missed) {
    screen([
      score(total - missed.length, total),
      missed.length ? el('p', { class: 'small', text: 'まちがえた単語（次の10問に、もう一度出ます）' }) : null,
      missed.length ? el('ul', { class: 'miss' }, ...missed.map((w) =>
        el('li', {}, el('b', { lang: 'en', text: w.en }), el('span', { text: w.ja })))) : null,
      el('div', { class: 'grow' }),
      el('button', { class: 'btn', text: `次の${ROUND}問へ`, click: () => startWords() }),
      missed.length ? el('button', { class: 'plainbtn', text: `まちがえた${missed.length}語をもう一度`, click: () => startWords(shuffle(missed)) }) : null,
      el('button', { class: 'plainbtn', text: 'ホームに戻る', click: () => home() }),
      storeLink(),
    ]);
  }

  // ---- 英文の正誤 ----
  function startTF() {
    let list = data.tf.filter((t) => !readTF.has(t.id));
    if (!list.length) { readTF.clear(); list = data.tf; }
    // 科目がかたよらないように、残りからばらばらに5文
    list = shuffle(list).slice(0, 5);
    let right = 0;
    const step = (i) => {
      if (i === list.length) {
        return screen([
          score(right, list.length),
          el('div', { class: 'grow' }),
          el('button', { class: 'btn', text: '次の英文へ', click: startTF }),
          el('button', { class: 'plainbtn', text: 'ホームに戻る', click: () => home() }),
          storeLink(),
        ]);
      }
      const t = list[i];
      question({
        index: i, total: list.length, side: `${t.subject}・${t.topic}`,
        head: el('h2', { class: 'en', lang: 'en', text: t.en, tabindex: '-1' }),
        choices: ['正しい', '誤っている'], answer: t.ok ? '正しい' : '誤っている',
        lines: [...t.keys, `訳：${t.ja}`, `→ ${t.reason}`],
        onAnswer: (hit) => { readTF.add(t.id); if (hit) right++; },
        next: () => step(i + 1),
      });
    };
    step(0);
  }

  // ---- 1問の画面（単語と英文で共通） ----
  function question(q) {
    const why = el('div', { class: 'why', hidden: '' });
    const next = el('button', { class: 'btn', text: q.index + 1 === q.total ? '結果を見る' : '次へ', click: q.next });
    const list = el('ul', { class: 'choices' });
    const giveUp = el('button', { class: 'plainbtn quit', text: 'わからない', click: () => decide(null) });

    function decide(chosen) {
      const right = chosen?.textContent === q.answer;
      q.onAnswer(right);
      why.append(el('h3', { text: '解説' }),
        ...q.lines.map((s) => el('p', { class: s.startsWith('→') ? 'goal' : '', text: s })), next);
      why.hidden = false;
      next.focus({ preventScroll: true });
      giveUp.hidden = true;
      for (const b of list.querySelectorAll('button')) {
        const mark = b.textContent === q.answer ? 'ok' : b === chosen ? 'ng' : '';
        b.disabled = true;
        if (mark) { b.classList.add(mark); b.insertAdjacentHTML('beforeend', MARK[mark]); }
      }
      live.textContent = right ? `正解。${q.answer}` : `不正解。正解は、${q.answer}`;
      next.scrollIntoView({ block: 'nearest', behavior: smooth() });
    }

    list.append(...q.choices.map((c) => {
      const b = el('button', { text: c });
      b.addEventListener('click', () => decide(b));
      return el('li', {}, b);
    }));
    screen([
      el('p', { class: 'count' }, el('b', { text: `${q.index + 1} / ${q.total}` }), el('span', { text: q.side })),
      bar((q.index + 1) / q.total),
      q.head, el('p', { class: 'hint', text: q.choices.length === 2 ? 'この文は正しいですか？' : '意味を1つ選んでください' }), list, giveUp, why,
      el('div', { class: 'grow' }),
      el('button', { class: 'plainbtn quit', text: 'やめてホームに戻る', click: () => home() }),
    ]);
  }

  const score = (right, total) => (lockedUntil = performance.now() + 400) && el('p', { class: 'score', tabindex: '-1' },
    el('small', { text: `${total}問中` }), ' ', el('strong', { text: `${right}問 正解` }));
  const storeLink = () => el('p', { class: 'small' }, '続きの章・長文・模擬テストは ',
    el('a', { href: STORE, text: 'アプリ（iPhone）で' }));

  // ほかのページの「単語を10問解く」「英文の正誤を解く」から来たら、すぐ問題を始める
  if (location.hash === '#words') startWords();
  else if (location.hash === '#tf') startTF();
  else home(true);
})();
