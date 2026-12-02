/*!
 * store.js — 하객·메인·관리 화면 사이의 상태 저장/동기화
 *  · 로컬 모드: localStorage + BroadcastChannel (같은 브라우저의 탭끼리 즉시 동기화)
 *  · Firebase 모드: Firebase Realtime Database REST(PUT/GET) + SSE 스트리밍(폴링 자동 폴백)
 */
(function (global) {
  'use strict';

  var KEYS = { meta: 'wq:meta', answers: 'wq:answers', guests: 'wq:guests' };
  var cfg = { db: '', session: 'main' };
  var cache = { meta: null, answers: {}, guests: {} };
  var listeners = [];
  var statusListeners = [];
  var status = 'local';          // local | connecting | online | error
  var tabId = Math.random().toString(36).slice(2, 9);
  var bc = null;
  var timer = null;
  var pumping = false;
  var sseAbort = null;
  var lastRefresh = 0;
  var sseTimer = null;

  function remote() { return !!cfg.db; }

  function base() {
    var db = String(cfg.db || '').replace(/\/+$/, '');
    return db + '/wq/' + encodeURIComponent(cfg.session);
  }

  function clone(obj) { return obj == null ? obj : JSON.parse(JSON.stringify(obj)); }

  function setStatus(s) {
    if (status === s) return;
    status = s;
    statusListeners.forEach(function (fn) { try { fn(status); } catch (e) {} });
  }

  function emit(changed) {
    listeners.forEach(function (fn) { try { fn(changed, cache); } catch (e) { console.error(e); } });
  }

  /* ---------------- localStorage ---------------- */
  function lsGet(key, fallback) {
    try {
      var raw = localStorage.getItem(KEYS[key]);
      if (!raw) return clone(fallback);
      var val = JSON.parse(raw);
      return val == null ? clone(fallback) : val;
    } catch (e) { return clone(fallback); }
  }
  function lsSet(key, val) {
    try { localStorage.setItem(KEYS[key], JSON.stringify(val)); } catch (e) {}
  }

  function broadcast() {
    if (!bc) return;
    try { bc.postMessage({ t: 'sync', from: tabId, at: Date.now() }); } catch (e) {}
  }

  /* ---------------- 원격 ---------------- */
  function httpGet(url) {
    return fetch(url, { cache: 'no-store' }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json().catch(function () { return null; });
    });
  }

  function httpPut(url, body) {
    return fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store'
    }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json().catch(function () { return null; });
    });
  }

  function normalizeAnswers(raw) {
    var out = {};
    if (raw && typeof raw === 'object') {
      Object.keys(raw).forEach(function (qi) {
        var map = raw[qi];
        if (map && typeof map === 'object' && !Array.isArray(map)) out[qi] = map;
      });
    }
    return out;
  }

  function normalizeGuests(raw) {
    var out = {};
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      Object.keys(raw).forEach(function (k) {
        var g = raw[k];
        if (g && typeof g === 'object') out[k] = g;
      });
    }
    return out;
  }

  /* ---------------- 동기화 루프 ---------------- */
  function refresh(force) {
    var now = Date.now();
    if (!force && now - lastRefresh < 250) return Promise.resolve(cache);
    lastRefresh = now;
    if (!remote()) {
      var m = lsGet('meta', null), a = lsGet('answers', {}), g = lsGet('guests', {});
      var changed = diff(m, a, g);
      cache.meta = m; cache.answers = a; cache.guests = g;
      if (changed.length) emit(changed);
      return Promise.resolve(cache);
    }
    if (pumping) return Promise.resolve(cache);
    pumping = true;
    var b = base();
    return Promise.all([
      httpGet(b + '/meta.json').catch(function (e) { throw e; }),
      httpGet(b + '/answers.json').catch(function () { return null; }),
      httpGet(b + '/guests.json').catch(function () { return null; })
    ]).then(function (rows) {
      setStatus('online');
      var m2 = rows[0] || null;
      var a2 = normalizeAnswers(rows[1]);
      var g2 = normalizeGuests(rows[2]);
      var changed = diff(m2, a2, g2, true);
      cache.meta = m2; cache.answers = a2; cache.guests = g2;
      pumping = false;
      if (changed.length) emit(changed);
      return cache;
    }).catch(function () {
      pumping = false;
      setStatus('error');
      return cache;
    });
  }

  function diff(m, a, g, remoteMode) {
    var changed = [];
    var before = JSON.stringify([cache.meta, cache.answers, cache.guests]);
    var after = JSON.stringify([m, a, g]);
    if (before === after) return changed;
    if (JSON.stringify(cache.meta) !== JSON.stringify(m)) changed.push('meta');
    if (JSON.stringify(cache.answers) !== JSON.stringify(a)) changed.push('answers');
    if (JSON.stringify(cache.guests) !== JSON.stringify(g)) changed.push('guests');
    return changed;
  }

  function startLoop() {
    stopLoop();
    if (!remote()) { setStatus('local'); return; }
    setStatus('connecting');
    refresh(true);
    timer = setInterval(function () {
      if (document.visibilityState === 'hidden') return;
      refresh(true);
    }, 1300);
    startStream();
  }

  function stopLoop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (sseAbort) { try { sseAbort.abort(); } catch (e) {} sseAbort = null; }
    if (sseTimer) { clearTimeout(sseTimer); sseTimer = null; }
  }

  // Firebase Realtime Database 의 REST 스트리밍(Accept: text/event-stream)을 시도한다.
  // 스트림을 지원하지 않는 환경에서는 조용히 실패하고 위의 폴링이 계속 동작한다.
  function startStream() {
    if (!remote() || typeof fetch !== 'function' || !window.ReadableStream) return;
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    sseAbort = ctrl;
    var url = base() + '.json';
    fetch(url, {
      headers: { 'Accept': 'text/event-stream' },
      cache: 'no-store',
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (res) {
      if (!res.ok || !res.body) throw new Error('stream unavailable');
      var reader = res.body.getReader();
      var decoder = new TextDecoder();
      var buf = '';
      function pump() {
        reader.read().then(function (chunk) {
          if (chunk.done) return;
          buf += decoder.decode(chunk.value, { stream: true });
          if (buf.indexOf('data:') !== -1 || buf.indexOf('event:') !== -1) {
            buf = '';
            scheduleRefresh();
          }
          if (buf.length > 8192) buf = buf.slice(-2048);
          pump();
        }).catch(function () {});
      }
      pump();
    }).catch(function () { /* 폴링 폴백 */ });
  }

  function scheduleRefresh() {
    if (sseTimer) return;
    sseTimer = setTimeout(function () {
      sseTimer = null;
      refresh(true);
    }, 350);
  }

  /* ---------------- 쓰기 ---------------- */
  function writeMeta(meta) {
    cache.meta = clone(meta);
    if (!remote()) {
      lsSet('meta', meta);
      broadcast();
      emit(['meta']);
      return Promise.resolve(true);
    }
    emit(['meta']);
    return httpPut(base() + '/meta.json', meta).then(function () {
      setStatus('online');
      return true;
    }).catch(function () {
      setStatus('error');
      return false;
    });
  }

  function writeAnswer(qi, key, ans) {
    if (!cache.answers[qi]) cache.answers[qi] = {};
    cache.answers[qi][key] = clone(ans);
    if (!remote()) {
      lsSet('answers', cache.answers);
      broadcast();
      emit(['answers']);
      return Promise.resolve(true);
    }
    emit(['answers']);
    var url = base() + '/answers/' + encodeURIComponent(qi) + '/' + encodeURIComponent(key) + '.json';
    return httpPut(url, ans).catch(function () { setStatus('error'); });
  }

  function writeGuest(key, info) {
    cache.guests[key] = clone(info);
    if (!remote()) {
      lsSet('guests', cache.guests);
      broadcast();
      emit(['guests']);
      return Promise.resolve(true);
    }
    emit(['guests']);
    var url = base() + '/guests/' + encodeURIComponent(key) + '.json';
    return httpPut(url, info).catch(function () { setStatus('error'); });
  }

  function clearAnswers() {
    cache.answers = {};
    if (!remote()) { lsSet('answers', {}); broadcast(); emit(['answers']); return Promise.resolve(true); }
    emit(['answers']);
    return httpPut(base() + '/answers.json', null).catch(function () { setStatus('error'); });
  }

  function clearGuests() {
    cache.guests = {};
    if (!remote()) { lsSet('guests', {}); broadcast(); emit(['guests']); return Promise.resolve(true); }
    emit(['guests']);
    return httpPut(base() + '/guests.json', null).catch(function () { setStatus('error'); });
  }

  /* ---------------- 설정/시작 ---------------- */
  function init(options) {
    cfg.db = (options && options.db) || '';
    cfg.session = (options && options.session) || 'main';
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel('wq-sync');
        bc.onmessage = function (ev) {
          if (!ev.data || ev.data.from === tabId) return;
          if (remote()) { scheduleRefresh(); return; }
          var m = lsGet('meta', null), a = lsGet('answers', {}), g = lsGet('guests', {});
          var changed = diff(m, a, g);
          cache.meta = m; cache.answers = a; cache.guests = g;
          if (changed.length) emit(changed);
        };
      } catch (e) { bc = null; }
    }
    window.addEventListener('storage', function (ev) {
      if (!ev.key || String(ev.key).indexOf('wq:') !== 0) return;
      if (remote()) return;
      var m = lsGet('meta', null), a = lsGet('answers', {}), g = lsGet('guests', {});
      var changed = diff(m, a, g);
      cache.meta = m; cache.answers = a; cache.guests = g;
      if (changed.length) emit(changed);
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') refresh(true);
    });
    startLoop();
  }

  function reconfigure(options) {
    stopLoop();
    cfg.db = (options && options.db) || '';
    cfg.session = (options && options.session) || 'main';
    startLoop();
  }

  function ping() {
    if (!remote()) return Promise.resolve(false);
    return httpGet(base() + '/meta.json').then(function () { setStatus('online'); return true; })
      .catch(function () { setStatus('error'); return false; });
  }

  global.Store = {
    init: init,
    reconfigure: reconfigure,
    refresh: refresh,
    subscribe: function (fn) { listeners.push(fn); },
    onStatus: function (fn) { statusListeners.push(fn); },
    status: function () { return status; },
    meta: function () { return cache.meta; },
    answers: function () { return cache.answers; },
    guests: function () { return cache.guests; },
    writeMeta: writeMeta,
    writeAnswer: writeAnswer,
    writeGuest: writeGuest,
    clearAnswers: clearAnswers,
    clearGuests: clearGuests,
    isRemote: remote,
    ping: ping,
    baseUrl: function () { return remote() ? base() : ''; },
    resetCache: function () { cache = { meta: null, answers: {}, guests: {} }; }
  };
})(window);
