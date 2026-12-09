// 読み上げる全セリフを書き出す → tools/lines.json  { key: 読み上げテキスト }
// player.js と同じ規則（sentences / yomi / 選択肢のシャッフル）で作るので、ここを変えたら player.js も合わせる。
// 使い方: node tools/dump.js  → python tools/build_audio.py → python build.py
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
global.window = {};
require(path.join(ROOT, 'images.js')); require(path.join(ROOT, 'world.js')); require(path.join(ROOT, 'japan.js'));
fs.readdirSync(path.join(ROOT, 'lectures')).filter(f => /^n\d+\.js$/.test(f)).sort().forEach(f => require(path.join(ROOT, 'lectures', f)));
const K = require(path.join(ROOT, 'audio-key.js'));

const LETTERS = ['A', 'B', 'C', 'D'];
const DEFAULT_RANKS = ["この講は完全マスター", "ニュースを語れるレベル", "背景がつかめてきた", "もう一度見ると定着する", "まずは通しで見てみよう"];
const yomi = s => String(s).replace(/\{([^|}]+)\|([^}]+)\}/g, '$2');
const sentences = s => String(s).split(/(?<=[。！？])/).map(x => x.trim()).filter(Boolean);
function hash(str) { let h = 2166136261; for (const ch of str) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function shuffled(arr, seed) {
  const a = arr.map((v, i) => [v, i]); let s = seed || 1;
  for (let i = a.length - 1; i > 0; i--) { s = (Math.imul(s, 1103515245) + 12345) >>> 0; const j = s % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const out = {};
const add = t => { const y = K.norm(t); if (y) out[K.key(t)] = y; };
const addAll = s => sentences(s).forEach(add);

add('正解！');
for (const EP of Object.values(window.EPISODES)) {
  const ranks = EP.ranks || DEFAULT_RANKS;
  addAll(EP.intro);
  let total = 0;
  EP.chapters.forEach((c, ci) => {
    addAll(c.say || `第${ci + 1}章。${c.era}、${c.region}。${c.title}。`);
    c.scenes.forEach(sc => addAll(sc.say));
    c.quiz.forEach((q, qi) => {
      total++;
      const order = shuffled(q.c, hash(EP.id + ci + '-' + qi));
      const choices = order.map(([v]) => v), answer = order.findIndex(([, i]) => i === 0);
      add(q.q.replace(/[?？]?$/, '？'));
      add(choices.map((x, i) => `${LETTERS[i]}、${x}。`).join(''));
      add(`ざんねん。正解は${LETTERS[answer]}、${choices[answer]}。`);
      addAll(q.exp);
    });
  });
  // 結果画面
  addAll(EP.outro + 'クイズにはまだ答えていません。「クイズだけ」モードで挑戦してみましょう。');
  add('おつかれさまでした！');
  for (let m = 0; m <= total; m++) add(`${total}問中${m}問正解。`);
  ranks.forEach(r => add(`あなたの称号は「${r}」です。`));
}
fs.writeFileSync(path.join(__dirname, 'lines.json'), JSON.stringify(out, null, 0));
const chars = Object.values(out).reduce((a, s) => a + s.length, 0);
console.log(Object.keys(out).length, 'lines,', chars, 'chars');
