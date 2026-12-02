/*!
 * app.js — 윤종국 ♥ 조경진 결혼식 퀴즈
 *  ?mode=host   예식장 메인 화면 (기본)
 *  ?mode=guest  하객 폰 화면 (QR)
 *  ?mode=admin  문제 관리
 */
(function () {
  'use strict';

  var PUBLIC_BASE = 'https://gangzinii.github.io/wedding-quiz/';
  var CFG_KEY = 'wq:cfg';
  var ME_KEY = 'wq:me';
  var MYANS_KEY = 'wq:myanswers';

  var params = new URLSearchParams(location.search);

  var SAMPLE_QUESTIONS = [
    {
      id: 's1', sample: true, type: 'choice', points: 10,
      text: '신랑 종국 님과 신부 경진 님이 처음 함께 떠난 여행지는?',
      options: ['제주도', '부산'], correct: 0, hint: '', answers: ''
    },
    {
      id: 's2', sample: true, type: 'initial', points: 20,
      text: '두 사람의 신혼여행지, 초성을 보고 맞혀 주세요.',
      options: ['', ''], correct: 0, hint: 'ㅁ ㄷ ㅂ', answers: '몰디브'
    },
    {
      id: 's3', sample: true, type: 'choice', points: 20,
      text: '신부 경진 님이 가장 좋아하는 주말 활동은?',
      options: ['요가·운동', '집에서 영화 보기'], correct: 0, hint: '', answers: ''
    },
    {
      id: 's4', sample: true, type: 'initial', points: 30,
      text: '오늘 두 사람이 예식을 올리는 곳, 초성 퀴즈!',
      options: ['', ''], correct: 0, hint: 'ㄹ ㄷ ㅎ ㅌ ㅇ ㄷ', answers: '롯데호텔월드,롯데호텔 월드'
    },
    {
      id: 's5', sample: true, type: 'initial', points: 50,
      text: '두 사람이 신혼집을 꾸민 동네는? (두 글자)',
      options: ['', ''], correct: 0, hint: 'ㄱ ㅇ', answers: '구의,구의동'
    }
  ];

  var App = {
    mode: 'host',
    cfg: { db: '', base: '', session: 'main' },
    meta: null,
    answers: {},
    guests: {},
    me: null,
    myAnswers: {},
    answeredResetAt: 0,
    selected: null,
    adminDraft: null,
    adminDirty: false,
    adminNote: '',
    celebrated: '',
    lastPhase: ''
  };

  /* =========================================================
     작은 도우미들
     ========================================================= */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k === 'dataset') { Object.keys(v).forEach(function (d) { node.dataset[d] = v[d]; }); }
        else if (k.slice(0, 2) === 'on' && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
        else if (k === 'style' && typeof v === 'object') { Object.keys(v).forEach(function (s) { node.style[s] = v[s]; }); }
        else node.setAttribute(k, v === true ? '' : String(v));
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined || child === false) continue;
      if (Array.isArray(child)) {
        child.forEach(function (c) { if (c !== null && c !== undefined && c !== false) node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
      } else {
        node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
      }
    }
    return node;
  }

  function toast(msg) {
    var t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast._tm);
    toast._tm = setTimeout(function () { t.hidden = true; }, 2600);
  }

  function loadJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      var v = JSON.parse(raw);
      return v === null ? fallback : v;
    } catch (e) { return fallback; }
  }
  function saveJSON(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
  }

  function normalizeText(s) {
    return String(s == null ? '' : s)
      .toLowerCase()
      .replace(/[\s\u00a0]+/g, '')
      .replace(/[.,!?~'"“”‘’()\[\]{}·ㆍ\-_/]/g, '');
  }

  function guestKeyOf(name) {
    var key = String(name || '').trim().toLowerCase().replace(/[.#$\[\]\/\s]+/g, '-');
    return key.slice(0, 40) || 'guest';
  }

  function safeDigits(v, fallback) {
    var n = parseInt(String(v).replace(/[^0-9]/g, ''), 10);
    return isNaN(n) ? fallback : n;
  }

  /* =========================================================
     설정
     ========================================================= */
  function loadCfg() {
    var cfg = loadJSON(CFG_KEY, {}) || {};
    var out = {
      db: typeof cfg.db === 'string' ? cfg.db : '',
      base: typeof cfg.base === 'string' ? cfg.base : '',
      session: typeof cfg.session === 'string' && cfg.session ? cfg.session : 'main'
    };
    var dbParam = params.get('db');
    if (dbParam) out.db = dbParam.trim().replace(/\/+$/, '');
    var sess = params.get('session');
    if (sess) out.session = sess;
    if (dbParam || sess) saveJSON(CFG_KEY, out);
    return out;
  }

  function normalizeDb(url) {
    var s = String(url || '').trim();
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
    return s.replace(/\/+$/, '');
  }

  function publicBase() {
    var b = (App.cfg.base || '').trim();
    if (b) return b;
    if (/^https?:$/.test(location.protocol)) return location.origin + location.pathname;
    return PUBLIC_BASE;
  }

  function guestUrl() {
    var u;
    try { u = new URL(publicBase()); }
    catch (e) { u = new URL(PUBLIC_BASE); }
    u.searchParams.set('mode', 'guest');
    if (App.cfg.db) u.searchParams.set('db', App.cfg.db);
    else u.searchParams.delete('db');
    return u.toString();
  }

  function hostUrl(mode) {
    var u;
    try { u = new URL(location.href); }
    catch (e) { u = new URL(PUBLIC_BASE); }
    u.searchParams.set('mode', mode);
    if (App.cfg.db) u.searchParams.set('db', App.cfg.db);
    return u.toString();
  }

  function copyText(text, node) {
    function fallback() {
      var selected = false;
      if (node && typeof document.createRange === 'function') {
        try {
          var range = document.createRange();
          range.selectNodeContents(node);
          var sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
          selected = true;
        } catch (e) {}
      }
      toast(selected ? '주소를 선택했어요. 길게 눌러 복사해 주세요' : '주소를 길게 눌러 복사해 주세요');
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        navigator.clipboard.writeText(text).then(function () { toast('복사했어요'); }, fallback);
      } catch (e) { fallback(); }
    } else fallback();
  }

  function switchMode(mode) {
    if (['host', 'guest', 'admin'].indexOf(mode) < 0) return;
    App.mode = mode;
    ['screen-host', 'screen-guest', 'screen-admin'].forEach(function (id) {
      var node = document.getElementById(id);
      if (node) node.hidden = (id !== 'screen-' + mode);
    });
    document.body.setAttribute('data-mode', mode);
    try { history.replaceState(null, '', hostUrl(mode)); } catch (e) {}
    if (mode === 'admin') App.adminDraft = null;
    try { window.scrollTo(0, 0); } catch (e) {}
    render();
  }

  /* =========================================================
     상태 (meta)
     ========================================================= */
  function newQuestion() {
    return {
      id: 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      sample: false, type: 'choice', points: 20,
      text: '', options: ['', ''], correct: 0, hint: '', answers: ''
    };
  }

  function defaultMeta() {
    return {
      v: 1,
      phase: 'lobby',
      qIndex: 0,
      questions: SAMPLE_QUESTIONS.map(function (q) { return JSON.parse(JSON.stringify(q)); }),
      results: {},
      resetAt: Date.now(),
      updatedAt: Date.now()
    };
  }

  function normalizeMeta(meta) {
    if (!meta || typeof meta !== 'object') return null;
    var m = meta;
    if (!Array.isArray(m.questions) || !m.questions.length) m.questions = defaultMeta().questions;
    m.questions = m.questions.map(function (q, i) {
      var o = {
        id: q.id || 'q' + i,
        sample: !!q.sample,
        type: q.type === 'initial' ? 'initial' : 'choice',
        points: Math.max(1, safeDigits(q.points, 10)),
        text: String(q.text || ''),
        options: Array.isArray(q.options) ? [String(q.options[0] || ''), String(q.options[1] || '')] : ['', ''],
        correct: q.correct === 1 || q.correct === '1' ? 1 : 0,
        hint: String(q.hint || ''),
        answers: Array.isArray(q.answers) ? q.answers.join(',') : String(q.answers || '')
      };
      return o;
    });
    m.phase = ['lobby', 'question', 'reveal', 'final'].indexOf(m.phase) >= 0 ? m.phase : 'lobby';
    m.qIndex = Math.min(Math.max(0, safeDigits(m.qIndex, 0)), m.questions.length - 1);
    m.results = m.results && typeof m.results === 'object' ? m.results : {};
    m.resetAt = Number(m.resetAt) || 0;
    return m;
  }

  function setMetaLocal(meta) {
    App.meta = meta;
  }

  function saveMeta(patch) {
    if (!App.meta) return;
    var next = JSON.parse(JSON.stringify(App.meta));
    Object.keys(patch || {}).forEach(function (k) { next[k] = patch[k]; });
    next.updatedAt = Date.now();
    App.meta = next;
    Store.writeMeta(next).then(function (ok) {
      if (!ok) toast('저장에 실패했어요. 연결을 확인해 주세요.');
    });
    render();
  }

  function results() { return (App.meta && App.meta.results) || {}; }

  function currentQuestion() {
    if (!App.meta) return null;
    return App.meta.questions[App.meta.qIndex] || null;
  }

  function computeScores() {
    var scores = {};
    var res = results();
    Object.keys(res).forEach(function (qi) {
      var r = res[qi];
      if (!r || !r.perGuest) return;
      Object.keys(r.perGuest).forEach(function (k) {
        var g = r.perGuest[k];
        if (g && g.correct) scores[k] = (scores[k] || 0) + (Number(g.points) || 0);
      });
    });
    return scores;
  }

  function guestList() {
    var scores = computeScores();
    var list = Object.keys(App.guests).map(function (k) {
      var g = App.guests[k] || {};
      return {
        key: k,
        name: String(g.name || k),
        joinedAt: Number(g.joinedAt) || 0,
        score: scores[k] || 0
      };
    });
    list.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return a.joinedAt - b.joinedAt;
    });
    return list;
  }

  function participants() { return Object.keys(App.guests).length; }
  function submittedCount(qi) { return Object.keys(App.answers[qi] || {}).length; }

  function isCorrect(q, value) {
    if (!q || value === null || value === undefined) return false;
    if (q.type === 'choice') return Number(value) === Number(q.correct);
    var accepted = String(q.answers || '').split(',')
      .map(normalizeText).filter(function (s) { return s.length > 0; });
    if (!accepted.length) return false;
    var given = String(value).split(',').map(normalizeText).filter(function (s) { return s.length > 0; });
    return given.some(function (g) { return accepted.indexOf(g) >= 0; });
  }

  function correctText(q) {
    if (!q) return '';
    if (q.type === 'choice') return q.options[q.correct] || '';
    return String(q.answers || '').split(',')[0] || '';
  }

  function buildResult(qi) {
    var q = App.meta.questions[qi];
    var map = App.answers[qi] || {};
    var perGuest = {};
    var correctCount = 0;
    var total = 0;
    Object.keys(map).forEach(function (k) {
      var a = map[k];
      if (!a) return;
      total++;
      var ok = isCorrect(q, a.value);
      var pts = ok ? (Number(q.points) || 0) : 0;
      perGuest[k] = {
        correct: ok,
        points: pts,
        value: a.value,
        name: String(a.name || (App.guests[k] && App.guests[k].name) || '')
      };
      if (ok) correctCount++;
    });
    return {
      qi: qi,
      points: Number(q.points) || 0,
      correctText: correctText(q),
      perGuest: perGuest,
      correctCount: correctCount,
      total: total,
      revealedAt: Date.now()
    };
  }

  function lastResultIndex() {
    var res = results();
    var keys = Object.keys(res).map(Number).sort(function (a, b) { return b - a; });
    for (var i = 0; i < keys.length; i++) {
      if (keys[i] <= (App.meta ? App.meta.qIndex : 0)) return keys[i];
    }
    return keys.length ? keys[0] : -1;
  }

  /* =========================================================
     호스트 동작
     ========================================================= */
  function goQuestion(index) {
    if (!App.meta) return;
    var max = App.meta.questions.length - 1;
    var i = Math.min(Math.max(0, index), max);
    // 문제를 넘길 때 현재 문제의 점수를 조용히 확정한다
    var patch = { qIndex: i, phase: 'question' };
    if (App.meta.phase === 'question' && App.meta.qIndex !== i && !results()[App.meta.qIndex]) {
      var r = buildResult(App.meta.qIndex);
      var next = JSON.parse(JSON.stringify(App.meta.results));
      next[App.meta.qIndex] = r;
      patch.results = next;
    }
    App.selected = null;
    saveMeta(patch);
  }

  function reveal() {
    if (!App.meta) return;
    var qi = App.meta.qIndex;
    var r = buildResult(qi);
    var next = JSON.parse(JSON.stringify(App.meta.results));
    next[qi] = r;
    saveMeta({ results: next, phase: 'reveal' });
  }

  function toLobby() { App.selected = null; saveMeta({ phase: 'lobby' }); }
  function toFinal() { saveMeta({ phase: 'final' }); }

  function resetSession() {
    openModal([
      el('h3', { text: '세션을 초기화할까요?' }),
      el('p', { text: '참가자 명단과 모든 응답·점수가 지워지고 대기 화면으로 돌아갑니다. 문제 목록은 그대로 남습니다.' }),
      el('div', { class: 'modal-actions' },
        el('button', { class: 'btn', onclick: closeModal, text: '취소' }),
        el('button', {
          class: 'btn btn-danger',
          onclick: function () {
            closeModal();
            var meta = JSON.parse(JSON.stringify(App.meta));
            meta.phase = 'lobby';
            meta.qIndex = 0;
            meta.results = {};
            meta.resetAt = Date.now();
            meta.updatedAt = Date.now();
            App.meta = meta;
            App.selected = null;
            App.myAnswers = {};
            Store.clearAnswers().then(function () { return Store.clearGuests(); }).then(function () {
              Store.writeMeta(meta).then(function () { toast('초기화했어요'); });
            });
            render();
          },
          text: '초기화하기'
        })
      )
    ]);
  }

  /* =========================================================
     모달
     ========================================================= */
  function openModal(children) {
    var card = $('#modalCard');
    clear(card);
    (Array.isArray(children) ? children : [children]).forEach(function (c) { if (c) card.appendChild(c); });
    $('#modalWrap').hidden = false;
  }
  function closeModal() {
    $('#modalWrap').hidden = true;
    clear($('#modalCard'));
  }

  /* =========================================================
     렌더 — 공통
     ========================================================= */
  function activeInputIn(node) {
    var a = document.activeElement;
    if (!a || !node.contains(a)) return false;
    return a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT';
  }

  function pingDb(rawDb) {
    var b = String(rawDb || '').replace(/\/+$/, '');
    if (!b) return Promise.resolve(false);
    var u = b + '/wq/' + encodeURIComponent(App.cfg.session) + '/meta.json';
    return fetch(u, { cache: 'no-store' }).then(function (r) { return r.ok; }).catch(function () { return false; });
  }

  function connLabel() {
    if (!Store.isRemote()) return { cls: '', text: '로컬 모드 · 이 브라우저에서만' };
    var s = Store.status();
    if (s === 'online') return { cls: 'ok', text: 'Firebase 연결됨 · 실시간' };
    if (s === 'error') return { cls: 'err', text: 'Firebase 연결 실패' };
    return { cls: 'live', text: 'Firebase 연결 중…' };
  }

  function renderMenu() {
    var toggle = $('#menuToggle');
    toggle.hidden = App.mode === 'guest';
    var pop = $('#menuPop');
    if (pop.hidden) return;
  }

  function buildMenu() {
    var pop = $('#menuPop');
    clear(pop);
    var items = [
      { label: '메인 화면', mode: 'host' },
      { label: '문제 관리', mode: 'admin' },
      { label: '하객 화면 열기', href: guestUrl() },
      { label: '설정 · Firebase 연결', action: openSettings }
    ];
    items.forEach(function (it) {
      if (it.href) pop.appendChild(el('a', { href: it.href, target: '_blank', rel: 'noopener', text: it.label }));
      else if (it.mode) pop.appendChild(el('button', { type: 'button', text: it.label, onclick: function () { pop.hidden = true; switchMode(it.mode); } }));
      else pop.appendChild(el('button', { type: 'button', text: it.label, onclick: function () { pop.hidden = true; it.action(); } }));
    });
  }

  /* =========================================================
     렌더 — 호스트
     ========================================================= */
  function renderHost() {
    var root = $('#screen-host');
    if (activeInputIn(root)) return;
    var meta = App.meta;
    if (!meta) return;
    clear(root);

    var conn = connLabel();

    root.appendChild(el('div', { class: 'host-top' },
      el('div', { class: 'brand-mini' },
        el('span', { class: 'b1', text: '신랑 윤종국' }),
        el('span', { class: 'amp', text: 'and' }),
        el('span', { class: 'b2', text: '신부 조경진' })
      ),
      el('div', { class: 'sub', text: '2026. 12. 19. 낮 12시 · 롯데호텔월드 3F 크리스탈볼룸' }),
      el('div', { class: 'conn', dataset: { state: conn.cls } }, el('span', { class: 'dot ' + conn.cls }), conn.text)
    ));

    var stage = el('section', { class: 'host-stage', id: 'hostStage' });
    if (meta.phase === 'lobby') stage.appendChild(renderHostLobby());
    else if (meta.phase === 'question') stage.appendChild(renderHostQuestion());
    else if (meta.phase === 'reveal') stage.appendChild(renderHostReveal());
    else stage.appendChild(renderHostFinal());

    root.appendChild(el('div', { class: 'host-grid' }, stage, renderSide()));

    root.appendChild(renderControls());
  }

  function renderHostLobby() {
    var wrap = el('div', { class: 'stage-center lobby' });
    var chips = el('div', { class: 'chips' });
    var list = guestList();
    list.forEach(function (g) {
      chips.appendChild(el('span', { class: 'chip', text: g.name }));
    });
    if (!list.length) chips.appendChild(el('span', { class: 'chip', style: { opacity: .6 }, text: '아직 입장한 하객이 없어요' }));

    var copy = el('div', { class: 'lobby-copy' },
      el('div', { class: 'eyebrow welcome-line', text: 'Welcome to our wedding quiz' }),
      el('h1', { class: 'lobby-title' },
        '신랑 윤종국 ', el('span', { class: 'amp', text: 'and' }), el('br'), '신부 조경진'
      ),
      el('div', { class: 'lobby-rule' }),
      el('p', { class: 'lobby-desc', text: '잠시 후 두 사람에 대한 퀴즈가 시작됩니다. 오른쪽 QR을 찍고 닉네임을 남겨 주세요. 가장 많이 맞힌 세 분께 작은 선물을 준비했어요.' }),
      el('div', { class: 'lobby-meta', text: '2026. 12. 19 SAT · 12:00 PM' }),
      el('div', { class: 'chips-wrap' },
        el('div', { class: 'chips-head' },
          el('span', { class: 't', text: '입장한 하객' }),
          el('span', { class: 'count-pill', text: list.length + '명' })
        ),
        chips
      )
    );

    var qrWrap = el('div', { class: 'qr-box' });
    try {
      var svg = QR.svg(guestUrl(), { cell: 8, quiet: 3, width: 560, dark: '#3D3530', label: '하객 참여 QR 코드' });
      qrWrap.appendChild(svg);
    } catch (e) {
      qrWrap.appendChild(el('p', { class: 'muted', text: 'QR을 만들 수 없어요. 아래 주소로 접속해 주세요.' }));
      console.error(e);
    }

    var qr = el('div', { class: 'qr-card' },
      el('div', { class: 'qr-label', text: 'SCAN TO JOIN' }),
      qrWrap,
      el('p', { class: 'qr-hint', text: '카메라로 QR을 찍으면 바로 참여 화면이 열립니다' }),
      el('div', { class: 'qr-url-row' },
        el('div', { class: 'qr-url', id: 'qrUrlText', text: guestUrl() }),
        el('button', { class: 'btn btn-sm', type: 'button', text: '복사', onclick: function () { copyText(guestUrl(), $('#qrUrlText')); } })
      )
    );

    wrap.appendChild(copy);
    wrap.appendChild(qr);
    return wrap;
  }

  function updateHostLive() {
    if (!App.meta) return;
    var total = participants();
    var done = submittedCount(App.meta.qIndex);
    var pct = total ? Math.round((done / total) * 100) : 0;
    var bar = document.querySelector('#hostStage .progress > i');
    if (bar) bar.style.width = pct + '%';
    var cnt = document.querySelector('#hostStage .sub-count');
    if (cnt) cnt.textContent = done + '명 제출 · ' + total + '명 참여';
  }

  function renderHostQuestion() {
    var q = currentQuestion();
    if (!q) return el('div', { class: 'stage-center' }, el('p', { text: '문제가 없습니다. 문제 관리에서 추가해 주세요.' }));
    var total = participants();
    var done = submittedCount(App.meta.qIndex);
    var percent = total ? Math.round((done / total) * 100) : 0;

    var body = el('div', { class: 'stage-center' },
      el('div', { class: 'q-head' },
        el('span', { class: 'q-no', text: 'QUESTION ' + String(App.meta.qIndex + 1).padStart(2, '0') + ' / ' + String(App.meta.questions.length).padStart(2, '0') }),
        el('span', { class: 'points-badge', text: q.points + '점' }),
        el('span', { class: 'q-type', text: q.type === 'choice' ? '2지선다' : '초성 퀴즈' })
      ),
      el('h2', { class: 'q-text', text: q.text || '질문을 입력해 주세요' })
    );

    if (q.type === 'choice') {
      var grid = el('div', { class: 'choice-grid' });
      [0, 1].forEach(function (i) {
        grid.appendChild(el('div', { class: 'choice-card' },
          el('span', { class: 'letter', text: i === 0 ? 'A' : 'B' }),
          el('span', { class: 'txt', text: q.options[i] || (i === 0 ? '보기 A' : '보기 B') })
        ));
      });
      body.appendChild(grid);
    } else {
      var tiles = el('div', { class: 'initial-tiles' });
      String(q.hint || '').split(/\s+/).filter(Boolean).forEach(function (ch) {
        tiles.appendChild(el('div', { class: 'initial-tile', text: ch }));
      });
      if (!tiles.childNodes.length) tiles.appendChild(el('div', { class: 'initial-tile', text: '?' }));
      body.appendChild(tiles);
      body.appendChild(el('p', { class: 'hint-note', style: { textAlign: 'center' }, text: '하객 폰에서 정답을 입력합니다 · 띄어쓰기 없이도 정답 인정' }));
    }

    body.appendChild(el('div', { class: 'q-foot' },
      el('div', { class: 'progress' }, el('i', { style: { width: percent + '%' } })),
      el('div', { class: 'sub-count', text: done + '명 제출 · ' + total + '명 참여' })
    ));
    return body;
  }

  function renderHostReveal() {
    var q = currentQuestion();
    var r = results()[App.meta.qIndex] || buildResult(App.meta.qIndex);
    var rate = r.total ? Math.round((r.correctCount / r.total) * 100) : 0;

    var wrap = el('div', { class: 'stage-center reveal' },
      el('div', { class: 'label', text: '정답 공개' }),
      el('div', { class: 'answer', text: r.correctText || '—' }),
      el('div', { class: 'reveal-stats' }, el('b', { text: rate + '%' }), ' 정답 · ' + r.correctCount + '명 / ' + r.total + '명'),
      el('div', { class: 'reveal-q', text: 'Q' + (App.meta.qIndex + 1) + '. ' + (q ? q.text : '') })
    );

    var names = el('div', { class: 'reveal-names' });
    var correctKeys = Object.keys(r.perGuest).filter(function (k) { return r.perGuest[k].correct; });
    if (correctKeys.length) {
      correctKeys.forEach(function (k) {
        names.appendChild(el('span', { class: 'chip', text: r.perGuest[k].name || k }));
      });
      wrap.appendChild(names);
    } else {
      wrap.appendChild(el('p', { class: 'hint-note', style: { marginTop: '18px' }, text: '이번 문제 정답자는 없어요. 다음 문제에서 만회해 보세요!' }));
    }

    var key = String(App.meta.resetAt) + ':' + App.meta.qIndex;
    if (App.celebrated !== key) {
      App.celebrated = key;
      setTimeout(function () {
        var host = $('#hostStage');
        if (host && App.meta && App.meta.phase === 'reveal') burstConfetti(host);
      }, 60);
    }
    return wrap;
  }

  function burstConfetti(host) {
    var wrap = el('div', { class: 'confetti' });
    var colors = ['#BFA999', '#E6DACE', '#5F856B', '#B86B6B', '#D8C9BD', '#8C7568'];
    for (var i = 0; i < 46; i++) {
      var p = el('i', {});
      p.style.left = (Math.random() * 100) + '%';
      p.style.background = colors[i % colors.length];
      p.style.animationDuration = (2.2 + Math.random() * 1.8) + 's';
      p.style.animationDelay = (Math.random() * 0.5) + 's';
      p.style.setProperty('--dx', (Math.random() * 280 - 140) + 'px');
      p.style.width = (5 + Math.random() * 6) + 'px';
      p.style.height = (8 + Math.random() * 12) + 'px';
      wrap.appendChild(p);
    }
    host.appendChild(wrap);
    setTimeout(function () { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); }, 4600);
  }

  function renderHostFinal() {
    var list = guestList();
    var top = list.slice(0, 3);
    var wrap = el('div', { class: 'stage-center' },
      el('div', { class: 'eyebrow', style: { textAlign: 'center' }, text: 'Final Ranking' }),
      el('div', { class: 'final-title', text: '최종 순위' })
    );

    if (!list.length) {
      wrap.appendChild(el('p', { class: 'muted', style: { textAlign: 'center', marginTop: '24px' }, text: '아직 참가자가 없습니다.' }));
      return wrap;
    }

    var podium = el('div', { class: 'podium' + (top.length < 3 ? ' few' : '') });
    var order = [1, 0, 2];
    order.forEach(function (idx) {
      var g = top[idx];
      if (!g) return;
      var place = idx + 1;
      podium.appendChild(el('div', { class: 'podium-col p' + place },
        el('div', { class: 'crown', text: place === 1 ? '👑' : '🤍' }),
        el('div', { class: 'podium-name', text: g.name }),
        el('div', { class: 'podium-score', text: g.score + '점' }),
        el('div', { class: 'podium-bar', text: String(place) })
      ));
    });
    wrap.appendChild(podium);

    var fl = el('div', { class: 'final-list' });
    list.forEach(function (g, i) {
      fl.appendChild(el('div', { class: 'final-row' },
        el('span', { class: 'rank', text: String(i + 1) }),
        el('span', { class: 'nm', text: g.name }),
        el('span', { class: 'sc', text: g.score + '점' })
      ));
    });
    wrap.appendChild(fl);
    return wrap;
  }

  function renderSide() {
    var side = el('aside', { class: 'host-side' });
    var list = guestList();
    var lr = lastResultIndex();
    var res = lr >= 0 ? results()[lr] : null;

    side.appendChild(el('div', { class: 'side-head' },
      el('div', { class: 'side-title', text: '실시간 랭킹' }),
      el('div', { class: 'side-count', text: participants() + '명 참여' })
    ));

    if (!list.length) {
      side.appendChild(el('div', { class: 'side-empty', text: 'QR을 찍고 입장하면\n여기에 이름과 점수가 보입니다.' }));
    } else {
      var ol = el('ol', { class: 'rank-list' });
      list.forEach(function (g, i) {
        var mark = '';
        var cls = '';
        if (res && res.perGuest && res.perGuest[g.key]) {
          mark = res.perGuest[g.key].correct ? '✓' : '✕';
          cls = res.perGuest[g.key].correct ? 'ok' : 'no';
        }
        ol.appendChild(el('li', { class: 'rank-row' + (i === 0 && g.score > 0 ? ' top1' : '') },
          el('span', { class: 'rk', text: String(i + 1) }),
          el('span', { class: 'nm', text: g.name }),
          el('span', { class: 'sc', text: g.score + '점' }),
          el('span', { class: 'mark ' + cls, text: mark })
        ));
      });
      side.appendChild(ol);
    }

    var conn = connLabel();
    side.appendChild(el('div', { class: 'side-foot' },
      el('span', {}, el('span', { class: 'dot ' + conn.cls }), ' ' + conn.text),
      el('span', { text: App.meta.phase === 'lobby' ? '대기 중' : App.meta.phase === 'final' ? '결과 발표' : 'Q' + (App.meta.qIndex + 1) })
    ));
    return side;
  }

  function renderControls() {
    var meta = App.meta;
    var bar = el('div', { class: 'controlbar', id: 'hostControls' });
    function btn(label, act, primary, disabled, danger) {
      return el('button', {
        class: 'btn' + (primary ? ' btn-primary' : '') + (danger ? ' btn-danger' : ''),
        type: 'button',
        dataset: { act: act },
        disabled: !!disabled,
        text: label
      });
    }
    bar.appendChild(btn('대기(QR)', 'lobby', false, meta.phase === 'lobby'));
    bar.appendChild(el('span', { class: 'divider' }));
    bar.appendChild(btn('← 이전', 'prev', false, meta.phase === 'lobby' || meta.qIndex === 0));
    bar.appendChild(btn('다음 문제 →', 'next', false, meta.phase === 'final'));
    bar.appendChild(btn('정답 공개', 'reveal', true, meta.phase !== 'question'));
    bar.appendChild(btn('최종 결과', 'final', false, meta.phase === 'final'));
    bar.appendChild(el('span', { class: 'spacer' }));
    bar.appendChild(btn('문제 관리', 'admin'));    bar.appendChild(btn('설정', 'settings'));
    bar.appendChild(btn('세션 초기화', 'reset', false, false, true));

    bar.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-act]');
      if (!b) return;
      var act = b.dataset.act;
      if (act === 'lobby') toLobby();
      else if (act === 'prev') goQuestion(App.meta.qIndex - 1);
      else if (act === 'next') {
        if (App.meta.phase === 'lobby' || App.meta.phase === 'final') goQuestion(0);
        else if (App.meta.qIndex < App.meta.questions.length - 1) goQuestion(App.meta.qIndex + 1);
        else toFinal();
      }
      else if (act === 'reveal') reveal();
      else if (act === 'final') toFinal();
      else if (act === 'admin') switchMode('admin');
      else if (act === 'settings') openSettings();
      else if (act === 'reset') resetSession();
    });
    return bar;
  }

  /* =========================================================
     렌더 — 하객
     ========================================================= */
  function guestScore() {
    if (!App.me) return 0;
    return computeScores()[App.me.key] || 0;
  }

  function renderGuest() {
    var root = $('#screen-guest');
    if (activeInputIn(root)) return;
    clear(root);
    var meta = App.meta;

    var head = el('header', { class: 'guest-head' },
      el('div', { class: 'g-brand' }, '윤종국 ', el('span', { class: 'amp', text: 'and' }), ' 조경진'),
      el('div', { class: 'g-sub', text: '2026. 12. 19 · 롯데호텔월드 3F 크리스탈볼룸' })
    );
    if (App.me) {
      head.appendChild(el('div', { class: 'g-score' }, '내 점수 ', el('b', { text: String(guestScore()) }), '점'));
    }

    var stage = el('div', { class: 'guest-stage' });
    if (!App.me) stage.appendChild(guestLoginCard());
    else if (!meta || meta.phase === 'lobby') stage.appendChild(guestLobbyCard());
    else if (meta.phase === 'question') stage.appendChild(guestQuestionCard());
    else if (meta.phase === 'reveal') stage.appendChild(guestRevealCard());
    else stage.appendChild(guestFinalCard());

    root.appendChild(el('div', { class: 'guest-shell' }, head, stage));
    bindGuest(stage);
  }

  function guestLoginCard() {
    var input = el('input', {
      class: 'g-input', id: 'nickInput', type: 'text', maxlength: '12',
      placeholder: '예: 신부 친구 지은', autocomplete: 'nickname', enterkeyhint: 'done'
    });
    var err = el('div', { class: 'g-error', id: 'nickError' });
    var card = el('div', { class: 'guest-card' },
      el('div', { class: 'g-eyebrow', text: 'Wedding Quiz' }),
      el('h1', { class: 'g-title' }, '신랑·신부 퀴즈에', el('br'), '오신 것을 환영합니다'),
      el('p', { class: 'g-sub', text: '닉네임만 입력하면 바로 참여할 수 있어요. 가장 많이 맞힌 세 분께 작은 선물을 준비했어요.' }),
      el('div', { class: 'g-field' },
        el('label', { class: 'g-label', for: 'nickInput', text: '닉네임' }),
        input, err
      ),
      el('button', { class: 'btn btn-primary btn-block', type: 'button', id: 'joinBtn', text: '입장하기' }),
      el('p', { class: 'g-note', text: '같은 닉네임으로 다시 들어오면 점수가 그대로 이어집니다.' })
    );
    card._join = function () {
      var name = String(input.value || '').trim().replace(/\s+/g, ' ');
      if (!name) { err.textContent = '닉네임을 입력해 주세요.'; input.focus(); return; }
      if (name.length > 12) { err.textContent = '닉네임은 12자까지 가능해요.'; return; }
      App.me = { name: name, key: guestKeyOf(name) };
      saveJSON(ME_KEY, App.me);
      Store.writeGuest(App.me.key, { name: App.me.name, joinedAt: Date.now() });
      toast(App.me.name + '님, 반갑습니다');
      render();
    };
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') card._join(); });
    return card;
  }

  function guestLobbyCard() {
    var card = el('div', { class: 'guest-card', style: { textAlign: 'center' } },
      el('div', { class: 'g-eyebrow', text: 'Hello' }),
      el('div', { class: 'g-title', text: App.me.name + '님, 반갑습니다 🤍' }),
      el('p', { class: 'g-sub', text: '곧 첫 문제가 시작됩니다. 폰을 잠시만 놓지 말아 주세요.' }),
      el('div', { class: 'g-result' },
        el('div', { class: 'gain', text: '내 점수 ' + guestScore() + '점' })
      )
    );
    if (App.meta && App.meta.questions.length) {
      card.appendChild(el('p', { class: 'g-note', text: '총 ' + App.meta.questions.length + '문제 · 문제마다 배점이 달라요' }));
    }
    return card;
  }

  function guestQuestionCard() {
    var q = currentQuestion();
    if (!q) return el('div', { class: 'guest-card', text: '준비 중입니다.' });
    var qi = App.meta.qIndex;
    var mine = App.myAnswers[qi];

    if (mine !== undefined && mine !== null) {
      return el('div', { class: 'guest-card g-done' },
        el('div', { class: 'g-eyebrow', text: 'Submitted' }),
        el('div', { class: 'big', text: '제출 완료!' }),
        el('p', { class: 'g-sub', text: '정답 공개를 기다려 주세요.' }),
        el('div', { class: 'ans', text: q.type === 'choice' ? ('내 선택: ' + (q.options[Number(mine)] || '')) : ('내 답: ' + mine) })
      );
    }

    var card = el('div', { class: 'guest-card' });
    var top = el('div', { class: 'g-q' },
      el('div', { class: 'meta' },
        el('span', { class: 'q-no', text: 'Q' + (qi + 1) }),
        el('span', { class: 'points-badge', text: q.points + '점' }),
        el('span', { class: 'q-type', text: q.type === 'choice' ? '2지선다' : '초성 퀴즈' })
      ),
      el('div', { class: 'qtext', text: q.text })
    );
    card.appendChild(top);

    if (q.type === 'choice') {
      var opts = el('div', { class: 'g-options' });
      [0, 1].forEach(function (i) {
        opts.appendChild(el('button', {
          class: 'g-option' + (App.selected === i ? ' sel' : ''),
          type: 'button',
          dataset: { pick: String(i) }
        }, el('span', { class: 'l', text: i === 0 ? 'A' : 'B' }), el('span', { text: q.options[i] || (i === 0 ? '보기 A' : '보기 B') })));
      });
      card.appendChild(opts);
      card.appendChild(el('button', {
        class: 'btn btn-primary btn-block g-submit', type: 'button', id: 'guestSubmit',
        disabled: App.selected === null || App.selected === undefined, text: '이 답으로 제출하기'
      }));
    } else {
      var tiles = el('div', { class: 'g-initial' });
      String(q.hint || '').split(/\s+/).filter(Boolean).forEach(function (ch) {
        tiles.appendChild(el('span', { text: ch }));
      });
      card.appendChild(tiles);
      card.appendChild(el('div', { class: 'g-field' },
        el('label', { class: 'g-label', for: 'guestAnswer', text: '정답 입력' }),
        el('input', {
          class: 'g-input', id: 'guestAnswer', type: 'text', maxlength: '40',
          placeholder: '정답을 입력해 주세요', autocomplete: 'off', enterkeyhint: 'done'
        })
      ));
      card.appendChild(el('button', {
        class: 'btn btn-primary btn-block g-submit', type: 'button', id: 'guestSubmit', text: '정답 제출하기'
      }));
    }
    return card;
  }

  function guestRevealCard() {
    var qi = App.meta.qIndex;
    var q = currentQuestion();
    var r = results()[qi];
    var mine = App.myAnswers[qi];
    var myRes = r && r.perGuest ? r.perGuest[App.me.key] : null;
    var card = el('div', { class: 'guest-card g-result' });

    if (!r) {
      card.appendChild(el('div', { class: 'g-wait' }, el('span', { class: 'g-pulse' }), '결과를 준비하고 있어요'));
      return card;
    }

    if (mine === undefined || mine === null) {
      card.appendChild(el('div', { class: 'verdict no', style: { fontSize: '24px' }, text: '이번 문제는 쉬어갑니다' }));
    } else if (myRes && myRes.correct) {
      card.appendChild(el('div', { class: 'verdict ok', text: '정답이에요!' }));
    } else {
      card.appendChild(el('div', { class: 'verdict no', text: '아쉬워요!' }));
    }

    card.appendChild(el('div', { class: 'answer', text: '정답 · ' + (r ? r.correctText : correctText(q)) }));
    if (mine !== undefined && mine !== null) {
      var gain = myRes ? myRes.points : 0;
      card.appendChild(el('div', { class: 'gain', text: (gain > 0 ? '+' : '') + gain + '점' }));
    }
    card.appendChild(el('div', { class: 'total' }, '현재 총점 ', el('b', { text: String(guestScore()) }), '점'));
    card.appendChild(el('div', { class: 'g-wait' }, el('span', { class: 'g-pulse' }), '다음 문제를 기다려 주세요'));
    return card;
  }

  function guestFinalCard() {
    var list = guestList();
    var myIdx = -1;
    for (var i = 0; i < list.length; i++) { if (list[i].key === App.me.key) { myIdx = i; break; } }
    var meRow = myIdx >= 0 ? list[myIdx] : { name: App.me.name, score: 0 };
    var card = el('div', { class: 'guest-card g-result' },
      el('div', { class: 'g-eyebrow', text: 'Final Ranking' }),
      el('div', { class: 'g-title', text: '수고하셨어요, ' + App.me.name + '님' }),
      el('div', { class: 'gain', style: { marginTop: '16px' }, text: (myIdx >= 0 ? (myIdx + 1) + '등' : '순위권 밖') + ' · ' + meRow.score + '점' })
    );
    var top = el('div', { class: 'g-options', style: { marginTop: '18px' } });
    list.slice(0, 3).forEach(function (g, i) {
      top.appendChild(el('div', { class: 'g-option', style: { cursor: 'default' } },
        el('span', { class: 'l', text: String(i + 1) }),
        el('span', { text: g.name + ' · ' + g.score + '점' })
      ));
    });
    if (list.length) card.appendChild(top);
    card.appendChild(el('p', { class: 'g-note', text: '함께해 주셔서 감사합니다. 두 사람의 새로운 시작을 축복해 주세요 🤍' }));
    return card;
  }

  function bindGuest(stage) {
    var join = $('#joinBtn', stage);
    if (join) join.addEventListener('click', function () { stage.querySelector('.guest-card')._join(); });

    var pick = stage.querySelectorAll('[data-pick]');
    pick.forEach(function (b) {
      b.addEventListener('click', function () {
        App.selected = Number(b.dataset.pick);
        render();
      });
    });

    var submit = $('#guestSubmit', stage);
    if (submit) {
      submit.addEventListener('click', function () {
        if (App.meta.phase !== 'question') return;
        var q = currentQuestion();
        var value;
        if (q.type === 'choice') {
          if (App.selected === null || App.selected === undefined) return;
          value = App.selected;
        } else {
          var input = $('#guestAnswer', stage);
          var txt = String(input.value || '').trim();
          if (!txt) { toast('정답을 입력해 주세요'); input.focus(); return; }
          value = txt;
        }
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
        submit.disabled = true;
        submit.textContent = '제출 중…';
        var qi = App.meta.qIndex;
        App.myAnswers[qi] = value;
        saveJSON(MYANS_KEY, { resetAt: App.meta.resetAt, answers: App.myAnswers });
        Store.writeAnswer(qi, App.me.key, { name: App.me.name, value: value, at: Date.now() });
        setTimeout(function () { App.selected = null; render(); }, 120);
      });
    }
  }

  /* =========================================================
     렌더 — 관리자
     ========================================================= */
  function renderAdmin(force) {
    var root = $('#screen-admin');
    if (!App.meta) return;
    if (App.adminDraft === null) {
      App.adminDraft = JSON.parse(JSON.stringify(App.meta.questions));
      App.adminDirty = false;
    }
    if (!force && activeInputIn(root) && App.adminDirty) {
      updateAdminStatus();
      return;
    }
    clear(root);

    var wrap = el('div', { class: 'admin-wrap' });

    wrap.appendChild(el('div', { class: 'admin-head' },
      el('div', {},
        el('div', { class: 'admin-title', text: '문제 관리' }),
        el('div', { class: 'admin-sub', text: '질문·보기·정답·배점을 준비하세요. 저장하면 메인 화면과 하객 화면에 바로 반영됩니다.' })
      ),
      el('div', { class: 'form-actions' },
        el('button', { class: 'btn btn-sm', type: 'button', text: '메인 화면', onclick: function () { switchMode('host'); } }),
        el('a', { class: 'btn btn-sm', href: guestUrl(), target: '_blank', rel: 'noopener', text: '하객 화면' })
      )
    ));

    var listCard = el('div', { class: 'admin-card' });
    listCard.appendChild(el('div', { class: 'form-actions', style: { justifyContent: 'space-between', marginBottom: '12px' } },
      el('h3', { style: { margin: 0 }, text: '질문 목록 (' + App.adminDraft.length + '개)' }),
      el('span', { class: 'status-line', id: 'adminStatus' })
    ));

    var listBox = el('div', { id: 'adminList' });
    App.adminDraft.forEach(function (q, i) { listBox.appendChild(questionEditor(q, i)); });
    listCard.appendChild(listBox);

    listCard.appendChild(el('div', { class: 'form-actions', style: { marginTop: '14px' } },
      el('button', { class: 'btn btn-sm', type: 'button', text: '＋ 질문 추가', onclick: addQuestion }),
      el('button', { class: 'btn btn-primary btn-sm', type: 'button', text: '저장하기', onclick: saveQuestions }),
      el('button', { class: 'btn btn-sm', type: 'button', text: '되돌리기', id: 'adminRevert', onclick: revertQuestions }),
      el('span', { class: 'hint-note', id: 'adminDirtyNote', text: '' })
    ));
    wrap.appendChild(listCard);

    wrap.appendChild(renderJsonCard());
    wrap.appendChild(renderSettingsCard());
    root.appendChild(wrap);
    updateAdminStatus();
  }

  function updateAdminStatus() {
    var node = $('#adminStatus');
    if (!node) return;
    var conn = connLabel();
    clear(node);
    node.appendChild(el('span', { class: 'dot ' + conn.cls }));
    node.appendChild(document.createTextNode(conn.text));
    var note = $('#adminDirtyNote');
    if (note) note.textContent = App.adminDirty ? '저장하지 않은 변경이 있어요' : '';
  }

  function questionEditor(q, i) {
    var card = el('div', { class: 'qedit', dataset: { qi: String(i) } });
    card.appendChild(el('div', { class: 'qedit-top' },
      el('span', { class: 'qnum', text: String(i + 1) }),
      el('span', { class: 'grow' }),
      q.sample ? el('span', { class: 'tag-sample', text: '예시 문제' }) : null,
      el('button', { class: 'btn btn-sm', type: 'button', text: '↑', title: '위로', dataset: { move: '-1', qi: String(i) }, onclick: onMove }),
      el('button', { class: 'btn btn-sm', type: 'button', text: '↓', title: '아래로', dataset: { move: '1', qi: String(i) }, onclick: onMove }),
      el('button', { class: 'btn btn-sm btn-danger', type: 'button', text: '삭제', dataset: { del: String(i) }, onclick: onDelete })
    ));

    card.appendChild(el('div', { class: 'field' },
      el('span', { text: '질문' }),
      el('input', { type: 'text', value: q.text, placeholder: '질문을 입력하세요', dataset: { field: 'text', qi: String(i) }, maxlength: '120' })
    ));

    card.appendChild(el('div', { class: 'field-row' },
      el('div', { class: 'field' },
        el('span', { text: '답변 유형' }),
        el('select', { dataset: { field: 'type', qi: String(i) } },
          el('option', { value: 'choice', selected: q.type === 'choice', text: '2지선다' }),
          el('option', { value: 'initial', selected: q.type === 'initial', text: '초성 퀴즈' })
        )
      ),
      el('div', { class: 'field' },
        el('span', { text: '배점 (점)' }),
        el('input', { type: 'number', min: '1', max: '1000', value: String(q.points), dataset: { field: 'points', qi: String(i) } })
      )
    ));

    if (q.type === 'choice') {
      card.appendChild(el('div', { class: 'field-row' },
        el('div', { class: 'field' },
          el('span', { text: '보기 A' }),
          el('input', { type: 'text', value: q.options[0] || '', dataset: { field: 'opt0', qi: String(i) }, maxlength: '40' })
        ),
        el('div', { class: 'field' },
          el('span', { text: '보기 B' }),
          el('input', { type: 'text', value: q.options[1] || '', dataset: { field: 'opt1', qi: String(i) }, maxlength: '40' })
        )
      ));
      card.appendChild(el('div', { class: 'field' },
        el('span', { text: '정답' }),
        el('select', { dataset: { field: 'correct', qi: String(i) } },
          el('option', { value: '0', selected: q.correct !== 1, text: 'A' }),
          el('option', { value: '1', selected: q.correct === 1, text: 'B' })
        )
      ));
    } else {
      card.appendChild(el('div', { class: 'field-row' },
        el('div', { class: 'field' },
          el('span', { text: '초성 힌트 (예: ㄹ ㄷ ㅎ ㅌ)' }),
          el('input', { type: 'text', value: q.hint, dataset: { field: 'hint', qi: String(i) }, maxlength: '30' })
        ),
        el('div', { class: 'field' },
          el('span', { text: '정답 (쉼표로 복수 정답)' }),
          el('input', { type: 'text', value: q.answers, dataset: { field: 'answers', qi: String(i) }, maxlength: '120' })
        )
      ));
    }

    card.addEventListener('input', onFieldInput);
    card.addEventListener('change', onFieldChange);
    return card;
  }

  function onFieldInput(ev) {
    var t = ev.target;
    var field = t.dataset && t.dataset.field;
    if (!field) return;
    var qi = Number(t.dataset.qi);
    var q = App.adminDraft[qi];
    if (!q) return;
    if (field === 'text') q.text = t.value;
    else if (field === 'points') q.points = t.value === '' ? '' : safeDigits(t.value, q.points);
    else if (field === 'opt0') q.options[0] = t.value;
    else if (field === 'opt1') q.options[1] = t.value;
    else if (field === 'hint') q.hint = t.value;
    else if (field === 'answers') q.answers = t.value;
    App.adminDirty = true;
    var note = $('#adminDirtyNote');
    if (note) note.textContent = '저장하지 않은 변경이 있어요';
  }

  function onFieldChange(ev) {
    var t = ev.target;
    var field = t.dataset && t.dataset.field;
    if (!field) return;
    var qi = Number(t.dataset.qi);
    var q = App.adminDraft[qi];
    if (!q) return;
    if (field === 'type') { q.type = t.value; App.adminDirty = true; renderAdmin(true); }
    else if (field === 'correct') { q.correct = t.value === '1' ? 1 : 0; App.adminDirty = true; }
  }

  function onMove(ev) {
    var b = ev.currentTarget;
    var qi = Number(b.dataset.qi);
    var dir = Number(b.dataset.move);
    var to = qi + dir;
    if (to < 0 || to >= App.adminDraft.length) return;
    var arr = App.adminDraft;
    var tmp = arr[qi]; arr[qi] = arr[to]; arr[to] = tmp;
    App.adminDirty = true;
    renderAdmin();
  }

  function onDelete(ev) {
    var qi = Number(ev.currentTarget.dataset.del);
    App.adminDraft.splice(qi, 1);
    App.adminDirty = true;
    renderAdmin();
  }

  function addQuestion() {
    App.adminDraft.push(newQuestion());
    App.adminDirty = true;
    renderAdmin();
    toast('질문을 추가했어요. 내용을 채우고 저장해 주세요.');
  }

  function validateDraft() {
    for (var i = 0; i < App.adminDraft.length; i++) {
      var q = App.adminDraft[i];
      if (!String(q.text || '').trim()) return (i + 1) + '번 문제의 질문을 입력해 주세요.';
      if (!(Number(q.points) > 0)) return (i + 1) + '번 문제의 배점을 1점 이상으로 입력해 주세요.';
      if (q.type === 'choice') {
        if (!String(q.options[0] || '').trim() || !String(q.options[1] || '').trim()) return (i + 1) + '번 문제의 보기 두 개를 모두 입력해 주세요.';
      } else {
        if (!String(q.hint || '').trim()) return (i + 1) + '번 문제의 초성 힌트를 입력해 주세요.';
        if (!String(q.answers || '').trim()) return (i + 1) + '번 문제의 정답을 입력해 주세요.';
      }
    }
    return '';
  }

  function saveQuestions() {
    var err = validateDraft();
    if (err) { toast(err); return; }
    var clean = App.adminDraft.map(function (q, i) {
      return {
        id: q.id || 'q' + i + Date.now().toString(36),
        sample: !!q.sample,
        type: q.type === 'initial' ? 'initial' : 'choice',
        points: Math.max(1, safeDigits(q.points, 10)),
        text: String(q.text).trim(),
        options: [String(q.options[0] || '').trim(), String(q.options[1] || '').trim()],
        correct: q.correct === 1 ? 1 : 0,
        hint: String(q.hint || '').trim(),
        answers: String(q.answers || '').trim()
      };
    });
    var patch = { questions: clean };
    var maxIndex = clean.length - 1;
    if (App.meta.qIndex > maxIndex) patch.qIndex = 0;
    saveMeta(patch);
    App.adminDraft = JSON.parse(JSON.stringify(clean));
    App.adminDirty = false;
    toast('저장했어요. 메인 화면에 반영됩니다.');
    renderAdmin();
  }

  function revertQuestions() {
    App.adminDraft = JSON.parse(JSON.stringify(App.meta.questions));
    App.adminDirty = false;
    renderAdmin();
    toast('마지막 저장 상태로 되돌렸어요');
  }

  function renderJsonCard() {
    var ta = el('textarea', { class: 'json-box', id: 'jsonBox', spellcheck: 'false' });
    ta.value = JSON.stringify({ title: '윤종국 ♥ 조경진 결혼식 퀴즈', questions: App.meta.questions }, null, 2);

    var card = el('div', { class: 'admin-card' },
      el('h3', { text: 'JSON 내보내기 · 불러오기' }),
      ta,
      el('div', { class: 'form-actions', style: { marginTop: '10px' } },
        el('button', { class: 'btn btn-sm', type: 'button', text: '현재 문제 불러오기', onclick: function () {
          ta.value = JSON.stringify({ title: '윤종국 ♥ 조경진 결혼식 퀴즈', questions: App.meta.questions }, null, 2);
          toast('현재 저장된 문제를 불러왔어요');
        } }),
        el('a', {
          class: 'btn btn-sm', download: 'wedding-quiz-questions.json',
          href: 'data:application/json;charset=utf-8,' + encodeURIComponent(ta.value),
          text: '파일로 내려받기'
        }),
        el('button', { class: 'btn btn-primary btn-sm', type: 'button', text: '입력한 JSON 적용', onclick: function () {
          var parsed;
          try { parsed = JSON.parse(ta.value); }
          catch (e) { toast('JSON 형식이 올바르지 않아요'); return; }
          var arr = Array.isArray(parsed) ? parsed : parsed && parsed.questions;
          if (!Array.isArray(arr) || !arr.length) { toast('questions 배열을 찾을 수 없어요'); return; }
          App.adminDraft = arr.map(function (q, i) {
            return {
              id: q.id || 'q' + i + Date.now().toString(36),
              sample: !!q.sample,
              type: q.type === 'initial' ? 'initial' : 'choice',
              points: Math.max(1, safeDigits(q.points, 10)),
              text: String(q.text || ''),
              options: [String((q.options && q.options[0]) || ''), String((q.options && q.options[1]) || '')],
              correct: q.correct === 1 || q.correct === '1' ? 1 : 0,
              hint: String(q.hint || ''),
              answers: Array.isArray(q.answers) ? q.answers.join(',') : String(q.answers || '')
            };
          });
          App.adminDirty = true;
          renderAdmin();
          toast('불러왔어요. 확인 후 저장해 주세요.');
        } })
      ),
      el('p', { class: 'hint-note', style: { marginTop: '8px' }, text: '내보낸 JSON을 보관해 두면 다음에 그대로 다시 불러올 수 있어요.' })
    );
    return card;
  }

  function renderSettingsCard() {
    var dbInput = el('input', { type: 'text', value: App.cfg.db, placeholder: 'https://xxxx-default-rtdb.firebaseio.com', id: 'dbUrlInput' });
    var baseInput = el('input', { type: 'text', value: App.cfg.base, placeholder: PUBLIC_BASE, id: 'baseUrlInput' });
    var statusLine = el('div', { class: 'status-line', id: 'settingsStatus' });
    var conn = connLabel();
    statusLine.appendChild(el('span', { class: 'dot ' + conn.cls }));
    statusLine.appendChild(document.createTextNode(conn.text));

    return el('div', { class: 'admin-card' },
      el('h3', { text: '실시간 연결 설정 (여러 폰 → 메인 화면)' }),
      el('div', { class: 'hint-box', style: { marginBottom: '12px' } },
        'Firebase Realtime Database 주소를 넣으면 하객 각자의 폰과 메인 화면이 실시간으로 연결됩니다. ',
        el('b', { text: '비워 두면 이 브라우저 안에서만' }),
        ' 동작해요(같은 브라우저 탭끼리 테스트용).',
        el('br'),
        '※ 앱 안의 미니앱 화면은 미리보기용이라 다른 폰과 연결되지 않습니다. 실제 예식 진행은 GitHub Pages 주소를 브라우저에서 열어 주세요.'
      ),
      el('div', { class: 'field' }, el('span', { text: 'Firebase Realtime Database URL' }), dbInput),
      el('div', { class: 'form-actions', style: { marginTop: '10px' } },
        el('button', { class: 'btn btn-primary btn-sm', type: 'button', text: '연결 저장', onclick: function () {
          applySettings(dbInput.value, baseInput.value);
        } }),
        el('button', { class: 'btn btn-sm', type: 'button', text: '연결 테스트', onclick: function () {
          var db = normalizeDb(dbInput.value);
          if (!db) { toast('URL을 먼저 입력해 주세요'); return; }
          pingDb(db).then(function (ok) {
            toast(ok ? 'Firebase에 연결됐어요 ✓' : '연결 실패: URL과 규칙(read/write)을 확인해 주세요');
            if ($('#settingsStatus')) {
              clear($('#settingsStatus'));
              $('#settingsStatus').appendChild(el('span', { class: 'dot ' + (ok ? 'ok' : 'err') }));
              $('#settingsStatus').appendChild(document.createTextNode(ok ? 'Firebase 연결됐다 · 실시간' : 'Firebase 연결 실패'));
            }
          });
        } })
      ),
      el('div', { class: 'field', style: { marginTop: '12px' } },
        el('span', { text: '하객 공유 링크 (비워 두면 현재 주소)' }),
        baseInput
      ),
      el('div', { class: 'status-line', style: { marginTop: '10px' } }, statusLine),
      el('p', { class: 'hint-note', style: { marginTop: '10px' } },
        '설정 방법: Firebase 콘솔 → Realtime Database 만들기 → 규칙을 ',
        el('b', { text: '".read": true, ".write": true' }),
        ' 로 임시 설정 → 데이터베이스 URL 복사 → 위에 붙여넣기. 예식이 끝나면 규칙을 다시 잠가 주세요.'
      )
    );
  }

  function applySettings(dbRaw, baseRaw) {
    var db = normalizeDb(dbRaw);
    var base = String(baseRaw || '').trim();
    if (base && !/^https?:\/\//i.test(base)) { toast('공유 링크는 https:// 로 시작해야 해요'); return; }
    App.cfg.db = db;
    App.cfg.base = base.replace(/\/+$/, '');
    saveJSON(CFG_KEY, App.cfg);
    try {
      var u = new URL(location.href);
      if (db) u.searchParams.set('db', db); else u.searchParams.delete('db');
      history.replaceState(null, '', u.toString());
    } catch (e) {}
    Store.reconfigure({ db: db, session: App.cfg.session });
    toast(db ? 'Firebase 연결을 켰어요' : '로컬 모드로 전환했어요');
    render();
  }

  function openSettings() {
    var dbInput = el('input', { type: 'text', value: App.cfg.db, placeholder: 'https://xxxx-default-rtdb.firebaseio.com' });
    var baseInput = el('input', { type: 'text', value: App.cfg.base, placeholder: PUBLIC_BASE });
    var statusLine = el('div', { class: 'status-line' });
    var conn = connLabel();
    statusLine.appendChild(el('span', { class: 'dot ' + conn.cls }));
    statusLine.appendChild(document.createTextNode(conn.text));

    openModal([
      el('h3', { text: '설정' }),
      el('p', { text: '여러 하객의 폰과 메인 화면을 실시간으로 연결하려면 Firebase Realtime Database URL을 넣어 주세요. 비워 두면 이 브라우저 탭끼리만 동작합니다.' }),
      el('div', { class: 'field', style: { marginTop: '14px' } }, el('span', { text: 'Firebase Realtime Database URL' }), dbInput),
      el('div', { class: 'field', style: { marginTop: '10px' } }, el('span', { text: '하객 공유 링크 (선택)' }), baseInput),
      el('div', { style: { marginTop: '12px' } }, statusLine),
      el('p', { class: 'hint-note', style: { marginTop: '12px' } }, '예식 중에는 규칙을 ".read": true, ".write": true 로 열어 두고, 끝난 뒤 잠가 주세요.'),
      el('div', { class: 'modal-actions' },
        el('button', { class: 'btn', type: 'button', text: '닫기', onclick: closeModal }),
        el('button', { class: 'btn btn-primary', type: 'button', text: '저장', onclick: function () {
          applySettings(dbInput.value, baseInput.value);
          closeModal();
        } })
      )
    ]);
  }

  /* =========================================================
     상태 반영 / 시작
     ========================================================= */
  function adoptState() {
    var meta = Store.meta();
    var normalized = normalizeMeta(meta ? JSON.parse(JSON.stringify(meta)) : null);
    if (normalized) {
      var resetChanged = App.meta && normalized.resetAt !== App.meta.resetAt;
      App.meta = normalized;
      if (resetChanged) {
        App.myAnswers = {};
        App.answeredResetAt = normalized.resetAt;
        App.celebrated = '';
        saveJSON(MYANS_KEY, { resetAt: normalized.resetAt, answers: {} });
      }
    }
    App.answers = Store.answers() || {};
    App.guests = Store.guests() || {};
  }

  function ensureMeta() {
    if (App.meta) return;
    if (App.mode === 'guest') { App.meta = normalizeMeta(defaultMeta()); return; }
    var meta = defaultMeta();
    App.meta = meta;
    Store.writeMeta(meta);
  }

  function render() {
    if (!App.meta) return;
    if (App.mode === 'host') renderHost();
    else if (App.mode === 'guest') renderGuest();
    else renderAdmin();
    renderMenu();
  }

  function initGuestIdentity() {
    var me = loadJSON(ME_KEY, null);
    if (me && me.name && me.key) App.me = me;
    var stored = loadJSON(MYANS_KEY, null);
    if (stored && stored.answers && typeof stored.answers === 'object') {
      App.myAnswers = stored.answers;
      App.answeredResetAt = Number(stored.resetAt) || 0;
    }
    // 세션이 초기화되었으면 내 응답도 비우고 다시 등록한다
    if (App.me && App.meta && App.answeredResetAt && App.answeredResetAt !== App.meta.resetAt) {
      App.myAnswers = {};
      Store.writeGuest(App.me.key, { name: App.me.name, joinedAt: Date.now() });
    }
    if (App.me && !App.guests[App.me.key] && App.meta) {
      Store.writeGuest(App.me.key, { name: App.me.name, joinedAt: Date.now() });
    }
  }

  function boot() {
    var m = String(params.get('mode') || '').toLowerCase();
    App.mode = (m === 'host' || m === 'guest' || m === 'admin') ? m : 'host';
    App.cfg = loadCfg();

    $('#menuToggle').addEventListener('click', function () {
      var pop = $('#menuPop');
      if (pop.hidden) { buildMenu(); pop.hidden = false; } else pop.hidden = true;
    });
    document.addEventListener('click', function (ev) {
      var pop = $('#menuPop');
      if (pop.hidden) return;
      if (pop.contains(ev.target) || ev.target === $('#menuToggle')) return;
      pop.hidden = true;
    });
    $('#modalWrap').addEventListener('click', function (ev) {
      if (ev.target === $('#modalWrap')) closeModal();
    });
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') { closeModal(); $('#menuPop').hidden = true; }
    });

    Store.onStatus(function () {
      if (App.mode === 'host' && App.meta) renderHost();
      if (App.mode === 'admin') updateAdminStatus();
    });
    Store.subscribe(function (changed) {
      adoptState();
      if (App.mode === 'guest') initGuestIdentity();
      if (App.mode === 'host' && App.meta && App.meta.phase === 'question' && changed && changed.indexOf('meta') < 0) {
        updateHostLive();
        return;
      }
      render();
    });

    Store.init({ db: App.cfg.db, session: App.cfg.session });
    adoptState();
    ensureMeta();
    if (App.mode === 'guest') initGuestIdentity();
    document.title = App.mode === 'guest' ? '윤종국 ♥ 조경진 결혼식 퀴즈' : '윤종국 ♥ 조경진 결혼식 퀴즈';

    ['screen-host', 'screen-guest', 'screen-admin'].forEach(function (id) {
      $('#' + id).hidden = true;
    });
    $('#screen-' + App.mode).hidden = false;
    document.body.setAttribute('data-mode', App.mode);
    render();
    setInterval(function () {
      // 연결 상태 표시 갱신
      if (App.mode === 'host' && App.meta && Store.isRemote()) {
        var c = connLabel();
        var node = document.querySelector('.host-top .conn');
        if (node && node.dataset.state !== c.cls) {
          clear(node);
          node.dataset.state = c.cls;
          node.appendChild(el('span', { class: 'dot ' + c.cls }));
          node.appendChild(document.createTextNode(c.text));
        }
      }
    }, 3000);
  }

  // 테스트/디버깅용 (화면에는 영향 없음)
  window.__wq = {
    App: App,
    QR: QR,
    isCorrect: isCorrect,
    computeScores: computeScores,
    normalizeText: normalizeText,
    buildResult: buildResult,
    guestUrl: guestUrl,
    store: function () { return Store; },
    meta: function () { return App.meta; },
    sampleQuestions: function () { return JSON.parse(JSON.stringify(SAMPLE_QUESTIONS)); }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
