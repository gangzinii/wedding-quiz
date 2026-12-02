/*!
 * qr.js — 자체 내장 QR 코드 생성기 (외부 라이브러리/CDN 없음)
 * 바이트 모드 · 오류정정 M · 버전 1~10 · 자동 마스크 선택
 * 사용: QR.matrix("https://...") -> boolean[][],  QR.svg("https://...", 옵션) -> <svg>
 */
(function (global) {
  'use strict';

  // 오류정정 레벨 M 의 블록 구조: [버전] = { ec: 블록당 EC 코드워드 수, groups: [[블록수, 데이터 코드워드], ...] }
  var BLOCKS_M = {
    1: { ec: 10, groups: [[1, 16]] },
    2: { ec: 16, groups: [[1, 28]] },
    3: { ec: 26, groups: [[1, 44]] },
    4: { ec: 18, groups: [[2, 32]] },
    5: { ec: 24, groups: [[2, 43]] },
    6: { ec: 16, groups: [[4, 27]] },
    7: { ec: 18, groups: [[4, 31]] },
    8: { ec: 22, groups: [[2, 38], [2, 39]] },
    9: { ec: 22, groups: [[3, 36], [2, 37]] },
    10: { ec: 26, groups: [[4, 43], [1, 44]] }
  };

  var ALIGN = {
    1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30],
    6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50]
  };

  var VERSION_BITS = {
    7: '000111110010010100',
    8: '001000010110111100',
    9: '001001101010011001',
    10: '001010010011010011'
  };

  // ---- GF(256) ----
  var EXP = new Uint8Array(512), LOG = new Uint8Array(256);
  (function () {
    var x = 1;
    for (var i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (var j = 255; j < 512; j++) EXP[j] = EXP[j - 255];
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  function polyMul(p, q) {
    var out = new Uint8Array(p.length + q.length - 1);
    for (var i = 0; i < p.length; i++) {
      for (var j = 0; j < q.length; j++) out[i + j] ^= gfMul(p[i], q[j]);
    }
    return out;
  }

  function ecCodewords(data, ecLen) {
    var gen = new Uint8Array([1]);
    for (var i = 0; i < ecLen; i++) gen = polyMul(gen, new Uint8Array([1, EXP[i]]));
    var res = new Uint8Array(data.length + ecLen);
    res.set(data, 0);
    for (var k = 0; k < data.length; k++) {
      var factor = res[k];
      if (factor !== 0) {
        for (var m = 0; m < gen.length; m++) res[k + m] ^= gfMul(gen[m], factor);
      }
    }
    return res.slice(data.length);
  }

  // ---- 데이터 비트 준비 ----
  function utf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
    var out = [];
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
      else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return new Uint8Array(out);
  }

  function pickVersion(byteLen) {
    for (var v = 1; v <= 10; v++) {
      var capacity = dataCodewords(v) - 2; // 모드 4bit + 문자수 8~16bit + 종료비트 여유
      if (byteLen <= capacity) return v;
    }
    return -1;
  }

  function dataCodewords(v) {
    var spec = BLOCKS_M[v], total = 0;
    for (var i = 0; i < spec.groups.length; i++) total += spec.groups[i][0] * spec.groups[i][1];
    return total;
  }

  function makeData(text) {
    var bytes = utf8Bytes(text);
    var version = pickVersion(bytes.length);
    if (version < 0) throw new Error('QR: 내용이 너무 깁니다 (최대 약 213바이트)');
    var spec = BLOCKS_M[version];
    var totalData = dataCodewords(version);
    var bits = [];
    function push(val, len) { for (var i = len - 1; i >= 0; i--) bits.push((val >> i) & 1); }
    push(4, 4);                                    // 바이트 모드
    push(bytes.length, version < 10 ? 8 : 16);     // 문자 수
    for (var i = 0; i < bytes.length; i++) push(bytes[i], 8);
    var capacity = totalData * 8;
    var term = Math.min(4, capacity - bits.length);
    for (var t = 0; t < term; t++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);
    var data = new Uint8Array(totalData);
    for (var b = 0; b < bits.length; b += 8) {
      var v = 0;
      for (var k = 0; k < 8; k++) v = (v << 1) | bits[b + k];
      data[b / 8] = v;
    }
    var pad = [0xec, 0x11], p = 0;
    for (var d = bits.length / 8; d < totalData; d++) data[d] = pad[p++ % 2];

    // 블록 분할 + 인터리브
    var blocks = [], offset = 0;
    for (var g = 0; g < spec.groups.length; g++) {
      var count = spec.groups[g][0], size = spec.groups[g][1];
      for (var c = 0; c < count; c++) {
        var chunk = data.slice(offset, offset + size);
        offset += size;
        blocks.push({ data: chunk, ec: ecCodewords(chunk, spec.ec) });
      }
    }
    var out = [];
    var maxData = 0;
    blocks.forEach(function (bl) { maxData = Math.max(maxData, bl.data.length); });
    for (var i2 = 0; i2 < maxData; i2++) {
      blocks.forEach(function (bl) { if (i2 < bl.data.length) out.push(bl.data[i2]); });
    }
    for (var i3 = 0; i3 < spec.ec; i3++) {
      blocks.forEach(function (bl) { out.push(bl.ec[i3]); });
    }
    return { version: version, codewords: new Uint8Array(out), ec: spec.ec };
  }

  // ---- 매트릭스 ----
  function makeMatrix(version) {
    var size = version * 4 + 17;
    var modules = [], fn = [];
    for (var y = 0; y < size; y++) {
      modules.push(new Array(size).fill(0));
      fn.push(new Array(size).fill(false));
    }
    function set(x, yy, dark) { modules[yy][x] = dark ? 1 : 0; fn[yy][x] = true; }

    function finder(cx, cy) {
      for (var dy = -4; dy <= 4; dy++) {
        for (var dx = -4; dx <= 4; dx++) {
          var x = cx + dx, y2 = cy + dy;
          if (x < 0 || y2 < 0 || x >= size || y2 >= size) continue;
          var ax = Math.abs(dx), ay = Math.abs(dy);
          var dark = Math.max(ax, ay) !== 2 && Math.max(ax, ay) !== 4;
          set(x, y2, dark);
        }
      }
    }
    finder(3, 3); finder(size - 4, 3); finder(3, size - 4);

    var align = ALIGN[version];
    for (var i = 0; i < align.length; i++) {
      for (var j = 0; j < align.length; j++) {
        var ax2 = align[i], ay2 = align[j];
        if ((ax2 === 6 && ay2 === 6) || (ax2 === 6 && ay2 === size - 7) || (ax2 === size - 7 && ay2 === 6)) continue;
        for (var ddy = -2; ddy <= 2; ddy++) {
          for (var ddx = -2; ddx <= 2; ddx++) {
            var dist = Math.max(Math.abs(ddx), Math.abs(ddy));
            set(ax2 + ddx, ay2 + ddy, dist !== 1);
          }
        }
      }
    }

    for (var t = 8; t < size - 8; t++) {
      var dark = t % 2 === 0;
      if (!fn[6][t]) set(t, 6, dark);
      if (!fn[t][6]) set(6, t, dark);
    }

    // 포맷 정보 영역 예약
    for (var f = 0; f < 9; f++) { if (!fn[8][f]) set(f, 8, false); if (!fn[f][8]) set(8, f, false); }
    for (var f2 = 0; f2 < 8; f2++) { set(size - 1 - f2, 8, false); set(8, size - 1 - f2, false); }
    set(8, size - 8, true); // dark module

    // 버전 정보 영역 예약 (v7+)
    if (version >= 7) {
      for (var vi = 0; vi < 18; vi++) {
        set(size - 11 + (vi % 3), Math.floor(vi / 3), false);
        set(Math.floor(vi / 3), size - 11 + (vi % 3), false);
      }
    }
    return { size: size, modules: modules, fn: fn, set: set };
  }

  function placeData(m, codewords) {
    var size = m.size, bits = [];
    for (var i = 0; i < codewords.length; i++) {
      for (var b = 7; b >= 0; b--) bits.push((codewords[i] >> b) & 1);
    }
    var idx = 0, upward = true;
    for (var right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var vert = 0; vert < size; vert++) {
        var y = upward ? size - 1 - vert : vert;
        for (var dx = 0; dx < 2; dx++) {
          var x = right - dx;
          if (m.fn[y][x]) continue;
          m.modules[y][x] = idx < bits.length ? bits[idx] : 0;
          idx++;
        }
      }
      upward = !upward;
    }
  }

  var MASKS = [
    function (y, x) { return (y + x) % 2 === 0; },
    function (y) { return y % 2 === 0; },
    function (y, x) { return x % 3 === 0; },
    function (y, x) { return (y + x) % 3 === 0; },
    function (y, x) { return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0; },
    function (y, x) { return ((y * x) % 2) + ((y * x) % 3) === 0; },
    function (y, x) { return (((y * x) % 2) + ((y * x) % 3)) % 2 === 0; },
    function (y, x) { return (((y + x) % 2) + ((y * x) % 3)) % 2 === 0; }
  ];

  function applyMask(m, maskIndex) {
    var fnMask = MASKS[maskIndex];
    for (var y = 0; y < m.size; y++) {
      for (var x = 0; x < m.size; x++) {
        if (!m.fn[y][x] && fnMask(y, x)) m.modules[y][x] ^= 1;
      }
    }
  }

  function formatBits(maskIndex) {
    var data = (0 << 3) | maskIndex; // ECC M = 00
    var d = data << 10;
    for (var i = 0; i < 5; i++) {
      if ((d >> (14 - i)) & 1) d ^= 0x537 << (4 - i);
    }
    return ((data << 10) | d) ^ 0x5412;
  }

  function placeFormat(m, maskIndex) {
    var bits = formatBits(maskIndex);
    function bit(i) { return (bits >> i) & 1; }
    for (var i = 0; i < 15; i++) {
      var v = bit(i);
      // 세로 (좌상단)
      if (i < 6) m.set(8, i, v);
      else if (i < 8) m.set(8, i + 1, v);
      else m.set(8, m.size - 15 + i, v);
      // 가로 (좌상단 + 우하단)
      if (i < 8) m.set(m.size - 1 - i, 8, v);
      else if (i === 8) m.set(7, 8, v);
      else m.set(14 - i, 8, v);
    }
    m.set(8, m.size - 8, 1);
  }

  function placeVersion(m, version) {
    if (version < 7) return;
    var bits = VERSION_BITS[version];
    for (var i = 0; i < 18; i++) {
      var v = bits.charAt(17 - i) === '1' ? 1 : 0; // bit 0 = LSB
      m.set(m.size - 11 + (i % 3), Math.floor(i / 3), v);
      m.set(Math.floor(i / 3), m.size - 11 + (i % 3), v);
    }
  }

  function penalty(m) {
    var size = m.size, mod = m.modules, score = 0;
    // 규칙 1: 같은 색 5개 이상 연속
    for (var y = 0; y < size; y++) {
      var runRow = 1, runCol = 1;
      for (var x = 1; x < size; x++) {
        runRow = mod[y][x] === mod[y][x - 1] ? runRow + 1 : 1;
        if (runRow === 5) score += 3; else if (runRow > 5) score += 1;
        runCol = mod[x][y] === mod[x - 1][y] ? runCol + 1 : 1;
        if (runCol === 5) score += 3; else if (runCol > 5) score += 1;
      }
    }
    // 규칙 2: 2x2 같은 색 블록
    for (var yy = 0; yy < size - 1; yy++) {
      for (var xx = 0; xx < size - 1; xx++) {
        var c = mod[yy][xx];
        if (c === mod[yy][xx + 1] && c === mod[yy + 1][xx] && c === mod[yy + 1][xx + 1]) score += 3;
      }
    }
    // 규칙 3: 파인더 유사 패턴
    var p1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
    var p2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
    function match(get) {
      var hits = 0;
      for (var i = 0; i + 11 <= size; i++) {
        var a = true, b = true;
        for (var k = 0; k < 11; k++) {
          var val = get(i + k);
          if (val !== p1[k]) a = false;
          if (val !== p2[k]) b = false;
        }
        if (a || b) hits++;
      }
      return hits;
    }
    for (var r = 0; r < size; r++) {
      score += 40 * match(function (i) { return mod[r][i]; });
      score += 40 * match(function (i) { return mod[i][r]; });
    }
    // 규칙 4: 어두운 모듈 비율
    var dark = 0;
    for (var y2 = 0; y2 < size; y2++) for (var x2 = 0; x2 < size; x2++) dark += mod[y2][x2];
    var percent = (dark * 100) / (size * size);
    score += Math.floor(Math.abs(percent - 50) / 5) * 10;
    return score;
  }

  function matrix(text) {
    var payload = makeData(text);
    var best = null;
    for (var mask = 0; mask < 8; mask++) {
      var m = makeMatrix(payload.version);
      placeData(m, payload.codewords);
      applyMask(m, mask);
      placeFormat(m, mask);
      placeVersion(m, payload.version);
      var p = penalty(m);
      if (!best || p < best.penalty) best = { penalty: p, modules: m.modules, size: m.size };
    }
    return best.modules;
  }

  function svg(text, options) {
    options = options || {};
    var cell = options.cell || 8;
    var quiet = options.quiet === undefined ? 4 : options.quiet;
    var dark = options.dark || '#3D3530';
    var light = options.light || '#FFFFFF';
    var mods = matrix(text);
    var size = mods.length;
    var dim = (size + quiet * 2) * cell;
    var ns = 'http://www.w3.org/2000/svg';
    var el = document.createElementNS(ns, 'svg');
    el.setAttribute('xmlns', ns);
    el.setAttribute('viewBox', '0 0 ' + dim + ' ' + dim);
    el.setAttribute('width', options.width || dim);
    el.setAttribute('height', options.width || dim);
    el.setAttribute('shape-rendering', 'crispEdges');
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', options.label || 'QR 코드');
    var bg = document.createElementNS(ns, 'rect');
    bg.setAttribute('width', dim);
    bg.setAttribute('height', dim);
    bg.setAttribute('fill', light);
    el.appendChild(bg);
    var path = [];
    for (var y = 0; y < size; y++) {
      for (var x = 0; x < size; x++) {
        if (mods[y][x]) {
          path.push('M' + ((x + quiet) * cell) + ' ' + ((y + quiet) * cell) + 'h' + cell + 'v' + cell + 'h-' + cell + 'z');
        }
      }
    }
    var p = document.createElementNS(ns, 'path');
    p.setAttribute('d', path.join(''));
    p.setAttribute('fill', dark);
    el.appendChild(p);
    return el;
  }

  global.QR = { matrix: matrix, svg: svg, capacity: function () { return 213; } };
})(window);
