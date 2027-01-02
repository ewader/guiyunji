'use strict';
/* 归云驿站 1.0
   ——邮箱验证码登录，数据存 Cloudflare D1（经 /api/yizhan）；preview.html 下走浏览器内的 mock-api.js（手动「过一日」）。 */

/* ================= 基础数据 ================= */
const DAY = 86400000, HOUR = 3600000;
const TOKEN_KEY = 'guiyun-yizhan-token-v1';
const PREVIEW = typeof window !== 'undefined' && !!window.__YZ_PREVIEW__;
const EMBEDDED = typeof window !== 'undefined' && !!window.__YZ_EMBEDDED__;

const FALLBACK_DOMAINS = [
  { name: '春台', motto: '东风解冻，草木萌动', color: '#4f7a52', tint: '#dfe9d5' },
  { name: '荷浦', motto: '南风送荷，万物繁茂', color: '#b65c3e', tint: '#f3dfcf' },
  { name: '秋陵', motto: '西风起处，禾黍登场', color: '#a07a24', tint: '#efe3c2' },
  { name: '雪原', motto: '北陆凝寒，围炉待春', color: '#4a6b85', tint: '#d9e2e8' }
];
const FALLBACK_STATIONS = [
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
const FALLBACK_HUB = { i: 24, jie: '归云', name: '归云驿', domain: -1, brief: '云京总驿，钱庄与邮册总社所在', resident: '总驿丞' };
const JIE_ORDER = ['立春', '雨水', '惊蛰', '春分', '清明', '谷雨', '立夏', '小满', '芒种', '夏至', '小暑', '大暑',
  '立秋', '处暑', '白露', '秋分', '寒露', '霜降', '立冬', '小雪', '大雪', '冬至', '小寒', '大寒'];
const SLUG_BY_JIE = { 立春: 'lichun', 雨水: 'yushui', 惊蛰: 'jingzhe', 春分: 'chunfen', 清明: 'qingming', 谷雨: 'guyu', 立夏: 'lixia', 小满: 'xiaoman', 芒种: 'mangzhong', 夏至: 'xiazhi', 小暑: 'xiaoshu', 大暑: 'dashu', 立秋: 'liqiu', 处暑: 'chushu', 白露: 'bailu', 秋分: 'qiufen', 寒露: 'hanlu', 霜降: 'shuangjiang', 立冬: 'lidong', 小雪: 'xiaoxue', 大雪: 'daxue', 冬至: 'dongzhi', 小寒: 'xiaohan', 大寒: 'dahan' };
const injectedWorld = (typeof window !== 'undefined' && window.YZ_SITE_INFO && window.YZ_SITE_INFO.world) || null;
const worldOk = !!(injectedWorld && Array.isArray(injectedWorld.stations) && injectedWorld.stations.length === 24 && Array.isArray(injectedWorld.domains) && injectedWorld.domains.length === 4 && injectedWorld.hub && injectedWorld.hub.name);
const DOMAINS = worldOk ? injectedWorld.domains : FALLBACK_DOMAINS;
const STATIONS = (worldOk ? injectedWorld.stations : FALLBACK_STATIONS).map(function (s, idx) {
  const base = FALLBACK_STATIONS[idx] || {};
  return Object.assign({}, base, s, { i: idx, slug: (s && s.slug) || SLUG_BY_JIE[s && s.jie] || '' });
});
const HUB = worldOk ? Object.assign({}, FALLBACK_HUB, injectedWorld.hub, { i: 24 }) : FALLBACK_HUB;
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
  const now = state ? serverNow() : Date.now();
  const d = cnDay(now) - cnDay(ts);
  if (d <= 0) { const hrs = Math.floor((now - ts) / HOUR); if (hrs <= 0) return '方才'; if (hrs < 6) return `${hrs} 小时前`; return '今日'; }
  return d === 1 ? '昨日' : `${d} 日前`;
}
function sum(arr) { return arr.reduce((a, b) => a + b, 0); }

/* ================= 存储与接口 ================= */
const store = {
  async get(k) {
    try { if (typeof mausbot !== 'undefined' && mausbot.state && mausbot.state.get) { const v = await mausbot.state.get(k); if (v !== undefined && v !== null) return v; } } catch (e) {}
    try {
      const s = localStorage.getItem(k);
      if (!s) return null;
      try { return JSON.parse(s); } catch (pe) {
        const t = s.trim();
        return /^[a-f0-9]{20,80}$/i.test(t) ? t : null;
      }
    } catch (e) { return null; }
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
let browsing = true; // 默认游客可逛
let offline = false; // 有 token 但个人态暂时没拉到，先用公开数据浏览
let fetchedAt = Date.now();
let reqSeq = 0, appliedStateSeq = 0;
let lastRefreshAt = 0, lastUnauthToastAt = 0;
let syncingRetryTimer = null;
let cooldownTimer = null, bootTimersStarted = false, lastFocusRefresh = 0;

const HASH_VIEWS = { home: 'home', notes: 'notes', letters: 'letters', shelf: 'letters', tea: 'tea', journal: 'journal', map: 'map', notice: 'notice' };
let pendingRoute = null;
function safeDecode(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }
function parseHashRoute() {
  let raw = '';
  try { raw = String(location.hash || '').replace(/^#/, ''); } catch (e) { return null; }
  if (!raw) return null;
  const parts = raw.split('/');
  const head = parts[0].toLowerCase();
  if (!HASH_VIEWS[head]) return null;
  const route = { view: HASH_VIEWS[head] };
  if (head === 'shelf') {
    route.lettersTab = 'shelf';
    if (parts[1]) { const id = Number(parts[1]); if (isFinite(id)) route.pendingShelfId = id; }
  } else if (head === 'letters' && parts[1] === 'theme' && parts.length > 2) {
    route.lettersTab = 'shelf';
    route.lettersFilter = safeDecode(parts.slice(2).join('/'));
  } else if (head === 'tea') {
    route.teaSel = null;
    if (parts[1] === 'all') route.teaShed = 'all';
    else if (parts[1]) { const n = Number(parts[1]); if (isFinite(n) && n >= 0 && n <= 4) route.teaShed = Math.floor(n); }
  } else if (head === 'map' && parts[1] !== undefined) {
    const n = Number(parts[1]);
    if (parts[1] !== '' && isFinite(n) && n === Math.floor(n) && n >= 0 && n <= 24) route.sel = n;
  } else if (head === 'letters' && parts[1] === 'box') {
    route.lettersTab = 'box';
    route.lettersFilter = 'all';
    route.boxTab = 'in';
  } else if (head === 'letters' && parts[1] === 'write') {
    route.view = 'write';
    route.writeMode = 'send';
    if (parts[2] !== undefined && parts[2] !== '') {
      const n = Number(parts[2]);
      if (isFinite(n) && n === Math.floor(n) && n >= 0 && n <= 24) route.writeStation = n;
    }
  }
  return route;
}
function routeHashForUI() {
  if (ui.view === 'map' && typeof ui.sel === 'number' && ui.sel === Math.floor(ui.sel) && ui.sel >= 0 && ui.sel <= 24) return 'map/' + ui.sel;
  if (ui.view === 'tea' && ui.teaSel === null && typeof ui.teaShed === 'number' && ui.teaShed >= 0 && ui.teaShed <= 4) return 'tea/' + ui.teaShed;
  if (ui.view === 'letters' && ui.lettersTab === 'shelf' && ui.lettersFilter && ui.lettersFilter !== 'all') {
    return 'letters/theme/' + encodeURIComponent(ui.lettersFilter);
  }
  if (ui.view === 'write') return 'letters';
  if (HASH_VIEWS[ui.view] && ui.view !== 'shelf') return ui.view;
  return 'home';
}
function syncHash(replace) {
  try {
    if (typeof history === 'undefined' || !history.pushState) return;
    const h = routeHashForUI();
    const cur = String(location.hash || '').replace(/^#/, '');
    if (cur === h || safeDecode(cur) === safeDecode(h)) return;
    history[replace ? 'replaceState' : 'pushState'](null, '', '#' + h);
  } catch (e) {}
}
function applyRouteToUI(route) {
  if (!route) return;
  ui.modal = null;
  ui.view = route.view;
  if (typeof route.sel === 'number') ui.sel = route.sel;
  if (route.boxTab) ui.boxTab = route.boxTab;
  if (route.view === 'write') {
    ui.draft = freshDraft();
    ui.draft.mode = 'send';
    if (typeof route.writeStation === 'number') ui.draft.toStation = route.writeStation;
  }
  if (route.lettersTab) ui.lettersTab = route.lettersTab;
  if (route.lettersFilter !== undefined) ui.lettersFilter = route.lettersFilter;
  if (route.teaShed !== undefined) ui.teaShed = route.teaShed;
  if (route.teaSel !== undefined) ui.teaSel = route.teaSel;
  if (route.pendingShelfId !== undefined) {
    const id = route.pendingShelfId;
    delete route.pendingShelfId;
    if (state && Array.isArray(state.shelf)) {
      if (state.shelf.some(x => x.id === id)) ui.modal = { type: 'shelf', id };
      else toast('这封驿书已不在架上');
    } else {
      route.pendingShelfId = id;
    }
  }
}
function applyPendingRoute() {
  const r = pendingRoute;
  if (!r) return;
  applyRouteToUI(r);
  pendingRoute = (r.pendingShelfId !== undefined && !state) ? r : null;
}
let _lastHashEvtKey = '', _lastHashEvtAt = 0;
function onHashRouteEvent() {
  const nowMs = Date.now();
  let curHash = '';
  try { curHash = location.hash || ''; } catch (e) {}
  if (curHash === _lastHashEvtKey && nowMs - _lastHashEvtAt < 80) return;
  _lastHashEvtKey = curHash; _lastHashEvtAt = nowMs;
  const r = parseHashRoute();
  if (!r) return;
  pendingRoute = null;
  applyRouteToUI(r);
  render();
}

function apiURL() {
  const h = location.hostname;
  if (h === 'guiyun.org' || h === 'www.guiyun.org') return 'https://guiyunji.pages.dev/api/yizhan';
  return '/api/yizhan';
}
function isUnauth(res) { return !!(res && (res.status === 401 || res.code === 'unauth')); }
async function cloudCall(action, payload, opts) {
  const headers = { 'content-type': 'application/json' };
  if (token && !(opts && opts.guest)) headers['authorization'] = 'Bearer ' + token;
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timedOut = false;
  const timer = ctrl ? setTimeout(() => { timedOut = true; try { ctrl.abort(); } catch (e) {} }, 15000) : null;
  try {
    const init = { method: 'POST', headers, body: JSON.stringify(Object.assign({ action }, payload || {})) };
    if (ctrl) init.signal = ctrl.signal;
    const r = await fetch(apiURL(), init);
    let j = null;
    try { j = await r.json(); } catch (e) { j = null; }
    if (!j || typeof j !== 'object') return { ok: false, status: r.status, network: r.status >= 500, error: '驿站没有回话（' + r.status + '）' };
    return Object.assign({}, j, { ok: j.ok !== false && r.ok, status: r.status });
  } catch (e) {
    return { ok: false, network: true, timeout: timedOut, error: timedOut ? '驿站回话太慢了，稍后再试' : '连不上驿站，检查网络后再试' };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
function applyServerState(res, mySeq) {
  if (typeof mySeq === 'number' && mySeq < appliedStateSeq) return false;
  state = res;
  if (typeof mySeq === 'number') appliedStateSeq = mySeq;
  fetchedAt = Date.now();
  return true;
}
async function api(action, payload, opts) {
  const mySeq = ++reqSeq;
  let res;
  if (PREVIEW && window.YzMock) res = await window.YzMock.call(action, payload || {}, token);
  else res = await cloudCall(action, payload || {});
  if (res && res.token) { token = res.token; await store.set(TOKEN_KEY, token); }
  if (isUnauth(res)) {
    token = '';
    await store.del(TOKEN_KEY);
    if (state) state.profile = null;
    offline = false;
    browsing = false;
    ui.modal = null;
    ui.syncing = false;
    ui.auth.sending = false; ui.auth.verifying = false;
    if (Date.now() - lastUnauthToastAt > 2000) { toast('登录已过期，重新收一次验证码'); lastUnauthToastAt = Date.now(); }
    render();
    const uerr = new Error('登录已过期，请重新验证邮箱');
    uerr.unauth = true;
    throw uerr;
  }
  if (!res || !res.ok) {
    const msg = (res && res.error) || '出了点岔子';
    if (!(opts && opts.silent)) toast(msg);
    const err = new Error(msg);
    err.res = res;
    throw err;
  }
  if (res.shelf && res.tea) applyServerState(res, mySeq);
  if (Array.isArray(res.awarded) && res.awarded.length) toast('邮册新得成就邮票：' + res.awarded.join('、'));
  return res;
}

/* ================= 界面状态 ================= */
function freshDraft() { return { title: '', theme: '山中来信', body: '', mode: 'shelf', toStation: null, replyTo: null, forcedLose: false, giftKey: '', paper: '' }; }
const ui = {
  view: 'home', sel: 3, mapMode: 'town', boxTab: 'in', lettersTab: 'shelf', lettersFilter: 'all',
  teaShed: 'all', teaSel: null, teaCompose: false, modal: null, draft: freshDraft(),
  auth: freshAuth(), pending: 0, syncing: false,
  noteText: '', noteSign: '留笺', wallText: '', teaTitle: '', teaBody: '', teaReply: '', teaShedSel: 0,
  journalText: '', pickLine: '', gateAlias: '', gateStation: 3
};
let giftFarmHintLetterId = 0;
const YAJI = (typeof window !== 'undefined' && window.YZ_SITE_INFO && window.YZ_SITE_INFO.yaji) || { papers: [], props: [], doorplates: [] };
const YAJI_PAPERS = Array.isArray(YAJI.papers) ? YAJI.papers : [];
const YAJI_PROPS = Array.isArray(YAJI.props) ? YAJI.props : [];
const DOORPLATES = Array.isArray(YAJI.doorplates) ? YAJI.doorplates : [];
const DOORPLATE_MAP = (function () { const m = {}; DOORPLATES.forEach(d => { if (d && d.id) m[d.id] = d; }); return m; })();
const ACHIEVEMENTS = (function () {
  const info = (typeof window !== 'undefined' && window.YZ_SITE_INFO) || {};
  return Array.isArray(info.achievements) ? info.achievements : [];
})();
const PAPER_CSS_MAP = (function () {
  const m = {};
  YAJI_PAPERS.forEach(p => { if (p && typeof p.css === 'string' && /^paper-[a-z-]+$/.test(p.css)) m[p.id] = p.css; });
  return m;
})();
function paperCssClass(id) { return (id && Object.prototype.hasOwnProperty.call(PAPER_CSS_MAP, id)) ? PAPER_CSS_MAP[id] : ''; }
function freshAuth() { return { email: '', code: '', sent: false, devCode: '', sending: false, verifying: false, already: false, wait: 0, cooldownUntil: 0 }; }
function resetUI() {
  Object.assign(ui, { view: 'home', sel: 3, boxTab: 'in', lettersTab: 'shelf', lettersFilter: 'all', teaShed: 'all', teaSel: null, teaCompose: false, modal: null, draft: freshDraft() });
  ui.auth = freshAuth();
}
function hasProfile() { return !!(state && state.profile && state.profile.alias); }
function ensureProfile() {
  if (hasProfile()) return true;
  browsing = false;
  render();
  toast(token && state && state.profile ? '先取个别号、择一驿落户，就能留笺、写信了' : '先登录并取个别号落户，就能留笺、写信了');
  return false;
}

/* ================= 动态节气与干支 ================= */
const SEASON_WORDS = ['春', '夏', '秋', '冬'];
let _solarTermsCache = null;
function allSolarTerms() {
  if (_solarTermsCache) return _solarTermsCache;
  const arr = [];
  const info = (typeof window !== 'undefined' && window.YZ_SITE_INFO) || {};
  (Array.isArray(info.years) ? info.years : []).forEach(y => {
    const yr = Number(y.year);
    (Array.isArray(y.terms) ? y.terms : []).forEach(t => {
      const ts = new Date(yr + '-' + String(t.at || '').trim().replace(' ', 'T') + ':00+08:00').getTime();
      if (isFinite(ts)) arr.push({ name: String(t.name || ''), ts, year: yr });
    });
  });
  arr.sort((a, b) => a.ts - b.ts);
  _solarTermsCache = arr;
  return arr;
}
function termInfo(nowMs) {
  const now = typeof nowMs === 'number' ? nowMs : (state ? serverNow() : Date.now());
  const terms = allSolarTerms();
  let cur = null, lichun = null;
  for (const t of terms) {
    if (t.ts <= now) { cur = t; if (t.name === '立春') lichun = t; } else break;
  }
  const name = cur ? cur.name : '冬至';
  const st = STATIONS.find(s => s.jie === name) || STATIONS[21];
  const idx = JIE_ORDER.indexOf(name);
  const season = idx >= 0 ? SEASON_WORDS[Math.floor(idx / 6)] : '冬';
  const gy = lichun ? lichun.year : (cur && cur.year ? cur.year : new Date(now + 8 * HOUR).getUTCFullYear());
  const y0 = ((gy - 4) % 60 + 60) % 60;
  const ganzhi = '甲乙丙丁戊己庚辛壬癸'[y0 % 10] + '子丑寅卯辰巳午未申酉戌亥'[y0 % 12];
  return { name, stationName: st.name, stationBrief: st.brief, season, ganzhi, gy };
}
function serverNow() { return state && typeof state.now === 'number' ? state.now + Math.max(0, Date.now() - fetchedAt) : Date.now(); }

/* ================= 邮票与舆图 ================= */
let _uid = 0;
function stampSVG(denom, size = 64) {
  const u = 'st' + (++_uid);
  const color = denom === 8 ? '#9c3b2a' : denom === 4 ? '#3d5a80' : denom === 2 ? '#9c5a2a' : '#3f6b5a';
  const ti = denom === 8 ? termInfo(state ? serverNow() : Date.now()) : null;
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
      <text x="50" y="47" text-anchor="middle" font-size="21" fill="#9c3b2a" letter-spacing="3" font-family="serif">${ti.name}</text>
      <text x="50" y="59" text-anchor="middle" font-size="8" fill="#6b5a44" letter-spacing="2">${ti.stationName}</text>
      ${grid}
      <text x="50" y="104" text-anchor="middle" font-size="7.5" fill="#6b5a44" letter-spacing="1">四时安</text>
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
  const curIdx = nowTermIndex(), curSeason = Math.floor(curIdx / 6);
  parts.push(`<defs>
    <radialGradient id="mapWash" cx="50%" cy="50%" r="52%"><stop offset="0%" stop-color="#fbf8ec"/><stop offset="70%" stop-color="#f4ecd8"/><stop offset="100%" stop-color="#eadfc4"/></radialGradient>
    <filter id="mapSoft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="10"/></filter>
  </defs>`);
  parts.push(`<rect x="20" y="70" width="1080" height="960" fill="url(#mapWash)" rx="8"/>`);
  const wedges = [{ from: -90, to: 0, fill: '#a9c49a', op: .48 }, { from: 0, to: 90, fill: '#e3b28a', op: .46 }, { from: 90, to: 180, fill: '#e2c878', op: .46 }, { from: 180, to: 270, fill: '#a9bccb', op: .48 }];
  const pt = (deg, r) => [C + r * Math.cos(deg * Math.PI / 180), C + r * Math.sin(deg * Math.PI / 180)];
  let wg = '';
  wedges.forEach((w, di) => { const [x1, y1] = pt(w.from, 392), [x2, y2] = pt(w.to, 392); wg += `<path d="M${C} ${C} L${x1.toFixed(1)} ${y1.toFixed(1)} A392 392 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z" fill="${w.fill}" opacity="${di === curSeason ? '.82' : w.op}"/>`; });
  parts.push(`<g filter="url(#mapSoft)">${wg}</g>`);
  const cw = wedges[curSeason], [ax, ay] = pt(cw.from, 392), [bx, by] = pt(cw.to, 392);
  parts.push(`<path d="M${ax.toFixed(1)} ${ay.toFixed(1)} A392 392 0 0 1 ${bx.toFixed(1)} ${by.toFixed(1)}" fill="none" stroke="#c43c2b" stroke-width="4" opacity=".7"/>`);
  parts.push(`<circle cx="${C}" cy="${C}" r="${R}" fill="none" stroke="#cbb98e" stroke-width="30" opacity=".32" filter="url(#mapSoft)"/>`);
  DOMAINS.forEach((dm, di) => {
    const midDeg = -90 + (di * 6 + 2.5) * 15; const [x, y] = pt(midDeg, 268);
    const on = di === curSeason;
    parts.push(`<text x="${x.toFixed(1)}" y="${(y + 10).toFixed(1)}" text-anchor="middle" font-size="${on ? 36 : 30}" font-weight="${on ? 600 : 400}" fill="${dm.color}" opacity="${on ? '.95' : '.62'}" letter-spacing="6" style="font-family:var(--serif)">${dm.name.slice(0, 1)}　${dm.name.slice(1)}</text>`);
    if (on) parts.push(`<text x="${x.toFixed(1)}" y="${(y + 40).toFixed(1)}" text-anchor="middle" font-size="16" fill="#c43c2b" letter-spacing="4">当令</text>`);
  });
  parts.push(`<circle cx="${C}" cy="${C}" r="${R}" fill="none" stroke="#5d513f" stroke-width="2.2" opacity=".85"/>`);
  HUBS.forEach(h => { const [x, y] = pt(-90 + h * 15, R); parts.push(`<line x1="${C}" y1="${C}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#8a3a2a" stroke-width="2.4" stroke-dasharray="9 8" opacity=".8"/>`); });
  STATIONS.forEach(s => {
    const a = (-90 + s.i * 15) * Math.PI / 180; const x = C + R * Math.cos(a), y = C + R * Math.sin(a);
    const dm = DOMAINS[s.domain], hub = HUBS.includes(s.i), sel = ui.sel === s.i, isNow = s.i === curIdx;
    const cosv = Math.cos(a); let anchor = 'middle', dx = 0;
    if (cosv > 0.25) { anchor = 'start'; dx = 8; } else if (cosv < -0.25) { anchor = 'end'; dx = -8; }
    const sinv = Math.sin(a); const dy = sinv < -0.3 ? 4 : sinv > 0.3 ? 10 : 6;
    const lx = C + (R + 24) * Math.cos(a) + dx, ly = C + (R + 24) * Math.sin(a) + dy;
    parts.push(`<g class="stn ${sel ? 'sel' : ''}" data-action="select-station" data-station="${s.i}" tabindex="0" role="button" aria-label="${s.jie}驿 ${s.name}">
      <circle class="hit" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="22"/>
      ${sel ? `<circle class="pulse" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="8"/>` : ''}
      ${isNow ? `<circle class="now-ring" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="17"/>` : ''}
      <circle class="dot" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${hub ? 9 : 6.5}" stroke="${isNow ? '#c43c2b' : dm.color}"${isNow ? ' fill="#c43c2b"' : ''}/>
      <text class="lbl" x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${anchor}">${s.jie}<tspan class="sub"> · ${s.name}</tspan></text>
    </g>`);
  });
  const hsel = ui.sel === 24;
  parts.push(`<g class="stn ${hsel ? 'sel' : ''}" data-action="select-station" data-station="24" tabindex="0" role="button" aria-label="归云驿 云京总驿">
    <circle class="hit" cx="${C}" cy="${C}" r="76"/>
    ${hsel ? `<circle class="pulse" cx="${C}" cy="${C}" r="60"/>` : ''}
    <circle cx="${C}" cy="${C}" r="62" fill="#faf5e6" stroke="#8a3a2a" stroke-width="3"/>
    <circle cx="${C}" cy="${C}" r="52" fill="none" stroke="#8a3a2a" stroke-width="1" stroke-dasharray="2 5" opacity=".7"/>
    <text class="hub-lbl" x="${C}" y="${C - 3}" text-anchor="middle" font-size="27" fill="#3b3227">归云驿</text>
    <text class="hub-lbl" x="${C}" y="${C + 22}" text-anchor="middle" font-size="14" fill="#7a6a55">云京 · 总驿</text>
  </g>`);
  return `<svg viewBox="20 70 1080 960" role="img" aria-label="归云洲驿路舆图：二十四节气驿环列四周、春夏秋冬四季分明，中为归云驿">${parts.join('')}</svg>`;
}

/* ================= 驿城实景图（五岛：中宫归云驿，四岛环春夏秋冬） ================= */
const TOWN_ROOF = ['#7d8f74', '#b36950', '#b3944d', '#6f889b'];
const TOWN_STREETS = [
  { domain: 0, label: '春台岛 · 六驿', pos: [[130, 196], [280, 196], [430, 196], [130, 316], [280, 316], [430, 316]], ox: 280, oy: 256 },
  { domain: 1, label: '荷浦岛 · 六驿', pos: [[770, 196], [920, 196], [1070, 196], [770, 316], [920, 316], [1070, 316]], ox: 920, oy: 256 },
  { domain: 2, label: '秋陵岛 · 六驿', pos: [[130, 520], [280, 520], [430, 520], [130, 640], [280, 640], [430, 640]], ox: 280, oy: 580 },
  { domain: 3, label: '雪原岛 · 六驿', pos: [[770, 520], [920, 520], [1070, 520], [770, 640], [920, 640], [1070, 640]], ox: 920, oy: 580 }
];
/* 四季岛分区：春台/荷浦/秋陵/雪原分列西北、东北、西南、东南，随当前节气点亮当令一岛 */
const SEASON_PAL = [
  { wash: '#dce9cf', edge: '#6f9a68', word: '春', deco: '#e2a3ae', tree: '#a8c48c' },
  { wash: '#f2dcc6', edge: '#c87a5a', word: '夏', deco: '#8fae78', tree: '#7fae74' },
  { wash: '#efdfb3', edge: '#b99343', word: '秋', deco: '#cf8b45', tree: '#d5a04f' },
  { wash: '#d8e3ec', edge: '#6f8ea6', word: '冬', deco: '#fbf8ee', tree: '#b7c6c4' }
];
const TOWN_ISLANDS = [
  { di: 0, cx: 275, cy: 280, rx: 235, ry: 172, s: 0.82, lx: 96, ly: 404, seed: 1 },
  { di: 1, cx: 1125, cy: 280, rx: 235, ry: 172, s: 0.82, lx: 946, ly: 404, seed: 2 },
  { di: 2, cx: 275, cy: 710, rx: 235, ry: 172, s: 0.82, lx: 96, ly: 834, seed: 3 },
  { di: 3, cx: 1125, cy: 710, rx: 235, ry: 172, s: 0.82, lx: 946, ly: 834, seed: 4 }
];
const TOWN_HUB_ISLAND = { cx: 700, cy: 495, rx: 145, ry: 155, s: 0.86 };
const TOWN_ZONES = TOWN_ISLANDS.map(z => ({ di: z.di, x: z.cx - z.rx, y: z.cy - z.ry, w: z.rx * 2, h: z.ry * 2, labelX: z.lx, labelY: z.ly }));
function townIslandPath(cx, cy, rx, ry, seed) {
  const n = 16, pts = [];
  for (let k = 0; k < n; k++) {
    const a = Math.PI * 2 * k / n;
    const wob = 1 + 0.018 * Math.sin(a * 3 + seed * 1.7) + 0.008 * Math.cos(a * 5 - seed);
    pts.push([cx + Math.cos(a) * rx * wob, cy + Math.sin(a) * ry * wob]);
  }
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let k = 0; k < n; k++) {
    const p0 = pts[(k - 1 + n) % n], p1 = pts[k], p2 = pts[(k + 1) % n], p3 = pts[(k + 2) % n];
    d += ` C${(p1[0] + (p2[0] - p0[0]) / 6).toFixed(1)} ${(p1[1] + (p2[1] - p0[1]) / 6).toFixed(1)}` +
      ` ${(p2[0] - (p3[0] - p1[0]) / 6).toFixed(1)} ${(p2[1] - (p3[1] - p1[1]) / 6).toFixed(1)}` +
      ` ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d + ' Z';
}
function townBridge(x1, y1, x2, y2) {
  const w = Math.hypot(x2 - x1, y2 - y1), mid = w / 2, n = Math.max(4, Math.round(w / 16));
  const deg = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI;
  let s = `<g transform="translate(${x1},${y1}) rotate(${deg.toFixed(1)})">`;
  s += `<ellipse cx="${mid}" cy="13" rx="${w / 2 + 6}" ry="5" fill="#7a9c9a" opacity=".3"/>`;
  s += `<path d="M0 4 Q${mid} -20 ${w.toFixed(1)} 4 L${w.toFixed(1)} 11 Q${mid} -13 0 11 Z" fill="#c9a678" stroke="#7c5a38" stroke-width="1"/>`;
  for (let k = 1; k < n; k++) {
    const t = k / n, px = (w * t).toFixed(1), a = 48 * t * (1 - t);
    s += `<line x1="${px}" y1="${(4 - a).toFixed(1)}" x2="${px}" y2="${(11 - a).toFixed(1)}" stroke="#8a6a45" stroke-width=".8"/>`;
  }
  s += `<path d="M0 -6 Q${mid} -30 ${w.toFixed(1)} -6" fill="none" stroke="#7c5a38" stroke-width="1.6"/>`;
  s += `<path d="M0 -2 Q${mid} -26 ${w.toFixed(1)} -2" fill="none" stroke="#a8865c" stroke-width=".9"/>`;
  for (let k = 0; k <= n; k += 2) {
    const t = k / n, px = (w * t).toFixed(1), a = 48 * t * (1 - t);
    s += `<line x1="${px}" y1="${(4 - a).toFixed(1)}" x2="${px}" y2="${(-6 - a).toFixed(1)}" stroke="#7c5a38" stroke-width="1.4"/>`;
  }
  return s + '</g>';
}
function townDock(x, y, down) {
  const d = down ? 1 : -1;
  return `<g transform="translate(${x},${y})">
    <rect x="-34" y="${d > 0 ? 3 : -9}" width="68" height="6" rx="1" fill="#c9a678" stroke="#7c5a38" stroke-width=".9"/>
    <rect x="-30" y="${d > 0 ? 9 : -15}" width="8" height="6" fill="#b08b5c" stroke="#7c5a38" stroke-width=".6"/>
    <rect x="22" y="${d > 0 ? 9 : -15}" width="8" height="6" fill="#b08b5c" stroke="#7c5a38" stroke-width=".6"/>
  </g>`;
}
function townBoat(x, y, flip) {
  return `<g transform="translate(${x},${y}) scale(${flip ? -1 : 1},1)">` +
    `<ellipse cx="0" cy="6" rx="34" ry="4" fill="#7ea4a1" opacity=".35"/>` +
    `<path d="M-34 0 Q0 13 34 0 Q0 5 -34 0 Z" fill="#8a6a45" stroke="#5d4229" stroke-width="1"/>` +
    `<path d="M-24 0 L-20 -10 L20 -10 L24 0 Z" fill="#efe4c9" stroke="#8a6a45" stroke-width=".9"/>` +
    `<line x1="0" y1="-10" x2="0" y2="-32" stroke="#6e4f30" stroke-width="1.6"/>` +
    `<path d="M0 -30 Q17 -24 0 -12 Z" fill="#f7edd8" stroke="#8a6a45" stroke-width=".8"/></g>`;
}
function nowTermIndex() {
  const idx = JIE_ORDER.indexOf(termInfo(serverNow()).name);
  return idx >= 0 ? idx : 21;
}
function townPlaque(dx, dy, r, minePlaque, bw, official) {
  const w = bw || 44;
  const art = r && r.doorplate && DOORPLATE_MAP[r.doorplate] ? DOORPLATE_MAP[r.doorplate].art : '';
  const full = String(r && r.alias || '') || '无名';
  const fs = 8.5;
  const avail = art ? w - 15 : w - 5;
  const maxChars = Math.max(2, Math.floor((avail * 1.18) / fs));
  const cut = full.length > maxChars + 1 ? full.slice(0, maxChars - 1) + '…' : full;
  const estW = cut.length * fs;
  const tl = estW > avail ? ` textLength="${avail}" lengthAdjust="spacingAndGlyphs"` : '';
  const fill = minePlaque ? '#c43c2b' : (official ? '#e3ece0' : '#f7edd8');
  const stroke = minePlaque ? '#7d2b1d' : (official ? '#5d7d62' : '#9c7d52');
  let s = `<rect x="${dx - w / 2}" y="${dy - 7}" width="${w}" height="14" rx="1.5" fill="${fill}" stroke="${stroke}" stroke-width="${minePlaque ? 1.1 : 0.9}"/>`;
  if (art) s += `<g transform="translate(${(dx - w / 2 + 2).toFixed(1)},${(dy - 5.4).toFixed(1)}) scale(0.36)">${doorplateArtSVG(art)}</g>`;
  s += `<text x="${art ? (dx - w / 2 + 15 + avail / 2).toFixed(1) : dx}" y="${dy + 3}" text-anchor="middle" font-size="${fs}" fill="${minePlaque ? '#fff6e4' : '#4a3b28'}"${tl}>${esc(cut)}</text>`;
  return s;
}
function townWindow(dx, dy) {
  return `<rect x="${dx - 8}" y="${dy - 7}" width="16" height="14" fill="#e8d7b2" stroke="#8b6f47" stroke-width="1"/>` +
    `<path d="M${dx} ${dy - 7} v14 M${dx - 8} ${dy} h16" stroke="#8b6f47" stroke-width="0.8"/>`;
}
function townLantern(dx, dy) {
  return `<g transform="translate(${dx},${dy})"><line x1="0" y1="-6" x2="0" y2="-2" stroke="#6b5238" stroke-width="1"/>` +
    `<ellipse cx="0" cy="3" rx="4.5" ry="5.5" fill="#d9503c" stroke="#8a2c1e" stroke-width="0.8"/>` +
    `<path d="M-3 -1 h6 M-3 7 h6" stroke="#e8c36a" stroke-width="1"/></g>`;
}
function townPersonStand(dx, dy, robe) {
  return `<g transform="translate(${dx},${dy})">
    <ellipse cx="0" cy="1" rx="7" ry="2.2" fill="#2b2118" opacity=".18"/>
    <path d="M-2.5 -9 L-3 0 M2.5 -9 L3 0" stroke="#3b3128" stroke-width="2.5" stroke-linecap="round"/>
    <path d="M-6 -20 Q0 -22 6 -20 L5.5 -8 L-5.5 -8 Z" fill="${robe}" stroke="#5b4a38" stroke-width=".7"/>
    <circle cx="0" cy="-24.5" r="4.6" fill="#f0d9b5" stroke="#5b4a38" stroke-width=".7"/>
    <path d="M-4.6 -25.5 Q0 -33 4.6 -25.5 L4.6 -24.5 Q0 -27 -4.6 -24.5 Z" fill="#2f2720"/>
  </g>`;
}
function townYouSign(dx, dy) {
  return `<g transform="translate(${dx},${dy})">
    <ellipse cx="0" cy="1" rx="8" ry="2.4" fill="#3a2f25" opacity=".16"/>
    <line x1="0" y1="0" x2="0" y2="-13" stroke="#6b5238" stroke-width="1.8"/>
    <rect x="-11" y="-25" width="22" height="13" rx="1.5" fill="#c43c2b" stroke="#7d2b1d" stroke-width="1"/>
    <text x="0" y="-15.5" text-anchor="middle" font-size="9" fill="#fff6e4">你</text>
  </g>`;
}
function townWalker(x, y, mode, dist, dur, delay, robe, sack, hat) {
  const isY = mode === 'y';
  const cls = isY ? 'tw-y' : (dist >= 0 ? 'tw-r' : 'tw-l');
  /* 步速与位移速度对齐：腿一个步态周期身体前进 STRIDE_ADV 单位 */
  const STRIDE_ADV = 13.6;
  const targetSpd = isY ? 14 : 16.5;
  let spd = Math.abs(dist) / Math.max(1, dur);
  spd = spd * 2.4;
  if (spd < 13 || spd > 20) spd = targetSpd;
  const step = (STRIDE_ADV / spd).toFixed(3);
  const bobD = (step / 2).toFixed(3);
  /* x 方向往返：去程占 49.9%；y 方向走远淡出：有效行程占 88% */
  const realDur = (isY ? (Math.abs(dist) / spd) : (Math.abs(dist) / (spd * 0.499))).toFixed(2);
  if (!isY) {
    const legHTML = (cls2, shade) => `<g transform="translate(0,-10)"><g class="th-leg ${cls2}">
      <path d="M-1.6 .2 L-1.4 8.3 L1.5 8.3 L1.7 .2 Z" fill="${shade}" stroke="#2f2820" stroke-width=".4" stroke-linejoin="round"/>
      <path d="M-1.6 7.5 h3.2 l2.1 .9 q-.2 .8 -2 .8 h-3.3 Z" fill="#2b231b"/>
    </g></g>`;
    return `<g transform="translate(${x},${y})"><g class="tw-move ${cls}" style="--tw-d:${dist}px;--tw-step:${step}s;--tw-bob:${bobD}s;animation-duration:${realDur}s;animation-delay:${delay}s"><g class="tw-bob">
      <ellipse cx=".5" cy="1" rx="6.5" ry="1.8" fill="#2b2118" opacity=".16"/>
      ${legHTML('l2', '#302922')}
      <path d="M-4.2 -21.5 Q-.5 -23 3.6 -21.8 L4.6 -8 L-3.8 -8 Z" fill="${robe}" stroke="#5b4a38" stroke-width=".8" stroke-linejoin="round"/>
      <path d="M-4 -13.4 h8.7" stroke="#6e5236" stroke-width="1.6"/>
      <path d="M2.8 -21.6 L3.9 -13.6" stroke="#5b4a38" stroke-width=".6" fill="none" opacity=".8"/>
      ${sack ? '<rect x="-8.2" y="-20.5" width="4.6" height="8" rx="1.4" fill="#b5422f" stroke="#7d2b1d" stroke-width=".6"/>' : ''}
      ${legHTML('l1', '#463c32')}
      <g transform="translate(1.8,-20)"><g class="th-arm"><path d="M0 0 L.5 8.4" stroke="${robe}" stroke-width="2.8" stroke-linecap="round"/><circle cx=".6" cy="8.7" r="1.3" fill="#f0d9b5" stroke="#5b4a38" stroke-width=".4"/></g></g>
      <circle cx="1" cy="-26.5" r="3.9" fill="#f0d9b5" stroke="#5b4a38" stroke-width=".7"/>
      <path d="M4.6 -27.2 l1.4 1.2 l-1.3 .7" fill="#f0d9b5" stroke="#5b4a38" stroke-width=".6" stroke-linejoin="round"/>
      <circle cx="3.1" cy="-27" r=".55" fill="#3a3028"/>
      ${hat
        ? `<path d="M-6.2 -28.8 L1.2 -34.6 L8.2 -28.4 Q1 -30.4 -6.2 -28.8 Z" fill="#cfb27c" stroke="#7d6438" stroke-width=".7" stroke-linejoin="round"/>`
        : `<path d="M-3.2 -28.4 Q-.5 -33.2 5 -28.4 Q4 -26.6 -3.2 -27.4 Z" fill="#2f2720"/><circle cx="-3.6" cy="-28.2" r="1.5" fill="#2f2720"/>`}
    </g></g></g>`;
  }
  /* 背面远行的小人：两腿左右分立、交替抬脚，慢慢走远再淡入，不倒退 */
  const backLeg = (cls2, shade, lx) => `<g transform="translate(${lx},-10)"><g class="th-leg-b ${cls2}">
    <path d="M-1.5 .2 L-1.3 8.3 L1.3 8.3 L1.5 .2 Z" fill="${shade}" stroke="#2f2820" stroke-width=".4"/>
    <path d="M-1.5 7.6 h3 l1 .9 q-2 .8 -4 0 Z" fill="#2b231b"/>
  </g></g>`;
  return `<g transform="translate(${x},${y})"><g class="tw-move ${cls}" style="--tw-d:${dist}px;--tw-step:${step}s;--tw-bob:${bobD}s;animation-duration:${realDur}s;animation-delay:${delay}s"><g class="tw-bob">
    <ellipse cx="0" cy="1" rx="6" ry="1.8" fill="#2b2118" opacity=".16"/>
    ${backLeg('l2', '#302922', -1.7)}
    <path d="M-4.6 -21.6 Q0 -23 4.6 -21.6 L4.6 -8 L-4.6 -8 Z" fill="${robe}" stroke="#5b4a38" stroke-width=".8" stroke-linejoin="round"/>
    <path d="M0 -21.5 V-8.5" stroke="#5b4a38" stroke-width=".5" opacity=".45"/>
    <path d="M-4.6 -13.4 h9.2" stroke="#6e5236" stroke-width="1.5"/>
    ${backLeg('l1', '#463c32', 1.7)}
    <rect x="-3.8" y="-20" width="7.6" height="7.5" rx="1.8" fill="${sack ? '#b5422f' : '#a8763e'}" stroke="#5d4229" stroke-width=".7"/>
    <circle cx="0" cy="-26.5" r="3.9" fill="#f0d9b5" stroke="#5b4a38" stroke-width=".7"/>
    ${hat
      ? `<path d="M-6.5 -28.8 Q0 -35 6.5 -28.8 Z" fill="#cfb27c" stroke="#7d6438" stroke-width=".7"/><ellipse cx="0" cy="-28.4" rx="7.2" ry="2" fill="#cfb27c" stroke="#7d6438" stroke-width=".6"/>`
      : `<path d="M-4.2 -28.2 Q-4 -32.5 0 -32.5 Q4 -32.5 4.2 -28.2 L4.2 -26.8 Q0 -28 -4.2 -26.8 Z" fill="#2f2720"/>`}
  </g></g></g>`;
}
function townHouse(st, x, yb, curIdx) {
  const i = st.i;
  const s = st;
  const roof = TOWN_ROOF[s.domain];
  const sel = ui.sel === i;
  const isNow = i === curIdx;
  const mine = hasProfile() && state.profile.station === i;
  const res = (state && state.residents && state.residents[i]) || [];
  const plaques = [];
  if (mine) plaques.push({ alias: state.profile.alias, doorplate: state.profile.doorplate || '', me: true });
  plaques.push({ alias: s.resident || (s.jie + '驿丞'), doorplate: '', official: true });
  res.forEach(r => { if (r && r.alias && !(mine && r.alias === state.profile.alias)) plaques.push({ alias: r.alias, doorplate: r.doorplate || '', me: false }); });
  const slots = [{ x: -36, y: -44 }, { x: -36, y: -26 }, { x: 36, y: -44 }, { x: 36, y: -26 }];
  const tooMany = plaques.length > 4;
  const show = plaques.slice(0, tooMany ? 3 : 4);
  let out = `<g class="th-b town-bld ${sel ? 'sel' : ''} ${mine ? 'mine' : ''}" data-action="select-station" data-station="${i}" tabindex="0" role="button" aria-label="${esc(s.jie)}驿 ${esc(s.name)}">`;
  out += `<ellipse cx="${x}" cy="${yb + 2}" rx="70" ry="7" fill="#5a4b36" opacity=".14"/>`;
  if (isNow) out += `<ellipse class="th-now" cx="${x}" cy="${yb + 1}" rx="82" ry="14"/>`;
  out += `<ellipse class="th-hl" cx="${x}" cy="${yb + 1}" rx="78" ry="12"/>`;
  out += `<g transform="translate(${x},${yb})">`;
  /* 地面合围的短篱 */
  out += `<rect x="-66" y="-2" width="132" height="6" fill="#b8a98e" stroke="#96876d" stroke-width="0.7"/>`;
  /* 墙体与屋顶 */
  out += `<rect x="-58" y="-66" width="116" height="66" fill="#f4ecd8" stroke="#b59c74" stroke-width="1.1"/>`;
  out += `<path d="M-74 -62 L-58 -86 L58 -86 L74 -62 Q0 -72 -74 -62 Z" fill="${roof}" stroke="#54493b" stroke-width="1.1" stroke-linejoin="round"/>`;
  out += `<path d="M-50 -78 Q0 -85 50 -78 M-60 -70 Q0 -77 60 -70" fill="none" stroke="#fff6e4" stroke-width="0.8" opacity=".28"/>`;
  out += `<path d="M-58 -87 H58" stroke="#4b4236" stroke-width="3" stroke-linecap="round"/>`;
  /* 节气幌子 */
  out += `<line x1="-64" y1="-94" x2="-64" y2="-44" stroke="#6b5238" stroke-width="1.6"/>` +
    `<rect x="-72" y="-92" width="16" height="32" fill="#fbf4e2" stroke="${mine ? '#c43c2b' : '#8a6a45'}" stroke-width="1"/>` +
    `<text x="-64" y="-79.5" text-anchor="middle" font-size="9.5" fill="#4a3b28">${esc(s.jie.slice(0, 1))}</text>` +
    `<text x="-64" y="-67.5" text-anchor="middle" font-size="9.5" fill="#4a3b28">${esc(s.jie.slice(1, 2))}</text>`;
  /* 门楣匾（驿名） */
  out += `<rect x="-38" y="-64" width="76" height="15" rx="1.5" fill="#3a2f25" stroke="#c8ae7d" stroke-width="0.9"/>` +
    `<text x="0" y="-53" text-anchor="middle" font-size="11" fill="#f6e7c4" letter-spacing="1">${esc(s.name)}</text>`;
  /* 门与门牌 */
  out += `<rect x="-12" y="-30" width="24" height="30" fill="#7c5738" stroke="#5a3d24" stroke-width="1.1"/>` +
    `<line x1="0" y1="-29" x2="0" y2="0" stroke="#5a3d24" stroke-width="1"/>` +
    `<circle cx="-3.5" cy="-15" r="1.2" fill="#e8c36a"/><circle cx="3.5" cy="-15" r="1.2" fill="#e8c36a"/>`;
  if (mine) out += `<path d="M-11 -29 h22 v7 q-11 -4 -22 0 Z" fill="#f5c96e" opacity=".45"/>`;
  slots.forEach((p, k) => {
    if (show[k]) out += townPlaque(p.x, p.y, show[k], show[k].me, 44, show[k].official);
    else out += townWindow(p.x, p.y);
  });
  if (tooMany) out += `<rect x="18" y="-15" width="40" height="11" rx="2" fill="#f7edd8" stroke="#9c7d52" stroke-width="0.6"/><text x="38" y="-7" text-anchor="middle" font-size="7.5" fill="#6b5638">共${plaques.length}户</text>`;
  /* 檐角灯笼 */
  out += townLantern(-52, -58) + townLantern(52, -58);
  /* 你的房子：朱旗与门灯 */
  if (mine) {
    out += `<path d="M0 -88 V-104" stroke="#8a3a2a" stroke-width="1.8"/>` +
      `<path d="M0 -104 h30 l-6 6 6 6 h-30 z" fill="#c43c2b"/>` +
      `<text x="12" y="-95" text-anchor="middle" font-size="9" fill="#fff6e4">我家</text>`;
  }
  if (isNow) {
    out += `<path d="M56 -88 V-110" stroke="#8a3a2a" stroke-width="1.6"/>` +
      `<path d="M56 -109 h22 l-5 5 5 5 h-22 z" fill="#c43c2b"/>` +
      `<text x="65" y="-100" text-anchor="middle" font-size="8.5" fill="#fff6e4">今</text>`;
  }
  out += '</g>';
  /* 门口站立的小人：位置在房前巷路上，不遮墙面门牌 */
  if (mine) out += townPersonStand(x - 26, yb + 21, '#c9553c') + townYouSign(x + 27, yb + 22);
  else if (res.length) out += townPersonStand(x - 26, yb + 21, '#6f8a72');
  out += '</g>';
  return out;
}
function townHub(x, yb) {
  const sel = ui.sel === 24;
  const mine = hasProfile() && state.profile.station === 24;
  const res = (state && state.residents && state.residents[24]) || [];
  let s = `<g class="th-b town-bld ${sel ? 'sel' : ''} ${mine ? 'mine' : ''}" data-action="select-station" data-station="24" tabindex="0" role="button" aria-label="归云驿 云京总驿">`;
  s += `<ellipse cx="${x}" cy="${yb + 4}" rx="118" ry="12" fill="#5a4b36" opacity=".16"/>`;
  s += `<ellipse class="th-hl" cx="${x}" cy="${yb + 2}" rx="124" ry="17"/>`;
  s += `<g transform="translate(${x},${yb})">`;
  /* 两侧院墙（朱墙黛瓦） */
  s += `<rect x="-108" y="-32" width="28" height="32" fill="#c57a63" stroke="#8f4a36" stroke-width="0.9"/><rect x="80" y="-32" width="28" height="32" fill="#c57a63" stroke="#8f4a36" stroke-width="0.9"/>`;
  s += `<path d="M-112 -33 h36 M76 -33 h36" stroke="#54493b" stroke-width="3.6" stroke-linecap="round"/>`;
  /* 台基与三级台阶 */
  s += `<rect x="-90" y="-5" width="180" height="7" fill="#cfc3a8" stroke="#96876d" stroke-width="0.9"/>`;
  s += `<path d="M-34 2 h68 v4 h-68 Z M-38 6 h76 v4 h-76 Z" fill="#d8ccb2" stroke="#96876d" stroke-width="0.8"/>`;
  /* 主殿墙体与重檐 */
  s += `<rect x="-80" y="-98" width="160" height="96" fill="#f3e7d0" stroke="#b59c74" stroke-width="1.3"/>`;
  s += `<rect x="-80" y="-98" width="8" height="96" fill="#a6533c"/><rect x="72" y="-98" width="8" height="96" fill="#a6533c"/>`;
  s += `<path d="M-96 -94 L-84 -118 L84 -118 L96 -94 Q0 -106 -96 -94 Z" fill="#8b6b4a" stroke="#4f4234" stroke-width="1.3" stroke-linejoin="round"/>`;
  s += `<path d="M-72 -116 L-48 -148 L48 -148 L72 -116 Q0 -126 -72 -116 Z" fill="#7c5c3d" stroke="#4f4234" stroke-width="1.3" stroke-linejoin="round"/>`;
  s += `<path d="M-50 -149 H50" stroke="#4b4236" stroke-width="4.5" stroke-linecap="round"/>`;
  s += `<circle cx="0" cy="-155" r="5.5" fill="#d9b86a" stroke="#7d5d22" stroke-width="1.2"/>`;
  /* 大匾与大门 */
  s += `<rect x="-54" y="-90" width="108" height="24" rx="2" fill="#3a2f25" stroke="#d9b86a" stroke-width="1.5"/>` +
    `<text x="0" y="-72.5" text-anchor="middle" font-size="18" fill="#f6e7c4" letter-spacing="4">归云驿</text>`;
  s += `<rect x="-27" y="-60" width="54" height="60" fill="#7c4a2d" stroke="#5a3218" stroke-width="1.6"/>` +
    `<line x1="0" y1="-59" x2="0" y2="0" stroke="#5a3218" stroke-width="1.5"/>` +
    `<circle cx="-8" cy="-34" r="2" fill="#e8c36a"/><circle cx="8" cy="-34" r="2" fill="#e8c36a"/>` +
    `<path d="M-25 -58 h50 v9 q-25 -7 -50 0 Z" fill="#f5c96e" opacity=".38"/>`;
  /* 墙上的牌与灯笼 */
  s += mine ? townPlaque(-55, -50, { alias: state.profile.alias, doorplate: state.profile.doorplate || '' }, true, 38)
    : townPlaque(-55, -50, { alias: '云京', doorplate: '' }, false, 38);
  s += townPlaque(55, -50, { alias: res.length ? (res.length + '户') : '待落户', doorplate: '' }, false, 38);
  s += townLantern(-38, -44) + townLantern(38, -44);
  /* 门前大旗（驿旗） */
  s += `<path d="M-96 -30 V-124" stroke="#6b4b2f" stroke-width="2.4"/><path d="M-96 -122 h36 l-7 8 7 8 h-36 z" fill="#c43c2b"/><text x="-80" y="-108" text-anchor="middle" font-size="10" fill="#fff6e4">驿</text>`;
  if (mine) s += `<path d="M96 -30 V-110" stroke="#6b4b2f" stroke-width="2"/><path d="M96 -108 h26 l-5 6 5 6 h-26 z" fill="#c43c2b"/><text x="107" y="-97" text-anchor="middle" font-size="8.5" fill="#fff6e4">家</text>`;
  s += '</g>';
  /* 门前的住户/你 */
  if (mine) s += townPersonStand(x - 30, yb + 20, '#c9553c') + townYouSign(x + 30, yb + 21);
  else s += townPersonStand(x + 30, yb + 20, '#5c6f8c');
  s += '</g>';
  return s;
}
function townCart(x, y) {
  return `<g transform="translate(${x},${y})">
    <ellipse cx="0" cy="3" rx="30" ry="4" fill="#3a2f25" opacity=".15"/>
    <line x1="-6" y1="-9" x2="28" y2="-1" stroke="#6e4f30" stroke-width="2.2"/>
    <rect x="-27" y="-33" width="34" height="21" rx="2" fill="#c9a678" stroke="#6e4f30" stroke-width="1.2"/>
    <path d="M-30 -33 Q-10 -46 10 -33 Z" fill="#8a6a45" stroke="#5d4229" stroke-width="1.1"/>
    <circle cx="-11" cy="-5" r="9" fill="#d9c7a4" stroke="#5d4229" stroke-width="2"/>
    <circle cx="-11" cy="-5" r="2" fill="#5d4229"/>
    <path d="M-11 -14 V4 M-20 -5 H-2" stroke="#7c5a38" stroke-width="1"/>
    <line x1="6" y1="-24" x2="6" y2="-40" stroke="#7c4a2d" stroke-width="1.5"/>
    <path d="M6 -40 h13 l-3 4 3 4 h-13 z" fill="#c43c2b"/>
  </g>`;
}
function townTrough(x, y) {
  return `<g transform="translate(${x},${y})">
    <ellipse cx="0" cy="2" rx="22" ry="3" fill="#3a2f25" opacity=".12"/>
    <rect x="-15" y="-6" width="30" height="7" rx="1" fill="#b5ae9c" stroke="#6e675a" stroke-width="1"/>
    <ellipse cx="0" cy="-6" rx="15" ry="2.4" fill="#7fa0a0" opacity=".8"/>
    <rect x="-22" y="-24" width="4" height="20" fill="#7c5a38" stroke="#5d4229" stroke-width="0.6"/>
    <rect x="18" y="-24" width="4" height="20" fill="#7c5a38" stroke="#5d4229" stroke-width="0.6"/>
  </g>`;
}
function townStall(x, y, color, word) {
  return `<g transform="translate(${x},${y})">
    <ellipse cx="0" cy="2" rx="32" ry="4" fill="#3a2f25" opacity=".13"/>
    <line x1="-22" y1="-38" x2="-22" y2="0" stroke="#7c5a38" stroke-width="2"/>
    <line x1="22" y1="-38" x2="22" y2="0" stroke="#7c5a38" stroke-width="2"/>
    ${townPersonStand(0, -4, '#5f7d68')}
    <path d="M-30 -38 L-22 -50 L22 -50 L30 -38 Z" fill="${color}" stroke="#5d4a35" stroke-width="1"/>
    <rect x="-24" y="-15" width="48" height="11" fill="#b58b5c" stroke="#6e4f30" stroke-width="1"/>
    <rect x="-21" y="-4" width="3" height="4" fill="#6e4f30"/><rect x="18" y="-4" width="3" height="4" fill="#6e4f30"/>
    <line x1="30" y1="0" x2="30" y2="-64" stroke="#7c5a38" stroke-width="1.6"/>
    <rect x="23" y="-63" width="14" height="28" fill="#fbf4e2" stroke="#8a6a45" stroke-width="0.9"/>
    <text x="30" y="-44" text-anchor="middle" font-size="11" fill="#5a3b22">${esc(word)}</text>
  </g>`;
}
function townLampPost(x, y) {
  return `<g transform="translate(${x},${y})">
    <line x1="0" y1="0" x2="0" y2="-52" stroke="#5d4a35" stroke-width="2.2"/>
    <path d="M0 -52 h12" stroke="#5d4a35" stroke-width="1.8"/>
    ${townLantern(12, -45)}
  </g>`;
}
function townTree(x, y, scale, col) {
  return `<g transform="translate(${x},${y}) scale(${scale})">
    <ellipse cx="0" cy="1" rx="18" ry="4" fill="#4a5b3c" opacity=".12"/>
    <path d="M-2 0 L-1 -22 L1 -22 L2 0 Z" fill="#6e5236"/>
    <ellipse cx="0" cy="-34" rx="20" ry="19" fill="${col}" stroke="#6c7d5f" stroke-width="1" stroke-opacity=".6"/>
    <ellipse cx="-9" cy="-24" rx="12" ry="10" fill="${col}" opacity=".9"/>
    <ellipse cx="9" cy="-25" rx="12" ry="11" fill="${col}" opacity=".9"/>
  </g>`;
}
function townPaifang(x, y) {
  return `<g transform="translate(${x},${y})">
    <ellipse cx="0" cy="2" rx="62" ry="5" fill="#3a2f25" opacity=".14"/>
    <path d="M-40 0 V-46 M40 0 V-46" stroke="#7c4a2d" stroke-width="5" stroke-linecap="round"/>
    <path d="M-52 -44 H52 M-46 -34 H46" stroke="#7c4a2d" stroke-width="3.5" stroke-linecap="round"/>
    <path d="M-56 -44 Q-40 -62 -26 -58 Q0 -64 26 -58 Q40 -62 56 -44 Q28 -50 0 -49 Q-28 -50 -56 -44 Z" fill="#6f5237" stroke="#4a3623" stroke-width="1.1"/>
    <rect x="-32" y="-42" width="64" height="15" rx="1.5" fill="#3a2f25" stroke="#d9b86a" stroke-width="1"/>
    <text x="0" y="-31" text-anchor="middle" font-size="10.5" fill="#f6e7c4" letter-spacing="2">云京城</text>
  </g>`;
}
function townSVG() {
  const parts = [];
  const curIdx = nowTermIndex(), curSeason = Math.floor(curIdx / 6);
  parts.push(`<defs>
    <linearGradient id="twSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f8f2e2"/><stop offset="1" stop-color="#eee4cb"/></linearGradient>
    <linearGradient id="twWater" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d7e6e2"/><stop offset="1" stop-color="#bfd5d2"/></linearGradient>
  </defs>`);
  parts.push('<rect x="0" y="0" width="1400" height="980" fill="url(#twSky)"/>');
  parts.push('<path d="M0 78 C 105 46 185 34 290 52 C 385 68 478 28 595 42 C 710 56 805 20 920 38 C 1035 56 1130 30 1240 48 C 1308 58 1360 54 1400 60 L1400 98 L0 98 Z" fill="#c9d2bf" opacity=".6"/>');
  parts.push('<path d="M0 90 C 140 68 268 60 396 74 C 525 86 653 62 782 72 C 920 82 1026 62 1155 74 C 1260 84 1342 78 1400 82 L1400 100 L0 100 Z" fill="#aebca2" opacity=".55"/>');
  parts.push('<circle cx="196" cy="38" r="22" fill="#f3dcae" opacity=".85"/>');
  parts.push('<rect x="0" y="76" width="1400" height="904" fill="url(#twWater)"/>');
  /* 水面细纹（固定算式，避免每次渲染跳动） */
  for (let k = 0; k < 56; k++) {
    const wx = 24 + (k * 173) % 1352, wy = 110 + (k * 97) % 830;
    parts.push(`<path d="M${wx} ${wy} q 14 -3 28 0" fill="none" stroke="#e9f2ef" stroke-width="1.5" opacity=".55"/>`);
  }
  /* 五岛：四季度各居一角，归云驿居中；当令一岛朱框实线点亮 */
  const hub = TOWN_HUB_ISLAND;
  parts.push(`<path d="${townIslandPath(hub.cx, hub.cy, hub.rx + 9, hub.ry + 8, 9)}" fill="#dcc9a2" stroke="#b7a37c" stroke-width="1.2" opacity=".9"/>`);
  parts.push(`<path d="${townIslandPath(hub.cx, hub.cy, hub.rx, hub.ry, 9)}" fill="#efe4c8" fill-opacity=".94" stroke="#b08b5c" stroke-width="1.6"/>`);
  TOWN_ISLANDS.forEach(z => {
    const pal = SEASON_PAL[z.di], on = z.di === curSeason;
    parts.push(`<path d="${townIslandPath(z.cx, z.cy, z.rx + 9, z.ry + 8, z.seed)}" fill="#dcc9a2" stroke="#b7a37c" stroke-width="1.2" opacity=".85"/>`);
    parts.push(`<path d="${townIslandPath(z.cx, z.cy, z.rx, z.ry, z.seed)}" fill="${pal.wash}" fill-opacity="${on ? '.94' : '.78'}" stroke="${on ? '#c43c2b' : pal.edge}" stroke-width="${on ? '3' : '1.4'}" stroke-dasharray="${on ? 'none' : '8 6'}" opacity="${on ? 1 : .82}"/>`);
  });
  /* 四座斜向木桥：由四岛岸头通往中央归云驿 */
  parts.push(townBridge(486, 350, 582, 408) + townBridge(914, 350, 818, 408));
  parts.push(townBridge(486, 650, 582, 582) + townBridge(914, 650, 818, 582));
  /* 四岛渡口 */
  parts.push(townDock(275, 452, true) + townDock(1125, 452, true));
  parts.push(townDock(275, 538, false) + townDock(1125, 538, false));
  /* 岛内巷道与房屋 */
  const road = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#e4dac2" stroke="#cbbd9f" stroke-width="0.9"/>`;
  TOWN_ISLANDS.forEach(z => {
    const st0 = TOWN_STREETS[z.di];
    const g = `translate(${z.cx},${z.cy}) scale(${z.s}) translate(${-st0.ox},${-st0.oy})`;
    parts.push(`<g transform="${g}">`);
    const st = st0, xs = st.pos.map(p => p[0]), ys = Array.from(new Set(st.pos.map(p => p[1])));
    const minX = Math.min(...xs) - 60, maxX = Math.max(...xs) + 60;
    ys.forEach(y => parts.push(road(minX, y + 6, maxX - minX, 14)));
    [xs[0] + 67, xs[2] - 83].forEach(x => parts.push(road(x, ys[0] - 8, 16, ys[ys.length - 1] - ys[0] + 24)));
    {
      const list = STATIONS.filter(s => s.domain === st.domain).sort((a, b) => a.i - b.i);
      st.pos.forEach((p, k) => { if (list[k]) parts.push(townHouse(list[k], p[0], p[1], curIdx)); });
    }
    parts.push('</g>');
  });
  /* 中宫广场 */
  parts.push(road(592, 480, 216, 62) + road(680, 520, 40, 100));
  parts.push(townHub(700, 495));
  parts.push(townTrough(770, 552));
  parts.push(townStall(638, 608, '#8c5a45', '茶') + townStall(762, 608, '#4f6b8c', '酒'));
  parts.push(townLampPost(608, 530) + townLampPost(792, 530));
  parts.push(townPaifang(700, 626));
  /* 四季岛名牌：大字季名＋岛名，当季加朱印「当令」 */
  TOWN_ISLANDS.forEach(z => {
    const pal = SEASON_PAL[z.di], on = z.di === curSeason;
    parts.push(`<text x="${z.lx}" y="${z.ly}" text-anchor="start" font-size="28" font-weight="600" fill="${on ? '#c43c2b' : pal.edge}" opacity="${on ? 1 : .9}" style="font-family:var(--serif)">${pal.word}</text>`);
    parts.push(`<text x="${z.lx + 38}" y="${z.ly - 2}" text-anchor="start" font-size="13" fill="${pal.edge}" letter-spacing="1.5">${esc(TOWN_STREETS[z.di].label)}</text>`);
    if (on) parts.push(`<g transform="translate(${z.lx + 214},${z.ly - 13})"><rect x="-22" y="-11" width="44" height="16" rx="2" fill="#c43c2b"/><text x="0" y="1" text-anchor="middle" font-size="10" fill="#fff6e4">当令</text></g>`);
  });
  /* 四季风物点缀：春花、夏荷、秋叶、冬雪，沿岸一排 */
  TOWN_ISLANDS.forEach(z => {
    const pal = SEASON_PAL[z.di], yy = z.cy + z.ry - 24;
    for (let k = 0; k < 9; k++) {
      const px = z.cx - 168 + 336 * k / 8, py = yy + ((k * 11) % 9) - 4;
      if (z.di === 0) parts.push(`<ellipse cx="${px.toFixed(1)}" cy="${py}" rx="3.6" ry="2" fill="${pal.deco}" opacity=".7" transform="rotate(${k * 37} ${px.toFixed(1)} ${py})"/>`);
      else if (z.di === 1) parts.push(`<path d="M${(px - 4).toFixed(1)} ${py} q4 -3 8 0 q-4 3 -8 0Z" fill="${pal.deco}" opacity=".55"/>`);
      else if (z.di === 2) parts.push(`<path d="M${(px - 3.5).toFixed(1)} ${py} q3.5 -4 7 0 q-3.5 2 -7 0Z" fill="${pal.deco}" opacity=".7"/>`);
      else parts.push(`<circle cx="${px.toFixed(1)}" cy="${py}" r="2.4" fill="${pal.deco}" opacity=".95"/>`);
    }
  });
  /* 树木按四季变色，沿岸角点缀 */
  TOWN_ISLANDS.forEach(z => {
    const pal = SEASON_PAL[z.di], ty = z.cy - 4;
    parts.push(townTree(z.cx - z.rx + 34, ty, 0.78, pal.tree) + townTree(z.cx + z.rx - 34, ty, 0.78, pal.tree));
  });
  parts.push(townTree(616, 372, 0.72, '#9fb888') + townTree(784, 372, 0.72, '#9fb888'));
  /* 水道行舟 */
  parts.push(townBoat(275, 495, false) + townBoat(1125, 495, true));
  parts.push(townBoat(545, 242, true) + townBoat(855, 742, false));
  /* 街上行走的小人（都在第二排房基前的空地，避开屋顶、名牌与岛岸） */
  parts.push(townWalker(146, 358, 'x', 120, 20, -3, '#6d8c74', true, true));
  parts.push(townWalker(430, 368, 'x', -120, 22, -9, '#4f6b8c', false));
  parts.push(townWalker(1116, 358, 'x', -120, 20, -5, '#8b5f7a', true));
  parts.push(townWalker(1250, 368, 'x', -110, 22, -12, '#a8723e', false));
  parts.push(townWalker(146, 788, 'x', 120, 20, -7, '#5f7d68', false, true));
  parts.push(townWalker(430, 798, 'x', -120, 22, -15, '#b5794a', false, true));
  parts.push(townWalker(1116, 788, 'x', -120, 20, -4, '#6b8c88', false, true));
  parts.push(townWalker(1250, 798, 'x', -110, 22, -11, '#7c8b52', false));
  parts.push(townWalker(668, 560, 'y', -70, 18, -4, '#5d7d9c', true, true));
  parts.push(townWalker(620, 528, 'x', 150, 20, -6, '#b06548', false));
  parts.push(townWalker(775, 528, 'x', -120, 18, -10, '#8a6d4b', false));
  return `<svg class="town-svg" id="yzTownSvg" viewBox="0 0 1400 980" role="img" aria-label="归云驿城五岛实景：春夏秋冬四岛环列四方、中为归云驿总驿，二十四驿房分列四岛，当前第${curIdx + 1}节气驿已点亮">${parts.join('')}</svg>`;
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
  const ti = termInfo(serverNow());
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
      <div class="hero-meta">${ti.ganzhi}${ti.season}　·　今日有客来访　·　山中有信</div>
      <div class="hero-actions">
        <button class="btn light" data-action="start-note">留一纸闲笺</button>
        <button class="btn ghost-light" data-action="nav" data-view="map">去驿路寄信</button>
      </div>
    </div>
  </section>`;
}

function viewHome() {
  const ti = termInfo(serverNow());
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
            <div class="event"><div class="datebox"><b>${ti.season}</b><small>节气</small></div><div><h3>${ti.name} · ${ti.stationName}</h3><p>${ti.stationBrief}。</p></div></div>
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
        <textarea id="note-text" maxlength="60" placeholder="此刻心有所感，不妨写下来。">${esc(ui.noteText || '')}</textarea>
        <div class="note-foot-row">
          <select id="note-sign" aria-label="落款称谓">${NOTE_SIGNS.map(sg => `<option value="${sg}" ${(ui.noteSign || '留笺') === sg ? 'selected' : ''}>${sg} · ${{ '留笺': '坐下来写一句', '投宿': '今夜借住一宿', '过客': '路过留个记号' }[sg]}</option>`).join('')}</select>
          <span class="muted small"><span id="note-count">${(ui.noteText || '').length}</span> / 60</span>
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
  const elapsed = Math.floor((serverNow() - l.sentAt) / DAY);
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
  const nowMs = serverNow();
  if (ui.boxTab === 'in') {
    const arr = L.filter(l => l.dir === 'in' && l.state === 'delivered').sort((a, b) => b.arriveAt - a.arriveAt);
    list = arr.length ? arr.map(l => {
      const snip = (l.body || '').replace(/\s+/g, ' ').slice(0, 26);
      return `<button type="button" class="letter-row ${l.read ? '' : 'unread'}" data-action="open-letter" data-id="${l.id}">
        <span class="lr-main"><span class="from">${esc(l.fromAlias)} <span class="tag grey" style="margin-left:4px;font-weight:400">${stShort(l.fromStation)}</span></span><span class="snippet">${esc(snip)}…</span>${l.gift && l.giftState === 'pending' ? '<span class="tag" style="margin-left:6px;font-weight:400">附心意</span>' : ''}</span>
        <span class="when">${fmtDate(l.arriveAt)} 到</span>
      </button>`;
    }).join('') : `<div class="empty">还没有信来。先去写一封，或者等回音。</div>`;
  } else if (ui.boxTab === 'transit') {
    const arr = L.filter(l => l.dir === 'out' && (l.state === 'transit' || (l.state === 'lost' && nowMs < l.revealAt))).sort((a, b) => b.sentAt - a.sentAt);
    list = arr.length ? arr.map(transitCard).join('') : `<div class="empty">没有在途的信。去「写信」提笔吧。</div>`;
  } else if (ui.boxTab === 'sent') {
    const arr = L.filter(l => l.dir === 'out' && l.state === 'delivered').sort((a, b) => b.arriveAt - a.arriveAt);
    list = arr.length ? arr.map(l => `<button type="button" class="letter-row" data-action="open-letter" data-id="${l.id}">
      <span class="lr-main"><span class="from">至 ${stShort(l.toStation)} · ${esc(l.toAlias)}</span><span class="snippet">${esc((l.title ? '「' + l.title + '」 ' : '') + (l.body || '').replace(/\s+/g, ' ').slice(0, 24))}…</span></span>
      <span class="when">${fmtDate(l.arriveAt)} 到</span>
    </button>`).join('') : `<div class="empty">还没寄到过信。</div>`;
  } else {
    const arr = L.filter(l => l.dir === 'out' && l.state === 'lost' && nowMs >= l.revealAt).sort((a, b) => b.lostAt - a.lostAt);
    const burned = L.filter(l => l.dir === 'out' && l.state === 'burned' && nowMs >= l.revealAt).sort((a, b) => b.lostAt - a.lostAt);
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
function doorplateArtSVG(art) {
  const ink = '#5d513f', red = '#8a3a2a';
  let body = `<path d="M5 13 L16 5 L27 13" fill="none" stroke="${ink}" stroke-width="1.5"/><rect x="9" y="14" width="14" height="13" fill="none" stroke="${ink}" stroke-width="1.2"/><line x1="12" y1="19" x2="20" y2="19" stroke="${ink}" stroke-width="1"/>`;
  if (art === 'wisteria') {
    body = `<path d="M6 7 Q16 4 26 7" fill="none" stroke="#6b5a44" stroke-width="1.2"/>
      <path d="M11 7v13M17 6v17M23 7v11" stroke="#6b5a44" stroke-width="1"/>
      <g fill="#8d6ba0"><circle cx="11" cy="13" r="2"/><circle cx="10" cy="17" r="1.8"/><circle cx="17" cy="12" r="2.2"/><circle cx="16" cy="17" r="1.9"/><circle cx="17" cy="21" r="1.6"/><circle cx="23" cy="13" r="2"/><circle cx="23" cy="17" r="1.7"/></g>`;
  } else if (art === 'bamboo') {
    body = `<path d="M10 28V6M21 28V9" stroke="#4b6b4a" stroke-width="1.7"/>
      <path d="M8 13h4M8 21h4M19 16h4" stroke="#4b6b4a" stroke-width="1"/>
      <path d="M10 10 Q15 7 17 11 M21 13 Q26 10 28 14 M10 18 Q5 15 3 19" fill="none" stroke="#4b6b4a" stroke-width="1.3"/>`;
  } else if (art === 'snow') {
    body = `<g stroke="#6b8296" stroke-width="1.2" fill="none">
      <path d="M16 5v22M7 10l18 12M25 10L7 22"/>
      <path d="M14 8l2 2 2-2M14 24l2-2 2 2M8 13l2 1-1 2M24 19l-2-1 1-2"/></g>
      <circle cx="16" cy="16" r="2" fill="#6b8296"/>`;
  } else if (art === 'lantern') {
    body = `<path d="M16 4v4" stroke="${ink}" stroke-width="1.2"/>
      <ellipse cx="16" cy="17" rx="7" ry="9" fill="#f3e2c2" stroke="${red}" stroke-width="1.4"/>
      <path d="M12 9h8M12 25h8M16 9v16" stroke="${red}" stroke-width="1"/>
      <path d="M16 26v3" stroke="${red}" stroke-width="1.2"/>`;
  }
  return `<svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">${body}</svg>`;
}

function doorplatesHTML(i) {
  const list = (state.residents && state.residents[i]) || [];
  const me = state.profile;
  const items = list.map(r => {
    const dp = r.doorplate && DOORPLATE_MAP[r.doorplate] ? DOORPLATE_MAP[r.doorplate] : null;
    const isMe = !!(me && me.alias && me.station === i && me.alias === r.alias);
    return `<div class="doorplate ${dp ? 'dp-' + esc(dp.art) : ''} ${isMe ? 'me' : ''}">
      <span class="dp-mark">${doorplateArtSVG(dp ? dp.art : '')}</span>
      <span class="dp-name">${esc(r.alias)}${isMe ? '<small>（你）</small>' : ''}</span>
      ${dp ? `<span class="dp-tag">${esc(dp.name)}</span>` : ''}
    </div>`;
  }).join('');
  return `<div class="station-doorplates">
    <div class="spread" style="align-items:baseline"><h3>驻驿门牌</h3><span class="small muted">落户此驿的旅人 · ${list.length} 户</span></div>
    ${items || '<p class="small muted" style="margin:6px 0 0">这一驿还没有人落户。点上方「从此驿寄信」，或去行囊里挑一处落脚。</p>'}
  </div>`;
}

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
    const ready = serverNow() >= l.pickableAt;
    const wait = Math.max(1, Math.ceil((l.pickableAt - serverNow()) / DAY));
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
    <p class="station-jq-link small muted" style="margin:0 0 12px"><a href="${EMBEDDED ? '' : 'https://www.guiyun.org'}/shiling/${i < 24 && s.slug ? s.slug + '/' : ''}" style="color:inherit">${i < 24 ? `${esc(s.jie)}小站：读当令文章 · 去院里种这一节 →` : '二十四节气小站总览：读风物 · 种一畦 · 去驿站 →'}</a></p>
    ${doorplatesHTML(i)}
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
          <input id="wall-input" type="text" maxlength="40" placeholder="题一句（40 字以内，落款用别号）" value="${esc(ui.wallText || '')}" autocomplete="off">
          <button class="btn tiny" data-action="post-wall">题上墙</button>
        </div>
        ${wallHTML}
      </section>
    </div>
    ${i === 24 ? shopHTML() : ''}
  </section>`;
}

function sealsPanelHTML() {
  const sealMap = {};
  (Array.isArray(state.seals) ? state.seals : []).forEach(s => { if (s && s.term) sealMap[s.term] = s.via || ''; });
  const viaChar = { wall: '题', letter: '书', read: '展' };
  let total = 0;
  const groups = DOMAINS.map((dm, di) => {
    const items = STATIONS.filter(st => st.domain === di);
    const cells = items.map(st => {
      const via = sealMap[st.jie];
      if (via) total++;
      const viaName = via === 'wall' ? '题壁' : (via === 'letter' ? '寄信' : (via === 'read' ? '拆信' : '已落印'));
      return `<div class="seal-cell ${via ? 'on' : ''}" title="${via ? ('已落印（' + viaName + '）') : ('当值节气到' + esc(st.name) + '坐坐可得')}">
        <span class="seal-txt">${esc(st.jie)}</span>
        ${via ? `<small>${viaChar[via] || '印'}</small>` : ''}
      </div>`;
    }).join('');
    const cnt = items.filter(st => sealMap[st.jie]).length;
    const seasonPaper = YAJI_PAPERS.find(p => Number(p.seasonSeal) === di);
    return `<div class="seal-season">
      <div class="seal-season-head"><b>${esc(dm.name)}</b><span class="small muted">${cnt}/6</span></div>
      <div class="seal-grid6">${cells}</div>
      <div class="small muted" style="margin-top:6px">${cnt >= 6 && seasonPaper ? `已解锁「${esc(seasonPaper.name)}」，写信时可用` : (seasonPaper ? `集满解锁「${esc(seasonPaper.name)}」` : '')}</div>
    </div>`;
  }).join('');
  return `<section class="panel seals-panel" style="margin-bottom:16px">
    <div class="row" style="justify-content:space-between;align-items:baseline"><h3 style="margin-bottom:0">岁时驿程 · 二十四印 <span class="small muted">（已落 ${total}/24）</span></h3></div>
    <p class="small muted" style="margin:6px 0 12px;line-height:1.7">眼下是哪一节，就去哪一驿坐坐：在当值驿站题一句壁、寄一封信到该驿、或拆一封来自该驿的信，都能落一枚当节印。一季集齐六枚，邮册里多一款当季信笺。错过不补，明年再来。</p>
    <div class="seal-seasons">${groups}</div>
  </section>`;
}

function viewMap() {
  const town = ui.mapMode !== 'map';
  const tiNow = termInfo(serverNow()), curIdx = nowTermIndex();
  const seasonLegend = `<div class="map-legend season-legend">
    ${SEASON_PAL.map((p, di) => `<span><i class="s${di}" style="background:${p.wash};border-color:${p.edge}"></i>${p.word}·${esc(DOMAINS[di].name)}</span>`).join('')}
    <span class="now-tip">当令：${esc(tiNow.name)} · ${esc(STATIONS[curIdx].name)}</span>
  </div>`;
  return `${sealsPanelHTML()}
  <div class="row town-mode-bar">
    <button class="pill-tab ${town ? 'on' : ''}" data-action="map-mode" data-mode="town">驿城实景</button>
    <button class="pill-tab ${town ? '' : 'on'}" data-action="map-mode" data-mode="map">环驿舆图</button>
    ${hasProfile() ? `<button class="btn tiny ghost" data-action="goto-my-home">去我家</button>` : ''}
    <span class="small muted town-bar-tip">${town ? '点房子看这驿的门牌与驿壁 · 挂「我家」朱旗的是你的房子' : '圆环官道邮路图 · 每段一日'}</span>
  </div>
  <div class="map-layout">
    <section class="card map-wrap" id="yzMapCard">
      ${town ? `<div class="town-scroll">${townSVG()}</div>
      ${seasonLegend}
      <div class="map-legend">
        <span><i class="mine"></i>朱牌＝你的门牌</span>
        <span><i class="off"></i>青框牌＝驿丞宅</span>
        <span><i class="mi"></i>米牌＝落户旅人的门牌</span>
        <span>挂「今」字旗＝当值节气驿</span>
      </div>
      <p class="map-hint">五岛以归云驿居中、四岛环春夏秋冬，朱框为当令一岛；点房子或下方驿站名单选站。</p>` : `<div class="map-scroll">${mapSVG()}</div>
      ${seasonLegend}
      <p class="map-hint">四季扇区随当前节气点亮，朱圈为当值节气驿；点下方名单选站。</p>
      <div class="map-legend">
        <span><i></i>环驿官道 · 每段一日</span>
        <span><i class="dash"></i>御道 · 一日达归云驿</span>
        <span>同驿亦一日 · 最远八日 · 邮资一日一文</span>
      </div>`}
      <div class="st-list">
        <div class="st-list-title">二十四驿一览（点选）</div>
        <div class="st-list-grid">
          ${STATIONS.map(s => `<button class="st-list-btn ${ui.sel === s.i ? 'on' : ''}" data-action="select-station" data-station="${s.i}" style="border-left:3px solid ${DOMAINS[s.domain].color}">${s.jie}驿<small>${s.name}</small></button>`).join('')}
          <button class="st-list-btn ${ui.sel === 24 ? 'on' : ''}" data-action="select-station" data-station="24" style="border-left:3px solid var(--red)">归云驿<small>云京总驿</small></button>
        </div>
      </div>
    </section>
    <div id="yzStationDetail" class="yz-station-detail">${stationCard(ui.sel)}</div>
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

function shopHTML() {
  const prof = state.profile || {};
  const propsMap = prof.props || {};
  const myCoins = Number(prof.coins || 0);
  const buyablePapers = YAJI_PAPERS.filter(p => (p.seasonSeal ?? -1) < 0);
  const paperRows = buyablePapers.map(p => {
    const owned = Number(propsMap[p.id] || 0) > 0;
    const poor = myCoins < Number(p.price);
    return `<div class="shop-row" style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--line)">
      <div><b>${esc(p.name)}</b><div class="small muted">${esc(p.desc || '')}</div></div>
      ${owned ? '<span class="tag">已收入邮册</span>' : `<button class="btn tiny" data-action="buy-prop" data-id="${esc(p.id)}" ${poor ? 'disabled' : ''}>${Number(p.price)} 文</button>`}
    </div>`;
  }).join('');
  const propRows = YAJI_PROPS.map(p => {
    const have = Number(propsMap[p.id] || 0);
    const owned = have >= Number(p.limit || 1);
    const poor = myCoins < Number(p.price);
    return `<div class="shop-row" style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--line)">
      <div><b>${esc(p.name)}</b><div class="small muted">${esc(p.desc || '')}</div></div>
      ${owned ? '<span class="tag">已置办</span>' : `<button class="btn tiny" data-action="buy-prop" data-id="${esc(p.id)}" ${poor ? 'disabled' : ''}>${Number(p.price)} 文</button>`}
    </div>`;
  }).join('');
  return `<section class="shop-section" style="margin-top:16px;padding-top:14px;border-top:1px solid var(--line)">
    <h3>钱庄与邮册总社 · 雅物铺 <span class="small muted" style="font-weight:400">（铜钱 ${myCoins} 文）</span></h3>
    <p class="small muted" style="line-height:1.7">铜钱在行囊驿市卖小院收成换得；这里置办的信笺与小院雅物都是永久物件，不卖普通种子，也不改种田收成。集齐一季六枚驿印，还能解锁当季信笺。</p>
    <div class="small" style="margin-top:8px;color:var(--ink-2)">信笺花色</div>
    ${paperRows || '<p class="small muted">信纸准备中。</p>'}
    <div class="small" style="margin-top:12px;color:var(--ink-2)">小院陈设</div>
    ${propRows || '<p class="small muted">陈设准备中。</p>'}
  </section>`;
}

function paperSelectHTML(d) {
  const ownedPapers = (state.profile && Array.isArray(state.profile.papers)) ? state.profile.papers : [];
  const opts = ownedPapers.map(pid => {
    const p = YAJI_PAPERS.find(x => x.id === pid);
    if (!p) return '';
    return `<option value="${esc(pid)}" ${d.paper === pid ? 'selected' : ''}>${esc(p.name)}</option>`;
  }).join('');
  return `<div class="field" style="margin-top:10px;text-align:left">
    <label for="draft-paper">信纸花色${ownedPapers.length ? '' : '（去归云驿雅物铺置办）'}</label>
    <select id="draft-paper"><option value="" ${!d.paper ? 'selected' : ''}>素笺（宣纸本色）</option>${opts}</select>
  </div>`;
}

function giftSelectHTML(d) {
  const gyjUrl = EMBEDDED ? '/guiyunju/' : 'https://www.guiyun.org/guiyunju/';
  const giftMarket = (state.farm && Array.isArray(state.farm.market)) ? state.farm.market : [];
  const opts = giftMarket.map(m => `<option value="${esc(m.kind + ':' + m.id)}" ${d.giftKey === m.kind + ':' + m.id ? 'selected' : ''}>${esc(m.name)}（仓存 ${m.n}）</option>`).join('');
  const emptyHint = !giftMarket.length
    ? `<p class="small muted" style="margin:6px 0 0;line-height:1.6">仓里还没有可寄的物产（或未读到小院云存档）。<a href="${gyjUrl}" target="_blank" rel="noopener" style="color:inherit;text-decoration:underline">去小院收一茬并同步 →</a></p>`
    : '';
  return `<div class="field gift-field" style="margin-top:12px;text-align:left">
    <label for="draft-gift">随信附一份山居心意</label>
    <select id="draft-gift"><option value="" ${!d.giftKey ? 'selected' : ''}>不附物产 · 只寄一封信</option>${opts}</select>
    ${emptyHint}
    <p class="small muted" style="margin:6px 0 0;line-height:1.6">每封信限附 1 份，不加邮资。若该驿暂无真人过客可托付，心意会原样留在仓里。</p>
  </div>`;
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
        <div class="fare-line"><span>预计到</span><span>${fmtDate(serverNow() + info.hops * DAY)}</span></div>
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
      ${giftSelectHTML(d)}
      ${paperSelectHTML(d)}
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
            <textarea id="tea-reply" maxlength="120" placeholder="接一句，或说说你的想法。（120 字以内）">${esc(ui.teaReply || '')}</textarea>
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
      <div class="field"><label for="tea-shed">选一处茶棚</label><select id="tea-shed">${SHEDS.map((s, i) => `<option value="${i}" ${Number(ui.teaShedSel || 0) === i ? 'selected' : ''}>${s.name} · ${s.desc}</option>`).join('')}</select></div>
      <div class="field"><label for="tea-title">题目</label><input id="tea-title" type="text" maxlength="24" placeholder="想和大家聊些什么？" value="${esc(ui.teaTitle || '')}" autocomplete="off"></div>
      <div class="field"><label for="tea-body">想说的话</label><textarea id="tea-body" maxlength="150" placeholder="说说你的想法、见闻或疑问。（150 字以内）">${esc(ui.teaBody || '')}</textarea></div>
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
function achievementsHTML() {
  const p = state.profile;
  const got = new Set(Array.isArray(state.achievements) ? state.achievements : []);
  const metrics = state.achMetrics || {};
  const cards = ACHIEVEMENTS.map(a => {
    const on = got.has(a.id);
    const cur = Math.min(Math.max(0, Number(metrics[a.metric] || 0)), Number(a.target || 1));
    const dp = a.doorplate && DOORPLATE_MAP[a.doorplate] ? DOORPLATE_MAP[a.doorplate] : null;
    return `<div class="ach-card ${on ? 'on' : ''}" title="${esc(a.desc)}">
      <div class="ach-top"><span class="ach-code">${esc(a.code)}</span>${on ? '<span class="ach-seal">收</span>' : ''}</div>
      <div class="ach-name">${esc(a.name)}</div>
      <div class="small muted">${esc(a.desc)}</div>
      <div class="ach-prog">${on ? '已收入邮册' : (cur + ' / ' + a.target)}</div>
      ${dp && on ? `<div class="small ach-dp">附「${esc(dp.name)}」</div>` : ''}
    </div>`;
  }).join('');
  const owned = (p && p.props) || {};
  const curDp = (p && p.doorplate) || '';
  const dpRows = DOORPLATES.map(d => {
    const has = Number(owned[d.id] || 0) > 0;
    return `<button class="dp-choice ${curDp === d.id ? 'on' : ''}" data-action="set-doorplate" data-id="${esc(d.id)}" ${has ? '' : 'disabled'} title="${esc(d.desc || '')}">
      ${doorplateArtSVG(d.art)}<span>${esc(d.name)}</span><small>${has ? (curDp === d.id ? '悬挂中' : '点击悬挂') : '未解锁'}</small>
    </button>`;
  }).join('');
  return `<section class="panel ach-panel">
    <h3>成就邮票 <span class="small muted" style="font-weight:400">（已得 ${got.size} / ${ACHIEVEMENTS.length}）</span></h3>
    <p class="small muted" style="line-height:1.7">不抽卡、不发铜钱：在驿亭留笺、托信使寄信、拾起遗信、落下节气印，都会慢慢在邮册里留下一枚纪念邮票。前四枚另附一款门牌轻装扮。</p>
    <div class="ach-grid">${cards || '<p class="small muted">成就邮票准备中。</p>'}</div>
    <h3 style="margin-top:18px">门牌轻装扮 <span class="small muted" style="font-weight:400">（只换外观，不改数值）</span></h3>
    <div class="dp-choice-grid">${dpRows || '<p class="small muted">门牌准备中。</p>'}</div>
    ${curDp ? '<div class="row" style="margin-top:10px"><button class="link-btn" data-action="set-doorplate" data-id="">摘下门牌装扮</button></div>' : ''}
  </section>`;
}

function viewJournal() {
  const p = state.profile;
  const ti = termInfo(serverNow());
  const visited = p ? (p.visited || []) : [];
  const notesMine = state.notes.filter(n => n.mine).length;
  const shelfMine = state.shelf.filter(s => s.mine).length;
  const wallsMine = Object.values(state.walls).reduce((a, list) => a + list.filter(w => w.mine).length, 0);
  const teaMine = state.tea.filter(t => t.mine).length + state.tea.reduce((a, t) => a + t.replies.filter(r => r.mine).length, 0);
  const words = notesMine + shelfMine + wallsMine + teaMine;
  const lettersMine = p ? state.letters.filter(l => l.dir === 'out').length : 0;
  const days = p && p.joinedAt ? (Math.floor((serverNow() + 8 * HOUR) / DAY) - Math.floor((p.joinedAt + 8 * HOUR) / DAY) + 1) : 0;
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
        <div class="sample-item"><small>山居图鉴</small><span>图鉴 ${farm.cropsCount + farm.dishesCount + farm.termsCount + farm.housCount} 项 · 山居手记 ${farm.notesCount} 则${farm.planted && farm.planted.length ? ` · 田里正长着：${esc(farm.planted.join('、'))}` : ''}</span></div>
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
  return `<div class="page-intro"><div><h1>行囊 · 行路手札</h1><p>每个人都是行路人，收好沿途的风景与心情。</p></div></div>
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
        <h3>行路手札</h3>
        <textarea id="journal-input" maxlength="200" placeholder="写下今日一件小事、一段心境，或一畦新绿的菜。（200 字以内）">${esc(ui.journalText || '')}</textarea>
        <div class="spread" style="margin:8px 0 14px"><span class="muted small"><span id="journal-count">${(ui.journalText || '').length}</span> / 200</span><button class="btn tiny" data-action="journal-post">记下</button></div>
        ${p && state.journal.length ? state.journal.map(j => `<div class="journal-entry">
          <div class="jtext">${esc(j.text)}</div>
          <div class="jmeta"><span>${fmtDate(j.at)} · ${p.alias ? stShort(p.station) : ''}</span><button class="link-btn danger" data-action="journal-delete" data-id="${j.id}">收起</button></div>
        </div>`).join('') : `<div class="empty">${p ? '行囊里还没有手札。旅行见闻、读书感悟、一件小确幸，都可以收进来。' : '登录并落户后可以写手札。'}</div>`}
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
        ${[{ d: 1, name: '素票 · 一文' }, { d: 2, name: '素票 · 二文' }, { d: 4, name: '素票 · 四文' }, { d: 8, name: '节气票 · ' + ti.name }].map(it => `<div class="stamp-card ${p && p.stamps[it.d] ? '' : 'zero'}">
          ${stampSVG(it.d, 84)}
          <div class="name">${it.name}</div>
          <div class="count">存 <b>${p ? (p.stamps[it.d] || 0) : 0}</b> 张</div>
          ${it.d === 8 ? '<span class="tag gold">当值节气</span>' : ''}
        </div>`).join('')}
      </div>
      <div class="buy-row" style="margin-top:12px">
        ${KS.map(d => `<button class="btn tiny ghost" data-action="buy" data-denom="${d}">${d === 8 ? ti.name + '节气票' : '素票'} · ${d} 文</button>`).join('')}
      </div>
      <p class="small muted" style="margin-top:8px">每交一节换一枚节气票，过季下架，只进邮册。当前节气：${ti.name}。</p>
      <p class="small" style="margin-top:8px"><a href="#map/24" style="color:inherit">去归云驿「钱庄与邮册总社」逛雅物铺（信笺与小院陈设） →</a></p>
    </section>
    ${achievementsHTML()}`;
}

/* ================= 告示栏 ================= */
function viewNotice() {
  const nowMs = serverNow();
  const ti = termInfo(nowMs);
  const info = (typeof window !== 'undefined' && window.YZ_SITE_INFO) || {};
  const acts = (Array.isArray(info.activities) ? info.activities : []).filter(a => {
    const s = Number(a.startUnix), e = Number(a.endUnix);
    if (isFinite(s) && nowMs < s * 1000) return false;
    if (isFinite(e) && nowMs >= e * 1000) return false;
    return true;
  });
  const wins = Array.isArray(info.termWindows) ? info.termWindows : [];
  const tActs = Array.isArray(info.termActivities) ? info.termActivities : [];
  let curWin = null;
  const nowSec = Math.floor(nowMs / 1000);
  for (const w of wins) { if (Number(w.startUnix) <= nowSec && nowSec < Number(w.endUnix)) { curWin = w; break; } }
  const curTermAct = curWin ? (tActs.find(a => a.term === curWin.term) || null) : null;
  const listActs = (curTermAct ? [curTermAct] : []).concat(acts);
  const crops = (Array.isArray(info.crops) ? info.crops : []).filter(c => Array.isArray(c.at) && c.at.indexOf(ti.name) !== -1);
  const cropNames = crops.slice(0, 4).map(c => c.name).filter(Boolean).join('、') || '当季青菜';
  const firstCrop = crops.length && crops[0].id ? String(crops[0].id) : '';
  const gyjBase = EMBEDDED ? '/guiyunju/' : 'https://www.guiyun.org/guiyunju/';
  const gyjUrl = firstCrop ? `${gyjBase}?seed=${encodeURIComponent(firstCrop)}` : gyjBase;
  return `<div class="page-intro"><div><h1>告示栏 · 山中近讯</h1><p>节气有序，四时有信。看看驿站最近的邀约。</p></div></div>
    <div class="letter-grid two">
      ${listActs.map(a => `<article class="letter-card" style="cursor:default">
        <div class="row"><span class="tag">${esc(a.tag || '活动')}</span></div>
        <h3>${esc(a.title)}</h3>
        <p class="excerpt" style="display:block;-webkit-line-clamp:unset">${esc(a.body)}</p>
        <div class="byline"><span>${esc(a.meta || '')}</span></div>
        <div class="actions"><button class="btn tiny" data-action="notice-go" data-kind="${esc(a.actionKind || 'view')}" data-value="${esc(a.actionValue != null ? a.actionValue : '')}">${esc(a.btn || '去看看')}</button></div>
      </article>`).join('')}
      <article class="letter-card" style="cursor:default">
        <div class="row"><span class="tag">归云居联动</span></div>
        <h3>${esc(ti.name)} · 当季种植</h3>
        <p class="excerpt" style="display:block;-webkit-line-clamp:unset">归云居里 ${esc(cropNames)} 正当时。收成会自动记进手记，也能去驿市换铜钱。</p>
        <div class="byline"><span>当值节气 · ${esc(ti.name)}</span></div>
        <div class="actions">
          <a class="btn tiny" href="${esc(gyjUrl)}">去归云居看看</a>
          <button class="btn tiny ghost" data-action="notice-go" data-kind="view" data-value="journal">去行囊看看</button>
        </div>
      </article>
      <article class="letter-card" style="cursor:default">
        <div class="row"><span class="tag">归云居联动</span></div>
        <h3>寄一份山居小礼</h3>
        <p class="excerpt" style="display:block;-webkit-line-clamp:unset">从仓里挑一份新收的物产随信带去。对方收到可以入仓做菜，也可以心领留念；只是数字世界里的一点心意。</p>
        <div class="byline"><span>写信时可附 1 份</span></div>
        <div class="actions"><button class="btn tiny" data-action="go-write-gift">去写一封带礼的信 →</button></div>
      </article>
    </div>`;
}

/* ================= 登录 / 落户 ================= */
function renderLogin() {
  const a = ui.auth;
  const coolRem = Math.max(0, Math.ceil(((a.cooldownUntil || 0) - Date.now()) / 1000));
  const hint = coolRem > 0
    ? `验证码刚发过，看看上一封邮件（${coolRem} 秒后可点重发）`
    : (a.devCode ? '验证码直接给出了：点一下填好' : (a.sent ? '验证码 10 分钟内有效' : '不设密码，只认邮箱'));
  const sendLabel = a.sending ? '正在发送…' : (coolRem > 0 ? `${coolRem} 秒后可点重发` : (a.sent ? '重发验证码' : '发送验证码'));
  return `<div class="shell">
    <div class="gate">
      <section class="card gate-card">
        <h1 class="gate-title">归云驿站</h1>
        <p class="gate-sub">行至山水间 · 且在此歇脚</p>
        <p class="gate-lede">归云洲二十四驿，环列四时。用邮箱收一封验证码就能进来：在同一个邮箱下，你写的笺、寄的信、走过的驿都跟着你走，换一台设备也还在。</p>
        ${ui.syncing ? `<p class="notice" style="margin-top:14px;color:var(--ink)">已登录，正在同步驿站……网络通了会自动进站，你也可以先去逛逛。</p>` : ''}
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
          <span class="muted" data-auth-hint>${hint}</span>
          <span class="row">
            ${a.devCode ? `<button class="btn ghost" data-action="fill-code">填上验证码</button>` : ''}
            <button class="btn ghost" data-action="send-code"${a.sending || coolRem > 0 ? ' disabled' : ''}>${sendLabel}</button>
            <button class="btn" data-action="verify-code"${a.verifying || ui.syncing ? ' disabled' : ''}>${ui.syncing ? '同步驿站中…' : (a.verifying ? '正在进站…' : '进驿站')}</button>
          </span>
        </div>
        ${ui.syncing ? `<p class="gate-browse"><button data-action="retry-sync">立即重试同步</button></p>` : ''}
        <p class="gate-browse">只想先四处看看？<button data-action="browse-guest">以游客身份进驿站</button></p>
      </section>
      <p class="foot" style="justify-content:center;border-top:0;margin-top:14px">${PREVIEW ? '1.0 预览版 · 数据只存在本机浏览器（模拟云端）' : '归云驿站 1.0 · 邮箱登录 · 数据存 Cloudflare D1'}</p>
    </div>
  </div>`;
}

function renderJoin() {
  const email = state.profile.email || '';
  const gs = ui.gateStation != null ? ui.gateStation : 3;
  const dmCols = DOMAINS.map((dm, di) => `
    <div class="dom-col">
      <div class="dom-name" style="color:${dm.color}">${dm.name}</div>
      ${STATIONS.filter(s => s.domain === di).map(s => `<button class="st-chip ${s.i === gs ? 'on' : ''}" data-action="gate-station" data-station="${s.i}" title="${s.brief}"><span>${s.jie}驿 <small>${s.name}</small></span></button>`).join('')}
    </div>`).join('');
  return `<div class="shell">
    <div class="gate">
      <section class="card gate-card">
        <h1 class="gate-title">落户归云驿站</h1>
        <p class="gate-sub">${esc(email)}</p>
        <p class="gate-lede">邮箱已经认下了。取个别号（2–8 字，不用真名），再择一驿落户——别号和驿名会写在你的笺和信上，邮箱不会露给任何人。同驿不能重名。</p>
        <div class="field">
          <label for="gate-alias">取个别号</label>
          <input id="gate-alias" type="text" maxlength="8" placeholder="如：青竹居士" value="${esc(ui.gateAlias || '')}" autocomplete="off">
          <div class="suggests">${['青竹居士', '雨窗客', '拾薪人', '不系舟', '看云生'].map(a => `<button class="suggest" data-action="gate-alias" data-alias="${a}">${a}</button>`).join('')}</div>
        </div>
        <div class="field">
          <label>择一驿落户</label>
          <div class="station-pick">${dmCols}</div>
        </div>
        <div class="gate-actions">
          <span class="muted">落户驿影响寄信远近，先在这一驿住下，慢慢认路。</span>
          <button class="btn" data-action="join">落户</button>
        </div>
        <p class="gate-browse"><button data-action="browse-guest">先随便逛逛</button> · <button data-action="logout">换个邮箱</button></p>
      </section>
      <p class="foot" style="justify-content:center;border-top:0;margin-top:14px">归云驿站 1.0 · 落户后你会收到两封见面信</p>
    </div>
  </div>`;
}

/* ================= 弹层 ================= */
function giftHTML(l) {
  if (!l || !l.gift) return '';
  const gyjUrl = EMBEDDED ? '/guiyunju/' : 'https://www.guiyun.org/guiyunju/';
  const gname = esc(l.gift.name || l.gift.id || '山居物产');
  let body = `<div>随信心意：<b>${gname}</b> ×1</div>`;
  if (l.dir === 'in' && l.state === 'delivered') {
    if (l.giftState === 'pending') {
      if (giftFarmHintLetterId === l.id) {
        body = `<div class="gift-farm-hint" style="margin-bottom:8px">这份心意已经替你留在信里。先去归云居开一方田、同步一次云端，再回来点「收入仓廪」即可。<a href="${gyjUrl}?from=gift&letterId=${l.id}" style="color:inherit;text-decoration:underline">去小院准备 →</a></div>` + body;
      }
      body += `<div class="row" style="margin-top:8px;gap:8px"><button class="btn tiny" data-action="claim-gift" data-id="${l.id}">收入仓廪</button><button class="btn tiny ghost" data-action="keep-gift" data-id="${l.id}">心领留念</button></div>`;
    } else if (l.giftState === 'claimed') {
      body += `<div class="small muted" style="margin-top:6px">已收入你的小院仓廪 · <a href="${gyjUrl}" style="color:inherit;text-decoration:underline">去小院看看 →</a></div>`;
    } else if (l.giftState === 'kept') {
      body += `<div class="small muted" style="margin-top:6px">已心领这份情谊</div>`;
    }
  } else if (l.dir === 'out') {
    const stTxt = l.giftState === 'claimed' ? '对方已收入仓廪' : (l.giftState === 'kept' ? '对方已心领' : '随信同行中');
    body += `<div class="small muted" style="margin-top:6px">${stTxt}</div>`;
  }
  return `<div class="letter-gift card" style="margin-top:14px;padding:12px 14px">${body}</div>`;
}

function modalHTML() {
  const m = ui.modal;
  if (!m) return '';
  if (m.type === 'shelf') {
    const s = state.shelf.find(x => x.id === m.id);
    if (!s) return '';
    return `<div class="overlay">
      <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="yz-modal-title">
        <button class="sheet-close" data-action="close-modal" aria-label="关闭弹窗">合上 ✕</button>
        <div class="sheet-inner">
          <div class="spread" style="margin-bottom:4px">${themeTag(s.theme)}<span class="muted small">${relDay(s.at)} · ${stShort(s.station)}</span></div>
          <div class="letter-title" id="yz-modal-title">驿　书</div>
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
      <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="yz-modal-title">
        <button class="sheet-close" data-action="close-modal" aria-label="关闭弹窗">合上 ✕</button>
        <div class="sheet-inner">
          <div class="env-top">
            <div class="env-from"><b>${esc(l.fromAlias)}</b>${stShort(l.fromStation)} 缄 · ${fmtDate(l.sentAt)} 交寄</div>
            <div class="env-stamps">${stampSVG((l.stampDenoms && l.stampDenoms[0]) || 1, 70)}<div class="postmark">${stShort(l.fromStation)}<br>${fmtDate(l.sentAt)}</div></div>
          </div>
          <div class="letter-title" id="yz-modal-title">${l.dir === 'in' ? '来　信' : '寄　出'}</div>
          <div class="letter-rule"></div>
          ${l.title ? `<div class="letter-h">${esc(l.title)}</div>` : ''}
          <div class="letter-body ${paperCssClass(l.paper)}">${esc(l.body)}</div>
          ${l.extra ? `<div class="letter-extra"><small>途中拾遗 · ${esc(l.extraBy || '过客')}</small>${esc(l.extra)}</div>` : ''}
          ${giftHTML(l)}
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
      <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="yz-modal-title">
        <button class="sheet-close" data-action="close-modal" aria-label="关闭弹窗">合上 ✕</button>
        <div class="sheet-inner">
          <div class="env-top">
            <div class="env-from"><b>失物 · 已拆封</b>${stShort(item.fromStation)} · ${esc(item.fromAlias)} → ${stShort(item.toStation)} · ${esc(item.toAlias)}</div>
            <div class="env-stamps">${stampSVG(item.stampDenom || 1, 64)}<div class="postmark">${stShort(item.station)}<br>${fmtDate(item.lostAt)} 失</div></div>
          </div>
          <div class="letter-title" id="yz-modal-title">失　物</div>
          <div class="letter-rule"></div>
          ${item.title ? `<div class="letter-h">${esc(item.title)}</div>` : ''}
          <div class="letter-body">${esc(item.body)}</div>
          <div class="letter-sign">${stShort(item.fromStation)} · ${esc(item.fromAlias)}</div>
          <div class="pick-actions">
            <div class="opt">
              <p>续笔送达：在信末续一句（30 字以内），随原信送到。驿丞给 1 文脚力钱。</p>
              <div class="pick-line-row">
                <input id="pick-line" type="text" maxlength="30" placeholder="续一句，如：路过惊蛰，替你添一笔春意。" value="${esc(ui.pickLine || '')}" autocomplete="off">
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
      <div class="sheet" style="width:min(420px,100%)" role="dialog" aria-modal="true" aria-labelledby="yz-modal-title">
        <div class="confirm-body">
          <h2 id="yz-modal-title">退出这个邮箱？</h2>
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
          ? `<span class="who-name">${stShort(p.station)} · ${esc(p.alias)}</span><span class="pill">铜钱 <b>${p.coins}</b></span><span class="pill">${fmtDate(serverNow())}</span>`
          : `<span class="who-name">游客</span><button class="btn tiny" data-action="go-login">登录 / 取别号落户</button>`}
        ${preview ? `<span class="clock"><button class="btn tiny ghost" data-action="advance" data-days="1" title="预览时钟：前进一日">过一日</button><button class="btn tiny ghost" data-action="advance" data-days="3" title="预览时钟：前进三日">过三日</button></span>` : ''}
        ${p && p.alias ? `<button class="link-btn" data-action="logout" style="margin-left:2px">退出</button>` : ''}
      </div>
    </header>
    ${offline ? `<div class="notice offline-note" style="margin-top:10px;color:var(--ink)">现在离线，账号进度稍后重连（当前先看驿站公开内容）。</div>` : ''}
    <nav class="tabs" aria-label="驿站去处">
      ${tabHTML('home', '驿站')}${tabHTML('notes', '驿亭')}${tabHTML('letters', `驿书${unread ? `<span class="dot">${unread}</span>` : ''}`)}${tabHTML('map', '驿路')}${tabHTML('tea', '茶棚')}${tabHTML('journal', '行囊')}${tabHTML('notice', '告示')}
    </nav>
    <div class="view-body">${main}</div>
    <footer class="foot">
      <span>归云集 · 山中无事，坐看云起 ｜ ${preview ? '1.0 预览版（浏览器内模拟云端，时间手动）' : '归云驿站 · 数据存云端，同一邮箱换设备接着用'} · 居民、回笺与部分内容为内置样例</span>
    </footer>
  </div>`;
}

const MODAL_FOCUS_SEL = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
let lastModalKey = '', modalReturnEl = null, modalReturnSel = '';
function modalKeyOf() {
  const m = ui.modal;
  if (!m) return '';
  const id = m.id != null ? m.id : (m.item ? m.item.id : '');
  return m.type + ':' + id;
}
function selectorForEl(el) {
  if (!el || !el.dataset || !el.dataset.action) return '';
  let s = `[data-action="${el.dataset.action}"]`;
  if (el.dataset.id != null) s += `[data-id="${el.dataset.id}"]`;
  if (el.dataset.view) s += `[data-view="${el.dataset.view}"]`;
  return s;
}
function focusModalFirst() {
  const sheet = document.querySelector('#yz .overlay .sheet');
  if (!sheet) return;
  const first = sheet.querySelector(MODAL_FOCUS_SEL);
  if (first && first.focus) first.focus();
}

function render() {
  const app = document.getElementById('app');
  if (!app) return;
  const activeBefore = document.activeElement;
  const prevModalKey = lastModalKey;
  const nextModalKey = modalKeyOf();
  const activeInModal = !!(activeBefore && activeBefore.closest && activeBefore.closest('.overlay .sheet'));
  if (nextModalKey && nextModalKey !== prevModalKey) {
    modalReturnEl = (!activeInModal && activeBefore && activeBefore !== document.body) ? activeBefore : null;
    modalReturnSel = selectorForEl(modalReturnEl);
  }
  const activeIdInModal = activeInModal && activeBefore.id ? activeBefore.id : '';

  if (!state) {
    app.innerHTML = `<div class="shell"><div class="gate"><section class="card gate-card"><h1 class="gate-title">归云驿站</h1><p class="gate-sub">连不上驿站</p><p class="gate-lede">这会儿没连上驿站，稍后再试一次；或先去归云居坐坐。</p><div class="gate-actions"><button class="btn" data-action="retry-boot">重试连接</button><a class="btn ghost" href="/">回归云集首页</a></div></section></div></div>`;
    lastModalKey = '';
    return;
  }
  if (hasProfile() || browsing) {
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
  } else if (token && state.profile) {
    app.innerHTML = renderJoin() + modalHTML();
  } else {
    app.innerHTML = renderLogin() + modalHTML();
  }

  const mk = modalKeyOf();
  if (mk) {
    const sh = app.querySelector('.shell');
    if (sh) sh.inert = true;
    if (mk !== prevModalKey) {
      focusModalFirst();
    } else if (activeIdInModal) {
      const el = document.getElementById(activeIdInModal);
      if (el && el.focus) el.focus(); else focusModalFirst();
    } else if (!activeInModal || !document.contains(activeBefore)) {
      if (!document.querySelector('.overlay .sheet:focus-within')) focusModalFirst();
    }
  } else if (prevModalKey) {
    let target = (modalReturnEl && document.contains(modalReturnEl)) ? modalReturnEl : null;
    if (!target && modalReturnSel) { try { target = app.querySelector(modalReturnSel); } catch (e) {} }
    if (target && target.focus) target.focus();
    modalReturnEl = null; modalReturnSel = '';
  }
  lastModalKey = mk;
  syncCooldownTimer();
  if (ui.view === 'map' && ui.mapMode !== 'map') initTownScroll();
}

function toast(msg) {
  const box = document.getElementById('toasts');
  if (!box) return;
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; box.appendChild(t);
  while (box.children.length > 3) box.removeChild(box.firstChild);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 380); }, 3000);
}
function scrollTop() { try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) {} }

/* ================= 冷却倒计时 ================= */
function coolRemaining() { return Math.max(0, Math.ceil(((ui.auth.cooldownUntil || 0) - Date.now()) / 1000)); }
function syncCooldownTimer() {
  if (coolRemaining() <= 0) {
    if (cooldownTimer) { clearInterval(cooldownTimer); cooldownTimer = null; }
    return;
  }
  if (!cooldownTimer) cooldownTimer = setInterval(tickCooldown, 1000);
}
function tickCooldown() {
  const rem = coolRemaining();
  const btn = document.querySelector('#yz [data-action="send-code"]');
  const hint = document.querySelector('#yz [data-auth-hint]');
  if (rem <= 0) {
    ui.auth.cooldownUntil = 0; ui.auth.wait = 0; ui.auth.already = false;
    if (cooldownTimer) { clearInterval(cooldownTimer); cooldownTimer = null; }
    if (btn && !ui.auth.sending) { btn.disabled = false; btn.textContent = ui.auth.sent ? '重发验证码' : '发送验证码'; }
    if (hint) hint.textContent = ui.auth.sent ? '验证码 10 分钟内有效' : '不设密码，只认邮箱';
    return;
  }
  if (btn && !ui.auth.sending) { btn.disabled = true; btn.textContent = `${rem} 秒后可点重发`; }
  if (hint && !ui.auth.sending) hint.textContent = `验证码刚发过，看看上一封邮件（${rem} 秒后可点重发）`;
}

/* ================= 事件 ================= */
async function run(fn) {
  try { await fn(); render(); return true; }
  catch (e) { return false; }
}

async function refreshState(opts) {
  const guest = !!(opts && opts.guest);
  const mySeq = ++reqSeq;
  let res;
  try {
    if (PREVIEW && window.YzMock) res = await window.YzMock.call('state', {}, guest ? '' : token);
    else res = await cloudCall('state', {}, { guest });
  } catch (e) { res = { ok: false, network: true }; }
  if (res && res.ok) {
    applyServerState(res, mySeq);
    if (!guest) offline = false;
    lastRefreshAt = Date.now();
    return true;
  }
  if (isUnauth(res)) {
    if (token && !guest) { token = ''; await store.del(TOKEN_KEY); }
    if (state) state.profile = null;
    return { ok: false, reason: 'unauth' };
  }
  return { ok: false, reason: 'network' };
}

function finishLoginSync() {
  if (syncingRetryTimer) { clearTimeout(syncingRetryTimer); syncingRetryTimer = null; }
  ui.syncing = false;
  ui.auth = freshAuth();
  browsing = false;
  if (hasProfile()) ui.sel = state.profile.station;
  if (pendingRoute) applyPendingRoute();
  else ui.view = ui.view || 'home';
}
function scheduleSyncRetry(attempt) {
  if (syncingRetryTimer) clearTimeout(syncingRetryTimer);
  syncingRetryTimer = setTimeout(async () => {
    syncingRetryTimer = null;
    if (!token) { ui.syncing = false; render(); return; }
    const st = await refreshState();
    if (st === true) {
      finishLoginSync(); render(); syncHash(true);
      toast('邮箱认下了，进驿站吧');
    } else if (st && st.reason === 'unauth') {
      ui.syncing = false; browsing = false; render();
      toast('登录已过期，重新收一次验证码');
    } else if (attempt < 8) {
      scheduleSyncRetry(attempt + 1);
    } else {
      ui.syncing = false; render();
      toast('驿站还在忙，点「立即重试同步」再接一次');
    }
  }, 2000);
}

function initTownScroll() {
  if (ui.townScrollDone) return;
  const sc = document.querySelector('.town-scroll');
  if (!sc) return;
  ui.townScrollDone = true;
  centerTownOn(ui.sel);
}
function centerTownOn(i) {
  try {
    if (typeof window === 'undefined' || (window.innerWidth || 1024) > 900) return;
    const sc = document.querySelector('.town-scroll');
    const g = document.querySelector('#yzTownSvg .town-bld[data-station="' + i + '"]');
    if (!sc || !g || sc.scrollWidth <= sc.clientWidth + 4) return;
    const ell = g.querySelector('ellipse');
    const cx = ell ? Number(ell.getAttribute('cx')) : 600;
    const left = (cx / 1200) * sc.scrollWidth - sc.clientWidth / 2;
    if (sc.scrollTo) sc.scrollTo({ left: Math.max(0, left), behavior: 'smooth' });
    else sc.scrollLeft = Math.max(0, left);
  } catch (e) {}
}
function selectStation(i) {
  ui.sel = Number(i);
  ui.mapSelTouched = true;
  let townPartial = false;
  if (ui.view === 'map' && ui.mapMode !== 'map' && document.getElementById('yzTownSvg') && document.getElementById('yzStationDetail')) {
    /* 驿城实景只局部刷新选中态与右侧驿站卡：不重建 SVG，小人的走路动画不被打断 */
    townPartial = true;
    document.querySelectorAll('#yzTownSvg .town-bld').forEach(g => {
      g.classList.toggle('sel', Number(g.getAttribute('data-station')) === ui.sel);
    });
    document.querySelectorAll('#yzMapCard .st-list-btn').forEach(b => {
      b.classList.toggle('on', Number(b.getAttribute('data-station')) === ui.sel);
    });
    const detail = document.getElementById('yzStationDetail');
    detail.innerHTML = stationCard(ui.sel);
    detail.classList.remove('flash');
    void detail.offsetWidth;
    detail.classList.add('flash');
  } else {
    render();
  }
  syncHash(false);
  centerTownOn(ui.sel);
  if (townPartial && typeof window !== 'undefined' && (window.innerWidth || 1024) <= 900) {
    const box = document.getElementById('yzStationDetail');
    if (box && box.scrollIntoView) { try { box.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (err) {} }
  }
  if (!townPartial) {
    const sc = document.querySelector('.station-card');
    if (sc && sc.getBoundingClientRect) {
      const r = sc.getBoundingClientRect();
      if (r.top < 0 || r.top > (window.innerHeight || 800) * 0.6) { try { sc.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (err) {} }
    }
  }
  if (hasProfile() && !(state.profile.visited || []).includes(ui.sel)) {
    const st = ui.sel;
    api('visit', { station: st }, { silent: true }).then(() => {
      if (hasProfile() && !(state.profile.visited || []).includes(st)) state.profile.visited = (state.profile.visited || []).concat(st);
    }).catch(() => {});
  }
}

function onClick(e) {
  if (!e.target || !(e.target.closest && e.target.closest('#yz'))) return;
  if (e.target.classList && e.target.classList.contains('overlay')) { ui.modal = null; render(); return; }
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const act = el.dataset.action;
  const simple = (fn) => {
    if (ui.pending > 0) { toast('上一步还在路上，稍等一下'); return; }
    ui.pending++;
    const isBtn = el.tagName === 'BUTTON';
    if (el.setAttribute) { el.setAttribute('aria-busy', 'true'); if (isBtn) el.disabled = true; }
    run(async () => {
      try { await fn(); }
      finally { ui.pending = Math.max(0, ui.pending - 1); }
    }).then(() => {
      if (el.isConnected) { el.removeAttribute('aria-busy'); if (isBtn && ui.pending === 0) el.disabled = false; }
    });
  };

  switch (act) {
    case 'gate-alias': {
      ui.gateAlias = el.dataset.alias || '';
      const inp = document.getElementById('gate-alias'); if (inp) { inp.value = ui.gateAlias; inp.focus(); }
      break;
    }
    case 'gate-station': {
      ui.gateStation = Number(el.dataset.station);
      document.querySelectorAll('#yz .st-chip').forEach(b => b.classList.toggle('on', b === el));
      break;
    }
    case 'send-code': simple(async () => {
      if (ui.auth.sending || ui.auth.verifying) return;
      if (coolRemaining() > 0) { tickCooldown(); return; }
      const email = (document.getElementById('login-email') && document.getElementById('login-email').value || ui.auth.email || '').trim().toLowerCase();
      ui.auth.email = email;
      if (!email) { const inp = document.getElementById('login-email'); if (inp) inp.focus(); toast('先填一下邮箱'); return; }
      ui.auth.sending = true; render();
      try {
        const res = await api('auth_request', { email });
        ui.auth.sent = true; ui.auth.devCode = res.devCode || ''; ui.auth.code = '';
        ui.auth.already = !!res.already; ui.auth.wait = Number(res.wait) || 0;
        const w = Number(res.wait) || 0;
        ui.auth.cooldownUntil = w > 0 ? Date.now() + w * 1000 : 0;
        try { localStorage.setItem('gyj_email', email); } catch (e) {}
        if (res.already || res.sent === false) toast(res.devCode ? '验证码刚发过，已经帮你填上了' : '验证码刚发过，看看上一封邮件，填进去就能进站');
        else toast(res.devCode ? '验证码已直接给出（未配发信服务）' : '验证码已寄到邮箱，十分钟内有效');
        ui.auth.sending = false;
        setTimeout(() => { const el2 = document.getElementById('login-code'); if (el2) el2.focus(); }, 0);
      } catch (err) {
        ui.auth.sending = false; render();
        throw err;
      }
    }); break;
    case 'fill-code': { const c = document.getElementById('login-code'); if (c) c.value = ui.auth.devCode || ''; ui.auth.code = ui.auth.devCode || ''; break; }
    case 'verify-code': simple(async () => {
      if (ui.auth.sending || ui.auth.verifying) return;
      const emailEl = document.getElementById('login-email');
      const codeEl = document.getElementById('login-code');
      const email = ((emailEl && emailEl.value) || ui.auth.email || '').trim().toLowerCase();
      const code = (((codeEl && codeEl.value) || ui.auth.code || '')).trim();
      ui.auth.email = email; ui.auth.code = code;
      if (!email) { if (emailEl) emailEl.focus(); toast('先填一下邮箱'); return; }
      if (!/^\d{6}$/.test(code)) { if (codeEl) codeEl.focus(); toast('验证码是 6 位数字'); return; }
      ui.auth.verifying = true; render();
      try {
        await api('auth_verify', { email, code });
        try { localStorage.setItem('gyj_email', email); } catch (e) {}
        ui.auth.verifying = false;
        const st = await refreshState();
        if (st === true) {
          finishLoginSync();
          toast('邮箱认下了，进驿站吧');
        } else if (st && st.reason === 'unauth') {
          browsing = false;
          toast('登录状态没接上，请重新收一次验证码');
        } else {
          ui.syncing = true; browsing = false;
          render();
          scheduleSyncRetry(0);
          return;
        }
      } catch (err) {
        ui.auth.verifying = false; ui.syncing = false; render();
        throw err;
      }
    }); break;
    case 'browse-guest': {
      browsing = true; ui.modal = null;
      if (pendingRoute) applyPendingRoute();
      render(); syncHash(true);
      if (!state) refreshState({ guest: true }).then(r => { if (r === true) render(); });
      break;
    }
    case 'go-login': browsing = false; ui.modal = null; render(); break;
    case 'retry-sync': {
      if (token) {
        ui.syncing = true; render();
        scheduleSyncRetry(0);
      }
      break;
    }
    case 'retry-boot': {
      render();
      refreshState({ guest: !token }).then(r => { if (r === true) { if (pendingRoute) applyPendingRoute(); render(); } });
      break;
    }
    case 'logout': ui.modal = { type: 'logout' }; render(); break;
    case 'confirm-logout': simple(async () => {
      try { await api('logout', {}); } catch (e) {}
      token = ''; await store.del(TOKEN_KEY);
      ui.modal = null; resetUI(); offline = false;
      try { localStorage.removeItem('gyj_email'); } catch (e) {}
      browsing = false;
      await refreshState({ guest: true });
    }); break;
    case 'join': simple(async () => {
      const aliasEl = document.getElementById('gate-alias');
      const alias = ((aliasEl ? aliasEl.value : ui.gateAlias) || '').trim();
      ui.gateAlias = aliasEl ? aliasEl.value : ui.gateAlias;
      const chip = document.querySelector('#yz .st-chip.on');
      const station = chip ? Number(chip.dataset.station) : (ui.gateStation != null ? ui.gateStation : 3);
      await api('join', { alias, station });
      ui.gateAlias = '';
      applyPendingRoute(); ui.sel = station; ui.view = ui.view || 'home';
      toast(`已落户 ${stShort(station)} · ${alias}`);
    }); break;
    case 'start-note':
      if (!hasProfile()) { ensureProfile(); break; }
      ui.view = 'notes'; render(); syncHash(); scrollTop(); break;
    case 'nav': {
      if (el.dataset.view === 'write') { if (!ensureProfile()) break; ui.draft = freshDraft(); ui.view = 'write'; render(); scrollTop(); break; }
      const v = el.dataset.view;
      ui.view = v; ui.modal = null;
      if (v === 'map' && !ui.mapSelTouched && hasProfile()) ui.sel = Number(state.profile.station);
      if (ui.view === 'tea') { ui.teaSel = null; ui.teaCompose = false; }
      render(); syncHash(); scrollTop();
      break;
    }
    case 'select-station': selectStation(Number(el.dataset.station)); break;
    case 'map-mode': {
      ui.mapMode = el.dataset.mode === 'map' ? 'map' : 'town';
      ui.townScrollDone = false;
      render();
      break;
    }
    case 'goto-my-home': {
      if (!hasProfile()) break;
      const target = Number(state.profile.station);
      ui.sel = target;
      ui.mapSelTouched = true;
      if (ui.view !== 'map') { ui.view = 'map'; render(); syncHash(); centerTownOn(target); break; }
      if (ui.mapMode === 'map') { render(); syncHash(); }
      else selectStation(target);
      break;
    }
    case 'goto-station': {
      ui.sel = Number(el.dataset.station); ui.view = 'map'; render(); syncHash(); scrollTop();
      if (hasProfile()) api('visit', { station: ui.sel }, { silent: true }).then(() => {
        if (hasProfile() && !(state.profile.visited || []).includes(ui.sel)) state.profile.visited = (state.profile.visited || []).concat(ui.sel);
      }).catch(() => {});
      break;
    }
    case 'compose-from': if (!ensureProfile()) break; { ui.draft = freshDraft(); ui.draft.mode = 'send'; ui.draft.toStation = Number(el.dataset.station); ui.view = 'write'; render(); scrollTop(); } break;
    case 'compose-new': if (!ensureProfile()) break; ui.draft = freshDraft(); ui.draft.mode = el.dataset.mode || 'shelf'; ui.view = 'write'; render(); scrollTop(); break;
    case 'set-mode': if (ui.draft.mode !== el.dataset.mode) { ui.draft.mode = el.dataset.mode; render(); } break;
    case 'clear-reply': ui.draft.replyTo = null; if ((ui.draft.title || '').startsWith('答：')) ui.draft.title = ''; render(); break;
    case 'buy': simple(async () => { await api('buy_stamp', { denom: Number(el.dataset.denom) }); toast('邮票入了邮册'); }); break;
    case 'buy-prop': simple(async () => { await api('buy_prop', { propId: String(el.dataset.id || '') }); toast('置办好了'); }); break;
    case 'set-doorplate': simple(async () => { await api('set_doorplate', { doorplate: String(el.dataset.id || '') }); toast('门牌已换好'); }); break;
    case 'sell': simple(async () => { await api('sell', { kind: el.dataset.kind || 'crop', id: el.dataset.id || '' }); toast('卖出，铜钱入袋'); }); break;
    case 'go-write-gift':
      if (!ensureProfile()) break;
      ui.draft = freshDraft(); ui.draft.mode = 'send';
      ui.view = 'write'; render(); scrollTop();
      break;
    case 'claim-gift':
      simple(async () => {
        const id = Number(el.dataset.id);
        const r = await api('claim_gift', { letterId: id });
        giftFarmHintLetterId = (r && r.giftNeedFarm) ? id : 0;
        toast(giftFarmHintLetterId ? '先去小院开一方田并同步一次，再回来收下这份心意' : '心意已收进你的小院仓廪');
      });
      break;
    case 'keep-gift':
      simple(async () => {
        await api('keep_gift', { letterId: Number(el.dataset.id) });
        giftFarmHintLetterId = 0;
        toast('已心领这份情谊');
      });
      break;
    case 'send': simple(async () => {
      const d = ui.draft;
      const payload = { title: d.title || '', theme: d.theme || '山中来信', body: d.body || '', toStation: d.toStation, paper: d.paper || '' };
      if (d.replyTo) payload.replyAlias = d.replyTo.alias;
      if ((PREVIEW || state.mode === 'preview') && d.forcedLose) payload.forceLose = true;
      if (d.giftKey) {
        const parts = String(d.giftKey).split(':');
        if (parts.length === 2 && parts[0] && parts[1]) payload.gift = { kind: parts[0], id: parts[1] };
      }
      const j = await api('send_letter', payload);
      ui.draft = freshDraft(); ui.view = 'letters'; ui.lettersTab = 'box'; ui.boxTab = 'transit';
      toast(j && j.giftSent ? '信与心意已交给信使' : ((j && j.giftNotice) || '信已交给信使')); syncHash(true);
    }); break;
    case 'publish-shelf': simple(async () => {
      const d = ui.draft;
      await api('publish_shelf', { title: d.title || '', theme: d.theme || '山中来信', body: d.body || '' });
      ui.draft = freshDraft(); ui.view = 'letters'; ui.lettersTab = 'shelf'; ui.lettersFilter = 'all';
      toast('已落笺，留在驿书架上'); syncHash(true);
    }); break;
    case 'letters-tab': ui.lettersTab = el.dataset.tab; render(); syncHash(true); break;
    case 'shelf-filter': ui.lettersFilter = el.dataset.theme || 'all'; render(); syncHash(true); break;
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
      if (l.dir === 'in' && l.state && l.state !== 'delivered') break;
      const wasUnread = l.dir === 'in' && !l.read;
      if (wasUnread) l.read = true;
      ui.modal = { type: 'letter', id: l.id };
      render();
      if (wasUnread) api('read_letter', { id: l.id }, { silent: true }).catch(() => { l.read = false; });
      break;
    }
    case 'close-modal': ui.modal = null; render(); break;
    case 'reply-letter': {
      if (!ensureProfile()) break;
      const l = state.letters.find(x => x.id === Number(el.dataset.id));
      if (!l) break;
      const d = freshDraft(); d.mode = 'send'; d.toStation = l.fromStation; d.replyTo = { alias: l.fromAlias, station: l.fromStation }; d.theme = '山中来信'; d.title = '';
      ui.draft = d; ui.modal = null; ui.view = 'write'; render(); scrollTop(); break;
    }
    case 'pick-lost': simple(async () => { ui.pickLine = ''; const res = await api('pick_lost', { id: Number(el.dataset.id) }); ui.modal = { type: 'pick', item: res.item }; }); break;
    case 'resolve-pick': simple(async () => {
      const item = ui.modal && ui.modal.item; if (!item) return;
      const plEl = document.getElementById('pick-line');
      const extra = ((plEl ? plEl.value : ui.pickLine) || '').trim();
      await api('resolve_pick', { id: item.id, mode: el.dataset.mode, extra });
      ui.pickLine = ''; ui.modal = null;
      toast(el.dataset.mode === 'burn' ? '信投入火盆，化作一缕青烟' : '信已托付信使，脚力钱 +1 文');
    }); break;
    case 'post-wall': simple(async () => {
      if (!ensureProfile()) return;
      const inp = document.getElementById('wall-input');
      const text = ((inp ? inp.value : ui.wallText) || '').trim();
      await api('post_wall', { station: ui.sel, text });
      ui.wallText = '';
      toast('题上了墙');
    }); break;
    case 'post-note': simple(async () => {
      if (!ensureProfile()) return;
      const inp = document.getElementById('note-text'); const signEl = document.getElementById('note-sign');
      const text = ((inp ? inp.value : ui.noteText) || '').trim();
      await api('post_note', { text, sign: signEl ? signEl.value : (ui.noteSign || '留笺') });
      ui.noteText = '';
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
    case 'tea-back': ui.teaSel = null; render(); syncHash(true); scrollTop(); break;
    case 'tea-shed': ui.teaShed = el.dataset.shed === 'all' ? 'all' : Number(el.dataset.shed); render(); syncHash(true); break;
    case 'tea-compose-open': if (!ensureProfile()) break; ui.teaCompose = true; ui.teaSel = null; render(); scrollTop(); break;
    case 'tea-compose-close': ui.teaCompose = false; render(); break;
    case 'tea-publish': simple(async () => {
      if (!ensureProfile()) return;
      const shed = Number((document.getElementById('tea-shed') || {}).value || ui.teaShedSel || 0);
      const titleEl = document.getElementById('tea-title'), bodyEl = document.getElementById('tea-body');
      const title = (titleEl ? titleEl.value : ui.teaTitle) || '';
      const body = (bodyEl ? bodyEl.value : ui.teaBody) || '';
      await api('post_tea', { shed, title, body });
      ui.teaTitle = ''; ui.teaBody = ''; ui.teaCompose = false; ui.teaShed = 'all'; toast('闲谈贴出去了');
    }); break;
    case 'tea-reply-post': simple(async () => {
      if (!ensureProfile()) return;
      const rEl = document.getElementById('tea-reply');
      const text = (rEl ? rEl.value : ui.teaReply) || '';
      await api('tea_reply', { topicId: ui.teaSel, text });
      ui.teaReply = '';
      toast('回应贴上了');
    }); break;
    case 'journal-post': simple(async () => {
      if (!ensureProfile()) return;
      const jEl = document.getElementById('journal-input');
      const text = (jEl ? jEl.value : ui.journalText) || '';
      await api('journal_add', { text });
      ui.journalText = '';
      toast('记进了行囊');
    }); break;
    case 'journal-delete': simple(async () => { await api('journal_delete', { id: Number(el.dataset.id) }); toast('已收起'); }); break;
    case 'advance': simple(async () => { await api('debug_advance', { days: Number(el.dataset.days) || 1 }); }); break;
    case 'notice-go': {
      const kind = el.dataset.kind, val = el.dataset.value;
      if (kind === 'goto-station') {
        const stNum = Number(val);
        ui.sel = (isFinite(stNum) && stNum >= 0 && stNum <= 24) ? Math.floor(stNum) : 3;
        ui.view = 'map'; ui.modal = null; render(); syncHash(); scrollTop();
      } else if (kind === 'view') {
        ui.view = val; ui.modal = null; render(); syncHash(); scrollTop();
      } else if (kind === 'tea') {
        ui.view = 'tea'; ui.teaSel = null;
        if (val === 'all') ui.teaShed = 'all';
        else { const n = Number(val); ui.teaShed = (isFinite(n) && n >= 0 && n <= 4) ? n : 'all'; }
        ui.teaCompose = false; render(); syncHash(); scrollTop();
      } else if (kind === 'theme') {
        ui.view = 'letters'; ui.lettersTab = 'shelf'; ui.lettersFilter = val || 'all'; ui.modal = null;
        render(); syncHash(); scrollTop();
      } else if (kind === 'link' && val) {
        try { location.href = val; } catch (e) {}
      }
      break;
    }
  }
}

function onChange(e) {
  if (!e.target || !(e.target.closest && e.target.closest('#yz'))) return;
  if (e.target.id === 'to-station') { const v = e.target.value; ui.draft.toStation = v === '' ? null : Number(v); ui.draft.replyTo = null; render(); }
  if (e.target.id === 'forced-lose') ui.draft.forcedLose = e.target.checked;
  if (e.target.id === 'letter-theme') ui.draft.theme = e.target.value;
  if (e.target.id === 'draft-gift') ui.draft.giftKey = e.target.value;
  if (e.target.id === 'draft-paper') ui.draft.paper = e.target.value;
  if (e.target.id === 'note-sign') ui.noteSign = e.target.value;
  if (e.target.id === 'tea-shed') ui.teaShedSel = Number(e.target.value);
}
function onInput(e) {
  if (!e.target || !(e.target.closest && e.target.closest('#yz'))) return;
  const id = e.target.id;
  if (id === 'letter-body') { ui.draft.body = e.target.value; const c = document.getElementById('body-count'); if (c) c.textContent = e.target.value.length; }
  else if (id === 'letter-title') ui.draft.title = e.target.value;
  else if (id === 'note-text') { ui.noteText = e.target.value; const c = document.getElementById('note-count'); if (c) c.textContent = e.target.value.length; }
  else if (id === 'wall-input') ui.wallText = e.target.value;
  else if (id === 'tea-title') ui.teaTitle = e.target.value;
  else if (id === 'tea-body') ui.teaBody = e.target.value;
  else if (id === 'tea-reply') ui.teaReply = e.target.value;
  else if (id === 'journal-input') { ui.journalText = e.target.value; const c = document.getElementById('journal-count'); if (c) c.textContent = e.target.value.length; }
  else if (id === 'pick-line') ui.pickLine = e.target.value;
  else if (id === 'gate-alias') ui.gateAlias = e.target.value;
  else if (id === 'login-email') ui.auth.email = e.target.value;
  else if (id === 'login-code') ui.auth.code = e.target.value;
}
function onKeydown(e) {
  const inYz = e.target && e.target.closest && e.target.closest('#yz');
  if (ui.modal) {
    if (e.key === 'Escape') { e.preventDefault(); ui.modal = null; render(); return; }
    if (e.key === 'Tab') {
      const sheet = document.querySelector('#yz .overlay .sheet');
      if (!sheet) return;
      const list = Array.prototype.slice.call(sheet.querySelectorAll(MODAL_FOCUS_SEL));
      if (!list.length) { e.preventDefault(); return; }
      const first = list[0], last = list[list.length - 1];
      const cur = document.activeElement;
      if (e.shiftKey && (cur === first || !sheet.contains(cur))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (cur === last || !sheet.contains(cur))) { e.preventDefault(); first.focus(); }
    }
  }
  if (inYz && (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar')) {
    const stn = e.target.closest('.stn[data-action="select-station"], .th-b[data-action="select-station"]');
    if (stn && stn.tagName.toLowerCase() === 'g') { e.preventDefault(); selectStation(Number(stn.dataset.station)); }
  }
}

async function boot() {
  pendingRoute = parseHashRoute();
  try { const t = await store.get(TOKEN_KEY); if (typeof t === 'string' && t) token = t; } catch (e) {}
  try { const em = localStorage.getItem('gyj_email'); if (em) ui.auth.email = em; } catch (e) {}
  if (token) {
    const st = await refreshState();
    if (st !== true) {
      if (st && st.reason === 'unauth') {
        browsing = true; offline = false;
        render();
        toast('登录已过期，先以游客身份逛逛，需要时再登录');
      } else {
        offline = true; browsing = true;
        const gst = await refreshState({ guest: true });
        if (gst !== true) offline = false;
        toast('现在离线，账号进度稍后重连');
      }
    }
  }
  if (!state) {
    const gst = await refreshState({ guest: true });
    if (gst !== true && token) await refreshState();
  }
  if (hasProfile()) ui.sel = state.profile.station;
  if (state) applyPendingRoute();
  browsing = true;
  render();
  startTimers();
}

function startTimers() {
  if (bootTimersStarted) return;
  bootTimersStarted = true;
  const afterBgRefresh = (r) => { if (r === true || (r && r.reason === 'unauth')) render(); };
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastRefreshAt < 3000) return;
      refreshState().then(afterBgRefresh);
    });
  }
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('focus', () => {
      const now = Date.now();
      if (now - lastFocusRefresh < 10000 || now - lastRefreshAt < 10000) return;
      lastFocusRefresh = now;
      refreshState().then(afterBgRefresh);
    });
    window.addEventListener('hashchange', onHashRouteEvent);
    window.addEventListener('popstate', onHashRouteEvent);
  }
  setInterval(() => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    refreshState().then(afterBgRefresh);
  }, 60000);
}

document.addEventListener('click', onClick);
document.addEventListener('change', onChange);
document.addEventListener('input', onInput);
document.addEventListener('keydown', onKeydown);
boot();

/* 供测试用 */
window.__yz = {
  getState: () => state, getUI: () => ui, getToken: () => token, isOffline: () => offline,
  refreshState, render, api, hasProfile, fmtDate, serverNow, parseHashRoute, termInfo,
  tickCooldown, coolRemaining
};
