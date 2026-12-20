/* 범죄의 유형 — 앱 로직 (사건 파일 · 이게 범죄일까? · 내가 판사라면?) */
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad(n) { n = Number(n) || 0; return n < 10 ? '0' + n : String(n); }

  var DATA = window.CT_DATA || {};
  var CATS = window.CT_CATS || [];
  var CASES = window.CT_CASES || [];
  var VERD = window.CT_VERDICTS || {
    crime: { label: '기소 가능', short: '범죄 가능성 높음', dot: '🔴', button: '범죄다!', stamp: '기소 가능' },
    depends: { label: '쟁점 다툼', short: '상황에 따라 다름', dot: '🟡', button: '상황에 따라!', stamp: '쟁점 다툼' },
    civil: { label: '민사 사안', short: '보통 형사범죄 아님 (민사/행정)', dot: '🟢', button: '민사·처벌 아님!', stamp: '민사 사안' }
  };

  var PANRYE = 'https://kiyoung762-design.github.io/panrye/?q=';
  var DOCUHUB = 'https://kiyoung762-design.github.io/docuhub/?q=';
  function semoLink(q) { return PANRYE + encodeURIComponent(q || '형사 판례'); }
  function docLink(q) { return DOCUHUB + encodeURIComponent(q || '고소장'); }

  /* ── 유형 목록 구성 ── */
  var TYPES = [];
  CATS.forEach(function (cat) {
    (DATA[cat.key] || []).forEach(function (t) {
      t._cat = cat.key; t._catName = cat.name; t._catEmoji = cat.emoji; t._catColor = cat.color;
      t._no = TYPES.length + 1;
      TYPES.push(t);
    });
  });
  var TYPE_BY_ID = {}; TYPES.forEach(function (t) { TYPE_BY_ID[t.id] = t; });
  window.CT_TYPES_COUNT = TYPES.length;
  var CASE_BY_ID = {}; CASES.forEach(function (c) { CASE_BY_ID[c.id] = c; });
  function catCount(key) { return (DATA[key] || []).length; }

  /* ── 상태 ── */
  var S = {
    view: 'home',
    cat: 'all',
    typeQ: '',
    isitQ: '',
    isitFilter: 'all',
    judgeId: null,
    judgeChoice: null,
    judgeRevealed: false,
    sheet: null
  };

  /* ── 진행도(localStorage) ── */
  var PKEY = 'crime_type_progress_v1';
  function defaultProg() { return { cases: {}, streak: 0, best: 0 }; }
  var prog = (function () {
    try {
      var p = JSON.parse(localStorage.getItem(PKEY) || 'null');
      if (p && typeof p === 'object') return { cases: p.cases || {}, streak: Number(p.streak) || 0, best: Number(p.best) || 0 };
    } catch (e) {}
    return defaultProg();
  })();
  function saveProg() { try { localStorage.setItem(PKEY, JSON.stringify(prog)); } catch (e) {} }
  function solvedCount() { return Object.keys(prog.cases).length; }
  function correctCount() { return Object.keys(prog.cases).filter(function (k) { return prog.cases[k] && prog.cases[k].ok; }).length; }
  function resetProg() {
    prog = defaultProg(); saveProg();
    S.judgeId = CASES.length ? CASES[0].id : null;
    S.judgeRevealed = false; S.judgeChoice = null;
    if (S.view === 'judge') render(); else render();
  }
  function recordAnswer(c, choice) {
    var ok = choice === c.verdict;
    var counted = false;
    if (!prog.cases[c.id]) {
      prog.cases[c.id] = { ok: ok, choice: choice };
      if (ok) { prog.streak = (Number(prog.streak) || 0) + 1; if (prog.streak > (Number(prog.best) || 0)) prog.best = prog.streak; }
      else { prog.streak = 0; }
      saveProg(); counted = true;
    }
    return { ok: ok, counted: counted };
  }

  /* ── 검색 매칭 ── */
  function norm(s) { return String(s || '').toLowerCase().replace(/[\s.,!?~'"“”‘’()\[\]{}·…_\-]/g, ''); }
  function stripParticle(w) {
    return w.replace(/(에서|으로|에게|한테|부터|까지|처럼|보다|하고는|하고|라도|이나|이랑|와|과|을|를|은|는|이|가|도|에|의|로)$/, '');
  }
  function stemWord(w) {
    w = stripParticle(w);
    w = w.replace(/(습니다|합니다|했어요|았어요|었어요|였어요|해요|아요|어요|요)$/, '');
    if (w.length >= 2) {
      var last = w.charAt(w.length - 1);
      if ('줌줘줬'.indexOf(last) >= 0) w = w.slice(0, -1) + '주';
      else if ('했었았'.indexOf(last) >= 0) w = w.slice(0, -1);
    }
    return w;
  }
  function tokensOf(q) {
    return String(q || '').toLowerCase().split(/[^0-9a-z가-힣]+/).map(stemWord).filter(function (w) { return w.length >= 1; });
  }
  function scoreCase(c, rawQ, nq, toks) {
    var score = 0;
    var ncs = norm(c.q);
    if (nq && nq === ncs) score += 120;
    else if (nq && ncs.indexOf(nq) >= 0) score += 62 + Math.min(30, nq.length * 2);
    else if (nq && nq.indexOf(ncs) >= 0 && ncs.length >= 4) score += 52;

    var keys = [c.q, c.title].concat(c.kw || []);
    var seen = {};
    for (var i = 0; i < keys.length; i++) {
      var nk = norm(keys[i]);
      if (!nk || seen[nk]) continue;
      seen[nk] = 1;
      if (nq && nk.length >= 2 && nq.indexOf(nk) >= 0) score += 16 + nk.length * 2;
      else if (nq && nq.length >= 2 && nk.indexOf(nq) >= 0) score += 10 + nq.length;
    }
    for (var j = 0; j < toks.length; j++) {
      var nt = norm(toks[j]);
      if (!nt) continue;
      var hit = false;
      for (var k = 0; k < keys.length; k++) {
        var nkk = norm(keys[k]);
        if (!nkk) continue;
        if (nkk.indexOf(nt) >= 0 || (nt.length >= 2 && nt.indexOf(nkk) >= 0 && nkk.length >= 2)) { hit = true; break; }
      }
      if (hit) score += (nt.length >= 2 ? 7 + nt.length : 2);
      else {
        var hay = norm((c.title || '') + (c.headline || '') + (c.reason || ''));
        if (nt.length >= 2 && hay.indexOf(nt) >= 0) score += 2;
      }
    }
    return score;
  }
  function searchCases(q) {
    var nq = norm(q);
    if (!nq) return [];
    var toks = tokensOf(q);
    var out = [];
    CASES.forEach(function (c) {
      var sc = scoreCase(c, q, nq, toks);
      if (sc > 0) out.push({ c: c, score: sc });
    });
    out.sort(function (a, b) { return b.score - a.score || a.c.no - b.c.no; });
    return out.filter(function (x) { return x.score >= 10; }).slice(0, 4);
  }
  function searchTypes(q) {
    var nq = norm(q);
    if (!nq) return [];
    var toks = tokensOf(q);
    var out = [];
    TYPES.forEach(function (t) {
      var sc = 0;
      var keys = [t.name, t.one].concat(t.kw || []);
      for (var i = 0; i < keys.length; i++) {
        var nk = norm(keys[i]);
        if (!nk) continue;
        if (nk.indexOf(nq) >= 0) sc += 14;
        for (var j = 0; j < toks.length; j++) {
          var nt = norm(toks[j]);
          if (nt.length >= 2 && nk.indexOf(nt) >= 0) sc += 5 + nt.length;
        }
      }
      if (sc > 0) out.push({ t: t, score: sc });
    });
    out.sort(function (a, b) { return b.score - a.score; });
    return out.filter(function (x) { return x.score >= 7; }).slice(0, 3);
  }

  /* ── 공통 조각 ── */
  function levelDots(level) {
    var n = Math.max(1, Math.min(5, Number(level) || 1));
    var s = '<span class="level" aria-label="중대도 ' + n + '/5">';
    for (var i = 1; i <= 5; i++) s += '<i class="' + (i <= n ? 'on' : '') + '"></i>';
    return s + '</span>';
  }
  function badgeHTML(verdict) {
    var v = VERD[verdict] || VERD.civil;
    return '<span class="badge ' + verdict + '"><span class="dot">' + v.dot + '</span>' + esc(v.label) + '</span>';
  }
  function lawRows(laws) {
    if (!laws || !laws.length) return '';
    return '<div class="lawbox">' + laws.map(function (l) {
      return '<div class="lawrow"><div class="lname">' + esc(l[0]) + '<span>' + esc(l[1]) + '</span></div><div class="ldesc">' + esc(l[2]) + '</div></div>';
    }).join('') + '</div>';
  }
  function bullets(arr, cls) {
    if (!arr || !arr.length) return '';
    return '<ul class="bullets ' + (cls || '') + '">' + arr.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
  }
  function linkButtons(semo, doc, typeId) {
    var h = '<div class="btn-row" style="flex-wrap:wrap">';
    h += '<a class="btn sm ghost" href="' + esc(semoLink(semo)) + '" target="_blank" rel="noopener">⚖️ 세모판에서 판례 찾기</a>';
    h += '<a class="btn sm ghost" href="' + esc(docLink(doc)) + '" target="_blank" rel="noopener">📝 서식왕에서 「' + esc(doc || '고소장') + '」</a>';
    h += '</div>';
    if (typeId && TYPE_BY_ID[typeId]) {
      h += '<div class="btn-row"><button type="button" class="btn sm" data-open-type="' + esc(typeId) + '">📚 연결된 범죄 유형 카드 보기</button></div>';
    }
    return h;
  }

  /* ── 결과 블록 (사례) ── */
  function judgeResultHTML(c, choice) {
    var v = VERD[c.verdict] || VERD.civil;
    var h = '';
    if (choice) {
      var ok = choice === c.verdict;
      h += '<div class="verdict-line ' + (ok ? 'ok' : 'bad') + '">' + (ok ? '✅ 정답입니다! 판결이 맞았어요.' : '❌ 아쉽지만 정답은 「' + esc((VERD[c.verdict] || {}).button || '') + '」입니다.') + '</div>';
    }
    h += '<div class="result-box ' + c.verdict + '" id="resultBox">';
    h += '<div class="result-top"><span class="stamp ' + c.verdict + '">' + esc(v.stamp) + '</span>' + badgeHTML(c.verdict) + '<span class="case-no" style="margin-left:auto">CASE #' + pad(c.no) + '</span></div>';
    h += '<div class="result-head">' + esc(c.headline) + '</div>';
    h += '<div class="reversal">↩ ' + esc(c.reversal) + '</div>';
    h += '<div class="reason">' + esc(c.reason) + '</div>';
    h += '<div class="subhead">🔎 갈리는 결정적 기준</div>' + bullets(c.criteria);
    h += '<div class="subhead">🛟 해결 방법</div><div class="action-box">' + esc(c.action) + '</div>';
    if (c.laws && c.laws.length) {
      h += '<div class="subhead">📜 법령 근거</div>' + lawRows(c.laws);
    }
    h += '<div class="subhead">🔗 더 찾아보기</div>' + linkButtons(c.semo, c.doc, c.typeId);
    h += '<div class="tiny muted mt10">법률 일반 기준에 따른 참고 판별이며, 구체적 사실관계에 따라 달라질 수 있습니다.</div>';
    h += '</div>';
    return h;
  }

  /* ── 검색 결과 (이게 범죄일까?) ── */
  function isitResultHTML(q) {
    q = String(q || '').trim();
    if (q.length < 2) return '';
    var res = searchCases(q);
    if (!res.length) {
      var ts = searchTypes(q);
      var h = '<div class="card pad mt14">';
      h += '<div class="row"><span class="badge ghost">🔎 검색 결과</span><span class="small muted">“' + esc(q) + '”에 딱 맞는 사례를 찾지 못했어요.</span></div>';
      h += '<div class="small muted mt10">상황을 조금 더 짧게 적어 보세요. 예: <button type="button" class="chip sm" data-chip-isit="빌려 간 돈 안 갚아요">빌려 간 돈</button> <button type="button" class="chip sm" data-chip-isit="단톡방에서 뒷담화">단톡방 뒷담화</button> <button type="button" class="chip sm" data-chip-isit="주운 폰 안 돌려줌">주운 폰</button></div>';
      if (ts.length) {
        h += '<div class="subhead">비슷한 범죄 유형</div><div class="type-list">' + ts.map(function (x) { return typeCardHTML(x.t); }).join('') + '</div>';
      }
      h += '<div class="tiny muted mt10">법률 일반 기준에 따른 참고 판별이며, 구체적 사실관계에 따라 달라질 수 있습니다.</div></div>';
      return h;
    }
    var top = res[0].c;
    var v = VERD[top.verdict] || VERD.civil;
    var h = '<div class="result-box ' + top.verdict + ' mt14">';
    h += '<div class="result-top"><span class="badge ' + top.verdict + '"><span class="dot">' + v.dot + '</span>' + esc(v.short) + '</span><span class="case-no" style="margin-left:auto">CASE #' + pad(top.no) + '</span></div>';
    h += '<div class="result-head">' + esc(top.headline) + '</div>';
    h += '<div class="reversal">↩ ' + esc(top.reversal) + '</div>';
    h += '<div class="btn-row"><button type="button" class="btn sm primary" data-open-case="' + top.id + '">기준·법령·대처법 보기</button><button type="button" class="btn sm" data-judge-case="' + top.id + '">⚖️ 판사처럼 판결해보기</button></div>';
    var others = res.slice(1).filter(function (x) { return x.score >= Math.max(22, res[0].score * 0.3); });
    if (others.length) {
      h += '<div class="subhead">비슷한 다른 사건</div><div class="case-list">';
      others.forEach(function (x) { h += caseCardHTML(x.c); });
      h += '</div>';
    }
    h += '<div class="tiny muted mt10">법률 일반 기준에 따른 참고 판별이며, 구체적 사실관계에 따라 달라질 수 있습니다.</div>';
    h += '</div>';
    return h;
  }

  /* ── 카드 HTML ── */
  function caseCardHTML(c, hideBadge) {
    var v = VERD[c.verdict] || VERD.civil;
    return '<button type="button" class="case-card" data-open-case="' + esc(c.id) + '">' +
      '<span class="case-mid"><span class="case-no">CASE #' + pad(c.no) + '</span>' +
      '<div class="case-title">' + esc(c.title) + '</div>' +
      '<div class="case-q">' + esc(c.q) + '</div></span>' +
      (hideBadge ? '' : badgeHTML(c.verdict)) +
      '</button>';
  }
  function typeCardHTML(t) {
    return '<button type="button" class="type-card" data-open-type="' + esc(t.id) + '">' +
      '<div class="type-top"><span class="case-no">FILE #' + pad(t._no) + '</span>' +
      '<span class="badge ghost">' + t._catEmoji + ' ' + esc(t._catName) + '</span></div>' +
      '<div class="type-name">' + esc(t.name) + '</div>' +
      '<div class="type-file">' + esc(t.file) + '</div>' +
      '<div class="type-bottom"><span class="type-pen">' + esc(t.penShort) + '</span>' + levelDots(t.level) + '</div>' +
      '</button>';
  }

  /* ── 홈 ── */
  function homeHTML() {
    var featured = ['c01', 'c13', 'c11'].map(function (id) { return CASE_BY_ID[id]; }).filter(Boolean);
    var solved = solvedCount();
    var h = '';
    h += '<header class="top-head"><div class="brand"><div class="brand-emblem">🚨</div><div><h1>범죄의 유형</h1><div class="sub">교통부터 살인까지 · 사건 파일 법률</div></div></div>' +
      '<div class="head-stat"><b>' + CATS.length + '</b>개 분야<br><b>' + TYPES.length + '</b>개 유형 · <b>' + CASES.length + '</b>선</div></header>';

    h += '<section class="card hero">';
    h += '<div class="hero-kicker">🤔 이게 범죄일까?</div>';
    h += '<h2>그 행동, 정말 범죄일까요?</h2>';
    h += '<p>“빌려 간 돈 안 갚아요”처럼 일상 표현 그대로 입력하세요. 사건 파일 30선에서 즉시 판별해 드립니다.</p>';
    h += '<form class="searchbar" id="homeSearchForm" autocomplete="off"><input id="homeSearch" type="search" enterkeyhint="search" placeholder="예: 중고거래 입금 후 잠수" aria-label="상황 검색"><button type="submit">판별</button></form>';
    h += '<div class="chip-row chips">' +
      ['빌려 간 돈 안 갚아요', '단톡방에서 뒷담화', '문 콕 하고 그냥 감', '주운 폰 안 돌려줌', '술김에 밀쳤어요', '계좌 대여'].map(function (q) {
        return '<button type="button" class="chip sm" data-chip-home="' + esc(q) + '">' + esc(q) + '</button>';
      }).join('') + '</div></section>';

    h += '<div class="entry-grid">';
    h += '<button type="button" class="entry amber" data-nav="isit"><span class="ico">🤔</span><span class="t">이게 범죄일까?</span><span class="d">일상 사례 30선<br>검색 즉시 3단계 판별</span><span class="arrow">→</span></button>';
    h += '<button type="button" class="entry crimson" data-nav="judge"><span class="ico">⚖️</span><span class="t">내가 판사라면?</span><span class="d">사건 해결 ' + solved + '/' + CASES.length + '<br>3지선다 판결 게임</span><span class="arrow">→</span></button>';
    h += '</div>';

    h += '<div class="section-title"><span class="em">📂</span>오늘의 사건 파일<button type="button" class="more" data-nav="isit">30선 모두 보기 →</button></div>';
    h += '<div class="case-list">' + featured.map(function (c) { return caseCardHTML(c); }).join('') + '</div>';

    h += '<div class="section-title"><span class="em">🗂️</span>9개 분야 · 교통부터 살인까지<button type="button" class="more" data-nav="types">전체 유형 →</button></div>';
    h += '<div class="cat-grid">' + CATS.map(function (c) {
      return '<button type="button" class="cat-card" data-cat="' + esc(c.key) + '" style="--c:' + esc(c.color) + '"><span class="ce">' + c.emoji + '</span><span class="cc">' + catCount(c.key) + '</span><span class="cn">' + esc(c.name) + '</span><span class="cd">' + esc(c.desc) + '</span></button>';
    }).join('') + '</div>';

    h += '<div class="notice">📌 <b>안내</b> — 모든 내용은 2026년 현행 법령을 바탕으로 한 일반 법률 상식이며, 폭력적·선정적 묘사나 범행 방법 안내는 담지 않습니다. 실제 사건은 구체적 사실관계와 변호사 상담에 따라 달라질 수 있습니다.</div>';
    h += footHTML();
    return h;
  }

  function footHTML() {
    return '<footer class="foot"><b>다온소프트 · 법률 참고용(법률 자문 아님)</b><br>법령은 2026년 현행 기준이며 개정될 수 있습니다.<br>피해·위험 상황에서는 112(경찰) · 119(구조) · 1366(성폭력·가정폭력 상담) · 109(자살예방)로 연락하세요.</footer>';
  }

  /* ── 범죄 유형 뷰 ── */
  function filterTypes() {
    var q = norm(S.typeQ);
    return TYPES.filter(function (t) {
      if (S.cat !== 'all' && t._cat !== S.cat) return false;
      if (!q) return true;
      var hay = norm((t.name || '') + (t.one || '') + (t.file || '') + (t.penShort || '') + (t.kw || []).join(' '));
      return hay.indexOf(q) >= 0 || tokensOf(S.typeQ).some(function (w) { return norm(w).length >= 2 && hay.indexOf(norm(w)) >= 0; });
    });
  }
  function renderTypeList() {
    var el = $('#typeList');
    if (!el) return;
    var list = filterTypes();
    el.innerHTML = list.length ? list.map(typeCardHTML).join('') : '<div class="empty">검색 결과가 없습니다.<br>다른 키워드로 찾아보세요.</div>';
    var cnt = $('#typeCount');
    if (cnt) cnt.textContent = list.length + '개';
  }
  function typesHTML() {
    var h = '';
    h += '<header class="top-head"><div class="brand"><div class="brand-emblem">📚</div><div><h1>범죄 유형</h1><div class="sub">교통부터 살인까지 ' + TYPES.length + '개 사건 파일</div></div></div></header>';
    h += '<form class="searchbar" id="typeForm" autocomplete="off"><input id="typeSearch" type="search" enterkeyhint="search" placeholder="유형·키워드 검색 (예: 음주운전, 횡령, 스토킹)" aria-label="유형 검색" value="' + esc(S.typeQ) + '"><button type="submit">검색</button></form>';
    h += '<div class="chip-row chips" id="catChips">';
    h += '<button type="button" class="chip' + (S.cat === 'all' ? ' on' : '') + '" data-cat="all">전체 ' + TYPES.length + '</button>';
    h += CATS.map(function (c) {
      return '<button type="button" class="chip' + (S.cat === c.key ? ' on' : '') + '" data-cat="' + esc(c.key) + '">' + c.emoji + ' ' + esc(c.name) + ' ' + catCount(c.key) + '</button>';
    }).join('') + '</div>';
    h += '<div class="row mt14" style="justify-content:space-between"><span class="small muted">사건 파일을 누르면 법령·법정형·성립 요건·대처법이 열립니다.</span><span class="small" id="typeCount" style="color:var(--amber);font-weight:700"></span></div>';
    h += '<div id="typeList" class="type-list mt10"></div>';
    h += footHTML();
    return h;
  }

  /* ── 이게 범죄일까? 뷰 ── */
  var SAMPLE_QUERIES = ['빌려 간 돈 안 갚아요', '단톡방에서 뒷담화', '문 콕 하고 그냥 감', '주운 폰 안 돌려줌', '술김에 밀쳤어요', '중고 거래 입금 후 잠수', '가게에서 그냥 나갔어요', '알바비 체불', '계좌 대여', '층간소음 보복'];
  function isitFiltersHTML() {
    var opts = [['all', '전체 ' + CASES.length], ['crime', '🔴 기소 가능 ' + CASES.filter(function (c) { return c.verdict === 'crime'; }).length], ['depends', '🟡 쟁점 다툼 ' + CASES.filter(function (c) { return c.verdict === 'depends'; }).length], ['civil', '🟢 민사 사안 ' + CASES.filter(function (c) { return c.verdict === 'civil'; }).length]];
    return opts.map(function (o) {
      return '<button type="button" class="chip' + (S.isitFilter === o[0] ? ' on' : '') + '" data-isit-filter="' + o[0] + '">' + esc(o[1]) + '</button>';
    }).join('');
  }
  function renderIsitList() {
    var el = $('#isitList');
    if (!el) return;
    var list = CASES.filter(function (c) { return S.isitFilter === 'all' || c.verdict === S.isitFilter; });
    el.innerHTML = list.map(function (c) { return caseCardHTML(c); }).join('');
    var f = $('#isitFilters');
    if (f) f.innerHTML = isitFiltersHTML();
  }
  function renderIsitResult() {
    var el = $('#isitResult');
    if (el) el.innerHTML = isitResultHTML(S.isitQ);
  }
  function isitHTML() {
    var h = '';
    h += '<header class="top-head"><div class="brand"><div class="brand-emblem">🤔</div><div><h1>이게 범죄일까?</h1><div class="sub">일상 행동 즉시 판별 · 헷갈리는 사례 30선</div></div></div></header>';
    h += '<section class="card pad">';
    h += '<p class="small muted">상황을 자연스럽게 그대로 적어 보세요. 3단계로 바로 판별하고, 열어서 「내가 판사라면?」처럼 판결도 해볼 수 있어요.</p>';
    h += '<form class="searchbar" id="isitForm" autocomplete="off"><input id="isitSearch" type="search" enterkeyhint="search" placeholder="예: 빌려 간 돈 안 갚아요" aria-label="상황 입력" value="' + esc(S.isitQ) + '"><button type="submit">판별</button></form>';
    h += '<div class="chip-row chips">' + SAMPLE_QUERIES.map(function (q) {
      return '<button type="button" class="chip sm" data-chip-isit="' + esc(q) + '">' + esc(q) + '</button>';
    }).join('') + '</div>';
    h += '<div class="tiny muted mt10">🔴 범죄 가능성 높음 · 🟡 상황에 따라 다름 · 🟢 보통 형사범죄 아님(민사/행정)</div>';
    h += '</section>';
    h += '<div id="isitResult">' + isitResultHTML(S.isitQ) + '</div>';
    h += '<div class="section-title"><span class="em">📂</span>많이 헷갈리는 일상 사례 <span class="muted small" style="margin-left:auto">' + CASES.length + '선</span></div>';
    h += '<div class="chip-row" id="isitFilters">' + isitFiltersHTML() + '</div>';
    h += '<div id="isitList" class="case-list mt10">' + CASES.filter(function (c) { return S.isitFilter === 'all' || c.verdict === S.isitFilter; }).map(function (c) { return caseCardHTML(c); }).join('') + '</div>';
    h += footHTML();
    return h;
  }

  /* ── 내가 판사라면? 뷰 ── */
  function judgeButtonsHTML() {
    return '<div class="judge-q">이 사건, 판사라면 어떻게 판결하시겠습니까?</div>' +
      '<div class="judge-btns">' +
      '<button type="button" class="judge-btn crime" data-judge="crime"><span class="em">🔴</span>' + esc((VERD.crime || {}).button || '범죄다!') + '</button>' +
      '<button type="button" class="judge-btn depends" data-judge="depends"><span class="em">🟡</span>' + esc((VERD.depends || {}).button || '상황에 따라!') + '</button>' +
      '<button type="button" class="judge-btn civil" data-judge="civil"><span class="em">🟢</span>' + esc((VERD.civil || {}).button || '민사·처벌 아님!') + '</button>' +
      '</div>' +
      '<button type="button" class="judge-skip" data-judge-skip="1">바로 정답 보기</button>';
  }
  function judgeHTML() {
    var solved = solvedCount();
    var correct = correctCount();
    var h = '';
    h += '<header class="top-head"><div class="brand"><div class="brand-emblem">⚖️</div><div><h1>내가 판사라면?</h1><div class="sub">사건 파일을 읽고 3지선다로 판결하세요</div></div></div></header>';

    h += '<section class="card pad">';
    h += '<div class="row" style="justify-content:space-between"><span class="small" style="font-weight:700;color:var(--amber)">사건 해결 ' + solved + ' / ' + CASES.length + '</span><button type="button" class="chip sm" data-reset-prog="1">기록 초기화</button></div>';
    h += '<div class="progress-wrap mt10"><div class="progress"><i style="width:' + Math.round(solved / Math.max(1, CASES.length) * 100) + '%"></i></div></div>';
    h += '<div class="stat-row"><div class="stat"><b>' + solved + '</b><span>해결한 사건</span></div><div class="stat"><b>' + correct + '</b><span>정답</span></div><div class="stat"><b>' + (Number(prog.streak) || 0) + '</b><span>연속 정답</span></div></div>';
    h += '<div class="dots">' + CASES.map(function (c, i) {
      var rec = prog.cases[c.id];
      var cls = 'qdot' + (rec ? (rec.ok ? ' ok' : ' bad') : '') + (S.judgeId === c.id ? ' current' : '');
      return '<button type="button" class="' + cls + '" data-select-judge="' + esc(c.id) + '" aria-label="CASE ' + pad(c.no) + '">' + (i + 1) + '</button>';
    }).join('') + '</div>';
    h += '</section>';

    if (solved >= CASES.length && (!S.judgeId || S.judgeId === null)) {
      var pct = Math.round(correct / Math.max(1, CASES.length) * 100);
      h += '<section class="card pad center mt14"><div style="font-size:38px">🎉</div><h2 style="font-size:19px;font-weight:800;margin-top:6px">30건 모두 판결 완료!</h2><p class="small muted mt6">정답률 ' + pct + '% · 최고 연속 정답 ' + (Number(prog.best) || 0) + '건</p><div class="btn-row"><button type="button" class="btn primary" data-reset-prog="1">다시 판결하기</button><button type="button" class="btn" data-nav="isit">사례 30선 보기</button></div></section>';
      h += footHTML();
      return h;
    }

    var c = CASE_BY_ID[S.judgeId] || CASES[0];
    if (!c) { h += '<div class="empty mt14">사례 데이터를 불러오지 못했습니다.</div>' + footHTML(); return h; }
    h += '<section class="card pad mt14">';
    h += '<div class="result-top"><span class="case-no">CASE #' + pad(c.no) + '</span><span class="badge ghost" style="margin-left:auto">' + esc(c.q) + '</span></div>';
    h += '<div class="sheet-title" style="font-size:19px;margin-top:8px">' + esc(c.title) + '</div>';
    h += '<p class="judge-scene">' + esc(c.scene) + '</p>';
    if (!S.judgeRevealed) {
      h += judgeButtonsHTML();
    } else {
      h += judgeResultHTML(c, S.judgeChoice);
      h += '<div class="btn-row"><button type="button" class="btn primary" data-next-judge="1">' + (solved >= CASES.length ? '결과 보기 →' : '다음 사건 →') + '</button></div>';
    }
    h += '</section>';
    h += footHTML();
    return h;
  }

  /* ── 시트(유형·사례 상세) ── */
  function typeSheetHTML(t) {
    var h = '';
    h += '<div class="sheet-title">' + esc(t.name) + '</div>';
    h += '<div class="sheet-file">' + esc(t.file) + '</div>';
    h += '<div class="story">' + esc(t.story) + '</div>';
    h += '<div class="subhead">📌 한 줄 정의</div><div class="reason">' + esc(t.one) + '</div>';
    h += '<div class="subhead">📜 공식 법령 · 조항</div><div class="row wrap" style="gap:6px"><span class="badge ghost">' + esc(t.cite) + '</span></div>' + lawRows(t.laws);
    h += '<div class="subhead">⚖️ 법정형</div><div class="penbox"><b>' + esc(t.penShort) + '</b><br>' + esc(t.pen) + '</div>';
    h += '<div class="kv-grid"><div class="kv"><div class="k">반의사불벌</div><div class="v">' + esc(t.bui) + '</div></div><div class="kv"><div class="k">미수 처벌</div><div class="v">' + esc(t.attempt) + '</div></div></div>';
    h += '<div class="subhead">🧩 성립 요건</div>' + bullets(t.elem);
    h += '<div class="subhead">🔍 주요 증거</div>' + bullets(t.ev);
    if (t.tip) h += '<div class="subhead">🛟 주의사항 · 대처법</div><div class="action-box">' + esc(t.tip) + '</div>';
    h += '<div class="subhead">🔗 판례 · 서식 연결</div>' + linkButtons(t.semo, t.doc, null);
    h += '<div class="notice">이 유형은 ' + t._catEmoji + ' ' + esc(t._catName) + ' · FILE #' + pad(t._no) + '. 법정형은 조문상 형량이며 실제 선고형은 양형에 따라 달라집니다. 법률 참고용 정보이며 법률 자문이 아닙니다.</div>';
    return h;
  }
  function caseSheetHTML(c, sh) {
    var h = '';
    h += '<div class="sheet-title">' + esc(c.title) + '</div>';
    h += '<div class="row wrap mt6"><span class="badge ghost">' + esc(c.q) + '</span>' + (sh.revealed ? badgeHTML(c.verdict) : '<span class="badge ghost">🤔 판결 전</span>') + '</div>';
    h += '<div class="story">' + esc(c.scene) + '</div>';
    if (!sh.revealed) {
      h += '<div class="judge-q">이 사건, 당신의 판결은?</div>' + judgeButtonsHTML().replace(/data-judge="/g, 'data-modal-judge="').replace(/data-judge-skip="1"/g, 'data-modal-skip="1"');
    } else {
      h += judgeResultHTML(c, sh.choice);
    }
    h += '<div class="notice">법률 일반 기준에 따른 참고 판별이며, 구체적 사실관계에 따라 달라질 수 있습니다. · 다온소프트 · 법률 참고용(법률 자문 아님)</div>';
    return h;
  }
  function renderSheet() {
    var sh = S.sheet;
    if (!sh) return;
    var body = $('#sheetBody');
    var kicker = $('#sheetKicker');
    if (sh.kind === 'type') {
      var t = TYPE_BY_ID[sh.id];
      if (!t) { closeSheet(); return; }
      kicker.textContent = 'CRIME FILE #' + pad(t._no) + ' · ' + t._catName;
      body.innerHTML = typeSheetHTML(t);
    } else if (sh.kind === 'case') {
      var c = CASE_BY_ID[sh.id];
      if (!c) { closeSheet(); return; }
      kicker.textContent = 'CASE #' + pad(c.no) + ' · 사건 파일';
      body.innerHTML = caseSheetHTML(c, sh);
    }
    body.scrollTop = sh.scrollResult ? (function () { var r = $('#resultBox'); return r ? Math.max(0, r.offsetTop - 70) : 0; })() : 0;
    sh.scrollResult = false;
  }
  function openTypeSheet(id) {
    if (!TYPE_BY_ID[id]) return;
    S.sheet = { kind: 'type', id: id };
    $('#sheet').hidden = false;
    document.body.style.overflow = 'hidden';
    renderSheet();
  }
  function openCaseSheet(id) {
    if (!CASE_BY_ID[id]) return;
    S.sheet = { kind: 'case', id: id, revealed: false, choice: null, scrollResult: false };
    $('#sheet').hidden = false;
    document.body.style.overflow = 'hidden';
    renderSheet();
  }
  function closeSheet() {
    var wasCase = !!(S.sheet && S.sheet.kind === 'case');
    S.sheet = null;
    $('#sheet').hidden = true;
    document.body.style.overflow = '';
    if (wasCase) render();
  }

  /* ── 렌더 ── */
  var tabEl = null;
  function renderTabs() {
    if (!tabEl) return;
    var tabs = [['home', '🏠', '홈'], ['isit', '🤔', '이게 범죄일까?'], ['judge', '⚖️', '판사라면?'], ['types', '📚', '범죄 유형']];
    tabEl.innerHTML = tabs.map(function (t) {
      return '<button type="button" class="tab' + (S.view === t[0] ? ' on' : '') + '" data-nav="' + t[0] + '"><span class="te">' + t[1] + '</span><span class="tl">' + t[2] + '</span></button>';
    }).join('');
  }
  function render() {
    var app = $('#app');
    if (!app) return;
    if (S.view === 'home') app.innerHTML = homeHTML();
    else if (S.view === 'types') { app.innerHTML = typesHTML(); renderTypeList(); }
    else if (S.view === 'isit') { app.innerHTML = isitHTML(); }
    else if (S.view === 'judge') { app.innerHTML = judgeHTML(); }
    else { app.innerHTML = homeHTML(); }
    renderTabs();
  }
  function navigate(view) {
    if (['home', 'isit', 'judge', 'types'].indexOf(view) < 0) return;
    S.view = view;
    if (view === 'judge' && !S.judgeId && solvedCount() < CASES.length) {
      var next = CASES.find(function (c) { return !prog.cases[c.id]; });
      if (next) { S.judgeId = next.id; }
    }
    window.scrollTo(0, 0);
    render();
  }
  function selectJudge(id) {
    if (!CASE_BY_ID[id]) return;
    S.judgeId = id;
    var rec = prog.cases[id];
    S.judgeRevealed = !!rec;
    S.judgeChoice = rec ? rec.choice : null;
    S.view = 'judge';
    window.scrollTo(0, 0);
    render();
  }
  function chooseJudge(choice) {
    var c = CASE_BY_ID[S.judgeId];
    if (!c || S.judgeRevealed) return;
    recordAnswer(c, choice);
    S.judgeChoice = choice;
    S.judgeRevealed = true;
    render();
    var r = $('#resultBox');
    if (r && r.scrollIntoView) { try { r.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { r.scrollIntoView(); } }
  }
  function skipJudge() {
    var c = CASE_BY_ID[S.judgeId];
    if (!c || S.judgeRevealed) return;
    S.judgeChoice = null;
    S.judgeRevealed = true;
    render();
  }
  function nextJudge() {
    var cur = CASE_BY_ID[S.judgeId];
    var start = cur ? CASES.indexOf(cur) : -1;
    var next = null;
    for (var step = 1; step <= CASES.length; step++) {
      var cand = CASES[(start + step) % CASES.length];
      if (!prog.cases[cand.id]) { next = cand; break; }
    }
    if (!next) {
      S.judgeId = null; S.judgeRevealed = false; S.judgeChoice = null;
      window.scrollTo(0, 0); render(); return;
    }
    S.judgeId = next.id; S.judgeRevealed = false; S.judgeChoice = null;
    window.scrollTo(0, 0); render();
  }

  /* ── 토스트 ── */
  var toastTimer = null;
  function toast(msg) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('on');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('on'); }, 2200);
  }

  /* ── 이벤트 ── */
  document.addEventListener('click', function (e) {
    var t = e.target;
    var el;
    if ((el = t.closest('[data-nav]'))) { navigate(el.getAttribute('data-nav')); return; }
    if ((el = t.closest('[data-close-sheet]'))) { closeSheet(); return; }
    if ((el = t.closest('#sheetClose'))) { closeSheet(); return; }
    if ((el = t.closest('[data-cat]'))) {
      var cat = el.getAttribute('data-cat');
      S.cat = cat;
      if (S.view !== 'types') { S.view = 'types'; window.scrollTo(0, 0); render(); }
      else {
        $$('#catChips .chip').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-cat') === cat); });
        renderTypeList();
      }
      return;
    }
    if ((el = t.closest('[data-open-type]'))) { openTypeSheet(el.getAttribute('data-open-type')); return; }
    if ((el = t.closest('[data-open-case]'))) { openCaseSheet(el.getAttribute('data-open-case')); return; }
    if ((el = t.closest('[data-judge-case]'))) { closeSheet(); selectJudge(el.getAttribute('data-judge-case')); return; }
    if ((el = t.closest('[data-chip-home]'))) {
      var q = el.getAttribute('data-chip-home');
      S.isitQ = q; S.view = 'isit'; window.scrollTo(0, 0); render(); return;
    }
    if ((el = t.closest('[data-chip-isit]'))) {
      var q2 = el.getAttribute('data-chip-isit');
      S.isitQ = q2;
      var inp = $('#isitSearch'); if (inp) inp.value = q2;
      renderIsitResult();
      var rr = $('#isitResult'); if (rr && rr.scrollIntoView) { try { rr.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e2) {} }
      return;
    }
    if ((el = t.closest('[data-isit-filter]'))) {
      S.isitFilter = el.getAttribute('data-isit-filter');
      renderIsitList();
      return;
    }
    if ((el = t.closest('[data-judge]'))) { chooseJudge(el.getAttribute('data-judge')); return; }
    if ((el = t.closest('[data-judge-skip]'))) { skipJudge(); return; }
    if ((el = t.closest('[data-next-judge]'))) { nextJudge(); return; }
    if ((el = t.closest('[data-select-judge]'))) { selectJudge(el.getAttribute('data-select-judge')); return; }
    if ((el = t.closest('[data-reset-prog]'))) {
      resetProg(); toast('판사 기록을 지웠어요.');
      var rr2 = $('#resultBox'); /* noop */
      return;
    }
    if ((el = t.closest('[data-modal-judge]'))) {
      if (!S.sheet || S.sheet.kind !== 'case' || S.sheet.revealed) return;
      var c = CASE_BY_ID[S.sheet.id];
      var choice = el.getAttribute('data-modal-judge');
      if (!c) return;
      recordAnswer(c, choice);
      S.sheet.choice = choice; S.sheet.revealed = true; S.sheet.scrollResult = true;
      renderSheet();
      if (S.view === 'judge' || S.view === 'home' || S.view === 'isit') {
        /* 목록 배지·홈 진행도는 시트를 닫을 때 반영 */
      }
      return;
    }
    if ((el = t.closest('[data-modal-skip]'))) {
      if (!S.sheet || S.sheet.kind !== 'case' || S.sheet.revealed) return;
      S.sheet.choice = null; S.sheet.revealed = true; S.sheet.scrollResult = true;
      renderSheet();
      return;
    }
  });

  document.addEventListener('input', function (e) {
    var t = e.target;
    if (!t || !t.id) return;
    if (t.id === 'typeSearch') { S.typeQ = t.value.trim(); renderTypeList(); }
    else if (t.id === 'isitSearch') {
      var v = t.value;
      clearTimeout(window.__isitT);
      window.__isitT = setTimeout(function () { S.isitQ = v.trim(); renderIsitResult(); }, 140);
    }
  });

  document.addEventListener('submit', function (e) {
    var f = e.target;
    if (!f || !f.id) return;
    if (f.id === 'homeSearchForm') {
      e.preventDefault();
      var inp = $('#homeSearch');
      var q = inp ? inp.value.trim() : '';
      S.isitQ = q; S.view = 'isit'; window.scrollTo(0, 0); render();
      return;
    }
    if (f.id === 'isitForm') {
      e.preventDefault();
      var inp2 = $('#isitSearch');
      S.isitQ = inp2 ? inp2.value.trim() : '';
      renderIsitResult();
      if (inp2) inp2.blur();
      var rr = $('#isitResult'); if (rr && rr.scrollIntoView) { try { rr.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e2) {} }
      return;
    }
    if (f.id === 'typeForm') {
      e.preventDefault();
      var inp3 = $('#typeSearch');
      S.typeQ = inp3 ? inp3.value.trim() : '';
      renderTypeList();
      if (inp3) inp3.blur();
      return;
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && S.sheet) closeSheet();
  });

  /* ── 시작 ── */
  function init() {
    tabEl = document.createElement('nav');
    tabEl.className = 'tabbar';
    tabEl.id = 'tabbar';
    tabEl.setAttribute('aria-label', '주요 메뉴');
    document.body.appendChild(tabEl);
    var firstUnsolved = CASES.find(function (c) { return !prog.cases[c.id]; });
    S.judgeId = firstUnsolved ? firstUnsolved.id : null;
    render();
    if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('./sw.js').catch(function () {});
      });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
