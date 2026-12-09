"""歴史タイムトラベル: 部品ファイルを1つの index.html にまとめる。
使い方:  python build.py
index.html はダブルクリックだけで開ける（サーバー不要）。編集は player.* / images.js / lectures/n*.js / world.js / japan.js / home.html で行い、最後にこのスクリプトを実行する。
"""
import json, sys
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

here = Path(__file__).parent
read = lambda name: (here / name).read_text(encoding="utf-8")

HOME_CSS = """
.eps { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr)); gap: 18px; }
.ep { position: relative; display: grid; width: 100%; padding: 0; text-align: left; cursor: pointer; border-radius: 16px; overflow: hidden;
  border: 1px solid var(--line); background: var(--panel); color: var(--fg); transition: transform .2s, border-color .2s; }
.ep:hover { transform: translateY(-3px); border-color: var(--accent); }
.ep .pic { display: block; aspect-ratio: 16 / 9; max-width: 100%; background-size: cover; background-position: center; position: relative; }
.ep .pic::after { content: ""; position: absolute; inset: 0; background: linear-gradient(0deg, rgba(0,0,0,.75), rgba(0,0,0,0) 55%); }
.ep .pic > span { position: absolute; left: 18px; bottom: 12px; z-index: 1; color: #fff; font-size: 30px; line-height: 1.2; }
.ep.w .pic > span { font-family: "Dela Gothic One", sans-serif; }
.ep.j .pic > span { font-family: "Yuji Syuku", serif; }
.ep .body { padding: 14px 18px 18px; display: grid; gap: 6px; }
.ep .meta { font-size: 12px; letter-spacing: .14em; font-weight: 700; color: var(--accent); }
.ep.j .meta, .ep.j .go { color: #ec8b5e; }
.ep .desc { color: var(--muted); }
.ep .go { font-weight: 700; color: var(--accent); margin-top: 4px; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px; }
.chips span { font-size: 12px; border: 1px solid var(--line); border-radius: 999px; padding: 1px 9px; color: var(--muted); }
.how { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); gap: 10px; }
.how div { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 12px 14px; display: grid; gap: 4px; }
.how b { font-size: 14px; }
.how small { color: var(--muted); font-size: 13px; line-height: 1.6; }
#home { display: grid; gap: 26px; }
.sum { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
.sum span { font-size: 13px; border: 1px solid var(--line); border-radius: 999px; padding: 3px 12px; color: var(--muted); }
.sum span b { color: var(--fg); }
.sum button { font: inherit; font-size: 13px; font-weight: 700; border: 0; border-radius: 999px; padding: 4px 14px; cursor: pointer; background: var(--accent); color: #111; }
.part { display: grid; gap: 12px; }
.part h2 { margin: 0; font-size: 22px; display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
.part h2 span { font-size: 12px; letter-spacing: .14em; color: var(--accent); font-weight: 700; }
.part-lede { margin: -4px 0 0; color: var(--muted); font-size: 14px; }
.lecs { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr)); gap: 14px; }
.lec { position: relative; display: grid; grid-template-rows: auto 1fr; padding: 0; text-align: left; cursor: pointer; border-radius: 14px; overflow: hidden;
  border: 1px solid var(--line); background: var(--panel); color: var(--fg); font: inherit; transition: transform .2s, border-color .2s; }
.lec:hover, .lec:focus-visible { transform: translateY(-3px); border-color: var(--accent); }
.lec .pic { display: block; aspect-ratio: 16 / 8; background: #222 center / cover no-repeat; position: relative; }
.lec .pic::after { content: ""; position: absolute; inset: 0; background: linear-gradient(0deg, rgba(0,0,0,.7), rgba(0,0,0,0) 60%); }
.lec .no { position: absolute; left: 12px; bottom: 8px; z-index: 1; color: #fff; font-weight: 900; font-size: 13px; letter-spacing: .1em; }
.lec .min { position: absolute; right: 10px; bottom: 8px; z-index: 1; color: #fff; font-size: 12px; background: rgba(0,0,0,.45); border-radius: 999px; padding: 1px 8px; }
.lec .flag { position: absolute; left: 10px; top: 10px; z-index: 1; font-size: 11px; font-weight: 700; border-radius: 999px; padding: 2px 9px; background: var(--accent); color: #111; }
.lec .flag.done { background: #4caf7a; color: #fff; }
.lec .body { padding: 12px 14px 14px; display: grid; gap: 6px; align-content: start; }
.lec .t { font-weight: 900; font-size: 16px; line-height: 1.4; }
.lec .q { color: var(--muted); font-size: 13px; line-height: 1.6; }
.lec .bar { height: 5px; border-radius: 99px; background: var(--line); overflow: hidden; margin-top: 4px; }
.lec .bar i { display: block; height: 100%; background: var(--accent); }
.lec .st { font-size: 12px; color: var(--muted); }
.note { color: var(--muted); font-size: 13px; line-height: 1.7; margin: 0; }
"""

ROUTER = r"""
(function () {
  var home = document.getElementById("home"), app = document.getElementById("app"), destroy = null;
  var EPS = window.EPISODES, IMG = window.IMAGES = window.IMAGES || {};
  Object.keys(EPS).forEach(function (k) { var im = EPS[k].images || {}; Object.keys(im).forEach(function (n) { if (!IMG[n]) IMG[n] = im[n]; }); });
  var PARTS = [
    { from: 1, to: 4, label: "第1部", name: "今の世界のしくみ", lede: "国連・憲法と安保・冷戦・ロシアとウクライナ。国際ニュースの土台になる4講。" },
    { from: 5, to: 8, label: "第2部", name: "地域の火種", lede: "中東・中国と台湾・朝鮮半島・領土。日本の周りと世界の緊張を読み解く4講。" },
    { from: 9, to: 11, label: "第3部", name: "近現代の日本", lede: "戦争・明治維新・戦後経済。今の日本の仕組みと課題のルーツをたどる3講。" },
    { from: 12, to: 16, label: "第4部", name: "世界を形づくる大きな力", lede: "民主主義・資本主義・植民地・宗教・天皇。議論の前提になる5講。" }
  ];
  var lectures = Object.keys(EPS).map(function (k) { return EPS[k]; }).filter(function (e) { return e.theme === "series"; }).sort(function (a, b) { return a.no - b.no; });
  function yomi(s) { return String(s).replace(/\{([^|}]+)\|([^}]+)\}/g, "$2"); }
  function disp(s) { return String(s).replace(/\{([^|}]+)\|([^}]+)\}/g, "$1"); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function sents(s) { return String(s).split(/(?<=[。！？])/).filter(function (x) { return x.trim(); }); }
  function est(t) { return Math.max(1800, yomi(t).length * 135); }
  function minutes(ep) {
    var ms = 0;
    function add(s) { sents(s).forEach(function (x) { ms += est(x); }); ms += 900; }
    add(ep.intro); add(ep.outro || "");
    ep.chapters.forEach(function (c) {
      add(c.era + "、" + c.region + "。" + c.title + "。");
      c.scenes.forEach(function (sc) { add(sc.say); });
      c.quiz.forEach(function (q) { ms += est(q.q) + est(q.c.join("、")) + 8000 + est("正解は、" + q.c[0]) + sents(q.exp).reduce(function (a, s) { return a + est(s); }, 0) + 2200; });
    });
    return Math.round(ms / 60000);
  }
  function progress(ep) {
    var total = 0, done = 0, ok = 0, saved = {};
    try { saved = JSON.parse(localStorage.getItem("histvid-" + ep.id) || "{}"); } catch (e) {}
    var ans = saved.answers || {};
    ep.chapters.forEach(function (c) { total += c.quiz.length; });
    Object.keys(ans).forEach(function (k) { done++; if (ans[k] && ans[k].ok) ok++; });
    return { total: total, done: Math.min(done, total), ok: ok, best: saved.best || 0 };
  }
  function renderLectures() {
    var box = document.getElementById("lectures"); if (!box) return;
    var allMin = 0, finished = 0, next = null;
    var info = lectures.map(function (ep) {
      var p = progress(ep), m = minutes(ep); allMin += m;
      var complete = p.total && p.done >= p.total; if (complete) finished++; else if (!next) next = ep;
      return { ep: ep, p: p, m: m, complete: complete };
    });
    box.innerHTML = PARTS.map(function (part) {
      var cards = info.filter(function (x) { return x.ep.no >= part.from && x.ep.no <= part.to; }).map(function (x) {
        var ep = x.ep, p = x.p, im = IMG[ep.introImg];
        var flag = x.complete ? '<span class="flag done">修了 ' + p.best + "/" + p.total + "</span>" : (next === ep ? '<span class="flag">' + (p.done ? "続きから" : "次はここ") + "</span>" : "");
        var st = p.done ? "クイズ " + p.done + "/" + p.total + " 問回答・正解 " + p.ok + " 問" : "未視聴";
        return '<button class="lec" type="button" data-ep="' + ep.id + '">' +
          '<span class="pic"' + (im ? " style=\"background-image:url('" + im.src + "')\"" : "") + ">" + flag +
          '<span class="no">第' + ep.no + "講</span><span class=\"min\">約" + x.m + "分</span></span>" +
          '<span class="body"><span class="t">' + esc(disp(ep.title)) + '</span><span class="q">' + esc(disp(ep.question || "")) + "</span>" +
          '<span class="bar"><i style="width:' + Math.round(100 * p.done / (p.total || 1)) + '%"></i></span><span class="st">' + st + "</span></span></button>";
      }).join("");
      return '<section class="part"><h2><span>' + part.label + "</span>" + part.name + '</h2><p class="part-lede">' + part.lede + '</p><div class="lecs">' + cards + "</div></section>";
    }).join("");
    var sum = document.getElementById("seriesSum");
    if (sum) {
      sum.innerHTML = "<span>全<b>" + lectures.length + "</b>講</span><span>合計 約<b>" + (allMin / 60).toFixed(1) + "</b>時間</span><span>修了 <b>" + finished + "</b> / " + lectures.length + " 講</span>" +
        (next ? '<button type="button" data-ep="' + next.id + '">▶ 第' + next.no + "講から" + (progress(next).done ? "続ける" : "始める") + "</button>" : "");
    }
    bind(home);
  }
  function bind(root) { root.querySelectorAll("[data-ep]").forEach(function (b) { b.onclick = function () { route(b.dataset.ep); }; }); }
  function show(id) {
    if (destroy) { destroy(); destroy = null; }
    var ep = id && window.EPISODES[id];
    if (ep) {
      home.hidden = true; app.hidden = false; document.body.className = "ep-" + (ep.theme || id); document.title = ep.title;
      destroy = window.mountPlayer(ep, function () { route(""); }, route);
    } else {
      app.hidden = true; home.hidden = false; document.body.className = ""; document.title = "ニュースがわかる歴史講座";
      renderLectures();
    }
    window.scrollTo(0, 0);
  }
  function route(id) {
    try { history.replaceState(null, "", id ? "#" + id : location.pathname + location.search); } catch (e) { /* data: などでは使えない */ }
    show(id);
  }
  window.addEventListener("hashchange", function () { show(location.hash.slice(1)); });
  var start = "";
  try { start = location.hash.slice(1); } catch (e) {}
  show(start);
  // ホーム画面に追加したときのため（http(s) で開いたときだけ）
  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) { try { navigator.serviceWorker.register("sw.js").catch(function () {}); } catch (e) {} }
})();
"""


def safe(js: str) -> str:
    return js.replace("</script", "<\\/script")


_audio = sorted(f.stem for f in (here / "audio").glob("*.mp3")) if (here / "audio").exists() else []
_keys = ("window.AUDIO_KEYS = new Set(" + json.dumps(" ".join(_audio)) + ".split(' ').filter(Boolean));") if _audio else ""
AUDIO = "<script>\n" + safe(read("audio-key.js")) + "\n" + _keys + "\n</script>"
LECTURES = "\n".join(f"<script>\n{safe(p.read_text(encoding='utf-8'))}\n</script>" for p in sorted((here / "lectures").glob("n*.js")))


page = f"""<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#10202e">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="歴史講座">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="icons/icon-192.png">
<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">
<title>ニュースがわかる歴史講座</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Dela+Gothic+One&family=Yuji+Syuku&family=Zen+Kaku+Gothic+New:wght@400;700;900&display=swap">
<style>
{read("player.css")}
{HOME_CSS}
</style>
</head>
<body>
{read("home.html")}
<script>
{safe(read("images.js"))}
</script>
<script>
{safe(read("world.js"))}
</script>
{LECTURES}
{AUDIO}
<script>
{safe(read("japan.js"))}
</script>
<script>
{safe(read("player.js"))}
</script>
<script>
{ROUTER}
</script>
</body>
</html>
"""

(here / "index.html").write_text(page, encoding="utf-8")
print(f"index.html を作成しました（{len(page.encode('utf-8')) // 1024} KB）")
