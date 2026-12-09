/* 歴史タイムトラベル動画プレイヤー
 * mountPlayer(EP, onBack): EP = { id, eyebrow, title, lede, introImg, intro, outro, images:{key:{src,file,w,h}}, chapters:[...] }
 * chapter = { era, region, title, scenes:[{kind,img,place,head,points,say}], quiz:[{q, c:[correct, x, y, z], exp}] }
 * 表示と読み上げを分けたいときは {表示|よみ} と書く。
 */
window.mountPlayer = function (EP, onBack, onOpen) {
  "use strict";
  const KIND = { news: "今のニュース", history: "歴史", heritage: "世界遺産・名所", place: "ゆかりの地", trivia: "豆知識", activity: "現地で体験", views: "立場ごとの見方", link: "今につながる", quiz: "4択クイズ" };
  const IMG = (k) => (EP.images && EP.images[k]) || (window.IMAGES || {})[k];
  if (!EP.ranks) EP.ranks = ["この講は完全マスター", "ニュースを語れるレベル", "背景がつかめてきた", "もう一度見ると定着する", "まずは通しで見てみよう"];
  const LETTERS = ["A", "B", "C", "D"];
  const STORE = "histvid-" + EP.id;
  const AK = window.AudioKey, KEYS = window.AUDIO_KEYS || null; // 録音済み音声の一覧（build.py が作る）

  // ---------- helpers ----------
  const $ = (s, r = document) => r.querySelector(s);
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const disp = (s) => String(s).replace(/\{([^|}]+)\|([^}]+)\}/g, "$1");
  const yomi = (s) => String(s).replace(/\{([^|}]+)\|([^}]+)\}/g, "$2");
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const D = (s) => esc(disp(s));
  const sentences = (s) => String(s).split(/(?<=[。！？])/).map((x) => x.trim()).filter(Boolean);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  function hash(str) { let h = 2166136261; for (const ch of str) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
  function shuffled(arr, seed) {
    const a = arr.map((v, i) => [v, i]); let s = seed || 1;
    for (let i = a.length - 1; i > 0; i--) { s = (Math.imul(s, 1103515245) + 12345) >>> 0; const j = s % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  const store = {
    get() { try { return JSON.parse(localStorage.getItem(STORE) || "{}"); } catch (e) { return {}; } },
    set(v) { try { localStorage.setItem(STORE, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } },
  };

  // ---------- quiz prep ----------
  EP.chapters.forEach((c, ci) => {
    c.quiz.forEach((q, qi) => {
      q.id = ci + "-" + qi;
      const order = shuffled(q.c, hash(EP.id + q.id));
      q.choices = order.map(([v]) => v);
      q.answer = order.findIndex(([, i]) => i === 0);
    });
  });

  // ---------- state ----------
  const saved = store.get();
  const state = {
    mode: "full", scenes: [], idx: 0, sent: 0, playing: false, started: false,
    voiceOn: true, speed: 1, answers: saved.answers || {}, best: saved.best || 0, token: 0, anims: [], fbLock: false,
  };

  function buildScenes(mode) {
    const list = [];
    if (mode !== "retry") list.push({ type: "intro" });
    EP.chapters.forEach((c, ci) => {
      if (mode === "retry") {
        c.quiz.forEach((q) => { if (state.answers[q.id] && !state.answers[q.id].ok) list.push({ type: "quiz", ch: ci, q }); });
        return;
      }
      list.push({ type: "chapter", ch: ci });
      if (mode === "full") c.scenes.forEach((s) => list.push(Object.assign({ type: "content", ch: ci }, s)));
      c.quiz.forEach((q) => list.push({ type: "quiz", ch: ci, q }));
    });
    list.push({ type: "end" });
    return list;
  }

  // ---------- speech ----------
  const synth = "speechSynthesis" in window ? window.speechSynthesis : null;
  let voice = null;
  function pickVoice() {
    if (!synth) return;
    const vs = synth.getVoices().filter((v) => /^ja(-|_|$)/i.test(v.lang));
    const score = (v) => (/Natural|Online/i.test(v.name) ? 0 : /Google/i.test(v.name) ? 1 : /Nanami|Haruka|Kyoko|O-ren/i.test(v.name) ? 2 : 3);
    voice = vs.sort((a, b) => score(a) - score(b))[0] || null;
    updateVoiceBtn();
  }
  if (synth) { pickVoice(); synth.onvoiceschanged = pickVoice; }

  function estimate(text) { return Math.max(1800, yomi(text).length * 135) / state.speed; }
  // 録音済みのAI音声（audio/{key}.mp3）があればそれを流し、なければブラウザの読み上げ音声を使う
  const recorded = (t) => (AK && KEYS && KEYS.has(AK.key(t)) ? "audio/" + AK.key(t) + ".mp3" : null);
  const aud = new Audio(); aud.preload = "auto";
  const prefetched = new Set();
  function prefetch(t) {
    const u = t && state.voiceOn && recorded(t);
    if (!u || prefetched.has(u)) return; prefetched.add(u);
    try { fetch(u).catch(() => {}); } catch (e) { /* ignore */ }
  }
  function playFile(url, est) {
    return new Promise((resolve, reject) => {
      let done = false;
      const fin = (ok) => { if (done) return; done = true; clearTimeout(t); aud.onended = aud.onerror = null; ok ? resolve() : reject(); };
      const t = setTimeout(() => fin(true), Math.max(est * 3, 15000));
      aud.onended = () => fin(true); aud.onerror = () => fin(false);
      aud.defaultPlaybackRate = state.speed; aud.src = url; aud.playbackRate = state.speed; aud.preservesPitch = true;
      const pr = aud.play(); if (pr && pr.catch) pr.catch(() => fin(false));
    });
  }
  function speak(text) {
    if (!/[\p{L}\p{N}]/u.test(text)) return Promise.resolve();
    const url = state.voiceOn ? recorded(text) : null;
    if (url) return playFile(url, estimate(text)).catch(() => speakTTS(text));
    return speakTTS(text);
  }
  function speakTTS(text) {
    return new Promise((resolve) => {
      const est = estimate(text);
      if (!voice) pickVoice();
      if (!state.voiceOn || !synth) { setTimeout(resolve, est); return; }
      let done = false; const fin = () => { if (!done) { done = true; clearTimeout(t); resolve(); } };
      const u = new SpeechSynthesisUtterance(yomi(text));
      if (voice) u.voice = voice; u.lang = (voice && voice.lang) || "ja-JP"; u.rate = Math.min(2, 1.05 * state.speed); u.pitch = 1.02;
      u.onend = fin; u.onerror = fin;
      const t = setTimeout(fin, est * 2.4 + 4000);
      synth.speak(u);
    });
  }
  function hush() { if (synth) synth.cancel(); try { aud.pause(); } catch (e) { /* ignore */ } }
  // iPhone などでは、最初の読み上げをタップの中で始めないと音が出ないため、最初のタップで空の発話を流しておく
  let unlocked = false;
  const SILENT = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";
  function unlock() {
    if (unlocked) return; unlocked = true;
    if (KEYS) { try { aud.src = SILENT; const pr = aud.play(); if (pr && pr.catch) pr.catch(() => {}); } catch (e) { /* ignore */ } }
    if (!synth) return;
    try { const u = new SpeechSynthesisUtterance(" "); u.volume = 0; u.lang = "ja-JP"; synth.speak(u); } catch (e) { /* ignore */ }
    if (!voice) pickVoice();
  }
  // 再生中は画面が消えないようにする（対応ブラウザのみ）
  let wake = null;
  async function keepAwake(on) {
    try {
      if (on && !wake && "wakeLock" in navigator && !document.hidden) { wake = await navigator.wakeLock.request("screen"); wake.addEventListener("release", () => { wake = null; }); }
      else if (!on && wake) { const w = wake; wake = null; await w.release(); }
    } catch (e) { wake = null; }
  }

  // ---------- DOM ----------
  const app = $("#app");
  const ICON = {
    play: '<svg viewBox="0 0 24 24"><path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z"/></svg>',
    pause: '<svg viewBox="0 0 24 24"><rect x="6" y="4" width="4.5" height="16" rx="1.2"/><rect x="13.5" y="4" width="4.5" height="16" rx="1.2"/></svg>',
    prev: '<svg viewBox="0 0 24 24"><rect x="4" y="5" width="2.6" height="14" rx="1"/><path d="M20 5.8v12.4a.9.9 0 0 1-1.4.75L9.3 12.75a.9.9 0 0 1 0-1.5l9.3-6.2a.9.9 0 0 1 1.4.75z"/></svg>',
    next: '<svg viewBox="0 0 24 24"><rect x="17.4" y="5" width="2.6" height="14" rx="1"/><path d="M4 5.8v12.4a.9.9 0 0 0 1.4.75l9.3-6.2a.9.9 0 0 0 0-1.5L5.4 5.05A.9.9 0 0 0 4 5.8z"/></svg>',
    full: '<svg viewBox="0 0 24 24"><path d="M4 9V5a1 1 0 0 1 1-1h4v2H6v3H4zm11-5h4a1 1 0 0 1 1 1v4h-2V6h-3V4zM6 15v3h3v2H5a1 1 0 0 1-1-1v-4h2zm12 0h2v4a1 1 0 0 1-1 1h-4v-2h3v-3z"/></svg>',
  };
  app.innerHTML = `
    <div class="wrap">
      <header class="top">
        <div>
          <button class="back" type="button" id="backBtn">← 一覧へ戻る</button>
          <div class="eyebrow">${esc(EP.eyebrow)}</div>
          <h1>${esc(EP.title)}</h1>
          <p class="lede">${esc(EP.lede)}</p>
        </div>
        <div class="modes" role="group" aria-label="再生モード">
          <button type="button" data-mode="full" aria-pressed="true">通し再生</button>
          <button type="button" data-mode="quiz" aria-pressed="false">クイズだけ</button>
        </div>
      </header>
      <div class="layout">
        <div class="main">
          <div class="screen" id="screen">
            <div class="stage" id="stage">
              <div class="bg" id="bgA"></div><div class="bg" id="bgB"></div>
              <div class="shade"></div>
              <div class="place" id="place" hidden><span class="dot"></span><span></span></div>
              <a class="credit" id="credit" target="_blank" rel="noopener" hidden></a>
              <div class="sub" id="sub"></div>
              <div class="start" id="start">
                <div class="start-inner">
                  <button class="bigplay" id="bigplay" type="button" aria-label="再生する">${ICON.play}</button>
                  <strong>タップして再生</strong>
                  <small id="voiceNote">ナレーションはブラウザの読み上げ音声で流れます。</small>
                </div>
              </div>
            </div>
            <div class="text" id="text"></div>
            <div class="panel" id="panel" hidden></div>
          </div>
          <div class="controls">
            <button class="ic" id="prev" type="button" aria-label="前のシーン">${ICON.prev}</button>
            <button class="ic play" id="play" type="button" aria-label="再生">${ICON.play}</button>
            <button class="ic" id="next" type="button" aria-label="次のシーン">${ICON.next}</button>
            <div class="progress" id="progress" aria-label="章ごとの進み具合"></div>
            <span class="counter" id="counter"></span>
            <button class="pill" id="voice" type="button" aria-pressed="true">音声 ON</button>
            <button class="pill" id="speed" type="button" aria-pressed="true">速さ 1.0×</button>
            <button class="ic" id="fs" type="button" aria-label="全画面">${ICON.full}</button>
          </div>
        </div>
        <aside class="rail">
          <h2>チャプター</h2>
          <div id="chapters" style="display:grid;gap:4px"></div>
          <p class="hint"><kbd>Space</kbd> 再生/停止　<kbd>←</kbd><kbd>→</kbd> シーン移動<br><kbd>1</kbd>〜<kbd>4</kbd> クイズに回答　<kbd>F</kbd> 全画面</p>
        </aside>
      </div>
      <details class="credits"><summary>写真クレジット（Wikimedia Commons）</summary><ul id="creditList"></ul>
        <p>写真は各ファイルページに記載のライセンス（主に CC BY / CC BY-SA）に従って表示しています。名称・数値は代表的な説によります。営業時間や料金、ツアーの実施状況は訪れる前に公式情報で確認してください。</p></details>
    </div>`;

  const screen = $("#screen"), text = $("#text"), panel = $("#panel"), sub = $("#sub");
  const bgs = [$("#bgA"), $("#bgB")]; let bgFront = 0, bgKey = null;

  // wide/narrow layout
  const ro = new ResizeObserver(() => screen.classList.toggle("wide", screen.clientWidth >= 720));
  ro.observe(screen);

  // credits list
  const creditList = $("#creditList");
  const usedKeys = [...new Set([EP.introImg, ...EP.chapters.flatMap((c) => c.scenes.map((x) => x.img))])].filter((k) => IMG(k));
  usedKeys.map(IMG).forEach((im) => {
    const li = el("li"); const a = el("a"); a.href = "https://commons.wikimedia.org/wiki/File:" + encodeURIComponent(im.file);
    a.target = "_blank"; a.rel = "noopener"; a.textContent = (im.label ? im.label + " — " : "") + im.file.replace(/_/g, " ");
    li.appendChild(a); creditList.appendChild(li);
  });

  // ---------- background ----------
  function setBg(key, duration) {
    const im = IMG(key);
    if (key === bgKey) { kenBurns(bgs[bgFront], duration); return; }
    bgKey = key; bgFront = 1 - bgFront;
    const front = bgs[bgFront], back = bgs[1 - bgFront];
    front.innerHTML = ""; front.className = "bg";
    if (!im) { front.appendChild(el("div", "fallback", esc(EP.glyph || "史"))); }
    else if (im.h > im.w) {
      front.classList.add("portrait");
      const b = el("img", "blur"); b.src = im.src; b.alt = "";
      const m = el("img", "main"); m.src = im.src; m.alt = im.label || "";
      front.append(b, m);
    } else {
      const c = el("img", "cover"); c.src = im.src; c.alt = im.label || "";
      c.onerror = () => { front.innerHTML = ""; front.appendChild(el("div", "fallback", esc(EP.glyph || "史"))); };
      front.appendChild(c);
    }
    requestAnimationFrame(() => { front.classList.add("on"); back.classList.remove("on"); });
    kenBurns(front, duration);
    const cr = $("#credit");
    if (im) { cr.hidden = false; cr.href = "https://commons.wikimedia.org/wiki/File:" + encodeURIComponent(im.file); cr.textContent = "写真: Wikimedia Commons"; }
    else cr.hidden = true;
  }
  function kenBurns(layer, duration) {
    state.anims.forEach((a) => a.cancel()); state.anims = [];
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const target = layer.querySelector("img.cover, img.main"); if (!target) return;
    const h = hash(bgKey + state.idx); const dx = ((h % 7) - 3) * 0.8, dy = (((h >> 3) % 5) - 2) * 0.8;
    const zoomIn = h % 2 === 0;
    const a = target.animate(
      [{ transform: `scale(${zoomIn ? 1.04 : 1.16}) translate(${-dx}%, ${-dy}%)` }, { transform: `scale(${zoomIn ? 1.16 : 1.04}) translate(${dx}%, ${dy}%)` }],
      { duration: Math.max(6000, duration), easing: "ease-in-out", fill: "forwards" });
    if (!state.playing) a.pause();
    state.anims.push(a);
  }

  // ---------- render ----------
  function chapterImg(ci) { const c = EP.chapters[ci]; return (c.scenes[0] || {}).img; }
  function nextFirstLine() { const n = state.scenes[state.idx + 1]; return n ? narrationOf(n)[0] : null; }
  function narrationOf(sc) {
    if (sc.type === "intro") return sentences(EP.intro);
    if (sc.type === "chapter") { const c = EP.chapters[sc.ch]; return sentences(c.say || `第${sc.ch + 1}章。${c.era}、${c.region}。${c.title}。`); }
    if (sc.type === "content") return sentences(sc.say);
    if (sc.type === "quiz") {
      const q = sc.q; return [q.q.replace(/[?？]?$/, "？"), q.choices.map((c, i) => `${LETTERS[i]}、${c}。`).join("")];
    }
    if (sc.type === "end") return sentences(endSay());
    return [];
  }

  function render() {
    const sc = state.scenes[state.idx];
    state.sent = 0; state.fbLock = false;
    screen.className = "screen" + (screen.clientWidth >= 720 ? " wide" : "") + " is-" + sc.type;
    panel.hidden = true; panel.innerHTML = ""; text.hidden = false; sub.textContent = "";
    const place = $("#place"); place.hidden = true;
    const dur = narrationOf(sc).reduce((t, s) => t + estimate(s), 0) + 1500;

    if (sc.type === "intro") {
      setBg(EP.introImg, dur);
      text.innerHTML = `<div class="chapno">${esc(EP.eyebrow)}</div><h2 class="head">${esc(EP.title)}</h2>
        <p class="region">全${EP.chapters.length}章・各章の最後に4択クイズ（全${EP.chapters.reduce((n, c) => n + c.quiz.length, 0)}問）</p>`;
    } else if (sc.type === "chapter") {
      const c = EP.chapters[sc.ch];
      setBg(chapterImg(sc.ch), dur);
      text.innerHTML = `<div class="chapno">第${sc.ch + 1}章</div><div class="era">${D(c.era)}</div>
        <h2 class="head">${D(c.title)}</h2><div class="region">${D(c.region)}</div>`;
    } else if (sc.type === "content") {
      setBg(sc.img, dur);
      if (sc.place) { place.hidden = false; place.lastElementChild.textContent = disp(sc.place); }
      const badges = `<div class="badges"><span class="badge k-${sc.kind}">${KIND[sc.kind]}</span>${sc.tag ? `<span class="badge ghost k-${sc.kind}">${D(sc.tag)}</span>` : ""}</div>`;
      text.innerHTML = `${badges}<h2 class="head">${D(sc.head)}</h2>
        <ul class="points k-${sc.kind}">${(sc.points || []).map((p) => `<li class="hide">${D(p)}</li>`).join("")}</ul>`;
    } else if (sc.type === "quiz") {
      setBg(chapterImg(sc.ch), dur);
      renderQuiz(sc);
    } else if (sc.type === "end") {
      setBg(EP.introImg, dur);
      renderEnd();
    }
    updateChrome();
  }

  function revealPoints(k, n) {
    const lis = text.querySelectorAll(".points li"); if (!lis.length) return;
    const show = n <= 1 ? lis.length : Math.ceil(((k + 1) / n) * lis.length);
    lis.forEach((li, i) => li.classList.toggle("hide", i >= show));
  }

  function renderQuiz(sc) {
    const q = sc.q, c = EP.chapters[sc.ch];
    const qNo = c.quiz.indexOf(q) + 1;
    text.hidden = true; panel.hidden = false;
    panel.innerHTML = `<div class="q-meta"><span class="badge k-quiz">4択クイズ</span><span>第${sc.ch + 1}章 ${D(c.title)}　Q${qNo} / ${c.quiz.length}</span></div>
      <p class="q-text">${D(q.q)}</p>
      <div class="choices">${q.choices.map((ch, i) => `<button type="button" class="choice" data-i="${i}"><span class="key">${LETTERS[i]}</span><span>${D(ch)}</span></button>`).join("")}</div>
      <div id="fb"></div>`;
    panel.querySelectorAll(".choice").forEach((b) => b.addEventListener("click", () => answer(+b.dataset.i)));
  }

  function answer(i) {
    const sc = state.scenes[state.idx];
    if (sc.type !== "quiz" || state.fbLock) return;
    state.fbLock = true;
    const q = sc.q, ok = i === q.answer;
    state.answers[q.id] = { ok, pick: i };
    persist();
    panel.querySelectorAll(".choice").forEach((b, j) => {
      b.disabled = true;
      if (j === q.answer) b.classList.add("correct");
      else if (j === i) b.classList.add("wrong");
      else b.classList.add("dim");
    });
    const fb = $("#fb", panel);
    const head = ok ? "正解！" : `ざんねん… 正解は ${LETTERS[q.answer]}「${disp(q.choices[q.answer])}」`;
    fb.className = "feedback" + (ok ? "" : " ng");
    fb.innerHTML = `<div class="fb-text"><strong>${esc(head)}</strong><span>${D(q.exp)}</span></div>`;
    const nb = el("button", "btn primary", "次へ ▶"); nb.type = "button"; nb.onclick = () => go(state.idx + 1);
    fb.appendChild(nb);
    renderRail();
    // 回答したら再生を再開し、解説を読み上げてから次へ
    const my = ++state.token; hush();
    state.playing = true; state.started = true; $("#start").hidden = true; updateChrome(); state.anims.forEach((a) => a.play()); keepAwake(true);
    (async () => {
      const lines = [ok ? "正解！" : `ざんねん。正解は${LETTERS[q.answer]}、${q.choices[q.answer]}。`, ...sentences(q.exp)];
      lines.forEach(prefetch);
      for (const s of lines) { if (my !== state.token) return; sub.textContent = disp(s); await speak(s); }
      if (my !== state.token) return;
      await wait(2200);
      if (my !== state.token || !state.playing) return;
      go(state.idx + 1);
    })();
  }

  function scoreSummary() {
    let total = 0, ok = 0;
    const per = EP.chapters.map((c) => {
      let o = 0; c.quiz.forEach((q) => { total++; if (state.answers[q.id] && state.answers[q.id].ok) { o++; ok++; } });
      return { o, n: c.quiz.length };
    });
    const answered = Object.keys(state.answers).length;
    return { total, ok, per, answered };
  }
  function rankOf(r) {
    if (r >= 1) return EP.ranks[0];
    if (r >= 0.8) return EP.ranks[1];
    if (r >= 0.6) return EP.ranks[2];
    if (r >= 0.4) return EP.ranks[3];
    return EP.ranks[4];
  }
  function endSay() {
    const s = scoreSummary();
    if (!s.answered) return EP.outro + "クイズにはまだ答えていません。「クイズだけ」モードで挑戦してみましょう。";
    return `おつかれさまでした！${s.total}問中${s.ok}問正解。あなたの称号は「${rankOf(s.ok / s.total)}」です。` + EP.outro;
  }
  function renderEnd() {
    const s = scoreSummary();
    const pct = s.total ? s.ok / s.total : 0;
    if (s.ok > state.best) { state.best = s.ok; persist(); }
    text.hidden = true; panel.hidden = false;
    const wrong = EP.chapters.some((c) => c.quiz.some((q) => state.answers[q.id] && !state.answers[q.id].ok));
    panel.innerHTML = `<div class="q-meta"><span class="badge k-quiz">結果</span><span>ベスト記録 ${state.best} / ${s.total} 問</span></div>
      <div class="row" style="align-items:baseline;gap:16px"><div class="score-big">${s.ok} <small style="font-size:.5em">/ ${s.total}</small></div>
      <div class="rank">${s.answered ? esc(rankOf(pct)) : "まだクイズに答えていません"}</div></div>
      <div class="results">${EP.chapters.map((c, i) => `<div class="res${s.per[i].o === s.per[i].n ? " perfect" : ""}"><span>第${i + 1}章 ${D(c.region)}</span><b>${s.per[i].o} / ${s.per[i].n}</b></div>`).join("")}</div>
      <div class="row">${wrong ? '<button class="btn primary" id="retry" type="button">まちがえた問題だけ再挑戦</button>' : ""}
        ${EP.next && onOpen ? '<button class="btn primary" id="nextEp" type="button">次の講へ ▶</button>' : ""}
        <button class="btn" id="again" type="button">最初から見る</button>
        <button class="btn" id="reset" type="button">記録をリセット</button></div>`;
    const r = $("#retry", panel); if (r) r.onclick = () => setMode("retry", true);
    $("#again", panel).onclick = () => setMode("full", true);
    const ne = $("#nextEp", panel); if (ne) ne.onclick = () => onOpen(EP.next);
    $("#reset", panel).onclick = () => { state.answers = {}; state.best = 0; persist(); renderRail(); render(); };
  }

  function persist() { store.set({ answers: state.answers, best: state.best }); }

  // ---------- playback ----------
  async function run() {
    const my = ++state.token;
    const sc = state.scenes[state.idx];
    if (sc.type === "quiz" && state.fbLock) return; // already answered; feedback loop handles
    const lines = narrationOf(sc);
    for (let k = state.sent; k < lines.length; k++) {
      if (my !== state.token) return;
      state.sent = k; sub.textContent = disp(lines[k]); revealPoints(k, lines.length);
      prefetch(lines[k + 1] || (k === lines.length - 1 ? nextFirstLine() : null));
      await speak(lines[k]);
    }
    if (my !== state.token) return;
    if (sc.type === "quiz" || sc.type === "end") return; // wait for the viewer
    await wait(900);
    if (my !== state.token || !state.playing) return;
    if (state.idx < state.scenes.length - 1) go(state.idx + 1);
  }
  function play() {
    state.playing = true; state.started = true; $("#start").hidden = true;
    state.anims.forEach((a) => a.play());
    updateChrome(); run(); keepAwake(true);
  }
  function pause() {
    state.playing = false; state.token++; hush();
    state.anims.forEach((a) => a.pause());
    updateChrome(); keepAwake(false);
  }
  function go(i) {
    i = Math.max(0, Math.min(state.scenes.length - 1, i));
    state.token++; hush();
    if (state.ready) $("#start").hidden = true;
    state.idx = i; render();
    if (state.playing) run();
    else { const lines = narrationOf(state.scenes[i]); sub.textContent = disp(lines[0] || ""); revealPoints(lines.length - 1, lines.length); }
  }
  function setMode(mode, autoplay) {
    state.mode = mode; state.scenes = buildScenes(mode);
    document.querySelectorAll(".modes button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === mode)));
    buildProgress(); renderRail();
    if (autoplay) { state.playing = true; state.started = true; $("#start").hidden = true; keepAwake(true); }
    go(0);
  }
  function goChapter(ci, quizFirst) {
    let i = state.scenes.findIndex((s) => s.ch === ci && (quizFirst ? s.type === "quiz" : true));
    if (i < 0) i = state.scenes.findIndex((s) => s.ch === ci);
    if (i >= 0) go(i);
  }

  // ---------- chrome ----------
  function buildProgress() {
    const p = $("#progress"); p.innerHTML = "";
    const groups = [];
    state.scenes.forEach((s, i) => {
      const key = s.ch == null ? (s.type === "intro" ? "intro" : "end") : "c" + s.ch;
      let g = groups[groups.length - 1];
      if (!g || g.key !== key) { g = { key, from: i, to: i, ch: s.ch }; groups.push(g); } else g.to = i;
    });
    groups.forEach((g) => {
      const b = el("button", "seg"); b.type = "button"; b.style.flex = String(g.to - g.from + 1);
      b.setAttribute("aria-label", g.ch != null ? `第${g.ch + 1}章へ` : g.key === "intro" ? "オープニングへ" : "結果へ");
      b.title = g.ch != null ? `第${g.ch + 1}章 ${disp(EP.chapters[g.ch].title)}` : g.key === "intro" ? "オープニング" : "結果";
      b.appendChild(el("i")); b.dataset.from = g.from; b.dataset.to = g.to;
      b.onclick = () => go(g.from);
      p.appendChild(b);
    });
  }
  function updateChrome() {
    const n = state.scenes.length, i = state.idx;
    $("#counter").textContent = `${i + 1} / ${n}`;
    document.querySelectorAll(".seg").forEach((b) => {
      const f = +b.dataset.from, t = +b.dataset.to;
      const w = i > t ? 100 : i < f ? 0 : ((i - f + 1) / (t - f + 1)) * 100;
      b.firstChild.style.width = w + "%";
    });
    const pb = $("#play"); pb.innerHTML = state.playing ? ICON.pause : ICON.play; pb.setAttribute("aria-label", state.playing ? "一時停止" : "再生");
    const cur = state.scenes[i] && state.scenes[i].ch;
    document.querySelectorAll(".ch").forEach((b) => b.classList.toggle("active", +b.dataset.ch === cur));
  }
  function renderRail() {
    const box = $("#chapters"); box.innerHTML = "";
    EP.chapters.forEach((c, ci) => {
      const o = c.quiz.filter((q) => state.answers[q.id] && state.answers[q.id].ok).length;
      const done = c.quiz.filter((q) => state.answers[q.id]).length;
      const b = el("button", "ch"); b.type = "button"; b.dataset.ch = ci;
      b.innerHTML = `<span class="n">${ci + 1}</span><span class="t">${D(c.title)}</span>
        <span class="s${o === c.quiz.length ? " full" : ""}" title="クイズ正解数">${done ? o + "/" + c.quiz.length : "—"}</span>
        <span class="m">${D(c.era)}・${D(c.region)}</span>`;
      b.onclick = () => { if (state.mode === "retry") setMode("full", state.playing); goChapter(ci, state.mode === "quiz"); };
      box.appendChild(b);
    });
    updateChrome();
  }
  function updateVoiceBtn() {
    const b = $("#voice"); if (!b) return;
    const avail = !!KEYS || !!(synth && voice);
    b.textContent = avail ? (state.voiceOn ? "音声 ON" : "音声 OFF") : "音声なし";
    b.setAttribute("aria-pressed", String(avail && state.voiceOn));
    const note = $("#voiceNote");
    if (note) note.textContent = KEYS ? "ナレーションはAI音声（Microsoft Nanami）で流れます。スマホはマナーモードを解除してください。" : avail ? "ナレーションはブラウザの読み上げ音声（" + voice.name.replace(/Microsoft |Google /, "") + "）で流れます。" : "この環境では日本語の読み上げ音声が見つかりません。字幕つきで自動再生します。";
  }

  // ---------- events ----------
  $("#bigplay").onclick = () => { if (synth) { synth.cancel(); } play(); };
  $("#play").onclick = () => (state.playing ? pause() : play());
  $("#prev").onclick = () => go(state.idx - 1);
  $("#next").onclick = () => go(state.idx + 1);
  $("#voice").onclick = () => { state.voiceOn = !state.voiceOn; if (!state.voiceOn) hush(); updateVoiceBtn(); if (state.playing) { state.token++; run(); } };
  const speeds = [1, 1.25, 1.5, 0.85];
  $("#speed").onclick = () => { state.speed = speeds[(speeds.indexOf(state.speed) + 1) % speeds.length]; $("#speed").textContent = `速さ ${state.speed.toFixed(state.speed === 1.25 || state.speed === 0.85 ? 2 : 1)}×`; if (state.playing) { hush(); state.token++; run(); } };
  $("#fs").onclick = () => { try { if (document.fullscreenElement) document.exitFullscreen(); else screen.requestFullscreen().catch(() => {}); } catch (e) { /* not supported */ } };
  document.querySelectorAll(".modes button").forEach((b) => (b.onclick = () => setMode(b.dataset.mode, state.started && state.playing)));
  $("#backBtn").onclick = () => onBack && onBack();
  const onKey = (e) => {
    const t = e.target && e.target.closest ? e.target : document.body;
    if (t.closest("input,textarea,select")) return;
    if (e.key === " " && !t.closest("button")) { e.preventDefault(); state.playing ? pause() : play(); }
    else if (e.key === "ArrowRight") go(state.idx + 1);
    else if (e.key === "ArrowLeft") go(state.idx - 1);
    else if (/^[1-4]$/.test(e.key)) answer(+e.key - 1);
    else if (/^[a-dA-D]$/.test(e.key) && !e.ctrlKey && !e.metaKey) answer("abcd".indexOf(e.key.toLowerCase()));
    else if ((e.key === "f" || e.key === "F") && !e.ctrlKey && !e.metaKey) $("#fs").click();
  };
  const onVis = () => { if (document.hidden && state.playing) pause(); };
  document.addEventListener("keydown", onKey);
  app.addEventListener("pointerdown", unlock, true); app.addEventListener("keydown", unlock, true);
  if (!(document.fullscreenEnabled || document.webkitFullscreenEnabled)) $("#fs").hidden = true;
  document.addEventListener("visibilitychange", onVis);

  setMode("full", false);
  state.ready = true;

  // 別のエピソードへ切り替えるときの後片付け
  return function destroy() {
    state.playing = false; state.token++; hush(); keepAwake(false);
    state.anims.forEach((a) => a.cancel()); state.anims = [];
    ro.disconnect();
    document.removeEventListener("keydown", onKey);
    document.removeEventListener("visibilitychange", onVis);
    app.innerHTML = "";
  };
};
