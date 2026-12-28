'use strict';
/* 归云驿站 1.0
   ——邮箱验证码登录，数据存 Cloudflare D1（经 /api/yizhan）；preview.html 下走浏览器内的 mock-api.js（手动「过一日」）。 */

/* ================= 基础数据 ================= */
const DAY = 86400000, HOUR = 3600000;
const TOKEN_KEY = 'guiyun-yizhan-token-v1';
const PREVIEW = typeof window !== 'undefined' && !!window.__YZ_PREVIEW__;
const EMBEDDED = typeof window !== 'undefined' && !!window.__YZ_EMBEDDED__;

const DOMAINS = [
  { name: '春台', motto: '东风解冻，草木萌动', color: '#4f7a52', tint: '#dfe9d5' },
  { name: '荷浦', motto: '南风送荷，万物繁茂', color: '#b65c3e', tint: '#f3dfcf' },
  { name: '秋陵', motto: '西风起处，禾黍登场', color: '#a07a24', tint: '#efe3c2' },
  { name: '雪原', motto: '北陆凝寒，围炉待春', color: '#4a6b85', tint: '#d9e2e8' }
];
const STATIONS = [
  { i: 0, jie: '立春', name: '柳眼渡', domain: 0, brief: '河柳初黄，风里已有咬春盘的香气', resident: '柳烟客' },
  { i: 1, jie: '雨水', name: '烟雨津', domain: 0, brief: '獭祭鱼，鸿雁北来，渡口一片烟雨', resident: '听雨生' },
  { i: 2, jie: '惊蛰', name: '闻雷坡', domain: 0, brief: '一声春雷，桃花始华，仓庚初鸣', resident: '闻雷子' },
  { i: 3, jie: '春分', name: '玄鸟台', domain: 0, brief: '燕子归梁，台上有人竖蛋，纸鸢试风', resident: '玄鸟客' },
  { i: 4, jie: '清明', name: '纸鸢坪', domain: 0, brief: '插柳踏青，坪上纸鸢比云高', resident: '纸鸢客' },
  { i: 5, jie: '谷雨', name: '牡丹坡', domain: 0, brief: '牡丹吐蕊，坡下新煎谷雨茶', resident: '牡丹客' },
  { i: 6, jie: '立夏', name: '新绿坞', domain: 1, brief: '称人斗蛋，坞里尝三新', resident: '新绿客' },
  { i: 7, jie: '小满', name: '苦菜陂', domain: 1, brief: '苦菜秀，麦穗渐黄，陂上风暖', resident: '苦菜翁' },
  { i: 8, jie: '芒种', name: '煮梅渡', domain: 1, brief: '送花神，煮青梅，渡口梅香', resident: '煮梅客' },
  { i: 9, jie: '夏至', name: '荷风渡', domain: 1, brief: '昼最长，荷风送扇，一碗夏至面', resident: '荷风客' },
  { i: 10, jie: '小暑', name: '晒书台', domain: 1, brief: '晒书晒衣，台头一壶伏茶', resident: '晒书客' },
  { i: 11, jie: '大暑', name: '流萤浦', domain: 1, brief: '腐草为萤，浦上星火点点', resident: '流萤客' },
  { i: 12, jie: '立秋', name: '梧桐阶', domain: 2, brief: '一叶梧桐报秋，阶前凉风初至', resident: '梧桐客' },
  { i: 13, jie: '处暑', name: '雁回原', domain: 2, brief: '鹰乃祭鸟，原上放灯，暑气渐收', resident: '放灯客' },
  { i: 14, jie: '白露', name: '蒹葭渚', domain: 2, brief: '蒹葭苍苍，渚边收露煮茶', resident: '蒹葭客' },
  { i: 15, jie: '秋分', name: '桂影台', domain: 2, brief: '桂子月中落，台前祭月竖蛋', resident: '桂影客' },
  { i: 16, jie: '寒露', name: '菊华篱', domain: 2, brief: '菊有黄华，篱下有人登高携酒', resident: '菊华客' },
  { i: 17, jie: '霜降', name: '枫叶渡', domain: 2, brief: '霜叶红透，渡口柿子正甜', resident: '枫叶客' },
  { i: 18, jie: '立冬', name: '藏冬坞', domain: 3, brief: '水始冰，坞里酿酒补冬', resident: '藏冬客' },
  { i: 19, jie: '小雪', name: '腌菜坊', domain: 3, brief: '虹藏不见，坊间腌菜挂腊味', resident: '腌菜翁' },
  { i: 20, jie: '大雪', name: '围炉轩', domain: 3, brief: '雪落无声，轩中炉火正暖', resident: '围炉客' },
  { i: 21, jie: '冬至', name: '数九台', domain: 3, brief: '一阳初生，台上画消寒图，数九待春', resident: '数九客' },
  { i: 22, jie: '小寒', name: '探梅坳', domain: 3, brief: '鹊始巢，坳里腊梅初放', resident: '探梅客' },
  { i: 23, jie: '大寒', name: '守岁台', domain: 3, brief: '岁除将至，台上扫尘备年货', resident: '守岁客' }
];
const HUB = { i: 24, jie: '归云', name: '归云驿', domain: -1, brief: '云京总驿，钱庄与邮册总社所在', resident: '总驿丞' };
const ALL = [...STATIONS, HUB];
const HUBS = [3, 9, 15, 21];
const THEMES = ['山中来信', '四时来信', '读书札记', '闲谈杂记'];
const SHEDS = [
  { name: '松风亭', desc: '日常闲谈', color: '#4d6350' },
  { name: '读书处', desc: '读书与典籍', color: '#3f5d78' },
  { name: '四时堂', desc: '节气、风物与饮食', color: '#a07a24' },
  { name: '百工坊', desc: '传统手艺与器物', color: '#9c5a2a' },
  { name: '山水间', desc: '旅行、摄影与见闻', color: '#5b7a6a' }
];
const NOTE_SIGNS = ['留笺', '投宿', '过客'];
const KS = [1, 2, 4, 8];

/* ================= 路网 ================= */
const ADJ = Array.from({ length: 25 }, () => []);
for (let i = 0; i < 24; i++) { const j = (i + 1) % 24; ADJ[i].push(j); ADJ[j].push(i); }
HUBS.forEach(h => { ADJ[24].push(h); ADJ[h].push(24); });
function pathBetween(a, b) {
  if (a === b) return [a];
  const prev = new Array(25).fill(-1); const q = [a]; prev[a] = a;
  for (let qi = 0; qi < q.length; qi++) {
    const u = q[qi]; if (u === b) break;
    for (const v of ADJ[u]) if (prev[v] === -1) { prev[v] = u; q.push(v); }
  }
  const p = []; let cur = b;
  while (cur !== a) { p.push(cur); cur = prev[cur]; }
  p.push(a); return p.reverse();
}
function hopsOf(a, b) { return a === b ? 1 : pathBetween(a, b).length - 1; }
function stShort(i) { return i === 24 ? '归云驿' : ALL[i].jie + '驿'; }
function stTitle(i) { return i === 24 ? '归云驿' : ALL[i].jie + '驿'; }
function stSub(i) { return i === 24 ? '云京 · 总驿' : ALL[i].name; }
function placeName(i) { return i === 24 ? '归云驿 · 云京' : ALL[i].jie + '驿 · ' + ALL[i].name; }

/* ================= 小工具 ================= */
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function hash(n) { let x = (Math.imul(n | 0, 2654435761)) >>> 0; x ^= x >>> 15; x = Math.imul(x, 2246822519) >>> 0; x ^= x >>> 13; x = Math.imul(x, 3266489917) >>> 0; x ^= x >>> 16; return x >>> 0; }
function cnDay(ts) { return Math.floor((ts + 8 * HOUR) / DAY); }
function fmtDate(ts) { const d = new Date(ts + 8 * HOUR); return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日`; }
function relDay(ts) {
  const now = state ? state.now : Date.now();
  const d = cnDay(now) - cnDay(ts);
  if (d <= 0) { const hrs = Math.floor((now - ts) / HOUR); if (hrs <= 0) return '方才'; if (hrs < 6) return `${hrs} 小时前`; return '今日'; }
  return d === 1 ? '昨日' : `${d} 日前`;
}
function sum(arr) { return arr.reduce((a, b) => a + b, 0); }

/* ================= 存储与接口 ================= */
const store = {
  async get(k) {
    try { if (typeof mausbot !== 'undefined' && mausbot.state && mausbot.state.get) { const v = await mausbot.state.get(k); if (v !== undefined && v !== null) return v; } } catch (e) {}
    try { const s = localStorage.getItem(k); return s ? JSON.parse(s) : null; } catch (e) { return null; }
  },
  async set(k, v) {
    try { if (typeof mausbot !== 'undefined' && mausbot.state && mausbot.state.set) await mausbot.state.set(k, v); } catch (e) {}
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {}
  },
  async del(k) {
    try { if (typeof mausbot !== 'undefined' && mausbot.state && mausbot.state.set) await mausbot.state.set(k, null); } catch (e) {}
    try { localStorage.removeItem(k); } catch (e) {}
  }
};
window.__yzStore = store;

let state = null;   // 服务端返回的整包 state
let token = '';
let browsing = false;
/* 首页入口卡可带 #notes / #letters / #tea / #journal 等，登录或落户后落到对应去处 */
const HASH_VIEWS = { home: 'home', notes: 'notes', letters: 'letters', shelf: 'letters', tea: 'tea', journal: 'journal', map: 'map', notice: 'notice' };
let pendingView = '';
function requestedView() {
  try {
    const h = String(location.hash || '').replace(/^#/, '').toLowerCase();
    if (HASH_VIEWS[h]) return HASH_VIEWS[h];
  } catch (e) {}
  return '';
}
function takePendingView() { const v = pendingView; pendingView = ''; return v || 'home'; }

function apiURL() {
  const h = location.hostname;
  if (h === 'guiyun.org' || h === 'www.guiyun.org') return 'https://guiyunji.pages.dev/api/yizhan';
  return '/api/yizhan';
}
async function cloudCall(action, payload) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers['authorization'] = 'Bearer ' + token;
  let r;
  try { r = await fetch(apiURL(), { method: 'POST', headers, body: JSON.stringify(Object.assign({ action }, payload || {})) }); }
  catch (e) { return { ok: false, error: '连不上驿站（网络或服务未启动）' }; }
  try { return await r.json(); } catch (e) { return { ok: false, error: '驿站没有回话（' + r.status + '）' }; }
}
async function api(action, payload) {
  let res;
  if (PREVIEW && window.YzMock) res = await window.YzMock.call(action, payload || {}, token);
  else res = await cloudCall(action, payload || {});
  if (res && res.token) { token = res.token; await store.set(TOKEN_KEY, token); }
  if (!res || !res.ok) { const msg = (res && res.error) || '出了点岔子'; toast(msg); throw new Error(msg); }
  if (res.shelf && res.tea) state = res;
  return res;
}

/* ================= 界面状态 ================= */
function freshDraft() { return { title: '', theme: '山中来信', body: '', mode: 'shelf', toStation: null, replyTo: null, forcedLose: false }; }
const ui = {
  view: 'home', sel: 3, boxTab: 'in', lettersTab: 'shelf', lettersFilter: 'all',
  teaShed: 'all', teaSel: null, teaCompose: false, modal: null, draft: freshDraft(),
  auth: freshAuth()
};
function freshAuth() { return { email: '', code: '', sent: false, devCode: '', sending: false, verifying: false, already: false, wait: 0 }; }
function resetUI() {
  Object.assign(ui, { view: 'home', sel: 3, boxTab: 'in', lettersTab: 'shelf', lettersFilter: 'all', teaShed: 'all', teaSel: null, teaCompose: false, modal: null, draft: freshDraft() });
  ui.auth = freshAuth();
}
function hasProfile() { return !!(state && state.profile && state.profile.alias); }
function ensureProfile() {
  if (hasProfile()) return true;
  toast(browsing ? '先登录并取个别号落户，就能留笺、写信了' : '先取个别号落户，就能留笺、写信了');
  return false;
}

/* ================= 邮票与舆图 ================= */
let _uid = 0;
function stampSVG(denom, size = 64) {
  const u = 'st' + (++_uid);
  const color = denom === 8 ? '#9c3b2a' : denom === 4 ? '#3d5a80' : denom === 2 ? '#9c5a2a' : '#3f6b5a';
  const w = 100, h = 124;
  let holes = '';
  for (let x = 10; x <= w - 10; x += 10) holes += `<circle cx="${x}" cy="4" r="3.1" fill="black"/><circle cx="${x}" cy="${h - 4}" r="3.1" fill="black"/>`;
  for (let y = 14; y <= h - 14; y += 10) holes += `<circle cx="4" cy="${y}" r="3.1" fill="black"/><circle cx="${w - 4}" cy="${y}" r="3.1" fill="black"/>`;
  let art = '';
  if (denom === 8) {
    let grid = '';
    for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
      const cx = 35.7 + c * 3.3 + 1.15, cy = 64 + r * 3.3 + 1.15;
      const filled = (r * 9 + c) < 9;
      grid += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="1.1" fill="${filled ? '#9c3b2a' : 'none'}" stroke="${filled ? '#9c3b2a' : '#b99a86'}" stroke-width="0.5"/>`;
    }
    art = `
      <text x="50" y="25" text-anchor="middle" font-size="8" fill="#6b5a44" letter-spacing="2.4">归云驿路</text>
      <text x="50" y="47" text-anchor="middle" font-size="21" fill="#9c3b2a" letter-spacing="3" font-family="serif">冬至</text>
      <text x="50" y="59" text-anchor="middle" font-size="8" fill="#6b5a44" letter-spacing="2">数九台</text>
      ${grid}
      <text x="50" y="104" text-anchor="middle" font-size="7.5" fill="#6b5a44" letter-spacing="1">一阳生</text>
      <text x="19" y="104" font-size="8" fill="#6b5a44">八文</text>
      <text x="81" y="104" text-anchor="end" font-size="8" fill="#6b5a44">邮资</text>`;
  } else {
    const cn = { 1: '一', 2: '二', 4: '四' }[denom];
    art = `
      <text x="50" y="27" text-anchor="middle" font-size="9.5" fill="#6b5a44" letter-spacing="3">归云驿路</text>
      <rect x="40" y="33" width="20" height="42" fill="none" stroke="${color}" stroke-width="1.2"/>
      <text x="50" y="55" text-anchor="middle" font-size="20" fill="${color}" font-family="serif">${cn}</text>
      <text x="50" y="70" text-anchor="middle" font-size="11" fill="${color}">文</text>
      <text x="50" y="92" text-anchor="middle" font-size="9.5" fill="#6b5a44" letter-spacing="3">素票</text>
      <text x="50" y="107" text-anchor="middle" font-size="8.5" fill="#8a7a62" letter-spacing="1">一日一驿 · 一文</text>`;
  }
  return `<svg class="stamp-svg" style="width:${size}px;height:${Math.round(size * 1.24)}px;flex:none;display:block" viewBox="0 0 ${w} ${h}" aria-label="${denom}文邮票">
    <defs><mask id="${u}"><rect width="${w}" height="${h}" fill="black"/><rect x="7" y="7" width="${w - 14}" height="${h - 14}" rx="2" fill="white"/>${holes}</mask></defs>
    <g mask="url(#${u})">
      <rect x="6" y="6" width="${w - 12}" height="${h - 12}" fill="#fbf4e2"/>
      <rect x="13" y="13" width="${w - 26}" height="${h - 26}" fill="none" stroke="${color}" stroke-width="1.4"/>
      <rect x="16" y="16" width="${w - 32}" height="${h - 32}" fill="none" stroke="${color}" stroke-width="0.5" opacity=".65"/>
      ${art}
    </g>
  </svg>`;
}

function mapSVG() {
  const C = 560, R = 360, parts = [];
  parts.push(`<defs>
    <radialGradient id="mapWash" cx="50%" cy="50%" r="52%"><stop offset="0%" stop-color="#fbf8ec"/><stop offset="70%" stop-color="#f4ecd8"/><stop offset="100%" stop-color="#eadfc4"/></radialGradient>
    <filter id="mapSoft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="10"/></filter>
  </defs>`);
  parts.push(`<rect x="20" y="70" width="1080" height="960" fill="url(#mapWash)" rx="8"/>`);
  const wedges = [{ from: -90, to: 0, fill: '#a9c49a', op: .42 }, { from: 0, to: 90, fill: '#e3b28a', op: .40 }, { from: 90, to: 180, fill: '#e2c878', op: .40 }, { from: 180, to: 270, fill: '#a9bccb', op: .42 }];
  const pt = (deg, r) => [C + r * Math.cos(deg * Math.PI / 180), C + r * Math.sin(deg * Math.PI / 180)];
  let wg = '';
  wedges.forEach(w => { const [x1, y1] = pt(w.from, 392), [x2, y2] = pt(w.to, 392); wg += `<path d="M${C} ${C} L${x1.toFixed(1)} ${y1.toFixed(1)} A392 392 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z" fill="${w.fill}" opacity="${w.op}"/>`; });
  parts.push(`<g filter="url(#mapSoft)">${wg}</g>`);
  parts.push(`<circle cx="${C}" cy="${C}" r="${R}" fill="none" stroke="#cbb98e" stroke-width="30" opacity=".32" filter="url(#mapSoft)"/>`);
  DOMAINS.forEach((dm, di) => {
    const midDeg = -90 + (di * 6 + 2.5) * 15; const [x, y] = pt(midDeg, 268);
    parts.push(`<text x="${x.toFixed(1)}" y="${(y + 10).toFixed(1)}" text-anchor="middle" font-size="30" fill="${dm.color}" opacity=".62" letter-spacing="6" style="font-family:var(--serif)">${dm.name.slice(0, 1)}　${dm.name.slice(1)}</text>`);
  });
  parts.push(`<circle cx="${C}" cy="${C}" r="${R}" fill="none" stroke="#5d513f" stroke-width="2.2" opacity=".85"/>`);
  HUBS.forEach(h => { const [x, y] = pt(-90 + h * 15, R); parts.push(`<line x1="${C}" y1="${C}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#8a3a2a" stroke-width="2.4" stroke-dasharray="9 8" opacity=".8"/>`); });
  STATIONS.forEach(s => {
    const a = (-90 + s.i * 15) * Math.PI / 180; const x = C + R * Math.cos(a), y = C + R * Math.sin(a);
    const dm = DOMAINS[s.domain], hub = HUBS.includes(s.i), sel = ui.sel === s.i;
    const cosv = Math.cos(a); let anchor = 'middle', dx = 0;
    if (cosv > 0.25) { anchor = 'start'; dx = 8; } else if (cosv < -0.25) { anchor = 'end'; dx = -8; }
    const sinv = Math.sin(a); const dy = sinv < -0.3 ? 4 : sinv > 0.3 ? 10 : 6;
    const lx = C + (R + 24) * Math.cos(a) + dx, ly = C + (R + 24) * Math.sin(a) + dy;
    parts.push(`<g class="stn ${sel ? 'sel' : ''}" data-action="select-station" data-station="${s.i}">
      <circle class="hit" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="22"/>
      ${sel ? `<circle class="pulse" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="8"/>` : ''}
      <circle class="dot" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${hub ? 9 : 6.5}" stroke="${dm.color}"/>
      <text class="lbl" x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${anchor}">${s.jie}<tspan class="sub"> · ${s.name}</tspan></text>
    </g>`);
  });
  const hsel = ui.sel === 24;
  parts.push(`<g class="stn ${hsel ? 'sel' : ''}" data-action="select-station" data-station="24">
    <circle class="hit" cx="${C}" cy="${C}" r="76"/>
    ${hsel ? `<circle class="pulse" cx="${C}" cy="${C}" r="60"/>` : ''}
    <circle cx="${C}" cy="${C}" r="62" fill="#faf5e6" stroke="#8a3a2a" stroke-width="3"/>
    <circle cx="${C}" cy="${C}" r="52" fill="none" stroke="#8a3a2a" stroke-width="1" stroke-dasharray="2 5" opacity=".7"/>
    <text class="hub-lbl" x="${C}" y="${C - 3}" text-anchor="middle" font-size="27" fill="#3b3227">归云驿</text>
    <text class="hub-lbl" x="${C}" y="${C + 22}" text-anchor="middle" font-size="14" fill="#7a6a55">云京 · 总驿</text>
  </g>`);
  return `<svg viewBox="20 70 1080 960" role="img" aria-label="归云洲驿路舆图：二十四节气驿环列四周，中为归云驿">${parts.join('')}</svg>`;
}

/* ================= 公共片段 ================= */
function unreadCount() { return state.letters.filter(l => l.dir === 'in' && l.state === 'delivered' && !l.read).length; }
function themeTag(theme) {
  const cls = theme === '四时来信' ? 'gold' : theme === '读书札记' ? 'blue' : theme === '闲谈杂记' ? 'grey' : '';
  return `<span class="tag ${cls}">${esc(theme)}</span>`;
}
function signTag(sign) { return `<span class="sign-tag">${esc(sign)}</span>`; }
function reportBtn(kind, id) { return `<button class="link-btn danger" data-action="report" data-kind="${kind}" data-id="${id}">举报</button>`; }

function noteItemHTML(n, compact) {
  const mine = n.mine;
  return `<article class="note-card ${compact ? 'home-note' : ''}">
    <div class="${compact ? 'txt' : 'note-text'}">${signTag(n.sign)}${esc(n.text)}</div>
    <div class="${compact ? 'meta' : 'note-meta'}">
      <span>${mine ? `<b style="color:var(--green-d)">${esc(n.alias)}（你）</b>` : esc(n.alias)} · ${stShort(n.station)} · ${relDay(n.at)}</span>
      <span class="acts">
        <button class="link-btn" data-action="reply-note" data-id="${n.id}">回一笺</button>
        ${mine ? `<button class="link-btn danger" data-action="delete-note" data-id="${n.id}">收起</button>` : (!state.profile ? '' : reportBtn('note', n.id))}
      </span>
    </div>
  </article>`;
}

function shelfCardHTML(s) {
  const snippet = s.body.replace(/\n+/g, ' ').slice(0, 70);
  return `<article class="letter-card ${s.mine ? 'mine' : ''}" data-action="open-shelf" data-id="${s.id}">
    <div class="row">${themeTag(s.theme)}${s.mine ? '<span class="tag grey">你写的</span>' : ''}</div>
    <h3>${esc(s.title)}</h3>
    <p class="excerpt">${esc(snippet)}${s.body.length > 70 ? '…' : ''}</p>
    <div class="byline"><span>${esc(s.alias)} · ${stShort(s.station)}</span><span>${relDay(s.at)}</span></div>
    <div class="actions">
      <button class="link-btn" data-action="open-shelf" data-id="${s.id}">读全信</button>
      <button class="link-btn" data-action="reply-shelf" data-id="${s.id}">回一笺</button>
      ${s.mine ? `<button class="link-btn danger" data-action="delete-shelf" data-id="${s.id}">收回</button>` : ''}
    </div>
  </article>`;
}

/* ================= 首页 ================= */
function heroHTML() {
  return `<section class="hero">
    <div class="hero-art" aria-hidden="true">
      <svg viewBox="0 0 1200 400" preserveAspectRatio="xMaxYMax slice">
        <defs>
          <linearGradient id="heroSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f5eedb"/><stop offset="1" stop-color="#e9e2cd"/></linearGradient>
          <linearGradient id="heroFar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b9c3b0"/><stop offset="1" stop-color="#d7dccb"/></linearGradient>
          <linearGradient id="heroMid" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8a9c86"/><stop offset="1" stop-color="#b6c0ac"/></linearGradient>
          <linearGradient id="heroNear" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5a705b"/><stop offset="1" stop-color="#7f917b"/></linearGradient>
          <linearGradient id="heroFore" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3c4f3e"/><stop offset="1" stop-color="#2f3f32"/></linearGradient>
          <filter id="heroBlur" x="-20%" y="-40%" width="140%" height="180%"><feGaussianBlur stdDeviation="14"/></filter>
        </defs>
        <rect width="1200" height="400" fill="url(#heroSky)"/>
        <circle cx="905" cy="102" r="46" fill="#ead9b4" opacity=".9"/>
        <circle cx="905" cy="102" r="78" fill="#ead9b4" opacity=".28" filter="url(#heroBlur)"/>
        <path d="M0 262 C 80 232 140 196 215 216 C 285 235 330 180 415 190 C 505 201 545 152 640 172 C 720 189 785 150 875 178 C 950 202 1005 186 1080 208 C 1135 224 1175 232 1200 236 L1200 400 L0 400 Z" fill="url(#heroFar)" opacity=".85"/>
        <ellipse cx="560" cy="262" rx="600" ry="26" fill="#f7f2e4" opacity=".75" filter="url(#heroBlur)"/>
        <path d="M0 318 C 95 292 170 252 255 274 C 330 294 400 240 495 264 C 575 284 640 246 730 266 C 812 284 890 250 975 272 C 1060 294 1130 286 1200 298 L1200 400 L0 400 Z" fill="url(#heroMid)" opacity=".92"/>
        <ellipse cx="700" cy="330" rx="560" ry="20" fill="#f3eedf" opacity=".55" filter="url(#heroBlur)"/>
        <path d="M0 352 C 120 326 220 318 340 340 C 450 360 540 322 660 338 C 770 353 860 330 960 342 C 1050 352 1130 346 1200 352 L1200 400 L0 400 Z" fill="url(#heroNear)"/>
        <g transform="translate(958 316)" fill="#33453a">
          <rect x="-26" y="6" width="52" height="4" rx="1"/>
          <rect x="-19" y="-18" width="4" height="24"/><rect x="15" y="-18" width="4" height="24"/>
          <rect x="-15" y="-18" width="30" height="3"/>
          <path d="M-34 -16 Q -18 -40 0 -44 Q 18 -40 34 -16 Q 16 -24 0 -24 Q -16 -24 -34 -16 Z"/>
          <rect x="-2" y="-52" width="4" height="10"/>
        </g>
        <g transform="translate(1048 322)" fill="#2f4035">
          <rect x="-3" y="0" width="6" height="42"/>
          <path d="M-26 4 Q 0 -12 26 4 Q 12 0 0 0 Q -12 0 -26 4 Z"/>
          <path d="M-22 -12 Q 0 -28 22 -12 Q 10 -16 0 -16 Q -10 -16 -22 -12 Z"/>
          <path d="M-17 -26 Q 0 -40 17 -26 Q 8 -30 0 -30 Q -8 -30 -17 -26 Z"/>
        </g>
        <path d="M0 400 L0 366 C 150 350 300 372 470 384 C 640 396 800 372 960 376 C 1060 378 1140 384 1200 380 L1200 400 Z" fill="url(#heroFore)"/>
        <g stroke="#4a5b4a" stroke-width="2" fill="none" stroke-linecap="round" opacity=".75">
          <path d="M748 92 q 7 -7 13 0 q 6 -7 13 0"/><path d="M792 72 q 6 -6 11 0 q 5 -6 11 0"/><path d="M715 112 q 5 -5 9 0 q 4 -5 9 0"/>
        </g>
      </svg>
    </div>
    <div class="hero-copy">
      <div class="eyebrow">归云集 · 山水之间</div>
      <h1>行至山水间，且在此歇脚。</h1>
      <p class="lede">山路迢迢，来者皆是客。一盏清茶，一纸闲笺。</p>
      <div class="hero-meta">丙午冬　·　今日有客来访　·　山中有信</div>
      <div class="hero-actions">
        <button class="btn light" data-action="start-note">留一纸闲笺</button>
        <button class="btn ghost-light" data-action="nav" data-view="map">去驿路寄信</button>
      </div>
    </div>
  </section>`;
}

function viewHome() {
  const quicks = [
    ['notes', '笺', '驿亭', '来客留言'], ['letters', '书', '驿书', '书信往来'], ['map', '驿', '驿路', '寄信 · 失物'],
    ['tea', '茶', '茶棚', '闲谈交流'], ['journal', '囊', '行囊', '旅行手记'], ['notice', '榜', '告示栏', '山中近讯']
  ];
  const notes = state.notes.slice(0, 4);
  const shelfLatest = state.shelf.slice(0, 2);
  return `${heroHTML()}
    <div class="sect-head"><div><h2>驿站去处</h2><p>不必匆忙，择一处坐坐。</p></div></div>
    <div class="quick">${quicks.map(q => `<button class="quick-card" data-action="nav" data-view="${q[0]}"><span class="qicon">${q[1]}</span><b>${q[2]}</b><small>${q[3]}</small></button>`).join('')}</div>
    <div class="home-cols">
      <section>
        <div class="sect-head"><div><h2>今日驿笺</h2><p>路过的人，留下的话。</p></div><button class="more" data-action="nav" data-view="notes">更多驿笺 →</button></div>
        <div class="panel">${notes.map(n => noteItemHTML(n, true)).join('')}</div>
        <div class="sect-head"><div><h2>架上新笺</h2><p>留在驿书架上，等有缘人读到。</p></div><button class="more" data-action="nav" data-view="letters">更多来信 →</button></div>
        <div class="panel">
          ${shelfLatest.map(s => `<article class="note-card home-note" style="cursor:pointer" data-action="open-shelf" data-id="${s.id}">
            <div class="row" style="margin-bottom:4px">${themeTag(s.theme)}<b style="font-size:15.5px;font-weight:600">${esc(s.title)}</b></div>
            <div class="txt" style="font-size:14.5px;color:var(--ink-2)">${esc(s.body.replace(/\n+/g, ' ').slice(0, 56))}…</div>
            <div class="meta"><span>${esc(s.alias)} · ${stShort(s.station)} · ${relDay(s.at)}</span><span class="acts"><button class="link-btn" data-action="reply-shelf" data-id="${s.id}">回一笺</button></span></div>
          </article>`).join('')}
        </div>
      </section>
      <aside>
        <div class="sect-head"><div><h2>驿站小事</h2><p>近来山中有些什么。</p></div></div>
        <div class="panel">
          <div class="side-block" style="padding-top:2px">
            <div class="event"><div class="datebox"><b>冬</b><small>节气</small></div><div><h3>冬至 · 数九台</h3><p>一阳初生，台上画消寒图，数九待春。</p></div></div>
          </div>
          <div class="side-block"><h3>本月共读</h3><p>读一本关于自然、时间与生活的书。欢迎去「读书处」留下摘录。</p></div>
          <div class="side-block"><h3>驿站规矩</h3><p>以诚相待，不争高下。不发广告，不扰清静。不设点赞、不做排行，只留一点清闲。</p></div>
          <button class="btn" style="width:100%;margin-top:12px" data-action="compose-new" data-mode="shelf">写一封信</button>
        </div>
      </aside>
    </div>`;
}

/* ================= 驿亭 ================= */
function viewNotes() {
  const notes = state.notes;
  return `<div class="page-intro"><div><h1>驿亭 · 来客留言</h1><p>行至此处，不妨歇歇脚，留一句话再走。</p></div><span class="muted small">${notes.length} 条笺语</span></div>
    <div class="notes-cols">
      <section class="panel">
        <div class="feed-head"><h3>墙上笺语</h3><span class="muted small">不必长篇大论，一两句就好</span></div>
        ${notes.length ? notes.map(n => noteItemHTML(n, false)).join('') : '<div class="empty">墙上还空着，留第一句吧。</div>'}
      </section>
      <aside class="panel compose-note">
        <h3>留一纸闲笺</h3>
        <p class="small muted">今日读到的一句好诗、路上见的一件小事、心里的一点念头。</p>
        <textarea id="note-text" maxlength="60" placeholder="此刻心有所感，不妨写下来。"></textarea>
        <div class="note-foot-row">
          <select id="note-sign" aria-label="落款称谓"><option value="留笺">留笺 · 坐下来写一句</option><option value="投宿">投宿 · 今夜借住一宿</option><option value="过客">过客 · 路过留个记号</option></select>
          <span class="muted small"><span id="note-count">0</span> / 60</span>
        </div>
        <button class="btn" style="width:100%" data-action="post-note">留笺墙上</button>
        <p class="small muted" style="margin-top:10px;line-height:1.7">${hasProfile() ? `落款会用你的别号与驿名：${stShort(state.profile.station)} · ${esc(state.profile.alias)}` : '游客可随意浏览；留笺需要先登录并落户取个别号。'}</p>
      </aside>
    </div>`;
}

/* ================= 驿书 ================= */
function viewShelf() {
  const f = ui.lettersFilter;
  const list = state.shelf.filter(s => f === 'all' || s.theme === f);
  return `<div class="letters-tabs">
      <button class="pill-tab ${ui.lettersTab === 'shelf' ? 'on' : ''}" data-action="letters-tab" data-tab="shelf">驿书架</button>
      <button class="pill-tab ${ui.lettersTab === 'box' ? 'on' : ''}" data-action="letters-tab" data-tab="box">我的信匣${unreadCount() ? `<span class="dot">${unreadCount()}</span>` : ''}</button>
    </div>
    <div class="toolbar">
      <div class="filters">
        <button class="filter-chip ${f === 'all' ? 'on' : ''}" data-action="shelf-filter" data-theme="all">全部来信</button>
        ${THEMES.map(t => `<button class="filter-chip ${f === t ? 'on' : ''}" data-action="shelf-filter" data-theme="${t}">${t}</button>`).join('')}
      </div>
      <div class="row">
        <button class="btn tiny ghost" data-action="random-shelf">随手抽一封</button>
        <button class="btn tiny" data-action="compose-new" data-mode="shelf">写一封信</button>
      </div>
    </div>
    ${list.length ? `<div class="letter-grid">${list.map(shelfCardHTML).join('')}</div>` : '<div class="panel empty">这一类还没有信。不如你来留第一封。</div>'}
    <p class="small muted" style="margin-top:14px;line-height:1.7">驿书架上都是愿意公开的信。想写一封只给某个人的？写信时选「托信使寄给有缘人」，走归云洲驿路，一日一驿。</p>`;
}

function transitCard(l) {
  if (l.state === 'lost') {
    return `<div class="lost-item" style="cursor:default">
      <div class="env"><span>寄往 <b>${stShort(l.toStation)}</b> · ${esc(l.toAlias)}</span><span class="muted">${fmtDate(l.sentAt)} 交寄</span></div>
      <div class="sealed" style="margin-top:6px">途中失了音讯，原定 ${fmtDate(l.arriveAt)} 到，至今没有消息。</div>
    </div>`;
  }
  const elapsed = Math.floor((state.now - l.sentAt) / DAY);
  const done = Math.max(0, Math.min(l.hops, elapsed));
  let nodes = '';
  l.path.forEach((n, ix) => {
    let cls = ''; if (ix < done) cls = 'past'; else if (ix === done) cls = 'now';
    if (ix > 0) nodes += `<span class="arr">—</span>`;
    nodes += `<span class="node ${cls}">${stShort(n)}</span>`;
  });
  return `<div class="lost-item" style="cursor:default">
    <div class="env"><span>寄往 <b>${stShort(l.toStation)}</b> · ${esc(l.toAlias)}${l.title ? ` · <span class="muted">「${esc(l.title)}」</span>` : ''}</span><span class="muted">${fmtDate(l.sentAt)} 交寄 · 预计 ${fmtDate(l.arriveAt)} 到</span></div>
    <div class="route-strip">${nodes}</div>
    <div class="sealed" style="margin-top:6px">已行 ${done} / ${l.hops} 段${done >= l.hops ? ' · 今日即到' : ''} · 邮资 ${l.postage} 文（${l.stampDenoms.join('+')} 文票）</div>
  </div>`;
}

function viewBox() {
  const tabs = [['in', '收到'], ['transit', '在途'], ['sent', '已寄'], ['lost', '失落与拾遗']];
  if (!state.profile) {
    return `<div class="letters-tabs">
        <button class="pill-tab" data-action="letters-tab" data-tab="shelf">驿书架</button>
        <button class="pill-tab on" data-action="letters-tab" data-tab="box">我的信匣</button>
      </div>
      <div class="panel" style="text-align:center;padding:44px 20px">
        <h2 style="font-size:21px">信匣要落户后才打得开</h2>
        <p class="muted" style="margin:8px 0 18px">用邮箱进来、取个别号，会收到两封见面信，也能寄信、拾信、收信。</p>
        <button class="btn" data-action="go-login">去登录</button>
      </div>`;
  }
  let list = '';
  const L = state.letters;
  if (ui.boxTab === 'in') {
    const arr = L.filter(l => l.dir === 'in' && l.state === 'delivered').sort((a, b) => b.arriveAt - a.arriveAt);
    list = arr.length ? arr.map(l => {
      const snip = l.body.replace(/\s+/g, ' ').slice(0, 26);
      return `<div class="letter-row ${l.read ? '' : 'unread'}" data-action="open-letter" data-id="${l.id}">
        <div style="min-width:0"><div class="from">${esc(l.fromAlias)} <span class="tag grey" style="margin-left:4px;font-weight:400">${stShort(l.fromStation)}</span></div><div class="snippet">${esc(snip)}…</div></div>
        <div class="when">${fmtDate(l.arriveAt)} 到</div>
      </div>`;
    }).join('') : `<div class="empty">还没有信来。先去写一封，或者等回音。</div>`;
  } else if (ui.boxTab === 'transit') {
    const arr = L.filter(l => l.dir === 'out' && (l.state === 'transit' || (l.state === 'lost' && state.now < l.revealAt))).sort((a, b) => b.sentAt - a.sentAt);
    list = arr.length ? arr.map(transitCard).join('') : `<div class="empty">没有在途的信。去「写信」提笔吧。</div>`;
  } else if (ui.boxTab === 'sent') {
    const arr = L.filter(l => l.dir === 'out' && l.state === 'delivered').sort((a, b) => b.arriveAt - a.arriveAt);
    list = arr.length ? arr.map(l => `<div class="letter-row" data-action="open-letter" data-id="${l.id}">
      <div style="min-width:0"><div class="from">至 ${stShort(l.toStation)} · ${esc(l.toAlias)}</div><div class="snippet">${esc((l.title ? '「' + l.title + '」 ' : '') + l.body.replace(/\s+/g, ' ').slice(0, 24))}…</div></div>
      <div class="when">${fmtDate(l.arriveAt)} 到</div>
    </div>`).join('') : `<div class="empty">还没寄到过信。</div>`;
  } else {
    const arr = L.filter(l => l.dir === 'out' && l.state === 'lost' && state.now >= l.revealAt).sort((a, b) => b.lostAt - a.lostAt);
    const burned = L.filter(l => l.dir === 'out' && l.state === 'burned' && state.now >= l.revealAt).sort((a, b) => b.lostAt - a.lostAt);
    let h = arr.length ? arr.map(l => `<div class="lost-item">
      <div class="env"><span>寄往 <b>${stShort(l.toStation)}</b> · ${esc(l.toAlias)}</span><span class="muted">${fmtDate(l.lostAt)} 失于 ${stShort(l.lostStation)} 一带</span></div>
      <div class="sealed">信使没能把它送到。多半已进了某处失物处，或被人拾走。</div>
    </div>`).join('') : `<div class="empty">没有失落的信。</div>`;
    if (burned.length) h += burned.map(l => `<div class="lost-item">
      <div class="env"><span>寄往 <b>${stShort(l.toStation)}</b> · ${esc(l.toAlias)}</span><span class="muted">${fmtDate(l.lostAt)} 失于 ${stShort(l.lostStation)} 一带</span></div>
      <div class="sealed">{{burn}}</div>
    </div>`).join('').replace(/\{\{burn\}\}/g, '你的信在失物处被人焚了，化作一缕青烟。');
    const picks = state.picked.slice().sort((a, b) => b.pickedAt - a.pickedAt);
    h += `<hr class="sep"><h3>拾遗</h3>` + (picks.length ? picks.map(pk => {
      const modeTxt = pk.mode === 'forward' ? '续笔送达' : pk.mode === 'deliver' ? '原样送达' : '焚掉';
      const stTxt = pk.mode === 'burn' ? '信已成灰。' : (pk.done ? '已送达' : `在路上，${fmtDate(pk.arriveAt)} 到`);
      return `<div class="lost-item">
        <div class="env"><span>在 ${stShort(pk.fromStation)} 拾起 → 送往 <b>${stShort(pk.toStation)}</b> · ${esc(pk.toAlias)}</span><span class="muted">${modeTxt}</span></div>
        <div class="sealed">${stTxt}${pk.extra ? ` · 续：「${esc(pk.extra)}」` : ''}</div>
      </div>`;
    }).join('') : `<div class="empty">还没拾过信。去「驿路」各驿的「失物处」看看。</div>`);
    list = h;
  }
  return `<div class="letters-tabs">
      <button class="pill-tab" data-action="letters-tab" data-tab="shelf">驿书架</button>
      <button class="pill-tab on" data-action="letters-tab" data-tab="box">我的信匣${unreadCount() ? `<span class="dot">${unreadCount()}</span>` : ''}</button>
      <button class="btn tiny ghost" style="margin-left:auto" data-action="compose-new" data-mode="shelf">写一封信</button>
    </div>
    <section class="panel">
      <div class="subtabs">${tabs.map(([k, t]) => `<button class="subtab ${ui.boxTab === k ? 'on' : ''}" data-action="box-tab" data-tab="${k}">${t}</button>`).join('')}</div>
      ${list}
    </section>`;
}

function viewLetters() {
  return `<div class="page-intro"><div><h1>驿书 · 书信往来</h1><p>一纸闲笺留在架上，路过的人自会读到；也可以托信使，寄给山那头的有缘人。</p></div></div>
    ${ui.lettersTab === 'box' ? viewBox() : viewShelf()}`;
}

/* ================= 舆图 · 一驿 ================= */
function stationCard(i) {
  const s = ALL[i];
  const dm = s.domain >= 0 ? DOMAINS[s.domain] : null;
  const lost = state.lost.filter(l => l.station === i);
  const walls = state.walls[i] || [];
  const residents = i === 24 ? '总驿丞' : `${s.resident}、${s.jie}驿丞`;
  const localShelf = state.shelf.filter(x => x.station === i);
  const wallHTML = walls.length ? walls.map(w => `
    <div class="wall-item ${w.mine ? 'me' : ''}">
      <div class="txt">${esc(w.text)}</div>
      <div class="meta"><span>${w.mine ? `<b>${esc(w.alias)}（你）</b>` : esc(w.alias)} · ${stShort(w.station)}</span><span>${relDay(w.at)}${w.mine ? '' : ''}</span></div>
    </div>`).join('') : `<div class="empty">墙上还空着，题第一句。</div>`;
  const lostHTML = lost.length ? lost.map(l => {
    const ready = state.now >= l.pickableAt;
    const wait = Math.max(1, Math.ceil((l.pickableAt - state.now) / DAY));
    return `<div class="lost-item">
      <div class="env"><span><b>${stShort(l.fromStation)}</b> · ${esc(l.fromAlias)} → <b>${stShort(l.toStation)}</b> · ${esc(l.toAlias)}</span><span class="muted">${relDay(l.lostAt)}失</span></div>
      <div class="sealed">${l.fromSelf ? '这是你自己寄出的信，丢了也不能自己拾。' : '封好如初，不知里面写了什么。'}</div>
      <div class="row" style="margin-top:7px">${l.fromSelf ? '<span class="tag grey">等有缘人</span>' : ready
        ? `<button class="btn tiny" data-action="pick-lost" data-id="${l.id}">拾起看看</button>`
        : `<span class="tag grey">封存中 · 还需 ${wait} 日</span>`}</div>
    </div>`;
  }).join('') : `<div class="empty">此处暂无失物。</div>`;
  const shelfHTML = localShelf.length ? `<div class="local-letters">
      <h3>此驿寄出的驿书</h3>
      ${localShelf.map(x => `<div class="ll-item"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><span style="margin-right:6px">${themeTag(x.theme)}</span>${esc(x.title)} <span class="muted small">— ${esc(x.alias)}</span></span><button class="link-btn" data-action="open-shelf" data-id="${x.id}" style="flex:none">读全信</button></div>`).join('')}
    </div>` : '';
  return `<section class="card station-card">
    <div class="station-head">
      <div>
        <h2>${stTitle(i)}<small>${stSub(i)}</small></h2>
        <p class="station-meta">${dm ? `<span class="tag" style="color:${dm.color};background:${dm.tint}">${dm.name} · ${s.jie}</span>` : '<span class="tag">中宫</span>'}驿中居住：${residents}</p>
      </div>
      <button class="btn" data-action="compose-from" data-station="${i}">从此驿寄信</button>
    </div>
    <p class="flavor">「${s.brief}。」</p>
    ${shelfHTML}
    <div class="station-cols">
      <section>
        <h3>失物处</h3>
        ${lostHTML}
        <p class="small muted" style="margin-top:8px;line-height:1.7">信使丢了信，信就落在这里。封三天，谁有缘谁拾起：可以续一句再送、原样送到，也可以焚掉。一天最多拾两封。</p>
      </section>
      <section>
        <h3>驿壁题字</h3>
        <div class="wall-form">
          <input id="wall-input" type="text" maxlength="40" placeholder="题一句（40 字以内，落款用别号）" autocomplete="off">
          <button class="btn tiny" data-action="post-wall">题上墙</button>
        </div>
        ${wallHTML}
      </section>
    </div>
  </section>`;
}

function viewMap() {
  return `<div class="map-layout">
    <section class="card map-wrap">
      ${mapSVG()}
      <div class="map-legend">
        <span><i></i>环驿官道 · 每段一日</span>
        <span><i class="dash"></i>御道 · 一日达归云驿</span>
        <span>同驿亦一日 · 最远八日 · 邮资一日一文</span>
      </div>
      <div class="st-list">
        <div class="st-list-title">二十四驿一览（点选）</div>
        <div class="st-list-grid">
          ${STATIONS.map(s => `<button class="st-list-btn ${ui.sel === s.i ? 'on' : ''}" data-action="select-station" data-station="${s.i}" style="border-left:3px solid ${DOMAINS[s.domain].color}">${s.jie}驿<small>${s.name}</small></button>`).join('')}
          <button class="st-list-btn ${ui.sel === 24 ? 'on' : ''}" data-action="select-station" data-station="24" style="border-left:3px solid var(--red)">归云驿<small>云京总驿</small></button>
        </div>
      </div>
    </section>
    ${stationCard(ui.sel)}
  </div>`;
}

/* ================= 写信 ================= */
function targetOptions() {
  const p = state.profile, cur = ui.draft.toStation;
  let html = `<option value="">— 选一驿 —</option>`;
  DOMAINS.forEach((dm, di) => {
    html += `<optgroup label="${dm.name} · ${dm.motto}">`;
    STATIONS.filter(s => s.domain === di).forEach(s => {
      const hops = hopsOf(p.station, s.i);
      html += `<option value="${s.i}" ${cur === s.i ? 'selected' : ''}>${s.jie}驿 · ${s.name}（${hops} 日 · ${hops} 文）</option>`;
    });
    html += `</optgroup>`;
  });
  const hh = hopsOf(p.station, 24);
  html += `<optgroup label="中宫"><option value="24" ${cur === 24 ? 'selected' : ''}>归云驿 · 云京总驿（${hh} 日 · ${hh} 文）</option></optgroup>`;
  return html;
}
function composeInfo() {
  const p = state.profile, d = ui.draft;
  if (!p || d.toStation === null || d.toStation === undefined || d.toStation === '') return { to: null };
  const hops = hopsOf(p.station, d.toStation);
  return { to: d.toStation, hops, postage: hops, path: pathBetween(p.station, d.toStation) };
}
function previewStampPlan(hops) {
  const stock = Object.assign({ '1': 0, '2': 0, '4': 0, '8': 0 }, state.profile.stamps || {});
  let rem = hops; const used = [];
  for (const d of [8, 4, 2, 1]) while (rem >= d && stock[d] > 0) { stock[d]--; rem -= d; used.push(d); }
  if (rem > 0) { const cands = KS.filter(d => stock[d] > 0 && d >= rem).sort((a, b) => a - b); if (!cands.length) return null; used.push(cands[0]); }
  return used.sort((a, b) => b - a);
}

function viewWrite() {
  if (!state.profile) {
    return `<div class="panel" style="text-align:center;padding:44px 20px">
      <h2 style="font-size:21px">写信前，先用邮箱进来</h2>
      <p class="muted" style="margin:8px 0 18px">登录并落户后就能留笺、写信、拾信。游客只管四处看看。</p>
      <button class="btn" data-action="go-login">去登录</button>
    </div>`;
  }
  const p = state.profile, d = ui.draft;
  const shelfMode = d.mode !== 'send';
  const info = composeInfo();
  let modeBody = '';
  if (shelfMode) {
    modeBody = `<div class="mode-desc">留在<b>驿书架</b>上，谁都能读，可回一笺。不花邮资，写完即上架。</div>
      <div style="margin-top:14px"><button class="btn" style="width:100%" data-action="publish-shelf">落笺上架</button></div>`;
  } else {
    const replyChip = d.replyTo
      ? `<div class="reply-chip"><span>回信给 <b>${stShort(d.replyTo.station)} · ${esc(d.replyTo.alias)}</b></span><button data-action="clear-reply">改投别驿</button></div>` : '';
    let fareHTML;
    if (info.to === null) fareHTML = `<p class="muted small" style="margin-top:10px">选一驿，看看路有多远。</p>`;
    else {
      const plan = previewStampPlan(info.hops);
      fareHTML = `<div style="margin-top:12px">
        <div class="fare-line"><span>路程</span><span>${info.hops} 日${info.hops === 1 ? '（同驿也是一日）' : ''}</span></div>
        <div class="fare-line"><span>邮资</span><b>${info.postage} 文</b></div>
        <div class="fare-line"><span>预计到</span><span>${fmtDate(state.now + info.hops * DAY)}</span></div>
        ${plan ? `<div class="mini-stamps">${plan.map(dn => stampSVG(dn, 44)).join('')}</div>
          <p class="small muted">贴 ${plan.map(x => x + ' 文').join(' + ')}${sum(plan) > info.postage ? `（多贴 ${sum(plan) - info.postage} 文不退）` : ''}</p>`
        : `<p class="err">邮票不够了。</p><button class="btn tiny ghost" style="margin-top:6px" data-action="nav" data-view="journal">去行囊 · 邮册补票</button>`}
      </div>`;
    }
    const loseBox = PREVIEW || state.mode === 'preview'
      ? `<label class="checkline"><input type="checkbox" id="forced-lose" ${d.forcedLose ? 'checked' : ''}><span>预览用：让这封信一定在路上失落（去失物处看拾信）</span></label>` : '';
    modeBody = `${replyChip}
      ${d.replyTo ? '' : `<div class="field" style="margin-top:4px"><select id="to-station" aria-label="投往哪一驿">${targetOptions()}</select></div>`}
      <p class="small muted" style="margin-top:6px">托信使投给该驿一位有缘人：有真人居民就投给真人，没有就请驿丞或旧住民代收代回。</p>
      ${fareHTML}
      ${loseBox}
      <div style="margin-top:14px"><button class="btn" style="width:100%" data-action="send">交与信使</button></div>`;
  }
  return `<div class="compose-grid">
    <section class="paper-sheet">
      <input id="letter-title" class="title-input" type="text" maxlength="20" placeholder="题目 · 如：山窗听雨" value="${esc(d.title || '')}" autocomplete="off">
      <textarea id="letter-body" maxlength="300" placeholder="见字如面……（300 字以内，不写外链与联系方式）">${esc(d.body || '')}</textarea>
      <div class="paper-foot"><span>落款：${stShort(p.station)} · ${esc(p.alias)}</span><span><span id="body-count">${(d.body || '').length}</span> / 300</span></div>
    </section>
    <aside class="compose-side stack">
      <div class="panel">
        <h3>写在何处</h3>
        <div class="field" style="margin-top:0">
          <label for="letter-theme">笺的主题</label>
          <select id="letter-theme">${THEMES.map(t => `<option ${d.theme === t ? 'selected' : ''}>${t}</option>`).join('')}</select>
        </div>
        <div class="field">
          <label>怎么寄出</label>
          <div class="mode-switch">
            <button class="mode-btn ${shelfMode ? 'on' : ''}" data-action="set-mode" data-mode="shelf"><b>留在驿书架</b><small>公开 · 谁都能读 · 可回一笺</small></button>
            <button class="mode-btn ${!shelfMode ? 'on' : ''}" data-action="set-mode" data-mode="send"><b>托信使寄给有缘人</b><small>匿名 · 一日一驿 · 约二十封丢一封</small></button>
          </div>
        </div>
        ${modeBody}
      </div>
      <div class="notice">${(PREVIEW || state.mode === 'preview') ? '预览版：时间是手动的，点右上角「过一日」推进；居民与旧住民是内置样例。' : '信由信使一日一驿送到；真人在该驿落户，就优先投给真人。内置居民与驿丞也会回笺。'}</div>
    </aside>
  </div>`;
}

/* ================= 茶棚 ================= */
function teaCardHTML(t) {
  const shed = SHEDS[t.shed] || SHEDS[0];
  const excerpt = t.body.replace(/\n+/g, ' ').slice(0, 60);
  return `<article class="letter-card" data-action="tea-open" data-id="${t.id}">
    <div class="row"><span class="tag" style="color:${shed.color};background:rgba(77,99,80,.08)">${shed.name}</span>${t.mine ? '<span class="tag grey">你发起的</span>' : ''}</div>
    <h3>${esc(t.title)}</h3>
    <p class="excerpt">${esc(excerpt)}${t.body.length > 60 ? '…' : ''}</p>
    <div class="byline"><span>${esc(t.alias)} · ${stShort(t.station)}</span><span>${t.replies.length} 条回应</span></div>
    <div class="actions"><button class="link-btn" data-action="tea-open" data-id="${t.id}">坐下来聊 →</button></div>
  </article>`;
}
function viewTea() {
  if (ui.teaSel !== null) {
    const t = state.tea.find(x => x.id === ui.teaSel);
    if (t) {
      const shed = SHEDS[t.shed] || SHEDS[0];
      return `<button class="back-link" data-action="tea-back">← 回茶棚</button>
        <article class="panel topic-detail">
          <div class="row"><span class="tag" style="color:${shed.color};background:rgba(77,99,80,.08)">${shed.name} · ${shed.desc}</span></div>
          <h2>${esc(t.title)}</h2>
          <div class="muted small">${esc(t.alias)} · ${stShort(t.station)} · ${relDay(t.at)}</div>
          <div class="body">${esc(t.body)}</div>
          <hr class="sep">
          <h3>回应 · ${t.replies.length}</h3>
          ${t.replies.length ? t.replies.map(r => `<div class="reply-item">
            <div class="rtext">${esc(r.text)}</div>
            <div class="rmeta"><span>${r.mine ? `<b style="color:var(--green-d)">${esc(r.alias)}（你）</b>` : esc(r.alias)} · ${stShort(r.station)}</span><span>${relDay(r.at)}${(!r.mine && state.profile) ? ' · ' + reportBtn('tea_reply', r.id) : ''}</span></div>
          </div>`).join('') : '<div class="empty">还没有人回应，坐下先喝口茶。</div>'}
          <div class="reply-box" style="margin-top:16px">
            <textarea id="tea-reply" maxlength="120" placeholder="接一句，或说说你的想法。（120 字以内）"></textarea>
            <div class="spread"><span class="muted small">${hasProfile() ? `以「${stShort(state.profile.station)} · ${esc(state.profile.alias)}」落款` : '登录并落户后才能回应'}</span><button class="btn tiny" data-action="tea-reply-post">回应</button></div>
          </div>
        </article>`;
    }
  }
  const f = ui.teaShed;
  const list = state.tea.filter(t => f === 'all' || t.shed === f).slice().sort((a, b) => b.at - a.at);
  return `<div class="page-intro"><div><h1>茶棚 · 坐下聊聊</h1><p>不谈输赢，不赶时间。五处茶棚，聊聊日常，也聊聊远方。</p></div><button class="btn" data-action="tea-compose-open">发起闲谈</button></div>
    ${ui.teaCompose ? `<section class="panel compose-topic">
      <h3>发起一场闲谈</h3>
      <div class="field"><label for="tea-shed">选一处茶棚</label><select id="tea-shed">${SHEDS.map((s, i) => `<option value="${i}">${s.name} · ${s.desc}</option>`).join('')}</select></div>
      <div class="field"><label for="tea-title">题目</label><input id="tea-title" type="text" maxlength="24" placeholder="想和大家聊些什么？" autocomplete="off"></div>
      <div class="field"><label for="tea-body">想说的话</label><textarea id="tea-body" maxlength="150" placeholder="说说你的想法、见闻或疑问。（150 字以内）"></textarea></div>
      <div class="row"><button class="btn" data-action="tea-publish">贴出去</button><button class="btn ghost" data-action="tea-compose-close">暂且收起</button></div>
    </section>` : ''}
    <div class="toolbar" style="margin-bottom:14px">
      <div class="filters">
        <button class="filter-chip ${f === 'all' ? 'on' : ''}" data-action="tea-shed" data-shed="all">全部茶棚</button>
        ${SHEDS.map((s, i) => `<button class="filter-chip ${f === i ? 'on' : ''}" data-action="tea-shed" data-shed="${i}">${s.name} · ${s.desc}</button>`).join('')}
      </div>
    </div>
    ${list.length ? `<div class="letter-grid two">${list.map(teaCardHTML).join('')}</div>` : '<div class="panel empty">这处茶棚还空着。不妨发起第一场闲谈。</div>'}`;
}

/* ================= 行囊 ================= */
function viewJournal() {
  const p = state.profile;
  const visited = p ? (p.visited || []) : [];
  const notesMine = state.notes.filter(n => n.mine).length;
  const shelfMine = state.shelf.filter(s => s.mine).length;
  const wallsMine = Object.values(state.walls).reduce((a, list) => a + list.filter(w => w.mine).length, 0);
  const teaMine = state.tea.filter(t => t.mine).length + state.tea.reduce((a, t) => a + t.replies.filter(r => r.mine).length, 0);
  const words = notesMine + shelfMine + wallsMine + teaMine;
  const lettersMine = p ? state.letters.filter(l => l.dir === 'out').length : 0;
  const days = p && p.joinedAt ? (Math.floor((state.now + 8 * HOUR) / DAY) - Math.floor((p.joinedAt + 8 * HOUR) / DAY) + 1) : 0;
  const seals = [...STATIONS, HUB].map(s => {
    const lit = visited.includes(s.i);
    const chars = s.i === 24 ? ['归', '云'] : [s.jie.slice(0, 1), s.jie.slice(1)];
    return `<button class="seal-box ${lit ? 'lit' : ''}" data-action="goto-station" data-station="${s.i}" title="${s.i === 24 ? '归云驿 · 云京总驿' : s.jie + '驿 · ' + s.name}"><b>${chars[0]}${chars[1]}</b>${s.i === 24 ? '总驿' : s.name.replace('·', '').slice(0, 2)}</button>`;
  }).join('');
  const farm = state.farm || { linked: false };
  const gyjHref = EMBEDDED ? '/guiyunju/' : 'https://www.guiyun.org/guiyunju/';
  let farmHTML;
  if (farm.linked) {
    const cropsTxt = farm.crops && farm.crops.length ? farm.crops.join('、') + (farm.cropsCount > farm.crops.length ? ` 等 ${farm.cropsCount} 种` : '') : '还没种过';
    const harvestTxt = farm.harvest && farm.harvest.length ? farm.harvest.map(h => `${h.name} ×${h.n}`).join(' · ') : '还没有收成记录';
    const market = farm.market || [];
    const marketHTML = market.length
      ? `<div class="market-grid">${market.map(m => `<button class="btn tiny ink" data-action="sell" data-kind="${esc(m.kind)}" data-id="${esc(m.id)}" data-gain="${m.gain}" title="从归云居仓廪卖 1 份">卖 1 份 ${esc(m.name)}（存 ${m.n}）<span style="opacity:.75;margin-left:3px">+${m.gain} 文</span></button>`).join('')}</div>`
      : `<p class="small muted" style="line-height:1.8;margin-top:6px">归云居仓里还没有可以卖的收成或熟食。去种一季、收一茬，或到灶台做道菜，再来驿市。</p>`;
    farmHTML = `<div class="sample-grid">
        <div class="sample-item"><small>种过 / 收过</small><span>${esc(cropsTxt)}</span></div>
        <div class="sample-item"><small>最近收成</small><span>${esc(harvestTxt)}</span></div>
        <div class="sample-item"><small>山居图鉴</small><span>图鉴 ${farm.cropsCount + farm.dishesCount + farm.termsCount + farm.housCount} 项 · 手记 ${farm.notesCount} 则${farm.planted && farm.planted.length ? ` · 田里正长着：${esc(farm.planted.join('、'))}` : ''}</span></div>
      </div>
      <div class="market-block">
        <div class="spread" style="align-items:baseline">
          <b class="market-title">驿市 · 卖仓里的收成</b>
          <span class="small muted">今日已卖 ${p ? p.soldToday : 0} / 20 份</span>
        </div>
        ${marketHTML}
        <p class="small muted" style="margin-top:8px;line-height:1.7">卖出会从归云居仓廪里扣掉 1 份；${farm.preview ? '预览版放的是样例数字。' : '数据直接读自你在这个邮箱下的归云居存档。'}</p>
      </div>
      <div class="row" style="margin-top:10px"><a class="btn tiny ghost" href="${gyjHref}">回归云居 →</a></div>`;
  } else {
    farmHTML = `<p class="small muted" style="line-height:1.8">${p ? '还没读到这个邮箱的归云居存档。用同一个邮箱在归云居收一次验证码并存过档，这里就会自动出现你的种植、收获、图鉴与可卖的收成。' : '登录后，这里会读出你归云居的种植、收获与图鉴。'}</p>
      <div class="row" style="margin-top:8px"><a class="btn tiny ghost" href="${gyjHref}">去归云居 →</a></div>`;
  }
  return `<div class="page-intro"><div><h1>行囊 · 过客手记</h1><p>每个人都是行路人，收好沿途的风景与心情。</p></div></div>
    <div class="journal-cols">
      <section class="panel">
        <h3>我的行囊</h3>
        ${p && p.alias ? `<p class="small muted" style="margin-top:-4px">${stShort(p.station)} · ${esc(p.alias)} · 落户第 ${days} 日</p>` : '<p class="small muted" style="margin-top:-4px">游客身份。登录并落户后，这里会记下你走过的驿与写过的字。</p>'}
        <div class="stat-grid">
          <div class="stat-box"><b>${days || '—'}</b><small>到访日数</small></div>
          <div class="stat-box"><b>${visited.length}<span style="font-size:12px;font-weight:400"> / 25</span></b><small>走过驿</small></div>
          <div class="stat-box"><b>${words}</b><small>留下文字</small></div>
          <div class="stat-box"><b>${lettersMine}</b><small>寄出书信</small></div>
        </div>
        <h3 style="margin-top:18px">四时足迹 <span class="muted small" style="font-weight:400;letter-spacing:0">点一枚驿印，去那处看看</span></h3>
        <div class="seal-grid">${seals}</div>
      </section>
      <section class="panel journal-box">
        <h3>山居手记</h3>
        <textarea id="journal-input" maxlength="200" placeholder="写下今日一件小事、一段心境，或一畦新绿的菜。（200 字以内）"></textarea>
        <div class="spread" style="margin:8px 0 14px"><span class="muted small"><span id="journal-count">0</span> / 200</span><button class="btn tiny" data-action="journal-post">记下</button></div>
        ${p && state.journal.length ? state.journal.map(j => `<div class="journal-entry">
          <div class="jtext">${esc(j.text)}</div>
          <div class="jmeta"><span>${fmtDate(j.at)} · ${p.alias ? stShort(p.station) : ''}</span><button class="link-btn danger" data-action="journal-delete" data-id="${j.id}">收起</button></div>
        </div>`).join('') : `<div class="empty">${p ? '行囊里还没有手记。旅行见闻、读书感悟、一件小确幸，都可以收进来。' : '登录并落户后可以写手记。'}</div>`}
      </section>
    </div>
    <section class="panel sample-panel">
      <h3>归云居 · 山居纪事 ${farm.linked ? (farm.preview ? '<span class="tag gold">演示样例</span>' : '<span class="tag">已读到存档</span>') : '<span class="tag grey">未读到存档</span>'}</h3>
      ${farmHTML}
    </section>
    <section class="panel">
      <h3>钱袋与邮册</h3>
      <div class="spread">
        <p class="muted small">铜钱 <b style="color:var(--red);font-size:20px">${p ? p.coins : 0}</b> 文 · 今日驿市已卖 ${p ? p.soldToday : 0} / 20 份</p>
      </div>
      <p class="small muted" style="margin-top:6px">在「归云居 · 山居纪事」把仓里的收成或熟食卖给驿市得铜钱（每日 20 份封顶）；铜钱用来买邮票，寄信时贴。</p>
      <hr class="sep">
      <div class="album-grid">
        ${[{ d: 1, name: '素票 · 一文' }, { d: 2, name: '素票 · 二文' }, { d: 4, name: '素票 · 四文' }, { d: 8, name: '节气票 · 冬至' }].map(it => `<div class="stamp-card ${p && p.stamps[it.d] ? '' : 'zero'}">
          ${stampSVG(it.d, 84)}
          <div class="name">${it.name}</div>
          <div class="count">存 <b>${p ? (p.stamps[it.d] || 0) : 0}</b> 张</div>
          ${it.d === 8 ? '<span class="tag gold">当值节气</span>' : ''}
        </div>`).join('')}
      </div>
      <div class="buy-row" style="margin-top:12px">
        ${KS.map(d => `<button class="btn tiny ghost" data-action="buy" data-denom="${d}">${d === 8 ? '冬至节气票' : '素票'} · ${d} 文</button>`).join('')}
      </div>
      <p class="small muted" style="margin-top:8px">每交一节换一枚节气票，过季下架，只进邮册。当前版本固定在冬至。</p>
    </section>`;
}

/* ================= 告示栏 ================= */
function viewNotice() {
  const cards = [
    { tag: '节气活动', title: '冬日围炉 · 留一段暖意', body: '这个冬天，邀请你分享一件让自己感到温暖的小事。不必长，一两句就好。', meta: '征集至：腊月廿三', btn: '去驿亭留一笺', action: `data-action="notice-go" data-kind="view" data-value="notes"` },
    { tag: '每月共读', title: '读一本关于自然的书', body: '不设门槛，不限版本。摘录一句喜欢的话，说说它为什么留在你心里。', meta: '长期开放', btn: '去读书处看看', action: `data-action="notice-go" data-kind="tea" data-value="1"` },
    { tag: '四时来信', title: '你那里，下雪了吗？', body: '驿书架上四时来信专题：记录今年冬天的第一场雪，看看不同地方的冬日风物。', meta: '驿书 · 四时来信', btn: '去读四时来信', action: `data-action="notice-go" data-kind="theme" data-value="四时来信"` },
    { tag: '归云居联动', title: '冬至数九 · 当季种植', body: '归云居里萝卜、荠菜正当时。收成会自动记进手记；攒够铜钱还能买一枚冬至节气票。', meta: '当值节气 · 冬至', btn: '去行囊看看', action: `data-action="notice-go" data-kind="view" data-value="journal"` },
    { tag: '归云居联动 · 下一步', title: '寄一份山居小礼', body: '在归云居收获一份作物，包成数字小礼，托信使寄给驿站的另一位访客。不涉及真实交易，只是数字世界里的一点心意。', meta: '规划中', btn: '仍在规划', action: '', disabled: true }
  ];
  return `<div class="page-intro"><div><h1>告示栏 · 山中近讯</h1><p>节气有序，四时有信。看看驿站最近的邀约。</p></div></div>
    <div class="letter-grid two">
      ${cards.map(c => `<article class="letter-card" style="cursor:default">
        <div class="row"><span class="tag ${c.disabled ? 'grey' : ''}">${c.tag}</span></div>
        <h3>${c.title}</h3>
        <p class="excerpt" style="display:block;-webkit-line-clamp:unset">${c.body}</p>
        <div class="byline"><span>${c.meta}</span></div>
        <div class="actions"><button class="btn tiny ${c.disabled ? 'ghost' : ''}" ${c.action} ${c.disabled ? 'disabled' : ''}>${c.btn}</button></div>
      </article>`).join('')}
    </div>`;
}

/* ================= 登录 / 落户 ================= */
function renderLogin() {
  const a = ui.auth;
  return `<div class="shell">
    <div class="gate">
      <section class="card gate-card">
        <h1 class="gate-title">归云驿站</h1>
        <p class="gate-sub">行至山水间 · 且在此歇脚</p>
        <p class="gate-lede">归云洲二十四驿，环列四时。用邮箱收一封验证码就能进来：在同一个邮箱下，你写的笺、寄的信、走过的驿都跟着你走，换一台设备也还在。</p>
        <div class="field">
          <label for="login-email">邮箱</label>
          <input id="login-email" type="email" inputmode="email" maxlength="120" placeholder="you@example.com" value="${esc(a.email)}" autocomplete="email">
        </div>
        <div class="field">
          <label for="login-code">验证码（6 位数字）</label>
          <input id="login-code" type="text" inputmode="numeric" maxlength="6" placeholder="先点「发送验证码」，再把邮件里的六位数填在这里" value="${esc(a.code)}" autocomplete="one-time-code">
        </div>
        ${a.devCode ? `<p class="hint-code">这里没配发信服务，验证码直接给你：<b>${a.devCode}</b></p>` : ''}
        <div class="gate-actions">
          <span class="muted">${a.already ? `验证码刚发过，看看上一封邮件（${a.wait} 秒后可重发）` : a.devCode ? '验证码直接给出了：点一下填好' : (a.sent ? '验证码 10 分钟内有效' : '不设密码，只认邮箱')}</span>
          <span class="row">
            ${a.devCode ? `<button class="btn ghost" data-action="fill-code">填上验证码</button>` : ''}
            <button class="btn ghost" data-action="send-code"${a.sending ? ' disabled' : ''}>${a.sending ? '正在发送…' : (a.sent ? '重发验证码' : '发送验证码')}</button>
            <button class="btn" data-action="verify-code"${a.verifying ? ' disabled' : ''}>${a.verifying ? '正在进站…' : '进驿站'}</button>
          </span>
        </div>
        <p class="gate-browse">只想先四处看看？<button data-action="browse-guest">以游客身份进驿站</button></p>
      </section>
      <p class="foot" style="justify-content:center;border-top:0;margin-top:14px">${PREVIEW ? '1.0 预览版 · 数据只存在本机浏览器（模拟云端）' : '归云驿站 1.0 · 邮箱登录 · 数据存 Cloudflare D1'}</p>
    </div>
  </div>`;
}

function renderJoin() {
  const email = state.profile.email || '';
  const dmCols = DOMAINS.map((dm, di) => `
    <div class="dom-col">
      <div class="dom-name" style="color:${dm.color}">${dm.name}</div>
      ${STATIONS.filter(s => s.domain === di).map(s => `<button class="st-chip ${s.i === 3 ? 'on' : ''}" data-action="gate-station" data-station="${s.i}" title="${s.brief}"><span>${s.jie}驿 <small>${s.name}</small></span></button>`).join('')}
    </div>`).join('');
  return `<div class="shell">
    <div class="gate">
      <section class="card gate-card">
        <h1 class="gate-title">落户归云驿站</h1>
        <p class="gate-sub">${esc(email)}</p>
        <p class="gate-lede">邮箱已经认下了。取个别号（2–8 字，不用真名），再择一驿落户——别号和驿名会写在你的笺和信上，邮箱不会露给任何人。同驿不能重名。</p>
        <div class="field">
          <label for="gate-alias">取个别号</label>
          <input id="gate-alias" type="text" maxlength="8" placeholder="如：青竹居士" autocomplete="off">
          <div class="suggests">${['青竹居士', '雨窗客', '拾薪人', '不系舟', '看云生'].map(a => `<button class="suggest" data-action="gate-alias" data-alias="${a}">${a}</button>`).join('')}</div>
        </div>
        <div class="field">
          <label>择一驿落户</label>
          <div class="station-pick">${dmCols}</div>
        </div>
        <div class="gate-actions">
          <span class="muted">落户驿影响寄信远近，日后可迁居。</span>
          <button class="btn" data-action="join">落户</button>
        </div>
        <p class="gate-browse"><button data-action="logout">换个邮箱</button></p>
      </section>
      <p class="foot" style="justify-content:center;border-top:0;margin-top:14px">归云驿站 1.0 · 落户后你会收到两封见面信</p>
    </div>
  </div>`;
}

/* ================= 弹层 ================= */
function modalHTML() {
  const m = ui.modal;
  if (!m) return '';
  if (m.type === 'shelf') {
    const s = state.shelf.find(x => x.id === m.id);
    if (!s) return '';
    return `<div class="overlay">
      <div class="sheet">
        <button class="sheet-close" data-action="close-modal">合上 ✕</button>
        <div class="sheet-inner">
          <div class="spread" style="margin-bottom:4px">${themeTag(s.theme)}<span class="muted small">${relDay(s.at)} · ${stShort(s.station)}</span></div>
          <div class="letter-title">驿　书</div>
          <div class="letter-rule"></div>
          <div class="letter-h">${esc(s.title)}</div>
          <div class="letter-body">${esc(s.body)}</div>
          <div class="letter-sign">${esc(s.alias)}<br><span class="muted small">${placeName(s.station)}</span></div>
          <div class="sheet-actions">
            ${s.mine ? `<button class="btn tiny ghost left" data-action="delete-shelf" data-id="${s.id}">收回此笺</button>` : `<button class="btn ghost left" data-action="reply-shelf" data-id="${s.id}">回一笺</button>`}
            ${!s.mine && state.profile ? reportBtn('shelf', s.id) : ''}
            <button class="btn" data-action="close-modal">收起</button>
          </div>
        </div>
      </div>
    </div>`;
  }
  if (m.type === 'letter') {
    const l = state.letters.find(x => x.id === m.id);
    if (!l) return '';
    const seals = l.path.map(n => `<span class="seal">${stShort(n).replace('驿', '')}<br>驿</span>`).join('');
    return `<div class="overlay">
      <div class="sheet">
        <button class="sheet-close" data-action="close-modal">合上 ✕</button>
        <div class="sheet-inner">
          <div class="env-top">
            <div class="env-from"><b>${esc(l.fromAlias)}</b>${stShort(l.fromStation)} 缄 · ${fmtDate(l.sentAt)} 交寄</div>
            <div class="env-stamps">${stampSVG(l.stampDenoms[0] || 1, 70)}<div class="postmark">${stShort(l.fromStation)}<br>${fmtDate(l.sentAt)}</div></div>
          </div>
          <div class="letter-title">${l.dir === 'in' ? '来　信' : '寄　出'}</div>
          <div class="letter-rule"></div>
          ${l.title ? `<div class="letter-h">${esc(l.title)}</div>` : ''}
          <div class="letter-body">${esc(l.body)}</div>
          ${l.extra ? `<div class="letter-extra"><small>途中拾遗 · ${esc(l.extraBy || '过客')}</small>${esc(l.extra)}</div>` : ''}
          <div class="letter-sign">${stShort(l.fromStation)} · ${esc(l.fromAlias)}<br><span class="muted small">致 ${stShort(l.toStation)} · ${esc(l.toAlias)}</span></div>
          ${l.dir === 'in' ? `<div class="trail">${seals}</div>` : ''}
          <div class="sheet-actions">
            ${l.dir === 'in' ? `<button class="btn ghost" data-action="reply-letter" data-id="${l.id}">回信</button>` : ''}
            <button class="btn" data-action="close-modal">收起</button>
          </div>
        </div>
      </div>
    </div>`;
  }
  if (m.type === 'pick') {
    const item = m.item;
    if (!item) return '';
    return `<div class="overlay">
      <div class="sheet">
        <button class="sheet-close" data-action="close-modal">合上 ✕</button>
        <div class="sheet-inner">
          <div class="env-top">
            <div class="env-from"><b>失物 · 已拆封</b>${stShort(item.fromStation)} · ${esc(item.fromAlias)} → ${stShort(item.toStation)} · ${esc(item.toAlias)}</div>
            <div class="env-stamps">${stampSVG(item.stampDenom || 1, 64)}<div class="postmark">${stShort(item.station)}<br>${fmtDate(item.lostAt)} 失</div></div>
          </div>
          <div class="letter-title">失　物</div>
          <div class="letter-rule"></div>
          ${item.title ? `<div class="letter-h">${esc(item.title)}</div>` : ''}
          <div class="letter-body">${esc(item.body)}</div>
          <div class="letter-sign">${stShort(item.fromStation)} · ${esc(item.fromAlias)}</div>
          <div class="pick-actions">
            <div class="opt">
              <p>续笔送达：在信末续一句（30 字以内），随原信送到。驿丞给 1 文脚力钱。</p>
              <div class="pick-line-row">
                <input id="pick-line" type="text" maxlength="30" placeholder="续一句，如：路过惊蛰，替你添一笔春意。" autocomplete="off">
                <button class="btn tiny" data-action="resolve-pick" data-mode="forward" data-id="${item.id}">续笔送达</button>
              </div>
            </div>
            <div class="opt" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
              <p style="margin:0">原样送达：一个字不动，托信使接着走。也得 1 文脚力钱。</p>
              <button class="btn tiny ghost" data-action="resolve-pick" data-mode="deliver" data-id="${item.id}">原样送达</button>
            </div>
            <div class="opt" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
              <p style="margin:0">焚掉：投入火盆。寄信人日后会收到信已化灰的消息。</p>
              <button class="btn tiny ghost" style="border-color:var(--line-2);color:var(--muted)" data-action="resolve-pick" data-mode="burn" data-id="${item.id}">焚掉</button>
            </div>
          </div>
        </div>
      </div>
    </div>`;
  }
  if (m.type === 'logout') {
    return `<div class="overlay">
      <div class="sheet" style="width:min(420px,100%)">
        <div class="confirm-body">
          <h2>退出这个邮箱？</h2>
          <p class="muted">你写的笺和信会留在驿站，下次用同一邮箱登录验证码就能接上。</p>
          <div class="sheet-actions">
            <button class="btn ghost" data-action="close-modal">先不退</button>
            <button class="btn" data-action="confirm-logout">退出</button>
          </div>
        </div>
      </div>
    </div>`;
  }
  return '';
}

/* ================= 外框与渲染 ================= */
function tabHTML(view, label) {
  const active = ui.view === view || (view === 'letters' && ui.view === 'write');
  return `<button class="tab ${active ? 'on' : ''}" data-action="nav" data-view="${view}">${label}</button>`;
}
function shellHTML(main) {
  const p = state.profile;
  const unread = unreadCount();
  const preview = state.mode === 'preview';
  const brandHTML = EMBEDDED ? '' : `<div class="brand">
        <span class="brand-seal">驿</span>
        <div><h1>归云驿站</h1><p>GUIYUN POSTHOUSE · 行至山水间，且在此歇脚</p></div>
      </div>`;
  return `<div class="shell${EMBEDDED ? ' embedded' : ''}">
    <header class="top">
      ${brandHTML}
      <div class="who">
        ${p && p.alias
          ? `<span class="who-name">${stShort(p.station)} · ${esc(p.alias)}</span><span class="pill">铜钱 <b>${p.coins}</b></span><span class="pill">${fmtDate(state.now)}</span>`
          : `<span class="who-name">游客</span><button class="btn tiny" data-action="go-login">登录</button>`}
        ${preview ? `<span class="clock"><button class="btn tiny ghost" data-action="advance" data-days="1" title="预览时钟：前进一日">过一日</button><button class="btn tiny ghost" data-action="advance" data-days="3" title="预览时钟：前进三日">过三日</button></span>` : ''}
        ${p && p.alias ? `<button class="link-btn" data-action="logout" style="margin-left:2px">退出</button>` : ''}
      </div>
    </header>
    <nav class="tabs" aria-label="驿站去处">
      ${tabHTML('home', '驿站')}${tabHTML('notes', '驿亭')}${tabHTML('letters', `驿书${unread ? `<span class="dot">${unread}</span>` : ''}`)}${tabHTML('map', '驿路')}${tabHTML('tea', '茶棚')}${tabHTML('journal', '行囊')}${tabHTML('notice', '告示')}
    </nav>
    <main>${main}</main>
    <footer class="foot">
      <span>归云集 · 山中无事，坐看云起 ｜ ${preview ? '1.0 预览版（浏览器内模拟云端，时间手动）' : '归云驿站 · 数据存云端，同一邮箱换设备接着用'} · 居民、回笺与部分内容为内置样例</span>
    </footer>
  </div>`;
}

function render() {
  const app = document.getElementById('app');
  if (!state) { app.innerHTML = `<div class="shell"><div class="gate"><section class="card gate-card"><h1 class="gate-title">归云驿站</h1><p class="gate-sub">连不上驿站</p><p class="gate-lede">这个页面要放在站点上（/api/yizhan）或从预览版打开。想先看界面，用 preview.html。</p></section></div></div>`; return; }
  if (hasProfile() || (browsing && state.mode)) {
    if (!hasProfile() && !browsing) browsing = true;
    let body = '';
    switch (ui.view) {
      case 'notes': body = viewNotes(); break;
      case 'letters': body = viewLetters(); break;
      case 'write': body = viewWrite(); break;
      case 'map': body = viewMap(); break;
      case 'tea': body = viewTea(); break;
      case 'journal': body = viewJournal(); break;
      case 'notice': body = viewNotice(); break;
      default: body = viewHome();
    }
    app.innerHTML = shellHTML(body) + modalHTML();
    return;
  }
  if (token && state.profile) { app.innerHTML = renderJoin(); return; }
  app.innerHTML = renderLogin();
}

function toast(msg) {
  const box = document.getElementById('toasts');
  if (!box) return;
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; box.appendChild(t);
  while (box.children.length > 3) box.removeChild(box.firstChild);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 380); }, 3000);
}
function scrollTop() { try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) {} }

/* ================= 事件 ================= */
async function run(fn) { try { await fn(); } catch (e) { /* toast 已提示 */ } render(); }

async function refreshState() {
  const res = PREVIEW && window.YzMock ? await window.YzMock.call('state', {}, token) : await cloudCall('state', {});
  if (res && res.ok) { state = res; return true; }
  return false;
}

function onClick(e) {
  if (e.target.classList && e.target.classList.contains('overlay')) { ui.modal = null; render(); return; }
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const act = el.dataset.action;
  const simple = (fn) => { run(fn); };

  switch (act) {
    case 'gate-alias': { const inp = document.getElementById('gate-alias'); if (inp) { inp.value = el.dataset.alias; inp.focus(); } break; }
    case 'gate-station': document.querySelectorAll('.st-chip').forEach(b => b.classList.toggle('on', b === el)); break;
    case 'send-code': simple(async () => {
      if (ui.auth.sending || ui.auth.verifying) return;
      const email = (document.getElementById('login-email') && document.getElementById('login-email').value || ui.auth.email || '').trim().toLowerCase();
      if (!email) { const inp = document.getElementById('login-email'); if (inp) inp.focus(); toast('先填一下邮箱'); return; }
      ui.auth.email = email; ui.auth.sending = true; render();
      try {
        const res = await api('auth_request', { email });
        ui.auth.sent = true; ui.auth.devCode = res.devCode || ''; ui.auth.code = '';
        ui.auth.already = !!res.already; ui.auth.wait = Number(res.wait) || 0;
        if (res.already) toast(res.devCode ? '验证码刚发过，已经帮你填上了' : '验证码刚发过，看看上一封邮件，填进去就能进站');
        else toast(res.devCode ? '验证码已直接给出（未配发信服务）' : '验证码已寄到邮箱，十分钟内有效');
        setTimeout(() => { const el = document.getElementById('login-code'); if (el) el.focus(); }, 0);
      } finally { ui.auth.sending = false; }
    }); break;
    case 'fill-code': { const c = document.getElementById('login-code'); if (c) c.value = ui.auth.devCode || ''; ui.auth.code = ui.auth.devCode || ''; break; }
    case 'verify-code': simple(async () => {
      if (ui.auth.sending || ui.auth.verifying) return;
      const email = (ui.auth.email || '').trim().toLowerCase();
      const code = ((document.getElementById('login-code') && document.getElementById('login-code').value) || ui.auth.code || '').trim();
      if (!email) { const inp = document.getElementById('login-email'); if (inp) inp.focus(); toast('先填一下邮箱'); return; }
      if (!/^\d{6}$/.test(code)) { const inp = document.getElementById('login-code'); if (inp) inp.focus(); toast('验证码是 6 位数字'); return; }
      ui.auth.verifying = true; render();
      try {
        await api('auth_verify', { email, code });
        await refreshState();
        ui.auth = freshAuth();
        browsing = false;
        /* 还没落户的先留着首页带来的去处（#notes 等），等落户后再落过去 */
        ui.view = hasProfile() ? takePendingView() : (pendingView || 'home');
        toast('邮箱认下了，进驿站吧');
      } finally { ui.auth.verifying = false; }
    }); break;
    case 'browse-guest': simple(async () => { browsing = true; token = ''; await store.del(TOKEN_KEY); await refreshState(); ui.view = takePendingView(); }); break;
    case 'go-login': browsing = false; render(); break;
    case 'logout': ui.modal = { type: 'logout' }; render(); break;
    case 'confirm-logout': simple(async () => {
      try { await api('logout', {}); } catch (e) {}
      token = ''; await store.del(TOKEN_KEY); browsing = false; ui.modal = null; resetUI();
      try { if (typeof localStorage !== 'undefined') localStorage.removeItem('gyj_email'); } catch (e) {}
      await refreshState();
    }); break;
    case 'join': simple(async () => {
      const aliasEl = document.getElementById('gate-alias');
      const alias = (aliasEl && aliasEl.value || '').trim();
      const chip = document.querySelector('.st-chip.on');
      const station = chip ? Number(chip.dataset.station) : 3;
      await api('join', { alias, station });
      ui.view = takePendingView(); ui.sel = station;
      toast(`已落户 ${stShort(station)} · ${alias}`);
    }); break;
    case 'start-note':
      if (!hasProfile()) { browsing = false; render(); toast('先登录并取个别号落户，就能留笺了'); break; }
      ui.view = 'notes'; render(); scrollTop(); break;
    case 'nav': {
      if (el.dataset.view === 'write') { if (!ensureProfile()) break; ui.draft = freshDraft(); ui.view = 'write'; render(); scrollTop(); break; }
      if (ui.view !== el.dataset.view || el.dataset.view === 'tea') {
        ui.view = el.dataset.view; ui.modal = null;
        if (ui.view === 'tea') { ui.teaSel = null; ui.teaCompose = false; }
        render(); scrollTop();
      }
      break;
    }
    case 'select-station': {
      ui.sel = Number(el.dataset.station);
      render();
      const sc = document.querySelector('.station-card');
      if (sc) { const r = sc.getBoundingClientRect(); if (r.top < 0 || r.top > window.innerHeight * 0.6) { try { sc.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (err) {} } }
      if (hasProfile() && !(state.profile.visited || []).includes(ui.sel)) { api('visit', { station: ui.sel }).then(() => { if (state && state.profile) state.profile.visited = state.profile.visited || []; }).catch(() => {}); }
      break;
    }
    case 'goto-station': {
      ui.sel = Number(el.dataset.station); ui.view = 'map'; render(); scrollTop();
      if (hasProfile()) api('visit', { station: ui.sel }).catch(() => {});
      break;
    }
    case 'compose-from': if (!ensureProfile()) break; { ui.draft = freshDraft(); ui.draft.mode = 'send'; ui.draft.toStation = Number(el.dataset.station); ui.view = 'write'; render(); scrollTop(); } break;
    case 'compose-new': if (!ensureProfile()) break; ui.draft = freshDraft(); ui.draft.mode = el.dataset.mode || 'shelf'; ui.view = 'write'; render(); scrollTop(); break;
    case 'set-mode': if (ui.draft.mode !== el.dataset.mode) { ui.draft.mode = el.dataset.mode; render(); } break;
    case 'clear-reply': ui.draft.replyTo = null; if ((ui.draft.title || '').startsWith('答：')) ui.draft.title = ''; render(); break;
    case 'buy': simple(async () => { await api('buy_stamp', { denom: Number(el.dataset.denom) }); toast('邮票入了邮册'); }); break;
    case 'sell': simple(async () => { await api('sell', { kind: el.dataset.kind || 'crop', id: el.dataset.id || '' }); toast('卖出，铜钱入袋'); }); break;
    case 'send': simple(async () => {
      const d = ui.draft;
      const payload = { title: d.title || '', theme: d.theme || '山中来信', body: d.body || '', toStation: d.toStation };
      if (d.replyTo) payload.replyAlias = d.replyTo.alias;
      if ((PREVIEW || state.mode === 'preview') && d.forcedLose) payload.forceLose = true;
      await api('send_letter', payload);
      ui.draft = freshDraft(); ui.view = 'letters'; ui.lettersTab = 'box'; ui.boxTab = 'transit';
      toast('信已交给信使');
    }); break;
    case 'publish-shelf': simple(async () => {
      const d = ui.draft;
      await api('publish_shelf', { title: d.title || '', theme: d.theme || '山中来信', body: d.body || '' });
      ui.draft = freshDraft(); ui.view = 'letters'; ui.lettersTab = 'shelf'; ui.lettersFilter = 'all';
      toast('已落笺，留在驿书架上');
    }); break;
    case 'letters-tab': ui.lettersTab = el.dataset.tab; render(); break;
    case 'shelf-filter': ui.lettersFilter = el.dataset.theme || 'all'; render(); break;
    case 'random-shelf': {
      if (!state.shelf.length) { toast('驿书架上还空着'); break; }
      const others = state.shelf.filter(s => !s.mine);
      const arr = others.length ? others : state.shelf;
      ui.modal = { type: 'shelf', id: arr[Math.floor(Math.random() * arr.length)].id }; render(); break;
    }
    case 'open-shelf': ui.modal = { type: 'shelf', id: Number(el.dataset.id) }; render(); break;
    case 'delete-shelf': simple(async () => { await api('delete_shelf', { id: Number(el.dataset.id) }); ui.modal = null; toast('已从驿书架上收回'); }); break;
    case 'reply-shelf': {
      if (!ensureProfile()) break;
      const s = state.shelf.find(x => x.id === Number(el.dataset.id));
      if (!s) break;
      const d = freshDraft(); d.mode = 'send'; d.toStation = s.station; d.replyTo = { alias: s.alias, station: s.station }; d.theme = s.theme; d.title = ('答：' + s.title).slice(0, 20);
      ui.draft = d; ui.modal = null; ui.view = 'write'; render(); scrollTop(); break;
    }
    case 'box-tab': ui.boxTab = el.dataset.tab; render(); break;
    case 'open-letter': {
      const l = state.letters.find(x => x.id === Number(el.dataset.id));
      if (!l) break;
      if (l.dir === 'in' && !l.read) { simple(async () => { await api('read_letter', { id: l.id }); ui.modal = { type: 'letter', id: l.id }; }); break; }
      ui.modal = { type: 'letter', id: l.id }; render(); break;
    }
    case 'close-modal': ui.modal = null; render(); break;
    case 'reply-letter': {
      if (!ensureProfile()) break;
      const l = state.letters.find(x => x.id === Number(el.dataset.id));
      if (!l) break;
      const d = freshDraft(); d.mode = 'send'; d.toStation = l.fromStation; d.replyTo = { alias: l.fromAlias, station: l.fromStation }; d.theme = '山中来信'; d.title = '';
      ui.draft = d; ui.modal = null; ui.view = 'write'; render(); scrollTop(); break;
    }
    case 'pick-lost': simple(async () => { const res = await api('pick_lost', { id: Number(el.dataset.id) }); ui.modal = { type: 'pick', item: res.item }; }); break;
    case 'resolve-pick': simple(async () => {
      const item = ui.modal && ui.modal.item; if (!item) return;
      const extra = (document.getElementById('pick-line') && document.getElementById('pick-line').value || '').trim();
      await api('resolve_pick', { id: item.id, mode: el.dataset.mode, extra });
      ui.modal = null;
      toast(el.dataset.mode === 'burn' ? '信投入火盆，化作一缕青烟' : '信已托付信使，脚力钱 +1 文');
    }); break;
    case 'post-wall': simple(async () => {
      if (!ensureProfile()) return;
      const inp = document.getElementById('wall-input');
      await api('post_wall', { station: ui.sel, text: (inp && inp.value || '').trim() });
      toast('题上了墙');
    }); break;
    case 'post-note': simple(async () => {
      if (!ensureProfile()) return;
      const inp = document.getElementById('note-text'); const signEl = document.getElementById('note-sign');
      await api('post_note', { text: (inp && inp.value || '').trim(), sign: signEl ? signEl.value : '留笺' });
      toast('已留在驿亭墙上');
    }); break;
    case 'delete-note': simple(async () => { await api('delete_note', { id: Number(el.dataset.id) }); toast('已收起那张笺'); }); break;
    case 'reply-note': {
      if (!ensureProfile()) break;
      const n = state.notes.find(x => x.id === Number(el.dataset.id)); if (!n) break;
      const d = freshDraft(); d.mode = 'send'; d.toStation = n.station; d.replyTo = { alias: n.alias, station: n.station }; d.theme = '山中来信'; d.title = '';
      ui.draft = d; ui.modal = null; ui.view = 'write'; render(); scrollTop(); break;
    }
    case 'report': simple(async () => { await api('report', { kind: el.dataset.kind, id: Number(el.dataset.id) }); toast('已记下，驿站会留意'); }); break;
    case 'tea-open': ui.teaSel = Number(el.dataset.id); ui.teaCompose = false; render(); scrollTop(); break;
    case 'tea-back': ui.teaSel = null; render(); scrollTop(); break;
    case 'tea-shed': ui.teaShed = el.dataset.shed === 'all' ? 'all' : Number(el.dataset.shed); render(); break;
    case 'tea-compose-open': if (!ensureProfile()) break; ui.teaCompose = true; ui.teaSel = null; render(); scrollTop(); break;
    case 'tea-compose-close': ui.teaCompose = false; render(); break;
    case 'tea-publish': simple(async () => {
      if (!ensureProfile()) return;
      const shed = Number((document.getElementById('tea-shed') || {}).value || 0);
      const title = (document.getElementById('tea-title') || {}).value || '';
      const body = (document.getElementById('tea-body') || {}).value || '';
      await api('post_tea', { shed, title, body });
      ui.teaCompose = false; ui.teaShed = 'all'; toast('闲谈贴出去了');
    }); break;
    case 'tea-reply-post': simple(async () => {
      if (!ensureProfile()) return;
      const text = (document.getElementById('tea-reply') || {}).value || '';
      await api('tea_reply', { topicId: ui.teaSel, text });
      toast('回应贴上了');
    }); break;
    case 'journal-post': simple(async () => {
      if (!ensureProfile()) return;
      const text = (document.getElementById('journal-input') || {}).value || '';
      await api('journal_add', { text });
      toast('记进了行囊');
    }); break;
    case 'journal-delete': simple(async () => { await api('journal_delete', { id: Number(el.dataset.id) }); toast('已收起'); }); break;
    case 'advance': simple(async () => { await api('debug_advance', { days: Number(el.dataset.days) || 1 }); }); break;
    case 'notice-go': {
      const kind = el.dataset.kind, val = el.dataset.value;
      if (kind === 'view') {
        if (val === 'notes' && !hasProfile()) { browsing = false; render(); toast('先登录并取个别号落户，就能留笺了'); break; }
        ui.view = val; ui.modal = null; render(); scrollTop();
      } else if (kind === 'tea') { ui.view = 'tea'; ui.teaSel = null; ui.teaShed = Number(val); ui.teaCompose = false; render(); scrollTop(); }
      else if (kind === 'theme') { ui.view = 'letters'; ui.lettersTab = 'shelf'; ui.lettersFilter = val; ui.modal = null; render(); scrollTop(); }
      break;
    }
  }
}

function onChange(e) {
  if (e.target.id === 'to-station') { const v = e.target.value; ui.draft.toStation = v === '' ? null : Number(v); ui.draft.replyTo = null; render(); }
  if (e.target.id === 'forced-lose') ui.draft.forcedLose = e.target.checked;
  if (e.target.id === 'letter-theme') ui.draft.theme = e.target.value;
}
function onInput(e) {
  const id = e.target.id;
  if (id === 'letter-body') { ui.draft.body = e.target.value; const c = document.getElementById('body-count'); if (c) c.textContent = e.target.value.length; }
  else if (id === 'letter-title') ui.draft.title = e.target.value;
  else if (id === 'note-text') { const c = document.getElementById('note-count'); if (c) c.textContent = e.target.value.length; }
  else if (id === 'journal-input') { const c = document.getElementById('journal-count'); if (c) c.textContent = e.target.value.length; }
  else if (id === 'login-email') ui.auth.email = e.target.value;
  else if (id === 'login-code') ui.auth.code = e.target.value;
}

async function boot() {
  pendingView = requestedView();
  try { const t = await store.get(TOKEN_KEY); if (typeof t === 'string' && t) token = t; } catch (e) {}
  if (token) { const ok = await refreshState(); if (!ok) { token = ''; await store.del(TOKEN_KEY); } }
  if (!state) await refreshState();
  if (state && state.profile && state.profile.alias) { ui.sel = state.profile.station; ui.view = takePendingView(); }
  else if (token && state && state.profile) { ui.view = pendingView || 'home'; }
  render();
}

document.addEventListener('click', onClick);
document.addEventListener('change', onChange);
document.addEventListener('input', onInput);
boot();

/* 供测试用 */
window.__yz = { getState: () => state, getUI: () => ui, refreshState, render, api, hasProfile, fmtDate };
