/* 일본어 여행회화 — app logic (vanilla, no build step) */
(function () {
  'use strict';

  var D = window.APP_DATA;
  if (!D || !D.phrases || !D.phrases.length) {
    document.querySelector('main').innerHTML = '<p class="empty">문장 데이터를 불러오지 못했어요.<br>data.js 파일을 확인해 주세요.</p>';
    return;
  }

  var CATS_ALL = D.categories;
  var ITEMS = D.phrases;
  var SETS = D.sets || {};
  var CAT = {};
  CATS_ALL.forEach(function (c) { CAT[c.id] = c; });
  var BY_ID = {};
  ITEMS.forEach(function (p) { BY_ID[p.id] = p; });
  var REPLY_COUNT = ITEMS.filter(function (p) { return p.reply_ja; }).length;
  function setOf(p) { return p.set || 'talk'; }
  function totals() {
    var t = {};
    Object.keys(SETS).forEach(function (k) { t[k] = 0; });
    ITEMS.forEach(function (p) { t[setOf(p)] = (t[setOf(p)] || 0) + 1; });
    return t;
  }
  var TOTALS = totals();
  var SCOPES = Object.keys(SETS).length ? Object.keys(SETS) : ['talk'];
  var scope = lsGet('jph.scope.v1', 'talk');
  if (SCOPES.indexOf(scope) < 0) scope = 'talk';

  /* ---------------- helpers ---------------- */
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (m) { return ESC[m]; }); }
  function tint(hex, a) {
    var n = parseInt(String(hex).replace('#', ''), 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }
  function shuffle(arr) {
    var a = arr.slice(), i, j, t;
    for (i = a.length - 1; i > 0; i--) { j = Math.floor(Math.random() * (i + 1)); t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  var ICON_PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.7c0-.9 1-1.4 1.7-.9l8.6 6.3c.6.4.6 1.4 0 1.8l-8.6 6.3c-.7.5-1.7 0-1.7-.9V5.7z"/></svg>';

  /* 1~20강 핵심 표현 강조 — 문장 안에서 패턴 문자열만 <mark> 로 감싼다.
     긴 문자열이 먼저 걸리게 길이 내림차순. 나머지는 한 글자씩 esc() 해서
     마크업이 섞여도 그대로 텍스트로만 나간다. */
  function hlTokens(list) {
    if (!Array.isArray(list)) return null;
    var arr = list.filter(function (t) { return typeof t === 'string' && t; });
    if (!arr.length) return null;
    arr.sort(function (a, b) { return b.length - a.length; });
    return arr;
  }
  function hlText(text, tokens) {
    var s = String(text == null ? '' : text);
    if (!tokens) return esc(s);
    var out = '', i = 0, n = s.length, j, hit, t;
    while (i < n) {
      hit = null;
      for (j = 0; j < tokens.length; j++) {
        t = tokens[j];
        if (s.substr(i, t.length) === t) { hit = t; break; }
      }
      if (hit) {
        out += '<mark class="hl-pattern">' + esc(hit) + '</mark>';
        i += hit.length;
      } else {
        out += esc(s.charAt(i));
        i += 1;
      }
    }
    return out;
  }

  /* ---------------- state ---------------- */
  var K = { mem: 'jph.mem.v1', star: 'jph.star.v1', speed: 'jph.speed.v1', scope: 'jph.scope.v1' };
  function lsGet(k, fb) { try { var v = localStorage.getItem(k); return v === null ? fb : JSON.parse(v); } catch (e) { return fb; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  function idSet(v) {
    var s = {};
    if (Array.isArray(v)) v.forEach(function (id) { if (typeof id === 'string' && BY_ID[id]) s[id] = 1; });
    return s;
  }
  var mem = idSet(lsGet(K.mem, []));
  var stars = idSet(lsGet(K.star, []));
  var speed = lsGet(K.speed, 1) === 0.8 ? 0.8 : 1;
  var cat = 'all';
  var query = '';
  var mode = 'list';
  var wordOpen = {};   // 기초 단어장 아코디언 펼침 상태
  var wordAll = false;  // 모두 펼치기
  var dayFilter = 0;    // 독학 1~20강: 보고 있는 Day (0=전체)

  var listView = $('#listView'), flashView = $('#flashView'), quizView = $('#quizView');
  var catsEl = $('#cats'), searchWrap = $('#searchWrap'), qInput = $('#q');
  var scopesEl = $('#scopes');
  var progFill = $('#progFill'), progText = $('#progText'), speedBtn = $('#speedBtn');
  var footStat = $('#footStat');

  function saveMem() { lsSet(K.mem, Object.keys(mem)); }
  function saveStars() { lsSet(K.star, Object.keys(stars)); }
  function memCount() {
    var n = 0;
    var ids = Object.keys(mem);
    for (var i = 0; i < ids.length; i++) {
      var it = BY_ID[ids[i]];
      if (it && setOf(it) === scope) n++;
    }
    return n;
  }
  function totalCount() { return TOTALS[scope] || 0; }
  function scopeCats() {
    return CATS_ALL.filter(function (c) { return (c.set || 'talk') === scope; });
  }
  function isWord(w) { return setOf(w) === 'word'; }

  /* ---------------- audio ---------------- */
  var audio = new Audio();
  audio.preload = 'none';
  var playingEl = null, curText = '', lastRate = 1;

  function stopPulse() {
    if (playingEl) { playingEl.classList.remove('is-playing'); playingEl = null; }
  }
  audio.addEventListener('ended', stopPulse);
  audio.addEventListener('playing', function () { try { audio.playbackRate = lastRate; } catch (e) {} });
  audio.addEventListener('error', function () { stopPulse(); speak(); });

  function speak() {
    if (!curText || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(curText);
      u.lang = 'ja-JP';
      u.rate = lastRate;
      window.speechSynthesis.speak(u);
    } catch (e) {}
  }

  function playAudio(id, text, rate, btn) {
    curText = text || '';
    lastRate = rate || speed;
    if (btn) { stopPulse(); playingEl = btn; btn.classList.add('is-playing'); }
    try { audio.pause(); } catch (e) {}
    audio.src = 'audio/' + id + '.mp3';
    try { audio.playbackRate = lastRate; } catch (e) {}
    var pr = audio.play();
    if (pr && typeof pr.catch === 'function') {
      pr.catch(function () { stopPulse(); speak(); });
    }
  }
  function playPhrase(p, rate, btn) {
    if (!p) return;
    playAudio(p.id, p.say || p.ja, rate, btn);
  }
  function playReply(p, rate, btn) {
    if (!p || !p.reply_ja) return;
    playAudio(p.id + '-reply', p.reply_ja, rate, btn);
  }
  function playExample(p, rate, btn) {
    if (!p || !p.ex_ja) return;
    playAudio(p.id + '-ex', p.ex_say || p.ex_ja, rate, btn);
  }

  /* ---------------- filter ---------------- */
  function filtered() {
    var qq = query.trim().toLowerCase();
    return ITEMS.filter(function (p) {
      if (setOf(p) !== scope) return false;
      if (scope === 'step' && dayFilter && p.lesson !== dayFilter) return false;
      if (cat === 'star') { if (!stars[p.id]) return false; }
      else if (cat !== 'all' && p.cat !== cat) return false;
      if (!qq) return true;
      var hay = [p.ko, p.ja, p.kana, p.pron, p.tip || '', p.form || '', p.reply_ko || '', p.reply_ja || '', p.reply_pron || '',
        p.ex_ja || '', p.ex_kana || '', p.ex_ko || ''].join(' ').toLowerCase();
      return hay.indexOf(qq) >= 0;
    });
  }

  /* ---------------- chrome ---------------- */
  function updateProgress() {
    var n = memCount(), total = totalCount();
    progFill.style.width = (total ? (n / total) * 100 : 0) + '%';
    progText.textContent = n + ' / ' + total + (scope === 'word' ? ' 외움' : ' 외움');
  }

  function updateFoot() {
    if (scope === 'word') {
      footStat.textContent = '단어 ' + TOTALS.word + '개 · 카테고리 ' + scopeCats().length + '개 · 음성 ' +
        (TOTALS.word + REPLY_COUNT) + '개 · 남성 음성(Keita)';
    } else if (scope === 'step') {
      footStat.textContent = '문형 ' + TOTALS.step + '개 · Step ' + scopeCats().length + '개 · Day 01~20 · 음성 ' +
        (TOTALS.step * 2) + '개 · 남성 음성(Keita)';
    } else {
      footStat.textContent = '문장 ' + TOTALS.talk + '개 · 음성 ' + (TOTALS.talk + REPLY_COUNT) + '개 · 남성 음성(Keita)';
    }
  }

  function paintScope() {
    if (scopesEl) {
      $$('button', scopesEl).forEach(function (b) {
        var on = b.getAttribute('data-scope') === scope;
        b.classList.toggle('on', on);
        b.setAttribute('aria-selected', String(on));
        var nEl = b.querySelector('.n');
        var key = b.getAttribute('data-scope');
        if (nEl && TOTALS[key] != null) nEl.textContent = TOTALS[key];
      });
    }
    var sub = SETS[scope] && SETS[scope].subtitle;
    if (sub) $('#appSub').textContent = sub;
    document.body.classList.toggle('word-scope', scope === 'word');
    document.body.classList.toggle('step-scope', scope === 'step');
  }

  function paintSpeed() {
    speedBtn.textContent = speed === 1 ? '1.0x' : '0.8x';
    speedBtn.classList.toggle('slow', speed !== 1);
    speedBtn.setAttribute('aria-label', speed === 1 ? '기본 속도 1.0배 (누르면 0.8배)' : '천천히 0.8배 (누르면 기본 속도)');
  }

  function chipHTML(id, icon, name, color, n) {
    return '<button type="button" class="chip' + (cat === id ? ' on' : '') + '" data-cat="' + id + '"' +
      ' style="--c-18:' + tint(color, .18) + ';--c-30:' + tint(color, .3) + ';--c-45:' + tint(color, .45) + ';--c-60:' + tint(color, .6) + '">' +
      '<span aria-hidden="true">' + icon + '</span>' + esc(name) +
      '<span class="n">' + n + '</span></button>';
  }

  function renderCats() {
    var parts = [chipHTML('all', '📚', '전체', '#2EE6A8', totalCount())];
    var starN = Object.keys(stars).filter(function (id) {
      return BY_ID[id] && setOf(BY_ID[id]) === scope;
    }).length;
    parts.push(chipHTML('star', '★', '즐겨찾기', '#FFB020', starN));
    scopeCats().forEach(function (c) {
      var n = ITEMS.filter(function (p) { return p.cat === c.id; }).length;
      parts.push(chipHTML(c.id, c.icon, c.name, c.color, n));
    });
    catsEl.innerHTML = parts.join('');
  }

  function emptyHTML(msg) {
    return '<p class="empty">' + (msg || '이 조건에 맞는 문장이 없어요.<br>다른 카테고리나 검색어로 찾아보세요.') + '</p>';
  }

  /* ---------------- card ---------------- */
  function cardHTML(p) {
    var c = CAT[p.cat] || { icon: '・', name: p.cat, color: '#2EE6A8' };
    var isMem = !!mem[p.id], isStar = !!stars[p.id];
    var isListen = p.cat === 'listen';
    var lvlClass = isListen ? 'lvl-listen' : (p.level === 'casual' ? 'lvl-casual' : 'b-lvl');
    var lvlText = isListen ? '👂 듣기' : (p.level === 'casual' ? '반말·캐주얼' : '존댓말');
    var catBadgeLabel = isListen ? '상대가 하는 말' : (c.icon + ' ' + esc(c.name));

    return '<article class="card' + (isMem ? ' is-mem' : '') + '" data-id="' + p.id + '"' +
      ' style="--c:' + c.color + ';--c-10:' + tint(c.color, .1) + ';--c-30:' + tint(c.color, .3) +
      ';--c-45:' + tint(c.color, .45) + ';--c-60:' + tint(c.color, .6) + '">' +
      '<div class="card-head">' +
        '<span class="badge ' + lvlClass + '">' + lvlText + '</span>' +
        '<span class="badge b-cat">' + catBadgeLabel + '</span>' +
        '<span class="grow"></span>' +
        '<button type="button" class="icon-btn star' + (isStar ? ' on' : '') + '" data-act="star" aria-pressed="' + isStar + '" aria-label="즐겨찾기">' + (isStar ? '★' : '☆') + '</button>' +
        '<button type="button" class="mem-btn' + (isMem ? ' on' : '') + '" data-act="mem" aria-pressed="' + isMem + '">' + (isMem ? '외움 ✓' : '외웠어요') + '</button>' +
      '</div>' +
      '<p class="ko" lang="ko">' + esc(p.ko) + '</p>' +
      '<div class="ja-row">' +
        '<p class="ja" lang="ja">' + esc(p.ja) + '</p>' +
        '<button type="button" class="play" data-act="play" aria-label="재생">' + ICON_PLAY + '</button>' +
      '</div>' +
      '<p class="kana" lang="ja">' + esc(p.kana) + '</p>' +
      '<div class="pron-row">' +
        '<span class="pron" lang="ko">' + esc(p.pron) + '</span>' +
        '<button type="button" class="slow-btn" data-act="slow" aria-label="천천히 재생">🐢 천천히</button>' +
      '</div>' +
      (p.reply_ja ? '<div class="reply">' +
        '<div class="reply-top"><span class="reply-label">↩ 이렇게 답해요</span><span class="r-pron" lang="ko">' + esc(p.reply_pron || '') + '</span></div>' +
        '<p class="r-ko" lang="ko">' + esc(p.reply_ko || '') + '</p>' +
        '<div class="r-ja-row"><p class="r-ja" lang="ja">' + esc(p.reply_ja) + '</p>' +
        '<button type="button" class="play small" data-act="play-reply" aria-label="답변 재생">' + ICON_PLAY + '</button></div>' +
        '<p class="r-kana" lang="ja">' + esc(p.reply_kana || '') + '</p>' +
      '</div>' : '') +
      (p.tip ? '<p class="tip" lang="ko">💡 ' + esc(p.tip) + '</p>' : '') +
      '</article>';
  }

  /* ---------------- list ---------------- */
  function groups() {
    var items = filtered();
    var out = [];
    if (cat === 'all' || cat === 'star') {
      scopeCats().forEach(function (c) {
        var arr = items.filter(function (p) { return p.cat === c.id; });
        if (arr.length) out.push({ cat: c, items: arr });
      });
    } else if (CAT[cat]) {
      out.push({ cat: CAT[cat], items: items });
    }
    return out;
  }

  /* ---------------- 기초 단어장 ---------------- */
  function wordRowHTML(w) {
    var isMem = !!mem[w.id], isStar = !!stars[w.id];
    return '<div class="wrow' + (isMem ? ' is-mem' : '') + '" data-id="' + w.id + '" data-act="play"' +
      ' role="button" tabindex="0" aria-label="' + esc(w.ko) + ' 발음 듣기">' +
      '<span class="wplay" aria-hidden="true">' + ICON_PLAY + '</span>' +
      '<div class="wbody">' +
        '<div class="wja-row"><span class="wja" lang="ja">' + esc(w.ja) + '</span>' +
        (w.kana && w.kana !== w.ja ? '<span class="wkana" lang="ja">' + esc(w.kana) + '</span>' : '') + '</div>' +
        '<div class="wmeta"><span class="wko" lang="ko">' + esc(w.ko) + '</span>' +
        '<span class="wpron" lang="ko">' + esc(w.pron) + '</span></div>' +
        (w.tip ? '<p class="wtip" lang="ko">' + esc(w.tip) + '</p>' : '') +
      '</div>' +
      '<span class="wtools">' +
        '<button type="button" class="wbtn wstar' + (isStar ? ' on' : '') + '" data-act="star" aria-pressed="' + isStar + '" aria-label="즐겨찾기">' + (isStar ? '★' : '☆') + '</button>' +
        '<button type="button" class="wbtn wmem' + (isMem ? ' on' : '') + '" data-act="mem" aria-pressed="' + isMem + '" aria-label="외웠어요">' + (isMem ? '✓' : '○') + '</button>' +
      '</span>' +
    '</div>';
  }

  function isOpen(cid) {
    if (query.trim()) return true;
    if (wordAll) return true;
    if (cat === 'star') return true;
    if (cat !== 'all') return cid === cat;
    return !!wordOpen[cid];
  }

  function wordTipHTML() {
    return '<aside class="warn-card">' +
      '<p class="warn-head">⚠️ 동음이어 주의</p>' +
      '<ul>' +
        '<li><b>はな</b> 하나 — 코(<span lang="ja">鼻</span>) / 꽃(<span lang="ja">花</span>)</li>' +
        '<li><b>は</b> 하 — 이빨(<span lang="ja">歯</span>) / 잎(<span lang="ja">葉</span>)</li>' +
        '<li><b>あめ</b> 아메 — 비(<span lang="ja">雨</span>) / 사탕(<span lang="ja">飴</span>)</li>' +
        '<li><b>おじさん</b> 오지상 삼촌 vs <b>おじいさん</b> 오지이상 할아버지 — 「い」를 길게</li>' +
        '<li><b>おばさん</b> 오바상 이모 vs <b>おばあさん</b> 오바아상 할머니 — 「あ」를 길게</li>' +
      '</ul></aside>';
  }

  function renderWordList() {
    var items = filtered();
    if (!items.length) {
      listView.innerHTML = emptyHTML(cat === 'star' && !query
        ? '즐겨찾기한 단어가 아직 없어요.<br>단어 오른쪽 ☆ 를 눌러 담아두면 여기 모여요.'
        : '이 조건에 맞는 단어가 없어요.<br>다른 카테고리나 검색어로 찾아보세요.');
      return;
    }
    var html = '';
    if (cat === 'all' && !query.trim()) html += wordTipHTML();
    html += '<div class="w-toolbar"><span>카테고리 ' + groups().length + '개 · 단어 ' + items.length + '개</span>' +
      '<button type="button" class="w-all" data-act="w-all">' + (wordAll ? '모두 접기' : '모두 펼치기') + '</button></div>';
    html += groups().map(function (g) {
      var all = ITEMS.filter(function (p) { return p.cat === g.cat.id; });
      var n = all.filter(function (p) { return mem[p.id]; }).length;
      var open = isOpen(g.cat.id);
      return '<section class="group wgroup' + (open ? ' open' : '') + '" style="--c:' + g.cat.color +
        ';--c-10:' + tint(g.cat.color, .1) + ';--c-30:' + tint(g.cat.color, .3) + ';--c-45:' + tint(g.cat.color, .45) + '">' +
        '<button type="button" class="wgroup-head" data-act="wgroup" data-gcat="' + g.cat.id + '" aria-expanded="' + open + '">' +
          '<span class="g-icon" aria-hidden="true">' + g.cat.icon + '</span>' +
          '<h2>' + esc(g.cat.name) + '</h2>' +
          '<span class="g-count" data-gcount="' + g.cat.id + '">' + n + '/' + all.length + '</span>' +
          '<span class="chev" aria-hidden="true">⌄</span>' +
        '</button>' +
        (open ? '<div class="wlist">' + g.items.map(wordRowHTML).join('') + '</div>' : '') +
      '</section>';
    }).join('');
    listView.innerHTML = html;
  }

  /* ---------------- 독학 일본어 첫걸음 1~20강 ---------------- */
  var ROADMAP = [
    [1, '히라가나 외우기'],
    [2, '가타카나 외우기'],
    [3, '인사 표현 익히기'],
    [4, '저는 박미애입니다 — 명사 です·こそあど·の'],
    [5, '고양이 사료는 없습니까? — あります·います'],
    [6, '제 꿈은 축구 선수였습니다 — 부정·과거'],
    [7, '가방 매장은 4층입니다 — 숫자·시간·요일'],
    [8, '생일은 4월 24일입니다 — 날짜·나이·で'],
    [9, '별로 맛이 없습니다 — い형용사'],
    [10, '아유미 씨는 요리를 잘하네요 — な형용사·비교'],
    [11, '인터넷으로 뉴스를 봅니다 — 동사 ます형'],
    [12, '밤늦게까지 리포트를 썼습니다 — 과거·권유'],
    [13, '중간 점검 복습문제'],
    [14, '아침밥을 먹고 나서 회사에 갑니다 — て형'],
    [15, '일본에 가려고 생각하고 있습니다 — 예정·희망'],
    [16, '큰 소리로 읽어 주시겠어요? — 부탁'],
    [17, '중국에 간 적이 있습니다 — 가능·경험'],
    [18, '차를 주차해도 됩니까? — 허가·금지'],
    [19, '회사에 가야 합니다 — 의무·ない형'],
    [20, '최종 확인 복습문제']
  ];

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function roadmapHTML() {
    var rows = ROADMAP.map(function (r) {
      var list = ITEMS.filter(function (p) { return setOf(p) === 'step' && p.lesson === r[0]; });
      var n = list.length;
      var steps = [];
      list.forEach(function (p) {
        var s = parseInt(String(p.cat).replace('s', ''), 10);
        if (steps.indexOf(s) < 0) steps.push(s);
      });
      steps.sort(function (a, b) { return a - b; });
      return '<button type="button" class="rmrow' + (dayFilter === r[0] ? ' on' : '') + '"' +
        ' data-act="set-day" data-day="' + r[0] + '"' + (n ? '' : ' disabled') + '>' +
        '<span class="d">Day ' + pad2(r[0]) + '</span>' +
        '<span class="t">' + esc(r[1]) + '</span>' +
        '<span class="n">' + (n ? n + '문형' + (steps.length ? ' · Step ' + steps.join('·') : '') : '복습') + '</span>' +
      '</button>';
    }).join('');
    return '<details class="roadmap">' +
      '<summary>📅 20일 로드맵 · 강별로 보기 <span class="rm-sum">Day 01~20</span></summary>' +
      '<div class="rmlist">' + rows + '</div>' +
      '<p class="rmnote">유튜브 <a href="https://www.youtube.com/playlist?list=PLoqLIzk63qWEM83r5BLuz73H4XfJyRcqq" target="_blank" rel="noopener">나혼자 끝내는 독학 [일본어] 첫걸음</a> 본강의 Day 01~19 + 복습(Day 13·20) 기준. 강 이름을 누르면 그 Day 문형만 보여요.</p>' +
      '</details>';
  }

  function stepCardHTML(p) {
    var c = CAT[p.cat] || { icon: '・', name: p.cat, color: '#2EE6A8' };
    var isMem = !!mem[p.id], isStar = !!stars[p.id];
    var stepNo = parseInt(String(p.cat).replace('s', ''), 10);
    var lesson = p.lesson + '강' + (p.page ? ' · ' + p.page : '');
    var hl = hlTokens(p.hl), hlk = hlTokens(p.hlk);
    return '<article class="card pcard' + (isMem ? ' is-mem' : '') + '" data-id="' + p.id + '"' +
      ' style="--c:' + c.color + ';--c-10:' + tint(c.color, .1) + ';--c-30:' + tint(c.color, .3) +
      ';--c-45:' + tint(c.color, .45) + ';--c-60:' + tint(c.color, .6) + '">' +
      '<div class="card-head">' +
        '<span class="badge b-lesson">' + lesson + '</span>' +
        '<span class="badge b-cat">' + c.icon + ' Step ' + stepNo + '</span>' +
        '<span class="grow"></span>' +
        '<button type="button" class="icon-btn star' + (isStar ? ' on' : '') + '" data-act="star" aria-pressed="' + isStar + '" aria-label="즐겨찾기">' + (isStar ? '★' : '☆') + '</button>' +
        '<button type="button" class="mem-btn' + (isMem ? ' on' : '') + '" data-act="mem" aria-pressed="' + isMem + '">' + (isMem ? '외움 ✓' : '외웠어요') + '</button>' +
      '</div>' +
      coreHTML(p) +
      '<div class="ja-row">' +
        '<p class="ja sm" lang="ja">' + hlText(p.ja, hl) + '</p>' +
        '<button type="button" class="play" data-act="play" aria-label="모범 문장 재생">' + ICON_PLAY + '</button>' +
      '</div>' +
      '<p class="kana" lang="ja">' + hlText(p.kana, hl) + '</p>' +
      '<div class="pron-row">' +
        '<span class="pron" lang="ko">' + hlText(p.pron, hlk) + '</span>' +
        '<button type="button" class="slow-btn" data-act="slow" aria-label="천천히 재생">🐢 천천히</button>' +
      '</div>' +
      '<div class="reply">' +
        '<div class="reply-top"><span class="reply-label">🍶 후쿠오카 예문</span>' +
        '<span class="r-pron" lang="ko">' + hlText(p.ex_pron || '', hlk) + '</span></div>' +
        '<p class="r-ko" lang="ko">' + esc(p.ex_ko || '') + '</p>' +
        '<div class="r-ja-row"><p class="r-ja" lang="ja">' + hlText(p.ex_ja, hl) + '</p>' +
        '<button type="button" class="play small" data-act="play-ex" aria-label="예문 재생">' + ICON_PLAY + '</button></div>' +
        '<p class="r-kana" lang="ja">' + hlText(p.ex_kana || '', hl) + '</p>' +
      '</div>' +
      (p.tip ? '<p class="tip" lang="ko">💡 ' + esc(p.tip) + '</p>' : '') +
      '</article>';
  }

  /* 카드 상단의 핵심 표현 배지 — 문형 + 붙이는 규칙 + 뜻 */
  function coreHTML(p) {
    return '<div class="core">' +
      '<div class="core-top"><span class="core-tag">핵심 표현</span>' +
        '<span class="pat" lang="ja">' + esc(p.form) + '</span></div>' +
      (p.rule ? '<p class="core-rule" lang="ko">' + esc(p.rule) + '</p>' : '') +
      '<p class="pko" lang="ko">' + esc(p.ko) + '</p>' +
      '</div>';
  }

  /* Step 헤더 아래 핵심 표현 칩 줄 */
  function coreChipsHTML(list) {
    var seen = {}, chips = [];
    list.forEach(function (p) {
      var f = String(p.form || '').trim();
      if (!f || seen[f]) return;
      seen[f] = 1;
      chips.push('<span class="cchip" lang="ja">' + esc(f) + '</span>');
    });
    if (!chips.length) return '';
    return '<div class="core-chips" aria-label="이 Step 핵심 표현">' +
      '<span class="cc-lead">핵심</span>' + chips.join('') + '</div>';
  }

  function renderStepList() {
    var items = filtered();
    var html = '';
    if (cat === 'all' && !query.trim()) html += roadmapHTML();
    if (dayFilter) {
      html += '<div class="daybar"><span>Day ' + pad2(dayFilter) + ' 문형만 보는 중</span>' +
        '<button type="button" data-act="clear-day">전체 보기</button></div>';
    }
    if (!items.length) {
      listView.innerHTML = html + emptyHTML('이 조건에 맞는 문형이 없어요.<br>다른 Step이나 검색어로 찾아보세요.');
      return;
    }
    html += '<div class="w-toolbar"><span>Step ' + groups().length + '개 · 문형 ' + items.length + '개</span></div>';
    html += groups().map(function (g) {
      var all = ITEMS.filter(function (p) { return p.cat === g.cat.id; });
      var n = all.filter(function (p) { return mem[p.id]; }).length;
      var days = [];
      all.forEach(function (p) { if (days.indexOf(p.lesson) < 0) days.push(p.lesson); });
      days.sort(function (a, b) { return a - b; });
      return '<section class="group" style="--c:' + g.cat.color + '">' +
        '<div class="group-head">' +
          '<span class="g-icon" aria-hidden="true">' + g.cat.icon + '</span>' +
          '<h2>' + esc(g.cat.name) + '</h2>' +
          '<span class="g-count" data-gcount="' + g.cat.id + '">' + n + '/' + all.length + ' 외움</span>' +
        '</div>' +
        '<p class="group-desc">' + esc(g.cat.desc || '') +
          (days.length ? ' · ' + days.map(function (d) { return d + '강'; }).join('·') : '') + '</p>' +
        coreChipsHTML(all) +
        g.items.map(stepCardHTML).join('') +
      '</section>';
    }).join('');
    listView.innerHTML = html;
  }

  function renderList() {
    if (scope === 'word') { renderWordList(); updateGroupCounts(); return; }
    if (scope === 'step') { renderStepList(); updateGroupCounts(); return; }
    if (!filtered().length) {
      listView.innerHTML = emptyHTML(cat === 'star' && !query ? '즐겨찾기한 문장이 아직 없어요.<br>카드 오른쪽 ☆ 를 눌러 담아두면 여기 모여요.' : '');
      updateGroupCounts();
      return;
    }
    var html = groups().map(function (g) {
      var all = ITEMS.filter(function (p) { return p.cat === g.cat.id; });
      var n = all.filter(function (p) { return mem[p.id]; }).length;
      var desc = (g.cat.id === 'listen')
        ? '점원·현지인이 먼저 건네는 말이에요. 아래 “이렇게 답해요”까지 같이 익히면 대화가 이어져요.'
        : (g.cat.desc || '');
      return '<section class="group" style="--c:' + g.cat.color + '">' +
        '<div class="group-head">' +
          '<span class="g-icon" aria-hidden="true">' + g.cat.icon + '</span>' +
          '<h2>' + esc(g.cat.name) + '</h2>' +
          '<span class="g-count" data-gcount="' + g.cat.id + '">' + n + '/' + all.length + ' 외움</span>' +
        '</div>' +
        (desc && !query ? '<p class="group-desc">' + esc(desc) + '</p>' : '') +
        g.items.map(cardHTML).join('') +
      '</section>';
    }).join('');
    listView.innerHTML = html;
  }

  function updateGroupCounts() {
    $$('[data-gcount]', listView).forEach(function (el) {
      var cid = el.getAttribute('data-gcount');
      var all = ITEMS.filter(function (p) { return p.cat === cid; });
      var n = all.filter(function (p) { return mem[p.id]; }).length;
      el.textContent = scope === 'word' ? (n + '/' + all.length) : (n + '/' + all.length + ' 외움');
    });
  }

  function paintCard(id) {
    var card = listView.querySelector('.card[data-id="' + id + '"], .wrow[data-id="' + id + '"]');
    if (!card) return;
    if (card.classList.contains('wrow')) {
      var won = !!mem[id];
      card.classList.toggle('is-mem', won);
      var wb = card.querySelector('.wmem');
      if (wb) {
        wb.classList.toggle('on', won);
        wb.textContent = won ? '✓' : '○';
        wb.setAttribute('aria-pressed', String(won));
      }
      return;
    }
    var on = !!mem[id];
    card.classList.toggle('is-mem', on);
    var btn = card.querySelector('.mem-btn');
    if (btn) {
      btn.classList.toggle('on', on);
      btn.textContent = on ? '외움 ✓' : '외웠어요';
      btn.setAttribute('aria-pressed', String(on));
    }
  }

  function toggleMem(id) {
    if (!id) return;
    if (mem[id]) delete mem[id]; else mem[id] = 1;
    saveMem();
    paintCard(id);
    updateProgress();
    updateGroupCounts();
  }

  function toggleStar(id) {
    if (!id) return;
    if (stars[id]) delete stars[id]; else stars[id] = 1;
    saveStars();
    var card = listView.querySelector('.card[data-id="' + id + '"], .wrow[data-id="' + id + '"]');
    if (card) {
      var b = card.querySelector('.star, .wstar');
      if (b) {
        var on = !!stars[id];
        b.classList.toggle('on', on);
        b.textContent = on ? '★' : '☆';
        b.setAttribute('aria-pressed', String(on));
      }
    }
    renderCats();
    if (cat === 'star') renderList();
  }

  /* ---------------- flashcard ---------------- */
  var flash = { deck: [], i: 0, revealed: false, excludeMem: false, done: false, known: 0, unknown: 0 };

  function openFlash() {
    var items = filtered();
    if (flash.excludeMem) items = items.filter(function (p) { return !mem[p.id]; });
    flash.deck = shuffle(items);
    flash.i = 0; flash.revealed = false; flash.done = false; flash.known = 0; flash.unknown = 0;
    renderFlash();
  }

  function flashBackHTML(p) {
    var hl = hlTokens(p.hl), hlk = hlTokens(p.hlk);
    return '<div class="fc-back">' +
      '<p class="ja" lang="ja">' + hlText(p.ja, hl) + '</p>' +
      (p.kana && p.kana !== p.ja ? '<p class="kana" lang="ja">' + hlText(p.kana, hl) + '</p>' : '') +
      '<div class="pron-row"><span class="pron" lang="ko">' + hlText(p.pron, hlk) + '</span></div>' +
      (p.reply_ja ? '<div class="reply"><div class="reply-top"><span class="reply-label">↩ 이렇게 답해요</span>' +
        '<span class="r-pron" lang="ko">' + esc(p.reply_pron || '') + '</span></div>' +
        '<p class="r-ja" lang="ja">' + esc(p.reply_ja) + '</p><p class="r-kana" lang="ja">' + esc(p.reply_kana || '') + '</p></div>' : '') +
      '</div>';
  }

  function renderFlash() {
    if (!flash.deck.length) {
      flashView.innerHTML = emptyHTML(flash.excludeMem
        ? '이 카테고리는 다 외웠어요! 🎉<br>“외운 카드 빼기”를 끄면 다시 볼 수 있어요.'
        : '');
      return;
    }
    if (flash.done) {
      flashView.innerHTML = '<div class="fc-toolbar"><span class="fc-count">한 바퀴 완료</span><span class="grow"></span>' +
        '<button type="button" class="fc-shuffle" data-act="fc-restart">↻ 다시</button></div>' +
        '<div class="fc-card revealed" style="min-height:220px">' +
        '<p class="fc-ask">이번 판 결과</p>' +
        '<p class="fc-ko">외웠어요 ' + flash.known + '개<br>복습할 것 ' + flash.unknown + '개</p>' +
        '<p class="fc-hint">외운 카드는 목록에서 초록 테두리로 표시돼요.</p></div>' +
        '<div class="fc-actions" style="grid-template-columns:1fr 1fr">' +
        '<button type="button" data-act="fc-restart">다시 하기</button>' +
        '<button type="button" class="fc-play" data-act="fc-to-list">목록으로</button></div>';
      return;
    }
    var p = flash.deck[flash.i];
    var c = CAT[p.cat] || { icon: '・', name: p.cat, color: '#2EE6A8' };
    flashView.innerHTML =
      '<div class="fc-toolbar">' +
        '<span class="fc-count">' + (flash.i + 1) + ' / ' + flash.deck.length + '</span>' +
        '<span class="grow"></span>' +
        '<label><input type="checkbox" id="exMem"' + (flash.excludeMem ? ' checked' : '') + '> 외운 카드 빼기</label>' +
        '<button type="button" class="fc-shuffle" data-act="fc-shuffle" aria-label="카드 섞기">↻ 섞기</button>' +
      '</div>' +
      '<div class="fc-card' + (flash.revealed ? ' revealed' : '') + '" data-act="fc-flip" tabindex="0" role="button" aria-label="카드 뒤집기">' +
        '<span class="badge b-cat" style="--c:' + c.color + ';--c-10:' + tint(c.color, .12) + ';--c-30:' + tint(c.color, .35) + '">' + c.icon + ' ' + esc(c.name) + '</span>' +
        '<p class="fc-ask">이 뜻, 일본어로?</p>' +
        '<p class="fc-ko" lang="ko">' + esc(p.ko) + '</p>' +
        (flash.revealed ? flashBackHTML(p) : '') +
        '<p class="fc-hint">' + (flash.revealed ? '탭해서 접기' : '탭하면 일본어와 발음이 나와요') + '</p>' +
      '</div>' +
      '<div class="fc-actions">' +
        '<button type="button" class="fc-no" data-act="fc-unknown">몰랐어요</button>' +
        '<button type="button" class="fc-play" data-act="fc-play">▶ 듣기</button>' +
        '<button type="button" class="fc-ok" data-act="fc-known">외웠어요</button>' +
      '</div>';
  }

  function flashNext() {
    flash.i++;
    flash.revealed = false;
    if (flash.i >= flash.deck.length) { flash.done = true; }
    renderFlash();
  }

  /* ---------------- quiz ---------------- */
  var quiz = { deck: [], i: 0, correct: 0, cur: null, opts: [], answered: false, picked: -1, lastOk: false, done: false };
  var qToken = 0;

  function openQuiz() {
    quiz.deck = shuffle(filtered());
    quiz.i = 0; quiz.correct = 0; quiz.answered = false; quiz.picked = -1; quiz.done = false;
    if (!quiz.deck.length) { quizView.innerHTML = emptyHTML(); return; }
    nextQ();
  }

  function nextQ() {
    qToken++;
    var token = qToken;
    if (quiz.i >= quiz.deck.length) { quiz.done = true; renderQuizEnd(); return; }
    quiz.cur = quiz.deck[quiz.i];
    quiz.answered = false;
    quiz.picked = -1;
    var others = ITEMS.filter(function (p) { return setOf(p) === scope && p.id !== quiz.cur.id && p.ko !== quiz.cur.ko; });
    var pool = others.filter(function (p) { return p.cat === quiz.cur.cat; });
    if (pool.length < 3) pool = others;
    quiz.opts = shuffle([quiz.cur].concat(shuffle(pool).slice(0, 3)));
    renderQuiz();
    window.setTimeout(function () {
      if (qToken === token && !quiz.answered) playPhrase(quiz.cur, speed, null);
    }, 220);
  }

  function renderQuiz() {
    var p = quiz.cur;
    var html = '<div class="q-top"><span>문제 ' + (quiz.i + 1) + ' / ' + quiz.deck.length + '</span>' +
      '<span class="q-score">정답 ' + quiz.correct + '</span></div>' +
      '<div class="q-listen">' +
        '<button type="button" class="play big-play" data-act="q-replay" aria-label="다시 듣기">' + ICON_PLAY + '</button>' +
        '<p>' + (quiz.answered ? '다시 들으려면 버튼을 눌러요' : '듣고 뜻을 골라보세요') + '</p>' +
      '</div>' +
      '<div class="q-opts">';
    quiz.opts.forEach(function (o, idx) {
      var cls = 'q-opt';
      if (quiz.answered) {
        if (o.id === p.id) cls += ' correct';
        else if (idx === quiz.picked) cls += ' wrong';
        else cls += ' dim';
      }
      html += '<button type="button" class="' + cls + '" data-act="q-opt" data-idx="' + idx + '"' + (quiz.answered ? ' disabled' : '') + ' lang="ko">' +
        esc(o.ko) + '</button>';
    });
    html += '</div>';

    if (quiz.answered) {
      var qhl = hlTokens(p.hl), qhlk = hlTokens(p.hlk);
      html += '<div class="q-result ' + (quiz.lastOk ? 'ok' : 'no') + '">' +
        '<div class="qr-head">' + (quiz.lastOk ? '✓ 정답!' : '✗ 아쉬워요') + '</div>' +
        '<p class="ja" lang="ja">' + hlText(p.ja, qhl) + '</p>' +
        '<p class="kana" lang="ja">' + hlText(p.kana, qhl) + '</p>' +
        '<div class="pron-row"><span class="pron" lang="ko">' + hlText(p.pron, qhlk) + '</span>' +
        '<button type="button" class="slow-btn" data-act="q-slow">🐢 천천히</button></div>' +
        (p.reply_ja ? '<p class="tip" lang="ko">↩ 답: ' + esc(p.reply_ja) + ' (' + esc(p.reply_pron || '') + ')</p>' : '') +
        (p.tip ? '<p class="tip" lang="ko">💡 ' + esc(p.tip) + '</p>' : '') +
        (quiz.lastOk ? '' : '<button type="button" class="q-next" data-act="q-next">다음 →</button>') +
        '</div>';
    }
    quizView.innerHTML = html;
  }

  function renderQuizEnd() {
    var n = quiz.deck.length;
    var html = '<div class="fc-card revealed" style="min-height:220px">' +
      '<p class="fc-ask">' + n + '문제 끝</p>' +
      '<p class="fc-ko">정답 ' + quiz.correct + ' / ' + n + '</p>' +
      '<p class="fc-hint">' + (quiz.correct === n ? '완벽해요. 이대로 가면 술자리에서 통합니다 🍻' : '틀린 문장은 목록에서 다시 들어보세요.') + '</p>' +
      '</div>' +
      '<div class="fc-actions" style="grid-template-columns:1fr 1fr">' +
      '<button type="button" data-act="q-restart">한 번 더</button>' +
      '<button type="button" class="fc-play" data-act="fc-to-list">목록으로</button></div>';
    quizView.innerHTML = html;
  }

  function answerQuiz(idx) {
    if (quiz.answered || !quiz.cur) return;
    var picked = quiz.opts[idx];
    if (!picked) return;
    quiz.answered = true;
    quiz.picked = idx;
    quiz.lastOk = picked.id === quiz.cur.id;
    if (quiz.lastOk) quiz.correct++;
    renderQuiz();
    if (quiz.lastOk) {
      var token = qToken;
      window.setTimeout(function () {
        if (qToken === token && quiz.answered) { quiz.i++; nextQ(); }
      }, 1500);
    }
  }

  /* ---------------- mode ---------------- */
  function setMode(m) {
    mode = m;
    $$('#modes button').forEach(function (b) {
      var on = b.getAttribute('data-mode') === m;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
    });
    listView.hidden = m !== 'list';
    flashView.hidden = m !== 'flash';
    quizView.hidden = m !== 'quiz';
    searchWrap.hidden = m !== 'list';
    if (m === 'list') renderList();
    else if (m === 'flash') openFlash();
    else openQuiz();
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  /* ---------------- events ---------------- */
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;

    var modeBtn = t.closest('#modes button');
    if (modeBtn) { setMode(modeBtn.getAttribute('data-mode')); return; }

    var chipEl = t.closest('.chip[data-cat]');
    if (chipEl) {
      cat = chipEl.getAttribute('data-cat');
      if (scope === 'word') { wordAll = false; wordOpen = {}; }
      renderCats();
      if (mode === 'list') renderList();
      else if (mode === 'flash') openFlash();
      else openQuiz();
      return;
    }

    var actEl = t.closest('[data-act]');
    if (!actEl) return;
    var act = actEl.getAttribute('data-act');

    if (act === 'wgroup') {
      var gcat = actEl.getAttribute('data-gcat');
      if (wordAll) { wordAll = false; }
      wordOpen[gcat] = !isOpen(gcat);
      if (cat === gcat) cat = 'all';
      renderCats();
      renderList();
      return;
    }
    if (act === 'w-all') {
      wordAll = !wordAll;
      wordOpen = {};
      if (wordAll) cat = 'all';
      renderCats();
      renderList();
      return;
    }

    var card = t.closest('.card, .wrow');
    var id = card ? card.getAttribute('data-id') : null;
    var p = id ? BY_ID[id] : null;

    switch (act) {
      case 'play':
        if (p) playPhrase(p, speed, actEl);
        break;
      case 'slow':
        if (p) playPhrase(p, 0.8, null);
        break;
      case 'play-reply':
        if (p) playReply(p, speed, actEl);
        break;
      case 'play-ex':
        if (p) playExample(p, speed, actEl);
        break;
      case 'set-day':
        dayFilter = parseInt(actEl.getAttribute('data-day'), 10) || 0;
        renderList();
        window.scrollTo({ top: 0, behavior: 'auto' });
        break;
      case 'clear-day':
        dayFilter = 0;
        renderList();
        break;
      case 'mem':
        toggleMem(id);
        break;
      case 'star':
        toggleStar(id);
        break;

      case 'fc-flip': {
        var fp = flash.deck[flash.i];
        flash.revealed = !flash.revealed;
        if (flash.revealed && fp) playPhrase(fp, speed, null);
        renderFlash();
        break;
      }
      case 'fc-play': {
        var cp = flash.deck[flash.i];
        if (cp) playPhrase(cp, speed, actEl);
        break;
      }
      case 'fc-known': {
        var kp = flash.deck[flash.i];
        if (kp) { mem[kp.id] = 1; saveMem(); flash.known++; updateProgress(); }
        flashNext();
        break;
      }
      case 'fc-unknown': {
        var up = flash.deck[flash.i];
        if (up && mem[up.id]) { delete mem[up.id]; saveMem(); updateProgress(); }
        flash.unknown++;
        flashNext();
        break;
      }
      case 'fc-shuffle':
        openFlash();
        break;
      case 'fc-restart':
        openFlash();
        break;
      case 'fc-to-list':
        setMode('list');
        break;

      case 'q-replay':
        if (quiz.cur) playPhrase(quiz.cur, speed, null);
        break;
      case 'q-slow':
        if (quiz.cur) playPhrase(quiz.cur, 0.8, null);
        break;
      case 'q-opt':
        answerQuiz(parseInt(actEl.getAttribute('data-idx'), 10));
        break;
      case 'q-next':
        quiz.i++;
        nextQ();
        break;
      case 'q-restart':
        openQuiz();
        break;
    }
  });

  // 플래시카드의 '외운 카드 빼기'
  document.addEventListener('change', function (e) {
    if (e.target && e.target.id === 'exMem') {
      flash.excludeMem = !!e.target.checked;
      openFlash();
    }
  });

  // 카드 키보드 조작
  document.addEventListener('keydown', function (e) {
    if ((e.key === 'Enter' || e.key === ' ') && document.activeElement && document.activeElement.classList &&
        document.activeElement.classList.contains('fc-card')) {
      e.preventDefault();
      document.activeElement.click();
    }
  });

  if (scopesEl) {
    scopesEl.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-scope]');
      if (!b) return;
      var next = b.getAttribute('data-scope');
      if (next === scope) return;
      scope = next;
      lsSet(K.scope, scope);
      cat = 'all';
      query = '';
      qInput.value = '';
      wordAll = false;
      wordOpen = {};
      dayFilter = 0;
      paintScope();
      renderCats();
      setMode(mode);
      updateProgress();
      updateFoot();
      renderCats();
    });
  }

  speedBtn.addEventListener('click', function () {
    speed = speed === 1 ? 0.8 : 1;
    lsSet(K.speed, speed);
    paintSpeed();
    lastRate = speed;
    try { audio.playbackRate = speed; } catch (e) {}
  });

  var timer = null;
  qInput.addEventListener('input', function () {
    window.clearTimeout(timer);
    var v = qInput.value;
    timer = window.setTimeout(function () {
      query = v;
      renderList();
    }, 120);
  });

  $('#resetBtn').addEventListener('click', function () {
    if (!window.confirm('외운 표시와 즐겨찾기를 모두 지울까요?')) return;
    mem = {}; stars = {};
    saveMem(); saveStars();
    renderCats(); renderList();
    flash.excludeMem = false;
    updateProgress();
  });

  /* ---------------- boot ---------------- */
  if (D.title) document.title = D.title;
  if (D.subtitle) $('#appSub').textContent = D.subtitle;
  if (D.title) $('#appTitle').textContent = D.title;
  paintSpeed();
  paintScope();
  renderCats();
  renderList();
  updateProgress();
  updateFoot();
})();
