// ガントの画面。会社の計画を1回で読み、一覧（TOP）を出し、押した計画を人ごとの行のガントで描く。
// TOP と計画は URL の ?plan=<id> で切り替える（ブラウザの戻るで TOP へ戻る）。
// 表示部分は vis-timeline（人＝groups、作業＝range、判断＝point、土日・休み＝background）と
// timeline-arrows（依存の矢印）を vendor/ に置いて使う。見た目の寸法と色は design/build_mock.py（計画）と design/build_top.py（TOP）が正。
// 読むだけ。計画もカードも書き換えない（例外は「状況を聞く」で会話を1つ立てることだけ）。型に合わない計画は理由を出し、推測で埋めて描かない。
// 束ねる関係（継続課題・プロジェクト・子カード）はカード側だけが持つ。計画は日付と担当を持ち、作業の card はその作業をやるカードの slug（無ければ書かない）。
// 開くと GET /api/processes/<slug> でカードが在るかだけを照らす（親子は照らさない）。TOP の上には GET /api/parents の継続課題を並べる。
// 詳細の窓は見出しで動かせ、開いたままでも計画の操作（別の作業を押す・スクロール）を続けられる（幕を張らない窓）。
import Arrow from './vendor/timeline-arrows.js';

const DW_MIN = 21;      // 1日の列の幅（開いた時の幅・スライダーの左端）
const DW_MAX = 84;      // スライダーの右端（開いた時の4倍）
const DW_KEY = 'gantt-day-w';  // スライダーの値はブラウザの中にだけ覚える（サーバーに持たない）
const NARROW = matchMedia('(max-width:600px)');  // スマホの幅ではスライダーと下のつまみを出さず、今までの見え方のまま
const LABEL_MAX = 230;  // 棒の外に出す作業名の最大幅
const WD = '日月火水木金土';
const STATUS = { '予定': 'plan', '作業中': 'doing', '完了': 'done', '遅れ': 'late' };
const MARK = { '完了': '✓ ', '遅れ': '遅れ ', '作業中': '', '予定': '' };
const CUSTOMER = '顧客';
const DAY = 86400000;
const SLUG = /^[A-Za-z0-9._-]{1,160}$/;
const linked = (v) => typeof v === 'string' && SLUG.test(v);  // カードの slug の形の値だけをカードへ結ぶ
const ISSUE_KIND = 'continuing_issue';  // /api/parents の kind（継続課題）
const ISSUE_DAYS = 28;  // 継続課題の枠に出す日数（今日の10日前から）
const ISSUE_BEFORE = 10;

const app = document.getElementById('app');
const dlg = document.getElementById('detail');
// rep＝決める人（名簿で判断を聞かれる人の ID。/api/members の representative）。repCall＝その人の呼び名（名簿の call_name）。
// 名簿に決める人が無い会社では rep が null で、決める日の一覧と凡例の行を出さない
// links＝カードとの結びを照らした結果（verifyLinks）。pos＝動かした窓の位置（動かすまでは null で真ん中に出す）
// actor＝画面を見ている人（/api/user-state の principal。FLEET の会話作成と同じ取り方）。null の間は「状況を聞く」を押せない
const S = { members: null, parents: null, rep: null, repCall: '', hide: [], list: [], plan: null, timeline: null, items: null, arrow: null, deps: [],
  links: null, openId: null, pos: null, strip: null, O: null, E: null, dw: null, syncing: false, actor: null, actorWhy: '' };

// ---- 文字と日付 ----
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null) el.append(k instanceof Node ? k : String(k));
  return el;
}
// 画面に顧客名を出さない（2026-11-11 の指示）。出す文字の中の顧客名を「顧客」に替える。
// 計画の文に書かれた決める人の呼び名（call_name）は、名簿の名前に替えて出す（役の呼び名を画面に出さない）
function tx(s) {
  s = String(s ?? '');
  for (const n of S.hide) s = s.split(n).join(CUSTOMER);
  if (S.repCall && S.rep) s = s.split(S.repCall).join(who(S.rep));
  return s;
}
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && !isNaN(new Date(s + 'T00:00:00'));
const day = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const iso = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
const add = (x, n) => new Date(x.getFullYear(), x.getMonth(), x.getDate() + n);
const diff = (a, b) => Math.round((a - b) / DAY);
const md = (x) => `${x.getMonth() + 1}/${x.getDate()}(${WD[x.getDay()]})`;
const short = (name) => String(name).replace(/（[^）]*）/g, '').trim();
const isCustomer = (o) => String(o).startsWith('customer:');

function who(o) {
  if (isCustomer(o)) return CUSTOMER;
  const m = S.members || {};
  const human = (m.console_logins || []).some((x) => x.id === o) || o === S.rep;
  return human ? ((m.profiles || {})[o] || {}).display_name || o : o;  // AI社員は ID のまま
}
function face(o) {
  if (isCustomer(o)) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'face anon'); svg.setAttribute('viewBox', '0 0 32 32'); svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = '<circle cx="16" cy="16" r="16" class="anon-bg"/><circle cx="16" cy="12.6" r="5.4" class="anon-fg"/>'
      + '<path d="M5.6 27.4c1.6-5.3 5.6-8.2 10.4-8.2s8.8 2.9 10.4 8.2A15.9 15.9 0 0 1 16 32a15.9 15.9 0 0 1-10.4-4.6z" class="anon-fg"/>';
    return svg;
  }
  return h('img', { class: 'face', src: '/icon/' + encodeURIComponent(o), alt: '' });
}
let canvas;
function textW(s, weight = 400) {
  canvas = canvas || document.createElement('canvas');
  const c = canvas.getContext('2d');
  const cs = getComputedStyle(document.body);
  const size = cs.getPropertyValue('--type-meta').trim() || '12px';
  c.font = `${weight} ${size} ${cs.fontFamily}`;
  return c.measureText(s).width;
}

// ---- 読む ----
async function getJSON(url) {
  const r = await fetch(url, { cache: 'no-store', credentials: 'same-origin' });
  if (r.status === 401 || r.status === 403) throw Object.assign(new Error('forbidden'), { kind: 'forbidden' });
  if (r.status === 404) throw Object.assign(new Error('missing'), { kind: 'missing' });
  if (!r.ok) throw Object.assign(new Error('http ' + r.status), { kind: 'broken' });
  try { return await r.json(); } catch { throw Object.assign(new Error('json'), { kind: 'broken' }); }
}

function show(...nodes) { app.replaceChildren(...nodes); }
function message(lines, bad = false) {
  return h('section', { class: 'panel' + (bad ? ' bad' : '') },
    lines.map((l, i) => h('p', { class: 'msg' + (i ? ' sub' : '') }, l)));
}

// ---- 型の検査（README「型の検査」） ----
function check(plan) {
  const errs = [];
  if (!plan || typeof plan !== 'object' || !Array.isArray(plan.tasks)) return ['計画: tasks（作業の配列）がない'];
  const ids = new Set(plan.tasks.map((t) => t && t.id));
  for (const t of plan.tasks) {
    const n = (t && t.name) || (t && t.id) || '名前のない作業';
    if (!t.id) errs.push(`${n}: id がない`);
    if (typeof t.owner !== 'string' || !t.owner.trim()) errs.push(`${n}: 担当がない`);
    else if (/[＋+、,/／]/.test(t.owner.replace(/^customer:/, ''))) errs.push(`${n}: 担当が2人`);
    if (!isDate(t.start)) errs.push(`${n}: 始まる日がない`);
    if (!isDate(t.end)) errs.push(`${n}: 終わる日がない`);
    if (isDate(t.start) && isDate(t.end) && t.start > t.end) errs.push(`${n}: 終わる日が始まる日より前`);
    if (!(t.status in STATUS)) errs.push(`${n}: 状態が「予定・作業中・完了・遅れ」のどれでもない`);
    if (!Array.isArray(t.depends_on)) errs.push(`${n}: depends_on がない`);
    else for (const p of t.depends_on) if (!ids.has(p)) errs.push(`${n}: 前の作業（${p}）が計画にない`);
  }
  if (!Array.isArray(plan.decisions)) errs.push('計画: decisions（判断の配列）がない');
  else for (const x of plan.decisions) {
    const n = (x && x.name) || (x && x.id) || '名前のない判断';
    if (!isDate(x.date)) errs.push(`${n}: 決める日がない`);
    if (typeof x.decider !== 'string' || !x.decider.trim()) errs.push(`${n}: 決める人がない`);
    else if (/[＋+、,/／]/.test(x.decider.replace(/^customer:/, ''))) errs.push(`${n}: 決める人が2人`);
  }
  return errs;
}

// ---- 描く ----
function owners(plan) {
  const out = [];
  for (const t of plan.tasks) if (!out.includes(t.owner)) out.push(t.owner);
  for (const x of plan.decisions) if (!out.includes(x.decider)) out.push(x.decider);
  // 行の順: 決める人 → AI社員 → 顧客（同じ種類の中は計画に出た順）
  const rank = (o) => (o === S.rep ? 0 : isCustomer(o) ? 2 : 1);
  return out.map((o, i) => [o, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map((x) => x[0]);
}

function decisionGroups(plan) {
  const g = new Map();
  for (const x of plan.decisions) {
    const k = `d:${x.decider}:${x.date}`;
    if (!g.has(k)) g.set(k, { id: k, decider: x.decider, date: x.date, list: [] });
    g.get(k).list.push(x);
  }
  return [...g.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function repPanel(plan, today) {
  const mine = plan.decisions.filter((x) => x.decider === S.rep).sort((a, b) => a.date.localeCompare(b.date));
  if (!mine.length) return null;
  return h('section', { class: 'panel' }, h('h2', { class: 'rep-h' }, face(S.rep), h('span', {}, `${who(S.rep)}が決める日`)),
    h('ul', { class: 'rep-list' }, mine.map((x) => {
      const n = diff(day(x.date), today);
      const left = n === 0 ? '今日' : n > 0 ? `あと${n}日` : `${-n}日過ぎ`;
      return h('li', {}, h('span', { class: 'dia' }), h('span', { class: 'day' }, md(day(x.date))),
        h('a', { onclick: () => openDecision(`d:${x.decider}:${x.date}`) }, tx(x.name)), h('span', { class: 'left' }, left));
    })));
}

// 凡例。判断の行は 顔→◆→名前 の並び（design/build_mock.py の legend）。決める人が名簿に無ければその行を出さない
function legend() {
  const li = (cls, label, style, f) => h('li', {}, f || null, h('span', { class: 'sw ' + cls, style }), label);
  return h('ul', { class: 'glegend' },
    li('s-plan', '予定'), li('s-doing', '作業中'), li('s-done', '完了'), li('s-late', '遅れ'),
    S.rep ? li('dia', `${who(S.rep)}が決める`, 'background:var(--go);border:0', face(S.rep)) : null,
    li('dia', `${CUSTOMER}が決める`, 'border:1.5px solid var(--sub)', face('customer:')),
    h('li', { class: 'zoom' }, h('label', { for: 'dayw' }, '日の幅'),
      h('input', { id: 'dayw', type: 'range', min: DW_MIN, max: DW_MAX, step: 1, value: savedDW(), 'aria-label': '1日の列の幅',
        oninput: (e) => zoom(Number(e.target.value), false), onchange: (e) => zoom(Number(e.target.value), true) })));
}

// ---- 1日の列の幅と左右スクロール ----
function savedDW() {
  let v = NaN;
  try { v = Number(localStorage.getItem(DW_KEY)); } catch { /* 覚えられない時は開いた時の幅 */ }
  return v >= DW_MIN && v <= DW_MAX ? v : DW_MIN;
}
const dayW = () => (NARROW.matches ? DW_MIN : savedDW());

// 窓の左端を start にして、1日が dw の幅になる範囲を出す
function windowAt(start, dw) {
  const tl = S.timeline;
  const w = tl.dom.center.clientWidth;
  const span = Math.min(diff(S.E, S.O), w / dw) * DAY;
  let s = Math.max(+S.O, Math.min(+start, +S.E - span));
  tl.setWindow(new Date(s), new Date(s + span), { animation: false });
}

// 線表の下のつまみ（ふつうの横スクロールバー）を、今の窓に合わせる
function syncStrip() {
  const tl = S.timeline, st = S.strip;
  if (!tl || !st || NARROW.matches) return;
  const { start, end } = tl.getWindow();
  const w = tl.dom.center.clientWidth;
  const dw = w / ((end - start) / DAY);
  st.style.marginLeft = tl.dom.left.offsetWidth + 'px';
  st.firstChild.style.width = Math.round(diff(S.E, S.O) * dw) + 'px';
  const x = Math.round((start - S.O) / DAY * dw);
  if (Math.abs(st.scrollLeft - x) < 1) return;
  S.syncing = true;
  st.scrollLeft = x;
  requestAnimationFrame(() => { S.syncing = false; });
}

function onStrip() {
  if (S.syncing || !S.timeline) return;
  const dw = dayW();
  windowAt(new Date(+S.O + S.strip.scrollLeft / dw * DAY), dw);
}

// スライダー。見ている真ん中の日を軸に広げる。動かしている間は窓だけ広げ、離した時に作業名の置き場所を作り直す
// （線表は作り直さない。作り直すと vis の読み込み中の幕が出て一瞬消える）
function zoom(dw, done) {
  if (!S.timeline || NARROW.matches) return;
  try { localStorage.setItem(DW_KEY, String(dw)); } catch { /* 覚えられなくても今の画面は変える */ }
  const { start: s0, end: e0 } = S.timeline.getWindow();
  const start = new Date((+s0 + +e0) / 2 - S.timeline.dom.center.clientWidth / dw * DAY / 2);
  document.getElementById('gantt').style.setProperty('--dw', dw + 'px');
  windowAt(start, dw);
  if (done) relayout();
}

// 窓に映る実の 1日の幅（計画が短く窓が余る時は vis が日を引き伸ばすので、スライダーの値より広くなる）
function shownDW() {
  const { start, end } = S.timeline.getWindow();
  return S.timeline.dom.center.clientWidth / ((end - start) / DAY);
}
// 作業名と判断の名前の置き場所を、実の 1日の幅で作り直す（dw＝置き場所を決めた時の幅。窓の幅を変えて実の幅が動いた時も作り直す）
function relayout() {
  S.dw = shownDW();
  const { items } = layout(S.plan, S.dw, S.O, S.E);
  S.items.clear(); S.items.add(items);
}

// 線表の上でのトラックパッドの横の送り・Shift＋ホイールは日付を左右へ動かす。縦のホイールはページの縦送りのまま
function onWheel(e) {
  if (NARROW.matches || !S.strip) return;
  const dx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0;
  if (!dx) return;
  e.preventDefault();
  S.strip.scrollLeft += dx;
}
addEventListener('resize', () => { if (S.timeline && !NARROW.matches) requestAnimationFrame(() => { if (S.timeline) { windowAt(S.timeline.getWindow().start, dayW()); syncStrip(); if (Math.abs(shownDW() - S.dw) > 0.5) relayout(); } }); });

function render(plan) {
  S.plan = plan;
  const today = add(new Date(), 0);
  const nodes = [backLink()];
  nodes.push(h('div', { class: 'ptitle' }, h('h1', {}, tx(plan.title)), askButton(plan, true)));
  nodes.push(h('p', { class: 'lead' }, `${md(day(plan.as_of))} 時点の状態`));
  const rep = repPanel(plan, today);
  if (rep) nodes.push(rep);
  nodes.push(h('section', { class: 'panel links', id: 'links' }, h('p', { class: 'msg sub' }, 'カードとの結びを確かめています…')));
  const box = h('div', { id: 'gantt', onwheel: onWheel });
  S.strip = h('div', { class: 'gscroll', 'aria-hidden': 'true', onscroll: onStrip }, h('div'));
  nodes.push(h('section', { class: 'panel gpanel' }, legend(), box, S.strip));
  show(...nodes);
  drawTimeline(box, plan, today);
  S.links = null;
  verifyLinks(plan).then((r) => {
    if (S.plan !== plan) return;  // 照らしている間に別の計画へ移った
    S.links = r;
    document.getElementById('links').replaceWith(linksPanel(r));
    if (dlg.open && S.openId) openTask(S.openId, false);
  });
}

// GO 待ちの一覧（GET /api/shelf）。結びの確かめ（verifyLinks）と「状況を聞く」の持ち主引き（projectOwner）で1つの Promise を共有し、
// ページを開いている間に読むのは1回だけ。読めなければ投げる（受け手ごとに理由を出す）
let shelfOnce = null;
const shelfItems = () => (shelfOnce = shelfOnce || getJSON('/api/shelf').then((d) => (d && d.items) || []));

// ---- カードとの結び（作り終わった時の確認。GET だけ） ----
// 作業ごとの kind: ok・drift（カードが見つからない）・shelf（GO 前で始まっていない）・unknown（API が弾いた・読めない）。
// カードの無い作業（card を書いていない）は照らさない。親子は照らさない（束ねる関係はカード側だけが持つ）
async function verifyLinks(plan) {
  const slugs = new Set(plan.tasks.map((t) => t.card).filter(linked));
  const got = new Map();
  await Promise.all([...slugs].map(async (s) => {
    try {
      const d = await getJSON('/api/processes/' + encodeURIComponent(s));
      got.set(s, { kind: 'ok', title: String(d.title || d.name || s).replace(' ' + s, '').trim() });
    } catch (e) {
      got.set(s, { kind: e.kind === 'missing' ? 'missing' : 'unknown' });
    }
  }));
  // /api/processes は始まる前（GO 待ち）のカードを返さない。見つからない時だけ GO 待ちの一覧で引く
  if ([...got.values()].some((v) => v.kind === 'missing')) {
    let shelf = new Map();
    try { shelf = new Map((await shelfItems()).map((x) => [x.slug || x.record_id, x])); } catch { /* 読めなければ見つからないのまま */ }
    for (const [s, v] of got) if (v.kind === 'missing' && shelf.has(s)) got.set(s, { kind: 'shelf', title: String(shelf.get(s).title || s) });
  }
  const tasks = new Map();
  for (const t of plan.tasks) {
    if (!linked(t.card)) continue;
    const v = got.get(t.card);
    tasks.set(t.id, { ...(v.kind === 'missing' ? { kind: 'drift', why: 'カードが見つからない' } : v), slug: t.card });
  }
  return { tasks };
}

function linksPanel(r) {
  const list = S.plan.tasks.filter((t) => r.tasks.has(t.id)).map((t) => [t, r.tasks.get(t.id)]);
  const count = (k) => list.filter(([, v]) => v.kind === k).length;
  const drift = list.filter(([, v]) => v.kind === 'drift');
  const sum = [`カードのある作業 ${list.length}`];
  if (count('shelf')) sum.push(`始まる前 ${count('shelf')}`);
  if (count('unknown')) sum.push(`確かめられない ${count('unknown')}`);
  const nodes = [h('p', { class: 'msg sub' }, sum.join('・'))];
  if (drift.length) {
    nodes.push(h('p', { class: 'msg drift-h' }, `カードとの結びがずれています（${drift.length}件）`),
      h('ul', { class: 'errs drift' },
        drift.map(([t, v]) => h('li', {}, h('a', { onclick: () => openTask(t.id) }, tx(t.name)), `: ${v.why}（${v.slug}）`))));
  }
  return h('section', { class: 'panel links' + (drift.length ? ' bad' : ''), id: 'links' }, nodes);
}

// カードの形のアイコン（角の丸い札に題の線2本）
function cardIcon() {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'card-ico'); svg.setAttribute('viewBox', '0 0 16 16'); svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = '<rect x="1.5" y="2.5" width="13" height="11" rx="2.2"/><path d="M4.5 6.5h7M4.5 9.5h4.5"/>';
  return svg;
}
function cardCell(t) {
  const v = S.links && S.links.tasks.get(t.id);
  if (!v) return '確かめています…';
  if (v.kind === 'unknown') return '確かめられない';
  if (!v.title) return `見つからない（${t.card}）`;
  // 押すと FLEET のカードが開く（画面が変わる）ので、前後の作業の文字リンクと形を分け、カードの形のアイコン付きの札にする
  const a = h('a', { class: 'card-link', onclick: () => openCard(t.card) }, cardIcon(), h('span', {}, tx(v.title)));
  if (v.kind === 'shelf') return [a, h('span', { class: 'sub' }, '（始まる前）')];
  if (v.kind === 'drift') return [a, h('span', { class: 'drift-note' }, `（ずれ: ${v.why}）`)];
  return a;
}

// 判断の◆と名前（design/states.html「判断の◆が近い日に並んだ時」の決まり）。◆は日付の位置から動かさず、名前を2段に振り分ける。
// 日付順に、名前の右端＋DEC_GAP が次の◆の左端（日の中心−DEC_HALF）より左に収まる段へ置く。2段とも塞がる時は、
// 右端の近い方の段の前の名前を次の◆の手前で切って「…」にし、切った幅が DEC_MIN 未満なら名前を出さず◆だけにする
const DEC_LANES = 2;      // 段は2段まで（段の間 22px は app.css の .vis-item.dec の高さ＋線表の縦の余白）
const DEC_NAME_MAX = 180; // 名前の最大幅（線表の右端は越えない）
const DEC_GAP = 8;        // 名前と次の◆の間
const DEC_HALF = 7;       // ◆の中心から左右の端まで
const DEC_LEAD = 12;      // ◆の中心から名前の左端まで（◆の半分＋間 6px）
const DEC_MIN = 40;       // これより狭く切るなら名前を出さない
function decItems(list, o, DW, W, X) {
  const rep = o === S.rep;
  const lanes = [];  // 段ごとに、最後に置いた◆ { cx, x0, w }（w=0 は名前なし）
  const out = [];
  for (const g of list) {
    const full = g.list.map((x) => tx(x.name)).join('・');
    const lab = rep ? full : (g.list.length > 1 ? String(g.list.length) : '');
    const cx = X(day(g.date)) + DW / 2;
    const x0 = cx + DEC_LEAD;
    const d = { cx, x0, w: lab ? Math.max(0, Math.min(Math.ceil(textW(lab, rep ? 600 : 400)), DEC_NAME_MAX, W - x0)) : 0, lab, full };
    const end = (p) => (p.w ? p.x0 + p.w : p.cx + DEC_HALF);
    let lane = lanes.findIndex((p) => end(p) + DEC_GAP <= cx - DEC_HALF);
    if (lane < 0 && lanes.length < DEC_LANES) lane = lanes.length;
    if (lane < 0) {
      lane = lanes.reduce((m, p, i) => (end(p) < end(lanes[m]) ? i : m), 0);
      const p = lanes[lane];
      if (p.w) {
        const cut = Math.floor(cx - DEC_HALF - DEC_GAP - p.x0);
        p.w = cut >= DEC_MIN ? Math.min(p.w, cut) : 0;
      }
    }
    d.lane = lane;
    lanes[lane] = d;
    out.push(d);
  }
  return out.map((d, i) => {
    const g = list[i];
    const nm = d.w ? h('span', { class: 'nm', style: `max-width:${d.w}px` }, d.lab) : null;
    return {
      id: g.id, group: o, subgroup: 'D' + d.lane, so: d.lane - DEC_LANES, type: 'point',
      start: new Date(day(g.date).getTime() + DAY / 2), content: h('span', {}, h('i'), nm),
      title: d.full, base: 'dec' + (rep ? ' rep' : ''),
    };
  });
}

// 人の行と棒・◆・土日。1日の幅 DW で作業名を棒の中・右・左のどこに置くかが変わるので、幅を変えたら作り直す
function layout(plan, DW, O, E) {
  const { tasks } = plan;
  const W = diff(E, O) * DW;
  const X = (x) => diff(x, O) * DW;
  const hol = new Set(plan.holidays || []);
  const decs = decisionGroups(plan);

  // 人の行。行の中の段（subgroup）は作業名の置き場所まで含めて詰める（design/build_mock.py と同じ決め方）
  const groups = [], items = [];
  for (const o of owners(plan)) {
    const hasDec = decs.some((g) => g.decider === o);
    const head = h('div', { class: 'gwho' + (o === S.rep ? ' rep' : '') }, face(o), h('span', {}, tx(who(o))));
    groups.push({ id: o, content: head, subgroupOrder: 'so', subgroupStack: false });
    const lanes = [];
    const mine = tasks.filter((t) => t.owner === o).sort((a, b) => (a.start + a.end).localeCompare(b.start + b.end));
    for (const t of mine) {
      const x0 = X(day(t.start)), x1 = X(day(t.end)) + DW;
      const label = MARK[t.status] + tx(short(t.name));
      const lw = Math.min(textW(label), LABEL_MAX);
      let cands;
      if (lw + 14 <= x1 - x0) cands = [['in', x0, x1]];
      else cands = [['right', x0, x1 + 6 + lw], ['left', x0 - 6 - lw, x1]].filter((c) => c[1] >= 0 && c[2] <= W);
      if (!cands.length) cands = [['right', x0, x1 + 6 + lw]];
      let placed = null;
      for (let i = 0; i < lanes.length && !placed; i++) {
        for (const [side, b0, b1] of cands) if (lanes[i] + 6 <= b0) { placed = [i, side, b1]; break; }
      }
      if (!placed) { lanes.push(0); placed = [lanes.length - 1, cands[0][0], cands[0][2]]; }
      const [lane, side] = placed;
      lanes[lane] = placed[2];
      const lab = side === 'in' ? h('span', { class: 'in' }, label) : h('span', { class: 'out ' + side }, label);
      items.push({
        id: t.id, group: o, subgroup: 'L' + lane, so: lane, type: 'range',
        start: day(t.start), end: add(day(t.end), 1), content: lab, title: tx(t.name),
        base: `gbar s-${STATUS[t.status]}${t.depends_on.length ? ' has-pre' : ''}`,
      });
    }
    items.push(...decItems(decs.filter((g) => g.decider === o), o, DW, W, X));
  }
  for (const it of items) it.className = it.base;
  // 土日は薄く、休みは斜線（行をまたいで塗る）
  for (let x = O; x < E; x = add(x, 1)) {
    const k = iso(x);
    if (hol.has(k)) items.push({ id: 'bg-' + k, type: 'background', start: x, end: add(x, 1), className: 'hol' });
    else if (x.getDay() === 0 || x.getDay() === 6) items.push({ id: 'bg-' + k, type: 'background', start: x, end: add(x, 1), className: 'we' });
  }
  return { groups, items };
}

function drawTimeline(box, plan, today) {
  const DW = dayW();
  box.style.setProperty('--dw', DW + 'px');
  const { tasks, decisions } = plan;
  const all = [...tasks.flatMap((t) => [day(t.start), day(t.end)]), ...decisions.map((x) => day(x.date)), today];
  const first = new Date(Math.min(...all)), last = new Date(Math.max(...all));
  const O = add(first, -1), E = add(last, 2);  // 描く範囲（左右に1日の余白）
  const hol = new Set(plan.holidays || []);
  const { groups, items } = layout(plan, DW, O, E);

  const todayIso = iso(today);
  const ds = new vis.DataSet(items);
  const options = {
    stack: false, stackSubgroups: true, orientation: { axis: 'top', item: 'top' },
    min: O, max: E, zoomable: false, moveable: true, horizontalScroll: false, verticalScroll: false,
    showCurrentTime: false, selectable: false, groupOrder: (a, b) => 0,
    margin: { item: { horizontal: 0, vertical: 8 }, axis: 6 },
    timeAxis: { scale: 'day', step: 1 },
    format: {
      minorLabels: (date) => {
        const d = date.toDate ? date.toDate() : new Date(date);
        const k = iso(d);
        const wd = hol.has(k) ? '休' : WD[d.getDay()];
        return `<span class="${k === todayIso ? 'now' : ''}">${d.getDate()}<i>${wd}</i></span>`;
      },
      majorLabels: (date) => { const d = date.toDate ? date.toDate() : new Date(date); return `${d.getMonth() + 1}月`; },
    },
    tooltip: { followMouse: false, delay: 600 },
  };
  // 開いた時の幅は 1日=21px。左端は「今日の前の週の月曜」（それより前に始まる計画は左へ動かすと見える）
  const width = Math.max(200, box.clientWidth - 120);
  const span = width / DW;
  const mon = add(today, -7 - ((today.getDay() + 6) % 7));
  let start = new Date(Math.max(O, mon));
  if (diff(E, start) < span) start = new Date(Math.max(O, add(E, -Math.floor(span))));
  options.start = start;
  options.end = new Date(start.getTime() + span * DAY);
  const ord = owners(plan);
  const gds = new vis.DataSet(groups.map((g) => ({ ...g, order: ord.indexOf(g.id) })));
  options.groupOrder = 'order';
  const tl = new vis.Timeline(box, ds, gds, options);
  S.timeline = tl; S.items = ds; S.O = O; S.E = E; S.dw = DW;
  // 広い画面では、描いた線表の実の幅から 1日=DW の窓に合わせ直し、下のつまみと結ぶ（スマホは今までの窓のまま）
  if (!NARROW.matches) {
    windowAt(start, DW);
    tl.on('rangechange', syncStrip);
    tl.on('changed', syncStrip);
    syncStrip();
  }
  if (Math.abs(shownDW() - DW) > 0.5) relayout();

  // 今日の線（開いた日の列の真ん中）
  tl.addCustomTime(new Date(today.getTime() + DAY / 2), 'today');
  tl.setCustomTimeMarker('今日', 'today', false);

  // 依存の矢印（timeline-arrows）。ふだんは隠し、押した作業の前後だけ出す
  S.deps = tasks.flatMap((t) => t.depends_on.map((p) => ({ id: `${p}>${t.id}`, id_item_1: p, id_item_2: t.id, from: p, to: t.id })));
  S.arrow = new Arrow(tl, S.deps, { strokeWidth: 1.6, hideWhenItemsNotVisible: false });
  S.arrow._svg.classList.add('deps');
  S.deps.forEach((d, i) => { S.arrow._dependencyPath[i].classList.add('dep'); });

  // マウスを乗せた作業の前後を矢印で見せる（押すとモーダルが開いて線が隠れるため。2026-11-12 の指示）
  const showDeps = (on) => S.deps.forEach((d, i) => S.arrow._dependencyPath[i].classList.toggle('on', !!on && (d.from === on || d.to === on)));
  tl.on('itemover', (p) => { if (!dlg.open && !String(p.item).startsWith('bg-') && !String(p.item).startsWith('d:')) showDeps(p.item); });
  tl.on('itemout', () => { if (!dlg.open) showDeps(null); });

  tl.on('click', (p) => {
    if (!p.item || String(p.item).startsWith('bg-')) return;
    if (String(p.item).startsWith('d:')) openDecision(p.item); else openTask(p.item);
  });
}

// ---- 押した時（詳細はモーダル。画面の位置は動かさない） ----
function highlight(ids, on) {
  const box = document.getElementById('gantt');
  const near = new Set(ids);
  if (on) for (const d of S.deps) { if (d.from === on) near.add(d.to); if (d.to === on) near.add(d.from); }
  box.classList.toggle('sel', near.size > 0);
  S.items.update(S.items.get({ filter: (it) => !!it.base }).map((it) =>
    ({ id: it.id, className: it.base + (it.id === on ? ' on' : near.has(it.id) ? ' near' : '') })));
  S.deps.forEach((d, i) => S.arrow._dependencyPath[i].classList.toggle('on', !!on && (d.from === on || d.to === on)));
}

// 親（FLEET）への知らせ。同じ origin の親だけへ送り、単独で開いた時は何もしない
function toParent(msg) {
  try { if (window.parent !== window) window.parent.postMessage(msg, location.origin); } catch { /* 親が別の origin */ }
}
// 窓は閉じない。FLEET はカードをアプリの枠の上に重ねて開くので、カードからブラウザバックすると開いていた窓のままのガントへ戻る
function openCard(slug) {
  toParent({ type: 'fleet-open-card', slug });
}

// ---- 窓の移り変わりを history に載せる ----
// 窓を開く・窓の中で別の作業や判断へ移るたびに、今の窓を history.state.dlg（{kind, id, n}）に載せて pushState する。
// n は今の計画の中で積んだ窓の数。ブラウザバックで前の窓へ戻り、最初の窓からもう一度バックすると窓が閉じる。
// URL は変えない（窓は URL では開かない）。計画を TOP から開いた印 fromTop はそのまま引き継ぐ
function remember(kind, id) {
  const st = history.state || {};
  const cur = dlg.open ? st.dlg : null;
  if (cur && cur.kind === kind && cur.id === id) return;  // 同じ窓を押し直した時は積まない
  history.pushState({ ...st, dlg: { kind, id, n: (cur ? cur.n : 0) + 1 } }, '', location.href);
}
// 画面の側から窓を閉じる（戻る・計画を移る）。この閉じ方では history を動かさない
function closeQuiet() {
  if (!dlg.open) return;
  S.quiet = true;
  dlg.close();
}
// history.state の窓を画面に出す（無ければ閉じる）
function showState() {
  const d = history.state && history.state.dlg;
  if (!d || !S.plan) return closeQuiet();
  if (d.kind === 'task') openTask(d.id, false); else openDecision(d.id, false);
}

// 窓の位置。動かすまでは真ん中、動かした後はその位置を覚える。
// 端へ寄せても窓が欠けないよう、窓全体をアプリの枠の中に収める（枠の外は FLEET のメニューの下に隠れる）
function placeDialog() {
  const w = dlg.offsetWidth, hgt = dlg.offsetHeight, vw = innerWidth, vh = innerHeight;
  let { x, y } = S.pos || { x: (vw - w) / 2, y: Math.max(16, vh * 0.14) };
  x = Math.min(Math.max(x, 0), Math.max(0, vw - w));
  y = Math.min(Math.max(y, 0), Math.max(0, vh - hgt));
  dlg.style.left = x + 'px'; dlg.style.top = y + 'px';
  return { x, y };
}
// 枠の大きさが変わったら収め直す
addEventListener('resize', () => { if (dlg.open) placeDialog(); });

function grab(e) {
  if (e.button !== 0 || e.target.closest('a,button')) return;
  e.preventDefault();
  const head = e.currentTarget;
  const r = dlg.getBoundingClientRect();
  const dx = e.clientX - r.left, dy = e.clientY - r.top;
  head.setPointerCapture(e.pointerId);
  const move = (m) => { S.pos = { x: m.clientX - dx, y: m.clientY - dy }; S.pos = placeDialog(); };
  const up = () => { head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); head.removeEventListener('pointercancel', up); };
  head.addEventListener('pointermove', move); head.addEventListener('pointerup', up); head.addEventListener('pointercancel', up);
}

// 窓は見出しの帯（題名と札。つかんで動かせる）と本文の2段。本文の塊は中身がある時だけ出す（見出しの文字は付けない）
function openDialog(head, body) {
  dlg.replaceChildren(h('button', { class: 'x', 'aria-label': '閉じる', onclick: () => dlg.close() }, '×'),
    h('div', { class: 'dlg-head', title: 'つかんで動かせます', onpointerdown: grab }, head),
    body.length ? h('div', { class: 'dlg-body' }, body) : null);
  if (!dlg.open) dlg.show();  // 幕を張らずに出す。後ろの計画は押せるまま
  placeDialog();
}
// 幕を張らない窓（show()）はブラウザが Esc で閉じないので、Esc でも × と同じに閉じる
addEventListener('keydown', (e) => { if (e.key === 'Escape' && dlg.open) dlg.close(); });
// × と Esc で閉じた時は、積んだ窓の分だけ history を戻す（閉じた後のバックで窓が再び開かない）
dlg.addEventListener('close', () => {
  S.openId = null;
  if (S.timeline) highlight([], null);
  const quiet = S.quiet;
  S.quiet = false;
  const d = history.state && history.state.dlg;
  if (!quiet && d) history.go(-d.n);
});

function taskLink(id) {
  const t = S.plan.tasks.find((x) => x.id === id);
  // 頭にその作業の色の小さな棒（ガントの棒と同じ色）。押すと窓がその場でその作業に替わる
  return h('a', { class: 'task-link', onclick: () => openTask(id) }, h('i', { class: 'tbar ' + (t ? 's-' + STATUS[t.status] : 's-plan'), 'aria-hidden': 'true' }), tx(t ? t.name : id));
}

// 日付の丸い札。「11/26 木」、幅のある作業は「11/17 火〜11/20 金」
function dateChip(a, b) {
  const one = (x) => [`${x.getMonth() + 1}/${x.getDate()}`, h('small', {}, WD[x.getDay()])];
  return h('span', { class: 'dchip' }, one(a), b && b - a ? ['〜', ...one(b)] : []);
}
// 判断の1行（◆と名前）。決める人の判断は塗った◆、ほかの人の判断は白抜き（ガントの印と同じ）
function decisionRow(x) {
  return h('a', { class: 'drow' + (x.decider === S.rep ? ' rep' : ''), onclick: () => openDecision(`d:${x.decider}:${x.date}`) }, tx(x.name));
}
// メモ。頭の時刻（23:30 など）は大きく出し、続く文を横に並べる。
// 末尾の書き手と日付の添え書き（「（<書き手> 2026-11-08）」）は出さない
function memo(note) {
  note = String(note).replace(/\s*[（(][^（）()]*\d{4}-\d\d-\d\d[^（）()]*[）)]\s*$/, '');
  const m = /^(\d{1,2}:\d\d)[\s。、・]*(.*)$/s.exec(note);
  return h('div', { class: 'memo' }, m ? [h('b', {}, m[1]), m[2] ? h('span', {}, tx(m[2])) : null] : h('span', {}, tx(note)));
}

// push=false は history から窓を戻す時と、結びの確かめが終わって中身を描き直す時（積まない）
function openTask(id, push = true) {
  const t = S.plan.tasks.find((x) => x.id === id);
  if (!t) return;
  if (push) remember('task', id);
  const next = S.plan.tasks.filter((x) => x.depends_on.includes(id)).map((x) => x.id);
  const rel = S.plan.decisions.filter((x) => (x.tasks || []).includes(id));
  const head = [
    h('h2', { id: 'detail-title' }, tx(t.name), ' ', h('span', { class: 'code' }, t.id)),
    h('div', { class: 'meta' }, face(t.owner), h('span', { class: 'who' + (t.owner === S.rep ? ' rep' : '') }, tx(who(t.owner))),
      dateChip(day(t.start), day(t.end)),
      // 状態の札は右へ寄せる（狭い幅で折り返しても同じ段の右端に並ぶ）
      h('span', { class: 'tags' }, h('span', { class: 'gst t-' + STATUS[t.status] }, t.status))),
  ];
  // 前と次は縦の線でつなぎ、このカードは間の点で示す
  const step = (k) => h('div', { class: 'step' }, taskLink(k));
  const body = [];
  if (t.depends_on.length || next.length) {
    body.push(h('div', { class: 'flow' }, t.depends_on.map(step), h('div', { class: 'step me', 'aria-label': 'この作業' }), next.map(step)));
  }
  if (rel.length) body.push(h('div', { class: 'dec' }, rel.map(decisionRow)));
  if (t.note) body.push(memo(t.note));
  if (linked(t.card)) body.push(h('div', { class: 'dlg-card' }, cardCell(t)));
  S.openId = id;
  openDialog(head, body);
  highlight([id], id);
}

function openDecision(gid, push = true) {
  const g = decisionGroups(S.plan).find((x) => x.id === gid);
  if (!g) return;
  if (push) remember('dec', gid);
  S.openId = null;
  const head = [
    h('h2', { id: 'detail-title' }, `${tx(who(g.decider))}が決める`),
    h('div', { class: 'meta' }, face(g.decider), dateChip(day(g.date))),
  ];
  const body = [h('div', { class: 'dec' }, g.list.map((x) => h('div', {},
    h('span', { class: 'drow' + (x.decider === S.rep ? ' rep' : '') }, tx(x.name)),
    (x.tasks || []).length ? h('div', { class: 'dtasks' }, (x.tasks || []).flatMap((k, i) => (i ? ['・', taskLink(k)] : [taskLink(k)]))) : null)))];
  openDialog(head, body);
  highlight(g.list.flatMap((x) => x.tasks || []), null);
}

// ---- 状況を聞く（計画の案件の持ち主へ会話を1つ立てて、FLEET の中で開く） ----
// 画面から書くのはこれだけ。口は FLEET の会話作成と同じ POST /api/card-requests（kind=conversation）。計画の JSON とカードは書かない
const ASK_BODY = (plan) => `計画「${tx(plan.title)}」（案件 ${plan.project}）の今を教えてください。配下のカードを読み、次の3点を1つの投稿で答えてください。`
  + '・今だれが何をしているか ・人がやること ・次のアクションの案を1つ。最後を YES/NO で終えてください。YESが返ったらこの会話の中で進めてください。';
const owners_ = new Map();  // 案件の slug → 持ち主を引く Promise（{ owner } か { why }）。一覧と計画で同じ案件は1回だけ引く
function projectOwner(slug) {
  if (!owners_.has(slug)) owners_.set(slug, (async () => {
    try {
      const d = await getJSON('/api/processes/' + encodeURIComponent(slug));
      return d.owner ? { owner: String(d.owner) } : { why: '案件の持ち主が分からないので聞けません' };
    } catch (e) {
      if (e.kind === 'forbidden') return { why: 'ログインすると聞けます' };
      if (e.kind !== 'missing') return { why: '案件を確かめられないので聞けません' };
    }
    // /api/processes は始まる前（GO 待ち）を返さない。結びの確かめ（verifyLinks）と同じく GO 待ちの一覧で引く
    try {
      const x = (await shelfItems()).find((it) => (it.slug || it.record_id) === slug);
      if (x && x.owner) return { owner: String(x.owner) };
      return { why: x ? '案件の持ち主が分からないので聞けません' : '案件が見つからないので聞けません' };
    } catch (e) {
      return { why: e.kind === 'forbidden' ? 'ログインすると聞けます' : '案件を確かめられないので聞けません' };
    }
  })());
  return owners_.get(slug);
}
let actorReady = null;
function loadActor() {
  actorReady = actorReady || getJSON('/api/user-state').then((d) => {
    // FLEET 本体（frame/ui/js/notify.js の OPERATOR）と同じく principal だけを見る。user-state の応答に authenticated の欄は無い
    const who_ = String((d && d.principal) || '').trim();
    if (who_) S.actor = who_;
    else S.actorWhy = 'ログインすると聞けます';
  }, (e) => { S.actorWhy = e.kind === 'forbidden' ? 'ログインすると聞けます' : '見ている人を確かめられないので聞けません'; });
  return actorReady;
}
const asking = new Set();  // 会話を立てている最中の計画。連打しても POST は1回
const ASK_TIMEOUT_MS = 15000;
// 返事が来ない・サーバが落ちた時は、立ったか分からない。FLEET 本体（board.js conversationCreatedSince）と同じく会話の一覧を取り直し、
// 見ている人が同じ宛先へ同じ本文で、送る少し前より後に立てた会話があればそれを返す（無ければ null＝立っていない）。読めなければ投げる
async function askCreatedSince(owner, body, sentAt) {
  const d = await getJSON('/api/card-requests?kind=conversation');
  return ((d && d.requests) || []).find((r) => String(r.requester || '') === S.actor && String(r.recipient || '') === owner
    && String(r.body || '').trim() === body.trim() && !(Date.parse(r.created_at) < sentAt - 120000)) || null;
}
function askButton(plan, wide) {
  const why = wide ? h('span', { class: 'ask-why' }) : null;
  const b = h('button', { class: 'ask', type: 'button', disabled: true, title: '確かめています…' }, '状況を聞く');
  const block = (msg) => { b.disabled = true; b.title = msg; if (why) why.textContent = msg; };
  let owner = null;
  if (!linked(plan.project)) block('計画に案件が書かれていないので聞けません');
  else Promise.all([loadActor(), projectOwner(plan.project)]).then(([, r]) => {
    if (!S.actor) return block(S.actorWhy);
    if (!r.owner) return block(r.why);
    owner = r.owner;
    b.disabled = asking.has(plan.id); b.title = `${who(owner)}に今の状況を聞く会話を立てます`; if (why) why.textContent = '';
  });
  b.addEventListener('click', async (e) => {
    e.preventDefault(); e.stopPropagation();  // 一覧のカード（計画を開く）へ伝えない
    if (!owner || !S.actor || asking.has(plan.id)) return;
    asking.add(plan.id);
    b.disabled = true; b.title = '会話を立てています…'; b.setAttribute('aria-busy', 'true');  // 文字は変えない（一覧で題名に重ねない幅のまま）
    let id = null, unknown = false, msg = '会話を立てられませんでした。少し置いて押し直してください';
    const body = ASK_BODY(plan), sentAt = Date.now();
    const ac = new AbortController(), timer = setTimeout(() => ac.abort(), ASK_TIMEOUT_MS);
    try {
      const r = await fetch('/api/card-requests', { method: 'POST', credentials: 'same-origin', signal: ac.signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actor: S.actor, kind: 'conversation', recipient: owner, body, idempotency_token: `gantt-ask:${plan.id}:${sentAt}` }) });
      const d = await r.json().catch(() => null);
      if (r.status === 401 || r.status === 403) msg = 'ログインし直すと聞けます';
      if (r.ok && d && d.ok !== false && d.request && d.request.id) id = String(d.request.id);
      else unknown = r.ok || r.status >= 500;  // 2xx で中身が読めない・5xx は立ったか分からない。4xx は断られた
    } catch { unknown = true; /* 返事が来ない（切れた・時間切れ） */ }
    clearTimeout(timer);
    if (unknown) {
      try { const r = await askCreatedSince(owner, body, sentAt); if (r) id = String(r.id); else msg = '会話は立っていません。少し置いて押し直してください'; }
      catch { msg = '会話が立ったか確かめられません。FLEET の会話の一覧を見てから押し直してください'; }
    }
    asking.delete(plan.id);
    b.removeAttribute('aria-busy'); b.disabled = false;
    if (id) { b.title = `${who(owner)}に今の状況を聞く会話を立てます`; if (why) why.textContent = ''; toParent({ type: 'fleet-open-conversation', id }); }
    else { b.title = msg; if (why) why.textContent = msg; }
  });
  return wide ? h('span', { class: 'ask-box' }, why, b) : b;
}

// ---- TOP（計画の一覧。design/build_top.py が正） ----
const NS = 'http://www.w3.org/2000/svg';
const MINI = { row: 9, bar: 5, w: 330 };  // 小さなガントの1人の行の高さ・棒の太さ・幅

function svgEl(tag, attrs) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

function mini(plan, today) {
  const { tasks } = plan;
  const d0 = new Date(Math.min(...tasks.map((t) => day(t.start))));
  const d1 = add(new Date(Math.max(...tasks.map((t) => day(t.end)))), 1);
  const span = Math.max(1, diff(d1, d0));
  const X = (x) => diff(x, d0) / span * MINI.w;
  const rows = [];
  for (const t of tasks) if (!rows.includes(t.owner)) rows.push(t.owner);
  const rank = (o) => (o === S.rep ? 0 : isCustomer(o) ? 2 : 1);
  rows.sort((a, b) => rank(a) - rank(b));
  const H = rows.length * MINI.row;
  const svg = svgEl('svg', { viewBox: `0 -2 ${MINI.w} ${H + 4}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  rows.forEach((o, r) => {
    const y = r * MINI.row + (MINI.row - MINI.bar) / 2;
    for (const t of tasks.filter((t) => t.owner === o)) {
      const x0 = X(day(t.start)), x1 = X(add(day(t.end), 1));
      svg.append(svgEl('rect', { class: 'm-' + STATUS[t.status], x: x0.toFixed(1), y: y.toFixed(1),
        width: Math.max(x1 - x0 - 1, 2).toFixed(1), height: MINI.bar, rx: 1.5 }));
    }
  });
  if (d0 <= today && today <= d1) {
    const x = (X(today) + MINI.w / span / 2).toFixed(1);
    svg.append(svgEl('line', { class: 'm-today', x1: x, x2: x, y1: -2, y2: H + 2 }));
  }
  return h('div', { class: 'mini' }, svg);
}

function planCard(p, today) {
  const href = '?plan=' + encodeURIComponent(p.id);
  const open = (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); go(p.id); };
  const errs = p._broken ? ['計画の JSON を読めない'] : check(p);
  if (errs.length) {
    return h('a', { class: 'plan panel bad', href, onclick: open, 'data-plan': p.id },
      h('h2', {}, tx(p.title || p.id)), h('p', { class: 'when' }, `描けません（${errs.length}か所）`));
  }
  const { tasks } = p;
  if (!tasks.length) {
    return h('a', { class: 'plan panel', href, onclick: open, 'data-plan': p.id }, h('h2', {}, tx(p.title)), h('p', { class: 'when' }, 'まだ作業がありません'));
  }
  const done = tasks.filter((t) => t.status === '完了').length;
  const late = tasks.filter((t) => t.status === '遅れ').length;
  const s = new Date(Math.min(...tasks.map((t) => day(t.start))));
  const e = new Date(Math.max(...tasks.map((t) => day(t.end))));
  const foot = [h('span', { class: 'prog' }, h('i', { style: `width:${tasks.length ? Math.round(done / tasks.length * 100) : 0}%` })),
    h('span', { class: 'cnt' }, `${done}/${tasks.length}`)];
  if (late) foot.push(h('span', { class: 'late' }, `遅れ ${late}`));
  const nxt = S.rep ? p.decisions.filter((x) => x.decider === S.rep && day(x.date) >= today).sort((a, b) => a.date.localeCompare(b.date))[0] : null;
  if (nxt) {
    const n = diff(day(nxt.date), today);
    foot.push(h('span', { class: 'next' }, face(S.rep), h('b', {}, `◆ ${md(day(nxt.date))}`), tx(nxt.name),
      h('em', {}, n === 0 ? '今日' : `あと${n}日`)));
  }
  return h('a', { class: 'plan panel', href, onclick: open, 'data-plan': p.id },
    h('h2', {}, tx(p.title)), h('p', { class: 'when' }, `${md(s)}〜${md(e)}`), mini(p, today), h('div', { class: 'foot' }, foot));
}

// ---- 継続課題の枠（TOP の上。GET /api/parents を1回読むだけ） ----
// 行の頭は 顔（持ち主）・名前・止まっている印 の3つだけ。止まっている印はサーバが数えた stopped_count（ボードの帯と同じ数）を見るだけで、ここで数え直さない。
// 子カードは継続課題の直下と、継続課題に属するプロジェクトの直下だけ（/api/parents の行に既に載っている children）。
// 日付は計画の作業の card がその子カードを指す時だけ持ち、棒で出す。日付の無い、終わっていない子カードは「次の一手」の列に点で出す。
// 休止（paused）は行を薄くして止まっている印を出さない。終了は /api/parents が返さず、返っても board_open=false の行は出さない
function issueRows() {
  const items = ((S.parents && S.parents.items) || []).filter((p) => p && p.id);
  const dated = new Map();  // カードの slug → 計画の作業（日付と状態）
  for (const p of S.list) {
    if (p._broken || check(p).length) continue;
    for (const t of p.tasks) if (linked(t.card)) (dated.get(t.card) || dated.set(t.card, []).get(t.card)).push(t);
  }
  return items.filter((i) => i.kind === ISSUE_KIND && (i.board_open !== false || i.status === 'paused')).map((i) => {
    const kids = [...(i.children || []),
      ...items.filter((p) => p.kind !== ISSUE_KIND && String(p.parent_id || '') === String(i.id)).flatMap((p) => p.children || [])];
    const bars = [], next = [];
    for (const k of kids) {
      const id = String(k.id || ''), col = ((k.display_state || {}).column || {}).key;
      const tasks = dated.get(id) || (k.slug && dated.get(String(k.slug))) || [];
      if (tasks.length) for (const t of tasks) bars.push({ id, t, stop: col === 'blocked' });
      else if (!k.terminal) next.push({ id, title: String(k.title || k.name || id).replace(' ' + id, '').trim(), col });
    }
    return { i, rest: i.status === 'paused', bars, next };
  });
}
function issuePanel(today) {
  const rows = issueRows();
  if (!rows.length) return null;
  const NARROW_ = NARROW.matches;
  const nameW = NARROW_ ? 118 : 272, nextW = NARROW_ ? 56 : 92;
  const DW = NARROW_ ? DW_MIN : Math.max(DW_MIN, Math.floor((Math.min(innerWidth, 1120) - 48 - nameW - nextW) / ISSUE_DAYS));
  const O = add(today, -ISSUE_BEFORE), E = add(O, ISSUE_DAYS - 1);
  const off = (x) => diff(x, O);
  const head = h('div', { class: 'ci-head' });
  for (let n = 0; n < ISSUE_DAYS; n++) {
    const d = add(O, n);
    if (n === 0 || d.getDate() === 1) head.append(h('span', { class: 'mon', style: `left:${n * DW}px` }, `${d.getMonth() + 1}月`));
    const we = d.getDay() % 6 === 0, now = n === ISSUE_BEFORE, mo = d.getDay() === 1;
    head.append(h('span', { class: 'dh' + (we ? ' we' : '') + (now ? ' now' : '') + (mo ? ' mo' : ''), style: `left:${n * DW}px` },
      h('b', {}, d.getDate()), h('i', {}, WD[d.getDay()])));
  }
  const grid = h('div', { class: 'ci-grid', style: `--w:${ISSUE_DAYS * DW}px;--dw:${DW}px;--name:${nameW}px;--next:${nextW}px` },
    h('div', { class: 'ci-corner' }), head, h('div', { class: 'ci-nexth' }, '次の一手'));
  for (const r of rows) {
    const rest = r.rest ? ' ci-row-rest' : '';
    const shown = r.bars.filter(({ t }) => day(t.end) >= O && day(t.start) <= E);
    const hgt = Math.max(52, 24 + shown.length * 30);
    const stop = !r.rest && Number(r.i.stopped_count) > 0;
    grid.append(h('div', { class: 'ci-name' + rest, style: `min-height:${hgt}px`, 'data-issue': r.i.id },
      r.i.owner ? face(r.i.owner) : null,
      h('a', { class: 'ci-title', title: tx(r.i.title || r.i.id), onclick: () => openCard(String(r.i.id)) }, tx(r.i.title || r.i.id)),
      stop ? h('span', { class: 'ci-stop', role: 'img', 'aria-label': '停止中', title: '停止中' }) : null));
    const tl = h('div', { class: 'ci-tl' + rest, style: `min-height:${hgt}px` });
    for (let n = 0; n < ISSUE_DAYS; n++) if (add(O, n).getDay() % 6 === 0) tl.append(h('span', { class: 'we', style: `left:${n * DW}px` }));
    tl.append(h('span', { class: 'today', style: `left:${ISSUE_BEFORE * DW + DW / 2 - 1}px` }));
    shown.forEach(({ id, t, stop: st }, lane) => {
      const a = Math.max(0, off(day(t.start))), b = Math.min(ISSUE_DAYS - 1, off(day(t.end)));
      const w = (b - a + 1) * DW, name = tx(t.name);
      const inside = w >= textW(name) + 14;
      tl.append(h('span', { class: 'gbar ' + (st ? 's-late' : 's-' + STATUS[t.status]), style: `left:${a * DW}px;width:${w}px;top:${12 + lane * 30}px`,
        title: name, onclick: () => openCard(id) }, h('span', { class: inside ? 'in' : 'out' }, name)));
    });
    grid.append(tl);
    const NEXT_CLS = { blocked: 's-stop', running: 's-doing' };
    grid.append(h('div', { class: 'ci-next' + rest }, r.next.map((k) => h('i', { class: NEXT_CLS[k.col] || 's-plan', title: tx(k.title),
      role: 'link', tabindex: '0', 'aria-label': tx(k.title), onclick: () => openCard(k.id) }))));
  }
  const li = (cls, label) => h('li', {}, h('span', { class: 'sw ' + cls }), label);
  const scroll = h('div', { class: 'ci-scroll' }, grid);
  const sec = h('section', { class: 'panel ci', 'data-issues': '' }, h('h2', {}, '継続課題'),
    h('ul', { class: 'glegend' }, li('s-plan', '予定'), li('s-doing', '作業中'), li('s-done', '完了'), li('s-late', '遅れ・停止中')), scroll);
  // 狭い幅は今日の3日前から見せる
  if (NARROW_) requestAnimationFrame(() => { scroll.scrollLeft = (ISSUE_BEFORE - 3) * DW; });
  return sec;
}

// 全部の作業が完了の計画は「終わった計画」へたたむ。描けない計画は理由が見えるよう動いている側に置く
function renderTop() {
  S.plan = null;
  const today = add(new Date(), 0);
  const finished = (p) => !p._broken && !check(p).length && p.tasks.length > 0 && p.tasks.every((t) => t.status === '完了');
  const live = S.list.filter((p) => !finished(p)), fin = S.list.filter(finished);
  const nodes = [h('h1', {}, 'ガント')];
  const issues = issuePanel(today);
  if (issues) nodes.push(issues);
  if (!S.list.length) {
    nodes.push(message(['まだ計画はありません', '会社の app-results/gantt.json に計画を書くと、ここに並びます']));
    return show(...nodes);
  }
  nodes.push(h('p', { class: 'lead' }, `動いている計画 ${live.length}`));
  // 「状況を聞く」はカード（<a>）の外に置き、カードの右上に重ねる（押しても計画のガントは開かない）。描けない計画には出さない
  const cell = (p) => {
    const ok = !p._broken && !check(p).length;
    return h('div', { class: ok ? 'pcell' : null }, planCard(p, today), ok ? askButton(p, false) : null);
  };
  if (live.length) nodes.push(h('div', { class: 'plans' }, live.map(cell)));
  if (fin.length) {
    nodes.push(h('details', { class: 'fin' }, h('summary', {}, `終わった計画 ${fin.length}`),
      h('div', { class: 'plans' }, fin.map(cell))));
  }
  show(...nodes);
}

function backLink() {
  // 窓を積んでいる時は、その分も一度に戻る（TOP へ戻る途中で窓が開き直さない）
  return h('a', { class: 'back', href: './', onclick: (e) => {
    e.preventDefault();
    const st = history.state || {};
    if (st.fromTop) history.go(-1 - ((st.dlg && st.dlg.n) || 0)); else go(null);
  } }, '計画の一覧');
}

// ---- 切り替え（?plan=<id> があれば計画、無ければ TOP） ----
function go(id) {
  const u = new URL(location.href);
  if (id) u.searchParams.set('plan', id); else u.searchParams.delete('plan');
  history.pushState(id ? { fromTop: true } : null, '', u);
  route();
}

function route() {
  closeQuiet();
  if (S.timeline) { S.timeline.destroy(); S.timeline = null; }
  const want = new URL(location.href).searchParams.get('plan');
  const p = want && S.list.find((x) => x.id === want);
  if (!p) return renderTop();
  window.scrollTo(0, 0);
  if (p._broken) {
    return show(backLink(), h('section', { class: 'panel bad' }, h('p', { class: 'msg' }, '計画を読めませんでした'), h('p', { class: 'msg sub' }, '計画の JSON の書き方を手順書 gantt-plan で確かめてください')));
  }
  const errs = check(p);
  if (errs.length) {
    return show(backLink(), h('h1', {}, tx(p.title || p.id || '計画')),
      h('section', { class: 'panel bad' }, h('p', { class: 'msg' }, `この計画は描けません（${errs.length}か所）`),
        h('ul', { class: 'errs' }, errs.map((e) => h('li', {}, tx(e))))));
  }
  render(p);
  showState();  // 窓を積んだ history の位置へ戻ってきた時（再読み込みを含む）はその窓を出す
}
// 同じ計画の中の移り変わり（窓だけが違う）は描き直さず窓だけ替える
window.addEventListener('popstate', () => {
  const want = new URL(location.href).searchParams.get('plan');
  if (S.timeline && S.plan && want === S.plan.id) showState(); else route();
});

async function main() {
  let doc;
  try {
    [doc, S.members, S.parents] = await Promise.all([
      getJSON('/api/app-results/gantt').catch((e) => { if (e.kind === 'missing') return null; throw e; }),
      getJSON('/api/members').catch(() => null),
      getJSON('/api/parents').catch(() => null),  // 継続課題の枠。読めなければ枠を出さない
    ]);
  } catch (e) {
    if (e.kind === 'forbidden') return show(message(['この画面はこの会社の人だけが見られます']));
    return show(h('section', { class: 'panel bad' }, h('p', { class: 'msg' }, '計画を読めませんでした'), h('p', { class: 'msg sub' }, '少し置いて開き直してください')));
  }
  S.rep = (S.members && S.members.representative) || null;
  S.repCall = S.rep ? String((((S.members.profiles || {})[S.rep]) || {}).call_name || '').trim() : '';
  const plans = Array.isArray(doc?.plans) ? doc.plans : [];
  const list = plans.map((plan, index) => {
    if (plan && typeof plan.id === 'string' && plan.id) return plan;
    return { id: 'invalid-plan-' + (index + 1), title: '計画 ' + (index + 1), tasks: null, _broken: true };
  });
  const names = new Set();
  for (const p of list) {
    for (const o of [...(p.tasks || []).map((t) => t && t.owner), ...(p.decisions || []).map((x) => x && x.decider)]) {
      if (typeof o === 'string' && isCustomer(o)) names.add(o.split(':', 2)[1]);
    }
  }
  S.hide = [...names].filter(Boolean).sort((a, b) => b.length - a.length);
  S.list = list;
  route();
}

main();
