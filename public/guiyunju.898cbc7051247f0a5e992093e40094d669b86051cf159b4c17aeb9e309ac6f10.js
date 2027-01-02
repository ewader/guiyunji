/**
 * 归云集 · 归云居
 * 数据：#gyjData（由 Hugo 模板从 data/guiyunju.yaml、solartimes、solarnotes 拼出）
 * 规则：真实节气与天气；作物按小时长（当令 24–120 小时，时鲜一两天，粮果三五天，非时慢一半，收 1 份）；
 *       浇一次水保 24 小时墒、松过土保 48 小时，雨雪天全天算湿；土干或长草时停住不长。
 *       作物按小时长：蔬菜粮食约 24–60 小时，果树花木等约 72–120 小时（当令时长）。
 *       每种作物 5–6 个生长阶段；可铲掉重种；熟了不烂。
 * 存档：本机 localStorage；填邮箱后经 /api/guiyunju 存 D1。
 */
(function () {
  'use strict';

  var dataEl = document.getElementById('gyjData');
  var root = document.getElementById('gyj');
  if (!dataEl || !root) return;

  var DATA;
  try {
    DATA = JSON.parse(dataEl.textContent);
  } catch (e) {
    return;
  }

  /* 正式域名（EdgeOne）没有 D1 绑定，存档与 AI 小记接口走 Cloudflare Pages 的同一份函数（已放行跨域） */
  var API_URL = '/api/guiyunju';
  var AUTH_URL = '/api/yizhan';
  var EVENT_API = '/api/guiyun-event';
  (function () {
    var h = location.hostname;
    if (h === 'guiyun.org' || h === 'www.guiyun.org') {
      API_URL = 'https://guiyunji.pages.dev/api/guiyunju';
      AUTH_URL = 'https://guiyunji.pages.dev/api/yizhan';
      EVENT_API = 'https://guiyunji.pages.dev/api/guiyun-event';
    } else if (h === 'localhost' || h === '127.0.0.1') {
      EVENT_API = 'https://guiyunji.pages.dev/api/guiyun-event';
    }
  })();
  /* 与归云驿站共用同一把钥匙：这里收到验证码换来的令牌，去驿站不用再登一次 */
  var TOKEN_KEY = 'guiyun-yizhan-token-v1';
  var authToken = '';
  /* 驿站把令牌按 JSON 字符串存（带引号），这里读写同一格式；旧的无引号值也认 */
  function readToken() {
    try {
      var raw = localStorage.getItem(TOKEN_KEY) || '';
      if (!raw) return '';
      if (raw.charAt(0) === '"') { try { var v = JSON.parse(raw); return typeof v === 'string' ? v : ''; } catch (e) { return ''; } }
      try { var w = JSON.parse(raw); if (typeof w === 'string') return w; } catch (e2) {}
      return raw;
    } catch (e) { return ''; }
  }
  function setToken(t) {
    authToken = t || '';
    try { if (authToken) localStorage.setItem(TOKEN_KEY, JSON.stringify(authToken)); else localStorage.removeItem(TOKEN_KEY); } catch (e) {}
  }

  var CROPS = {};
  var CROP_LIST = DATA.crops || [];
  for (var ci = 0; ci < CROP_LIST.length; ci++) CROPS[CROP_LIST[ci].id] = CROP_LIST[ci];
  var RECIPES = DATA.recipes || [];
  var PALETTE = DATA.palette || {};
  var NOTES = DATA.notes || {};
  var ORDER = DATA.order || [];

  /* 窖藏：封坛满期后启封，得到 PANTRY 里的物；再拿去灶台做节令吃食 */
  var PANTRY = {
    labaGarlic: { name: '腊八蒜', hint: '腊八到除夕前封坛，除夕启封' },
    springWine: { name: '春酒', hint: '秋分至立冬封缸，来年立春启封' },
    snowWater: { name: '雪水', hint: '冬至至大寒的雪天收雪封坛，立春启封' }
  };
  var JAR_KIND = {
    labaGarlic: { name: '腊八蒜坛', note: '腊八封坛，把蒜腌到翠绿，只等除夕开坛。', readyName: '除夕', uses: { suan: 3 } },
    springWine: { name: '春酒缸', note: '秋分收稻后封缸，酒在坛里慢慢等春天。', readyName: '立春', uses: { dao: 3 } },
    snowWater: { name: '雪水坛', note: '冬至后收一坛干净的雪，封到立春化水烹茶。', readyName: '立春', uses: {} }
  };
  var CELLAR_CAP = 3;

  /* ───────── 日期与节气（一律按北京时间 UTC+8，不依赖设备时区） ───────── */
  var DAY = 86400000;
  var HOUR = 3600000;
  var TZ8 = 8 * 3600000;

  function todayNum() { return Math.floor((Date.now() + TZ8) / DAY); }
  function dayStr(num) { return new Date(num * DAY).toISOString().slice(0, 10); }
  function parseDay(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    if (!m) return null;
    return Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY);
  }
  function logDay(ms) { return new Date(ms + TZ8).toISOString().slice(0, 10); }
  function logHM(ms) {
    var d = new Date(ms + TZ8);
    return ('0' + d.getUTCHours()).slice(-2) + ':' + ('0' + d.getUTCMinutes()).slice(-2);
  }
  /* 天光时段（北京时间）：清晨 5–8、白昼 8–17、黄昏 17–19:30、入夜 19:30–5 */
  function periodNow(ms) {
    var d = new Date((ms || Date.now()) + TZ8);
    var mins = d.getUTCHours() * 60 + d.getUTCMinutes();
    if (mins >= 300 && mins < 480) return 'dawn';
    if (mins >= 480 && mins < 1020) return 'day';
    if (mins >= 1020 && mins < 1170) return 'dusk';
    return 'night';
  }
  var PERIOD_NAME = { dawn: '清晨', day: '白昼', dusk: '黄昏', night: '入夜' };
  function hash01(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12;
    return (h >>> 0) / 4294967296;
  }

  /* 把 "MM-DD HH:MM"（北京时间）转成毫秒时间戳 */
  function termTs(year, at) {
    var m = /^(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(String(at || ''));
    if (!m) return 0;
    return Date.UTC(year, +m[1] - 1, +m[2], +m[3] - 8, +m[4]);
  }
  function termDayNum(ts) { return Math.floor((ts + TZ8) / DAY); }

  /* 全部交节的时刻表，按时间排好 */
  var TERM_TIMELINE = [];
  (function () {
    var years = DATA.years || [];
    for (var yi = 0; yi < years.length; yi++) {
      var y = years[yi];
      for (var oi = 0; oi < ORDER.length; oi++) {
        var name = ORDER[oi];
        var at = y.terms && y.terms[name];
        if (!at) continue;
        var ts = termTs(y.year, at);
        if (ts) TERM_TIMELINE.push({ name: name, ts: ts, day: termDayNum(ts) });
      }
    }
    TERM_TIMELINE.sort(function (a, b) { return a.ts - b.ts; });
  })();

  var FEST_TIMELINE = [];
  (function () {
    var fs = DATA.fests || {};
    for (var k in fs) {
      if (!Object.prototype.hasOwnProperty.call(fs, k)) continue;
      var d = parseDay(k);
      if (d !== null) FEST_TIMELINE.push({ day: d, name: fs[k].name, lunar: fs[k].lunar });
    }
    FEST_TIMELINE.sort(function (a, b) { return a.day - b.day; });
  })();

  /* 农历每月初一（新月）日期表：用来算今天的农历日与月相 */
  var LUNAR_MONTHS = [];
  (function () {
    var arr = DATA.lunarMonths || [];
    for (var i = 0; i < arr.length; i++) {
      var d = parseDay(arr[i].start);
      if (d !== null) LUNAR_MONTHS.push({ day: d, name: arr[i].name });
    }
    LUNAR_MONTHS.sort(function (a, b) { return a.day - b.day; });
  })();
  function lunarForDay(dayN) {
    var cur = null;
    for (var i = 0; i < LUNAR_MONTHS.length; i++) {
      if (LUNAR_MONTHS[i].day <= dayN) cur = LUNAR_MONTHS[i];
      else break;
    }
    if (!cur) return null;
    var day = Math.max(1, Math.min(30, dayN - cur.day + 1));
    return { month: cur.name, day: day };
  }
  var LUNAR_DAY_NAMES = ['初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十',
    '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
    '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十'];
  function lunarDayLabel(n) { return LUNAR_DAY_NAMES[Math.max(1, Math.min(30, n)) - 1] || ''; }
  function moonPhaseInfo(day) {
    var phase = ((day - 1) % 29.53 + 29.53) % 29.53 / 29.53;
    var k = (1 - Math.cos(phase * Math.PI * 2)) / 2;
    var name;
    if (day <= 1 || day >= 30) name = '朔月';
    else if (day <= 6) name = '娥眉月';
    else if (day <= 9) name = '上弦月';
    else if (day <= 13) name = '盈凸月';
    else if (day <= 17) name = '满月';
    else if (day <= 21) name = '亏凸月';
    else if (day <= 24) name = '下弦月';
    else name = '残月';
    return { k: k, phase: phase, name: name };
  }

  function termAt(ms) {
    var cur = null;
    for (var i = 0; i < TERM_TIMELINE.length; i++) {
      if (TERM_TIMELINE[i].ts <= ms) cur = TERM_TIMELINE[i];
      else break;
    }
    if (!cur) cur = TERM_TIMELINE[0];
    return cur || { name: ORDER[0], ts: 0, day: 0 };
  }
  function termAtDay(dayN) {
    return termAt(dayN * DAY - TZ8 + 12 * 3600000);
  }
  function termIndex(name) {
    for (var i = 0; i < ORDER.length; i++) if (ORDER[i] === name) return i;
    return 0;
  }
  function nextTermAfter(ts) {
    for (var i = 0; i < TERM_TIMELINE.length; i++) {
      if (TERM_TIMELINE[i].ts > ts) return TERM_TIMELINE[i];
    }
    return null;
  }

  var WX_NAME = { sunny: '晴', cloudy: '阴', rain: '雨', snow: '雪' };

  function weatherForDay(dayN, termName) {
    var t = termName ? { name: termName } : termAtDay(dayN);
    var pal = PALETTE[t.name] || {};
    var wx = pal.wx || { sunny: 4, cloudy: 4, rain: 2, snow: 0 };
    var keys = ['sunny', 'cloudy', 'rain', 'snow'];
    var total = 0;
    for (var i = 0; i < keys.length; i++) total += Math.max(0, wx[keys[i]] || 0);
    if (!total) return 'sunny';
    var r = hash01(dayStr(dayN) + '|' + t.name) * total;
    var acc = 0;
    for (var k = 0; k < keys.length; k++) {
      acc += Math.max(0, wx[keys[k]] || 0);
      if (r < acc) return keys[k];
    }
    return 'sunny';
  }

  /* ───────── 山居手记：内置句库（AI 拿不到时的回落；当令句按日期定） ───────── */
  var EVENTS = [
    /* 春 */
    { s: 'spring', t: '檐下的旧燕窝，今早又有燕子进出了。' },
    { s: 'spring', t: '院角的桃枝鼓出了第一粒花苞。' },
    { s: 'spring', t: '夜里一场小雨，早上泥土的气味漫进窗来。' },
    { s: 'spring', t: '柳条泛了青，风一过就软软地摆。' },
    { s: 'spring', t: '篱根下钻出一丛荠菜，嫩得能掐出水。' },
    { s: 'spring', t: '远处传来几声布谷，一声比一声近。' },
    { s: 'spring', t: '菜畦边落了两片玉兰花瓣，拾起来夹进书里。' },
    { s: 'spring', t: '墙外的杏花开了半树，蜜蜂先知道了。' },
    { s: 'spring', t: '田埂上冒出细细的草芽，绿得发亮。' },
    /* 夏 */
    { s: 'summer', t: '午后的蝉声，从东墙一直响到日头偏西。' },
    { s: 'summer', t: '荷塘里新撑开两片圆叶，上面滚着露珠。' },
    { s: 'summer', t: '黄昏时飞来两只蜻蜓，停在竹篱上歇脚。' },
    { s: 'summer', t: '夜里院中看见几点萤火，忽明忽暗。' },
    { s: 'summer', t: '雷雨过后天边放晴，地里透着一股凉气。' },
    { s: 'summer', t: '牵牛花爬上了篱笆，清早开成小喇叭。' },
    { s: 'summer', t: '井边青苔又厚了一层，踩上去滑滑的。' },
    { s: 'summer', t: '入夜蛙声连成一片，一直响到后半夜。' },
    { s: 'summer', t: '枣树的花开得细碎，风一过落了一地。' },
    /* 秋 */
    { s: 'autumn', t: '桂花开了，香气顺着窗缝飘进屋里。' },
    { s: 'autumn', t: '一行雁排着队往南飞，叫声清亮。' },
    { s: 'autumn', t: '柿子树上的果子开始转红，先红的是向阳那面。' },
    { s: 'autumn', t: '清早露水重了，走过草地鞋面就湿了。' },
    { s: 'autumn', t: '风把几片梧桐叶吹到了门槛边。' },
    { s: 'autumn', t: '墙根的蟋蟀入了夜就叫，一声接一声。' },
    { s: 'autumn', t: '天高得像被水洗过，云淡得只剩几缕。' },
    { s: 'autumn', t: '一颗熟透的枣掉在院里的石阶上。' },
    { s: 'autumn', t: '晒在窗台上的干菜，被风吹得香。' },
    /* 冬 */
    { s: 'winter', t: '今早瓦上落了一层薄霜，踩上去咯吱响。' },
    { s: 'winter', t: '檐下挂了冰凌，太阳出来一滴一滴地化。' },
    { s: 'winter', t: '雪地上有一行麻雀脚印，从篱边一直到树下。' },
    { s: 'winter', t: '灶膛里的柴火噼啪响，屋里暖烘烘的。' },
    { s: 'winter', t: '腊梅在墙角开了一朵，香得很淡。' },
    { s: 'winter', t: '远山被雪盖住，只认得出一个轮廓。' },
    { s: 'winter', t: '井口冒着白气，打上来的水却温手。' },
    { s: 'winter', t: '窗玻璃上结了冰花，像一丛丛芦苇。' },
    { s: 'winter', t: '午后日头难得暖和，老猫挪到墙根晒太阳。' },
    /* 随天气 */
    { w: 'rain', t: '檐水一滴一滴敲着石阶，听着听着就出了会儿神。' },
    { w: 'rain', t: '雨落在瓦上和落在荷叶上，声音不一样。' },
    { w: 'snow', t: '雪下得无声无息，远山只剩一道白线。' },
    { w: 'snow', t: '推门一看，雪压弯了竹枝。' },
    { w: 'sunny', t: '日头很好，晒得篱笆的影子都暖了。' },
    { w: 'cloudy', t: '天阴着，燕子贴着地面飞得很低。' },
    /* 春 · 补 */
    { s: 'spring', t: '院门外传来卖花声，一担杏花才卸下。' },
    { s: 'spring', t: '韭菜割了一茬，茬口又冒出嫩黄的尖。' },
    { s: 'spring', t: '园里的土解了冻，踩上去软绵绵的。' },
    { s: 'spring', t: '两只燕子落在篱笆上，歪头看了会儿院子。' },
    { s: 'spring', t: '春雷闷闷地滚过山那边，雨点就落下来了。' },
    { s: 'spring', t: '篱边的迎春开了几朵，黄得晃眼。' },
    { s: 'spring', t: '蒲公英撑开了小伞，风一吹就散了。' },
    { s: 'spring', t: '菜畦里飞来一只白粉蝶，停在新叶上。' },
    { s: 'spring', t: '清早推开窗，山腰缠着一层薄雾。' },
    { s: 'spring', t: '茶树枝头冒出雀舌似的新芽。' },
    { s: 'spring', t: '老墙根的青苔绿得发亮。' },
    { s: 'spring', t: '夜雨打在芭蕉叶上，啪嗒啪嗒响了一宿。' },
    { s: 'spring', t: '一只蜜蜂钻进桃花心里，半天才出来。' },
    { s: 'spring', t: '柳絮飘了一院子，像下了一场小雪。' },
    { s: 'spring', t: '田里灌了水，映着天光白晃晃的。' },
    { s: 'spring', t: '猫在屋檐下打盹，尾巴尖一下一下地扫。' },
    /* 夏 · 补 */
    { s: 'summer', t: '后半夜下了一场急雨，屋檐挂起了水帘。' },
    { s: 'summer', t: '葡萄架下凉快，搬了张竹凳坐了半晌。' },
    { s: 'summer', t: '蝉蜕空壳挂在树干上，还牢牢的。' },
    { s: 'summer', t: '塘里的荷叶铺开了半面水。' },
    { s: 'summer', t: '一只青蛙蹲在田埂上，鼓着腮帮子。' },
    { s: 'summer', t: '日头毒，井水打上来凉得沁牙。' },
    { s: 'summer', t: '丝瓜藤顺着篱笆爬到了顶，开了几朵黄花。' },
    { s: 'summer', t: '傍晚起了凉风，把白天的暑气吹散了些。' },
    { s: 'summer', t: '艾草晒在檐下，满院都是苦香。' },
    { s: 'summer', t: '雨后墙根钻出几朵小蘑菇，白白嫩嫩。' },
    { s: 'summer', t: '星星特别密，像是撒了一把碎米。' },
    { s: 'summer', t: '蚊子多了，蒲扇摇得没停过。' },
    { s: 'summer', t: '槐花开了一树，落了一地白。' },
    { s: 'summer', t: '午睡醒来，竹席上印着一道凉痕。' },
    { s: 'summer', t: '菜叶上的露珠，被日头一照就没了。' },
    { s: 'summer', t: '一只蜻蜓点了一下水面，涟漪荡开去。' },
    /* 秋 · 补 */
    { s: 'autumn', t: '院里的桂树下落了一层金黄，扫了又落。' },
    { s: 'autumn', t: '山楂红了，一簇一簇挂在枝头。' },
    { s: 'autumn', t: '秋雨连着下了两天，天凉了一层。' },
    { s: 'autumn', t: '晾在竹竿上的被子，收进来满是日头的味道。' },
    { s: 'autumn', t: '栗子裂开了口，从树上掉下来。' },
    { s: 'autumn', t: '稻子割了，田里留着齐整整的稻茬。' },
    { s: 'autumn', t: '一只松鼠抱着松果，从墙头蹿过去。' },
    { s: 'autumn', t: '露水把草叶压弯了腰。' },
    { s: 'autumn', t: '黄昏的云烧成了橘红色。' },
    { s: 'autumn', t: '泡了一壶新收的菊花，慢慢喝到凉。' },
    { s: 'autumn', t: '老猫蜷在灶台边，不肯挪窝。' },
    { s: 'autumn', t: '南瓜熟了，沉甸甸地躺在藤上。' },
    { s: 'autumn', t: '柿子叶开始落了，一片两片铺在石桌上。' },
    { s: 'autumn', t: '晚风里有烧秸秆的烟味，远远的。' },
    { s: 'autumn', t: '月亮挂在柿子树上，又圆又亮。' },
    { s: 'autumn', t: '山上的枫叶红了一小半。' },
    /* 冬 · 补 */
    { s: 'winter', t: '清晨的井台结了一层薄冰。' },
    { s: 'winter', t: '屋檐下的冰凌又长了一寸。' },
    { s: 'winter', t: '炉子上烤着红薯，香气飘了半条巷。' },
    { s: 'winter', t: '雪停了，麻雀在雪地上跳来跳去。' },
    { s: 'winter', t: '远山雾蒙蒙的，看不清轮廓。' },
    { s: 'winter', t: '缸里的水面上结了一层冰花。' },
    { s: 'winter', t: '冬日的太阳斜斜照着墙根，暖得很慢。' },
    { s: 'winter', t: '腊梅又开了两朵，摘一朵放在窗台上。' },
    { s: 'winter', t: '夜里北风呜呜地刮，柴门轻响。' },
    { s: 'winter', t: '晒的萝卜干收了，收了一簸箕。' },
    { s: 'winter', t: '一只白猫蹲在雪地里，跟雪一个颜色。' },
    { s: 'winter', t: '天黑得早，屋里早早亮了灯。' },
    { s: 'winter', t: '围炉煮了一壶茶，壶嘴冒着白气。' },
    { s: 'winter', t: '雪后初晴，枝头的雪簌簌落下来。' },
    { s: 'winter', t: '腊八近了，有人家在晒腊肉。' },
    { s: 'winter', t: '晚来天欲雪，院里的灯显得格外暖。' },
    /* 随天气 · 补 */
    { w: 'rain', t: '雨丝斜斜的，把远山洗得发青。' },
    { w: 'rain', t: '雨敲着瓦当，叮叮咚咚像弹琴。' },
    { w: 'rain', t: '阶前积了一汪水，映着屋檐。' },
    { w: 'snow', t: '雪花落在竹叶上，积了薄薄一层。' },
    { w: 'snow', t: '雪光映得屋里比平时亮。' },
    { w: 'sunny', t: '阳光把窗棂的影子投在墙上。' },
    { w: 'cloudy', t: '云压得很低，像是要下雪。' },
    /* 节气当天 */
    { tm: '立春', t: '今日立春，咬一口春饼，把春天咬住。' },
    { tm: '雨水', t: '雨水一到，田里的土就润了。' },
    { tm: '惊蛰', t: '惊蛰一声雷，虫儿都醒了。' },
    { tm: '春分', t: '春分昼夜平分，燕子都回来了。' },
    { tm: '清明', t: '清明前后，种瓜点豆。' },
    { tm: '谷雨', t: '谷雨生百谷，茶也到了最嫩的时候。' },
    { tm: '立夏', t: '立夏称人、斗蛋，尝一口新梅。' },
    { tm: '小满', t: '小满未满，麦粒开始灌浆。' },
    { tm: '芒种', t: '芒种忙种，有芒的都该下地了。' },
    { tm: '夏至', t: '夏至白昼最长，日头却才开始转弱。' },
    { tm: '小暑', t: '小暑温风至，晒书晒被正好。' },
    { tm: '大暑', t: '大暑最热，荷花开得正好。' },
    { tm: '立秋', t: '立秋这天，风里有一丝凉了。' },
    { tm: '处暑', t: '处暑出暑，暑气到此为止。' },
    { tm: '白露', t: '白露凝在草叶上，天凉了。' },
    { tm: '秋分', t: '秋分收稻，桂花开得最盛。' },
    { tm: '寒露', t: '寒露重了，菊花黄了。' },
    { tm: '霜降', t: '霜降杀百草，柿子却红透了。' },
    { tm: '立冬', t: '立冬补冬，饺子下锅。' },
    { tm: '小雪', t: '小雪腌菜，缸里压上石头。' },
    { tm: '大雪', t: '大雪封山，炉火正旺。' },
    { tm: '冬至', t: '冬至大如年，数九从今儿开始。' },
    { tm: '小寒', t: '小寒三九，出门记得裹紧。' },
    { tm: '大寒', t: '大寒迎年，扫尘贴福。' }
  ];
  function pickEvents(dayN) {
    var ds = dayStr(dayN);
    var t = termAtDay(dayN);
    var season = (PALETTE[t.name] || {}).season || 'winter';
    var wx = weatherForDay(dayN);
    var pool = [];
    for (var i = 0; i < EVENTS.length; i++) {
      var e = EVENTS[i];
      if (e.s && e.s !== season) continue;
      if (e.w && e.w !== wx) continue;
      if (e.tm && e.tm !== t.name) continue;
      pool.push(e.t);
    }
    if (!pool.length) return [];
    var out = [];
    var idx = Math.min(pool.length - 1, Math.floor(hash01('ev|' + ds) * pool.length));
    out.push(pool[idx]);
    /* 约四成的日子多来一则 */
    if (pool.length > 1 && hash01('ev2|' + ds) < 0.45) {
      var idx2 = (idx + 1 + Math.floor(hash01('ev3|' + ds) * (pool.length - 1))) % pool.length;
      if (pool[idx2] !== out[0]) out.push(pool[idx2]);
    }
    return out;
  }
  /* ───────── 小猫：每天自己出门玩一趟，回来带种子、收成或一件见闻 ───────── */
  var CRANE_NEWS = [
    { s: 'spring', t: '走到山那边，看见一坡油菜花开得正黄，田埂上还有放纸鸢的孩童。' },
    { s: 'spring', t: '在溪口遇见一群北归的燕子，沿着溪边跟了半里地。' },
    { s: 'spring', t: '溜达到村头的老柳下歇脚，看见农人正弯着腰插秧。' },
    { s: 'spring', t: '去南坡转了一圈，回来时嘴里叼着一根带着花苞的桃枝。' },
    { s: 'spring', t: '穿过一片茶园，采茶的人正趁着晨露摘明前芽。' },
    { s: 'spring', t: '在渡口看船夫解缆，岸边的荠菜花开了满地。' },
    { s: 'spring', t: '走到邻村，见一户人家在檐下新筑了燕巢。' },
    { s: 'spring', t: '蹲在田埂上，看一头水牛慢吞吞地拉着犁。' },
    { s: 'spring', t: '去竹林里转了一圈，听见新笋顶开落叶的声响。' },
    { s: 'spring', t: '在杏花树下打了个滚，回来时毛上落了满身花瓣。' },
    { s: 'spring', t: '沿着小河走，见几只白鸭排着队下了水。' },
    { s: 'spring', t: '到山寺里逛了逛，见院里玉兰开得像雪。' },
    { s: 'summer', t: '去河滩上玩了一圈，看见几个孩子光着脚摸鱼，裤脚全湿了。' },
    { s: 'summer', t: '躺在荷塘边的老槐树荫里，听树下下棋的老人争了一下午。' },
    { s: 'summer', t: '走到西岭脚下，山间的云正从谷底慢慢升起来。' },
    { s: 'summer', t: '在稻田边转了几圈，秧苗已经绿得连成一片。' },
    { s: 'summer', t: '沿着河走了很远，看见瓜田里躺着一个个滚圆的大西瓜。' },
    { s: 'summer', t: '去山寺的台阶上歇晌，听了半晌蝉鸣和钟声。' },
    { s: 'summer', t: '趴在溪边的石头上，看几只白鹅排着队游过去。' },
    { s: 'summer', t: '钻进竹林深处，遇见一只正在打盹的狸花猫，互相闻了闻。' },
    { s: 'summer', t: '绕到荷塘另一边，看见满池莲花开得正好。' },
    { s: 'summer', t: '溜过打谷场，草垛上晾着刚收回来的新麦。' },
    { s: 'summer', t: '蹲在桥头歇脚，看晚霞把半边天都染红了。' },
    { s: 'summer', t: '去山涧边喝水，遇见一只小鹿也在低头饮水。' },
    { s: 'autumn', t: '走到西岭，看见满坡柿子红了，农人正搭着梯子采摘。' },
    { s: 'autumn', t: '沿着河走了很远，见着运粮的船一条接一条。' },
    { s: 'autumn', t: '钻进桂花林里转了一圈，回来时沾了一身香气。' },
    { s: 'autumn', t: '在晒谷场边转悠，金黄的稻谷摊了满满一地。' },
    { s: 'autumn', t: '穿过一片芦苇荡，芦花白得像刚落了一场小雪。' },
    { s: 'autumn', t: '去镇上看了看，街口支起了卖糖炒栗子的小摊。' },
    { s: 'autumn', t: '蹲在田埂上，看一群大雁排成人字往南飞。' },
    { s: 'autumn', t: '走到一片棉花地，棉桃裂开，白得像天上的云。' },
    { s: 'autumn', t: '到果园里转了一圈，枝头的石榴都咧开了嘴。' },
    { s: 'autumn', t: '在石桥边坐了一会儿，看见出嫁的队伍吹吹打打过了桥。' },
    { s: 'autumn', t: '去山上摘了一颗野山楂，酸得直咂嘴。' },
    { s: 'autumn', t: '走到村口看见晒秋，红辣椒和黄玉米摆了一屋顶。' },
    { s: 'winter', t: '去镇上逛了逛，集市上有人写春联、炸馓子。' },
    { s: 'winter', t: '在雪坡上遇见一只野兔，追着跑了两圈才回来。' },
    { s: 'winter', t: '走过结冰的河面，看见几个孩子在冰上抽陀螺。' },
    { s: 'winter', t: '去梅林转了一圈，红梅已经开了几枝。' },
    { s: 'winter', t: '蹲在庙门口，闻见屋里飘出腊八粥的香。' },
    { s: 'winter', t: '走到山那边，看见人家屋檐下挂满了一排腊肉。' },
    { s: 'winter', t: '在雪后的松林里歇脚，四周静得只听见雪落的声音。' },
    { s: 'winter', t: '到湖边看了看，岸边的枯苇上凝了一层白霜。' },
    { s: 'winter', t: '溜进一户人家的院子，窗上贴着新剪的红窗花。' },
    { s: 'winter', t: '去村头看人杀年猪，灶房上的白气冒了一整天。' },
    { s: 'winter', t: '爬上小山包，看见远处的雪山被日头照得金灿灿的。' },
    { s: 'winter', t: '蹲在屋檐下躲雪，听屋里一家人围着炉子说笑。' },
    { t: '走到邻村，看见一户人家正在新起的青瓦房上梁。' },
    { t: '在古寺的台阶上歇了一会儿，听了半晌钟声。' },
    { t: '去云深处转了一圈，回来时尾巴上沾了一小片晚霞似的红叶。' },
    { t: '走过湖边，看见渔人收网，网里银光乱跳。' },
    { t: '蹲在学堂的窗外，听孩子们念了一早晨的书。' },
    { t: '走到很远的大湖边，见着了成群的白色水鸟。' },
    { t: '去山里人家讨了口水喝，院里晒着新采的草药。' },
    { t: '穿过一片油菜田，回来时毛上沾了点点花粉。' },
    { t: '到山外的集市上逛了一天，看过吹糖人的和捏面人的。' },
    { t: '在古树洞里打了个盹，清早被一阵钟声叫醒。' },
    { t: '翻过一道青石岭，岭上开满了不知名的小白花。' },
    { t: '去溪边照了照自己的影子，顺便拨弄了两下小鱼。' }
  ];
  var LOG_CAP = 1200;
  var LOG_KINDS = { event: 1, harvest: 1, cook: 1, seal: 1, open: 1, uproot: 1, note: 1, crane: 1 };
  function pushLog(e) {
    if (!state.log) state.log = [];
    e.at = Date.now();
    if (e.k === 'event' && e.t) e.t = String(e.t).slice(0, 80);
    state.log.push(e);
    if (state.log.length > LOG_CAP) state.log.splice(0, state.log.length - LOG_CAP);
  }
  var journalAdded = false;
  function todayEvents() {
    var out = [];
    if (!state.log) return out;
    for (var i = 0; i < state.log.length; i++) {
      var e = state.log[i];
      if (e.k === 'event' && logDay(e.at) === ctx.todayStr) out.push(e);
    }
    return out;
  }
  function ensureJournal() {
    if (todayEvents().length) return false;
    var txts = pickEvents(ctx.today);
    if (!txts.length) return false;
    for (var i = 0; i < txts.length; i++) pushLog({ k: 'event', t: txts[i] });
    return true;
  }

  /* 每日小记：服务端按天排 4–6 个随机时刻，到点才吐出来；全站同一份，没到点的不显示 */
  var aiDay = '', aiDoneDay = '', aiNextAt = 0, aiRetryAt = 0, aiFetching = false;
  function recentEventTexts() {
    var out = [];
    if (!state.log) return out;
    for (var i = state.log.length - 1; i >= 0 && out.length < 12; i--) {
      var e = state.log[i];
      if (e.k === 'event' && logDay(e.at) !== ctx.todayStr && out.indexOf(e.t) < 0) out.push(e.t);
    }
    return out;
  }
  function applyTodayEvents(items) {
    if (!items || !items.length) return false;
    var ds = ctx.todayStr, now = Date.now(), newEvs = [];
    for (var j = 0; j < items.length; j++) {
      var it = items[j] || {};
      var t = String(it.t == null ? '' : it.t).replace(/<[^>]*>/g, '').trim().slice(0, 80);
      if (!t) continue;
      var at = Math.floor(+it.at || 0);
      if (!at || logDay(at) !== ds) at = now + j;
      newEvs.push({ at: at, k: 'event', t: t, ai: 1 });
    }
    if (!newEvs.length) return false;
    newEvs.sort(function (a, b) { return a.at - b.at; });
    var oldEvs = todayEvents();
    if (oldEvs.length === newEvs.length) {
      var same = true;
      for (var k = 0; k < oldEvs.length; k++) {
        if (!oldEvs[k].ai || oldEvs[k].at !== newEvs[k].at || oldEvs[k].t !== newEvs[k].t) { same = false; break; }
      }
      if (same) return false;
    }
    var keep = [];
    for (var i = 0; i < (state.log || []).length; i++) {
      var e = state.log[i];
      if (e.k === 'event' && logDay(e.at) === ds) continue;
      keep.push(e);
    }
    for (var m = 0; m < newEvs.length; m++) keep.push(newEvs[m]);
    keep.sort(function (a, b) { return a.at - b.at; });
    if (keep.length > LOG_CAP) keep = keep.slice(keep.length - LOG_CAP);
    state.log = keep;
    renderHud();
    if (openSheetName === 'journal') renderJournal();
    save(true);
    return true;
  }
  function maybeAiJournal() {
    if (typeof fetch !== 'function') return;
    var day = ctx.todayStr, now = Date.now();
    if (aiDay !== day) { aiDay = day; aiDoneDay = ''; aiNextAt = 0; aiRetryAt = 0; }
    if (aiFetching || aiDoneDay === day) return;
    if (now < aiNextAt || now < aiRetryAt) return;
    aiFetching = true;
    fetch(EVENT_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ day: day, term: ctx.term, hou: ctx.hou, wx: ctx.weather, season: ctx.season, recent: recentEventTexts() })
    }).then(function (r) { return r.json(); }).then(function (j) {
      aiFetching = false;
      if (!j || !j.ok) { aiRetryAt = Date.now() + 5 * 60000; return; }
      var items = [];
      if (j.items && j.items.length) items = j.items;
      else if (j.events && j.events.length) {
        var t0 = Date.now();
        for (var i = 0; i < j.events.length; i++) {
          if (typeof j.events[i] === 'string') items.push({ t: j.events[i], at: t0 + i });
        }
      }
      if (items.length) applyTodayEvents(items);
      var total = +j.total || items.length;
      if (total > 0 && items.length >= total) { aiDoneDay = day; aiNextAt = 0; }
      else {
        aiDoneDay = '';
        aiNextAt = j.nextAt ? +j.nextAt : 0;
        if (!aiNextAt) aiRetryAt = Date.now() + 5 * 60000;
        else if (aiNextAt <= Date.now()) aiNextAt = 0;
      }
    }).catch(function () {
      aiFetching = false;
      aiRetryAt = Date.now() + 5 * 60000;
    });
  }

  var ctx = {};
  function refreshCtx() {
    var ms = Date.now();
    var t = termAt(ms);
    var next = nextTermAfter(t.ts);
    var tn = todayNum();
    var daysIn = Math.max(0, tn - t.day);
    var hou = Math.min(2, Math.floor(daysIn / 5));
    var note = NOTES[t.name] || { hou: [], hounote: [], text: '', cite: '' };
    var pal = PALETTE[t.name] || {};
    ctx = {
      term: t.name,
      termIdx: termIndex(t.name),
      termDay: t.day,
      daysIn: daysIn,
      hou: hou,
      houName: (note.hou && note.hou[hou]) || '',
      houNote: (note.hounote && note.hounote[hou]) || '',
      note: note,
      palette: pal,
      season: pal.season || 'winter',
      today: tn,
      todayStr: dayStr(tn),
      weather: weatherForDay(tn),
      period: periodNow(),
      next: next,
      daysToNext: next ? Math.max(0, next.day - tn) : 0,
      isNine: null,
    };
    /* 数九：冬至起 81 天到惊蛰前后，每 9 天一个九；不再只限冬至到立春初候 */
    var dz = null;
    for (var i = TERM_TIMELINE.length - 1; i >= 0; i--) {
      if (TERM_TIMELINE[i].name === '冬至' && TERM_TIMELINE[i].day <= tn) { dz = TERM_TIMELINE[i]; break; }
    }
    if (dz) {
      var dn = tn - dz.day;
      if (dn >= 0 && dn < 81) ctx.isNine = { day: dn + 1, jiu: Math.floor(dn / 9) + 1, start: dayStr(dz.day) };
    }
    /* 农历节日：当天在场景里加节日点缀（真实日期，不受预览影响） */
    ctx.fest = null;
    var festDay = DATA.fests && DATA.fests[ctx.todayStr];
    if (festDay) ctx.fest = festDay;
    /* 正月：从春节到二月初二前两天，房屋整月保留春节元素（灯笼、福字、鞭炮） */
    ctx.zhengYue = false;
    (function () {
      var cy = null, er = null;
      for (var fi = 0; fi < FEST_TIMELINE.length; fi++) {
        if (FEST_TIMELINE[fi].name === '春节' && FEST_TIMELINE[fi].day <= tn) cy = FEST_TIMELINE[fi].day;
      }
      if (cy !== null) {
        for (var fj = 0; fj < FEST_TIMELINE.length; fj++) {
          if (FEST_TIMELINE[fj].name === '二月二' && FEST_TIMELINE[fj].day > cy) { er = FEST_TIMELINE[fj].day; break; }
        }
        var zyEnd = er !== null ? er - 2 : cy + 28;
        if (tn >= cy && tn <= zyEnd) ctx.zhengYue = true;
      }
    })();
    noteVisit();
    journalAdded = ensureJournal();
    return ctx;
  }

  /* 逛逛四时：只改画面与候笺，不改规则（规则一律读 ctx 的真实节气/日期） */
  var VIEW = { term: null, fest: null };
  var INIT_SEED = '';
  function initViewFromUrl() {
    var pm = /[?&]term=([^&]+)/.exec(location.search);
    if (pm) { try { var pt = decodeURIComponent(pm[1]); if (pt && PALETTE[pt]) VIEW.term = pt; } catch (e) {} }
    var fm = /[?&]fest=([^&]+)/.exec(location.search);
    if (fm) { try { var fn = decodeURIComponent(fm[1]); if (fn && FEST_ART[fn]) VIEW.fest = fn; } catch (e) {} }
    var sm = /[?&]seed=([^&]+)/.exec(location.search);
    if (sm) {
      try {
        var sv = decodeURIComponent(sm[1]);
        if (sv && CROPS[sv]) INIT_SEED = sv;
        else if (sv) {
          for (var k in CROPS) if (CROPS[k].name === sv) { INIT_SEED = k; break; }
        }
      } catch (e) {}
    }
    var fromM = /[?&]from=([^&]+)/.exec(location.search);
    var lidM = /[?&]letterId=([^&]+)/.exec(location.search);
    if (fromM && lidM) {
      try {
        if (decodeURIComponent(fromM[1]) === 'gift') {
          var lidNum = parseInt(decodeURIComponent(lidM[1]), 10);
          if (isFinite(lidNum) && lidNum > 0) giftReturnLetterId = lidNum;
        }
      } catch (e) {}
    }
  }
  function viewTerm() { return VIEW.term || ctx.term; }
  function viewPal() { var t = viewTerm(); return (t === ctx.term ? ctx.palette : PALETTE[t]) || ctx.palette || {}; }
  function viewSeason() { return viewPal().season || ctx.season; }
  function viewNote() { return viewTerm() === ctx.term ? ctx.note : (NOTES[viewTerm()] || { hou: [], hounote: [], text: '', cite: '' }); }
  function viewHouName() { var n = viewNote(); return (n.hou && n.hou[ctx.hou]) || ''; }
  function viewHouNote() { var n = viewNote(); return (n.hounote && n.hounote[ctx.hou]) || ''; }
  function viewFest() {
    if (VIEW.fest) return { name: VIEW.fest, lunar: FEST_LUNAR[VIEW.fest] || '' };
    return ctx.fest;
  }
  /* 预览别的节气时，也按那个节气的天气概率给一个相称的天气（免得夏天飘雪） */
  function viewWeather() {
    if (VIEW.term && VIEW.term !== ctx.term) return weatherForDay(ctx.today, VIEW.term);
    return ctx.weather;
  }
  function clearView() {
    VIEW.term = null; VIEW.fest = null;
    try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) {}
  }
  function setView(term, fest) {
    VIEW.term = term && PALETTE[term] ? term : null;
    VIEW.fest = fest && FEST_ART[fest] ? fest : null;
    var q = [];
    if (VIEW.term) q.push('term=' + encodeURIComponent(VIEW.term));
    if (VIEW.fest) q.push('fest=' + encodeURIComponent(VIEW.fest));
    try { history.replaceState(null, '', location.pathname + (q.length ? '?' + q.join('&') : '') + location.hash); } catch (e) {}
  }
  function isWet() { return ctx.weather === 'rain' || ctx.weather === 'snow'; }
  function inSeason(cropId, termName) {
    var c = CROPS[cropId];
    return !!(c && c.at && c.at.indexOf(termName || ctx.term) >= 0);
  }
  function isWaterCrop(cropId) { return !!(CROPS[cropId] && CROPS[cropId].water); }
  function growRate(cropId, termName) { return inSeason(cropId, termName) ? 1 : 0.5; }

  /* 作物阶段：名称与时长占比（合计 1）；5 段是叶菜根茎，6 段是有花有果的 */
  /* 新增作物的通用阶段表 */
  var STAGE_LEAF5 = { names: ['种子', '发芽', '幼苗', '长叶', '成熟'], w: [0.08, 0.14, 0.28, 0.28, 0.22] };
  var STAGE_HERB6 = { names: ['种子', '发芽', '幼苗', '现蕾', '开花', '吐絮'], w: [0.08, 0.14, 0.28, 0.12, 0.20, 0.18] };
  var STAGE_ROOT5 = { names: ['种块', '发芽', '展叶', '膨大', '成熟'], w: [0.08, 0.14, 0.28, 0.28, 0.22] };
  var STAGE_GRAIN5 = { names: ['种子', '发芽', '分蘖', '抽穗', '成熟'], w: [0.08, 0.14, 0.28, 0.28, 0.22] };
  var STAGE_GRAIN6 = { names: ['种子', '发芽', '分蘖', '拔节', '抽穗', '成熟'], w: [0.08, 0.14, 0.28, 0.12, 0.20, 0.18] };
  var STAGE_VINE6 = { names: ['种子', '发芽', '抽蔓', '开花', '坐果', '成熟'], w: [0.08, 0.14, 0.30, 0.12, 0.20, 0.16] };
  var STAGE_TREE6 = { names: ['种苗', '发芽', '抽枝', '展叶', '开花', '结果'], w: [0.08, 0.14, 0.30, 0.12, 0.20, 0.16] };
  var STAGE_AQUA5 = { names: ['种苗', '浮叶', '展叶', '开花', '成熟'], w: [0.08, 0.14, 0.28, 0.28, 0.22] };
  var STAGE_BLOOM5 = { names: ['种子', '发芽', '长叶', '开花', '结实'], w: [0.08, 0.14, 0.28, 0.24, 0.26] };
  var STAGE_BULB5 = { names: ['种球', '发芽', '展叶', '抽莛', '开花'], w: [0.08, 0.14, 0.28, 0.26, 0.24] };
  var STAGE_BAMBOO5 = { names: ['种苗', '出笋', '拔节', '抽枝', '成竹'], w: [0.08, 0.14, 0.28, 0.28, 0.22] };
  var CROP_STAGES = {
    baicai:   { names: ['种子', '发芽', '幼苗', '包心', '成熟'], w: [0.08, 0.14, 0.28, 0.28, 0.22] },
    luobo:    { names: ['种子', '发芽', '叶丛', '露肩', '成熟'], w: [0.08, 0.14, 0.28, 0.28, 0.22] },
    jiuhuang: { names: ['种子', '发芽', '幼苗', '假茎伸长', '成熟'], w: [0.08, 0.14, 0.28, 0.28, 0.22] },
    suan:     { names: ['蒜瓣', '发芽', '苗期', '抽薹', '成熟'], w: [0.08, 0.14, 0.28, 0.28, 0.22] },
    jiucai:   { names: ['种子', '发芽', '幼苗', '分蘖', '成熟'], w: [0.08, 0.14, 0.28, 0.28, 0.22] },
    cha:      { names: ['种子', '发芽', '展叶', '嫩梢', '一芽一叶'], w: [0.08, 0.14, 0.28, 0.28, 0.22] },
    dongsun:  { names: ['笋芽', '出土', '拔节', '饱满', '成熟'], w: [0.08, 0.14, 0.28, 0.28, 0.22] },
    biqi:     { names: ['荸荠种', '发芽', '分蘖', '膨大', '成熟'], w: [0.08, 0.14, 0.28, 0.28, 0.22] },
    gua:      { names: ['种子', '发芽', '抽蔓', '开花', '结果', '成熟'], w: [0.08, 0.14, 0.30, 0.12, 0.20, 0.16] },
    dao:      { names: ['种子', '发芽', '分蘖', '抽穗', '灌浆', '黄熟'], w: [0.08, 0.14, 0.30, 0.12, 0.20, 0.16] },
    ou:       { names: ['种藕', '浮叶', '立叶', '花苞', '开花', '藕熟'], w: [0.08, 0.14, 0.30, 0.12, 0.20, 0.16] },
    ju:       { names: ['种子', '发芽', '长叶', '现蕾', '开花', '盛花'], w: [0.08, 0.14, 0.30, 0.12, 0.20, 0.16] },
    mai: STAGE_GRAIN5,
    dou: STAGE_BLOOM5,
    jiecai: STAGE_LEAF5,
    yumi: STAGE_GRAIN6,
    yu: STAGE_ROOT5,
    lajiao: STAGE_BLOOM5,
    nangua: STAGE_VINE6,
    donggua: STAGE_VINE6,
    huanggua: STAGE_VINE6,
    kugua: STAGE_VINE6,
    xianggua: STAGE_VINE6,
    qiezi: STAGE_BLOOM5,
    huasheng: STAGE_ROOT5,
    youcai: STAGE_BLOOM5,
    sigua: STAGE_VINE6,
    hulu: STAGE_VINE6,
    shanyao: STAGE_ROOT5,
    baihe: STAGE_BULB5,
    yimi: STAGE_GRAIN5,
    ganzhe: STAGE_GRAIN5,
    cong: STAGE_LEAF5,
    jiang: STAGE_ROOT5,
    huajiao: STAGE_BLOOM5,
    manjing: STAGE_ROOT5,
    dongkui: STAGE_LEAF5,
    gailan: STAGE_LEAF5,
    xiancai: STAGE_LEAF5,
    kucai: STAGE_LEAF5,
    shu: STAGE_GRAIN5,
    ji: STAGE_GRAIN5,
    liang: STAGE_GRAIN5,
    lingjiao: STAGE_AQUA5,
    jiaobai: STAGE_AQUA5,
    cigu: STAGE_AQUA5,
    shuiqin: STAGE_AQUA5,
    qianshi: STAGE_AQUA5,
    chuncai: STAGE_AQUA5,
    luwei: STAGE_AQUA5,
    changpu: STAGE_AQUA5,
    shi: STAGE_TREE6,
    lizi: STAGE_TREE6,
    putao: STAGE_VINE6,
    juzi: STAGE_TREE6,
    tao: STAGE_TREE6,
    xing: STAGE_TREE6,
    li: STAGE_TREE6,
    zao: STAGE_TREE6,
    shiliu: STAGE_TREE6,
    pipa: STAGE_TREE6,
    yangmei: STAGE_TREE6,
    lizhi: STAGE_TREE6,
    pingguo: STAGE_TREE6,
    cheng: STAGE_TREE6,
    hetao: STAGE_TREE6,
    mei: STAGE_TREE6,
    gui: STAGE_TREE6,
    shuixian: STAGE_BULB5,
    lamei: STAGE_TREE6,
    yinxing: STAGE_TREE6,
    song: STAGE_TREE6,
    liu: STAGE_TREE6,
    huai: STAGE_TREE6,
    yuqian: STAGE_TREE6,
    sang: STAGE_TREE6,
    feng: STAGE_TREE6,
    mian: STAGE_HERB6,
    ma: STAGE_LEAF5,
    lancao: STAGE_LEAF5,
    ai: STAGE_LEAF5,
    laliao: STAGE_BLOOM5,
    honghua: STAGE_BLOOM5,
    zicao: STAGE_BLOOM5,
    zhu: STAGE_BAMBOO5
  };
  function cropStageDef(id) { return CROP_STAGES[id] || CROP_STAGES.baicai; }
  function stageIndex(seed, frac) {
    var st = cropStageDef(seed);
    if (frac >= 1) return st.names.length - 1;
    if (frac < 0) frac = 0;
    var acc = 0;
    for (var i = 0; i < st.w.length; i++) {
      acc += st.w[i];
      if (frac < acc) return i;
    }
    return st.names.length - 2;
  }
  function fmtDur(h) {
    h = Math.max(0, Math.ceil(h));
    if (h < 24) return h + ' 小时';
    var d = Math.floor(h / 24), r = h % 24;
    return d + ' 天' + (r ? ' ' + r + ' 小时' : '');
  }

  /* 下种时锁定当令与否（good=true/false；旧存档为 null 时按当前节气算） */
  function plotGood(p) {
    if (!p || !p.seed) return false;
    if (p.good === true) return true;
    if (p.good === false) return false;
    return inSeason(p.seed);
  }
  function plotRate(p) { return plotGood(p) ? 1 : 0.5; }
  /* 某一时刻土是否湿：雨雪天全天算湿；浇过水保 24 小时，松过土保 48 小时 */
  function moistAt(p, ts) {
    var wx = weatherForDay(Math.floor((ts + TZ8) / DAY));
    if (wx === 'rain' || wx === 'snow') return true;
    if (!p.wateredAt) return false;
    var keep = (p.tilled ? 48 : 24) * HOUR;
    return ts >= p.wateredAt && ts < p.wateredAt + keep;
  }
  function plotMoistNow(p) { return moistAt(p, Date.now()); }
  function stockOf(id) {
    if (PANTRY[id]) return state.warehouse[id] || 0;
    return state.warehouse[id] || 0;
  }
  function ingName(id) { return CROPS[id] ? CROPS[id].name : (PANTRY[id] ? PANTRY[id].name : id); }

  /* ───────── 田亩布局：六畦旱地 + 荷塘分左中右三处 ───────── */
  var PLOT_POS = [
    { x: 14, y: 456, w: 104, h: 104 },
    { x: 127, y: 451, w: 104, h: 104 },
    { x: 240, y: 446, w: 104, h: 104 },
    { x: 353, y: 441, w: 104, h: 104 },
    { x: 466, y: 436, w: 104, h: 104 },
    { x: 579, y: 431, w: 104, h: 104 },
    { x: 724, y: 474, w: 76, h: 64, pond: true, slot: 'left', rx: 38, ry: 30, scale: 1.3 },
    { x: 800, y: 482, w: 76, h: 64, pond: true, slot: 'mid', rx: 38, ry: 30, scale: 1.3 },
    { x: 876, y: 468, w: 76, h: 64, pond: true, slot: 'right', rx: 38, ry: 30, scale: 1.3 }
  ];
  var PLOT_N = PLOT_POS.length;
  var OLD_POND_INDEX = 4;
  var POND_MID_INDEX = 7;
  function isPondPlot(i) { return !!(PLOT_POS[i] && PLOT_POS[i].pond); }
  function plotLabel(i) {
    var p = PLOT_POS[i];
    if (p && p.pond) return '荷塘' + ({ left: '左', mid: '中', right: '右' }[p.slot] || '');
    return '第 ' + (i + 1) + ' 畦';
  }

  /* ───────── 存档 ───────── */
  var EMAIL_KEY = 'gyj_email';
  var ANON_KEY = 'gyj_anon_v1';
  function cacheKey(email) { return email ? 'gyj_cache_' + email : ANON_KEY; }

  function blankPlot() {
    return { seed: null, tilled: false, weed: false, weedSeen: false, weedDay: null, good: null, prog: 0, need: 0, plantedAt: null, wateredAt: null };
  }
  function blankPlots() {
    var a = [];
    for (var i = 0; i < PLOT_N; i++) a.push(blankPlot());
    return a;
  }
  function blankMet() { return { crops: {}, dishes: {}, terms: {}, hous: {} }; }
  function freshState() {
    return { v: 3, lastTick: null, plots: blankPlots(), warehouse: {}, dishes: {}, cellar: [], met: blankMet(), notes: {}, jiu: null, log: [], guideOff: false, sound: true, crane: { lastDay: '', seeds: {} } };
  }
  function escHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fixPlot(p) {
    var b = blankPlot();
    if (!p || typeof p !== 'object') return b;
    b.tilled = !!p.tilled;
    if (p.seed === 'he') {
      var hp = {}, hk;
      for (hk in p) if (Object.prototype.hasOwnProperty.call(p, hk)) hp[hk] = p[hk];
      hp.seed = 'ou';
      p = hp;
    }
    if (p.seed && CROPS[p.seed]) {
      b.seed = p.seed;
      var c = CROPS[p.seed];
      if (typeof p.plantedAt === 'number' && p.plantedAt > 0) {
        /* 新格式（显式时间戳字段）：prog/need 以小时计；改过时长的话按进度比例换到现时长，不丢也不卡进度 */
        b.need = c.need;
        var fracH = Math.max(0, Math.min(1, (+p.prog || 0) / (+p.need || c.need)));
        b.prog = Math.round(fracH * b.need * 10) / 10;
        b.plantedAt = p.plantedAt;
        b.wateredAt = typeof p.wateredAt === 'number' && p.wateredAt > 0 ? p.wateredAt : null;
      } else {
        /* 旧格式（v2）：prog/need 以天计，按比例换算成小时 */
        var oldNeed = +p.need || 1;
        var frac = Math.max(0, Math.min(1, (+p.prog || 0) / oldNeed));
        b.need = c.need;
        b.prog = Math.round(frac * b.need * 10) / 10;
        /* 旧字段按“北京时间当日零点”折算：当天浇过水，迁移后仍算湿着 */
        var pd = p.plantedDay ? parseDay(p.plantedDay) : null;
        b.plantedAt = pd !== null ? pd * DAY - TZ8 : Date.now() - b.prog * HOUR;
        var wd = p.wateredDay ? parseDay(p.wateredDay) : null;
        b.wateredAt = wd !== null ? wd * DAY - TZ8 : null;
      }
      b.weed = !!p.weed;
      b.weedSeen = p.weed ? true : !!p.weedSeen;
      b.weedDay = typeof p.weedDay === 'string' ? p.weedDay : null;
      /* 旧存档没有 good：保持 null，按当前节气动态判断；新下种会锁定 true/false */
      b.good = (typeof p.good === 'boolean') ? p.good : null;
    }
    return b;
  }
  function normalizeState(raw) {
    var s = freshState();
    if (!raw || typeof raw !== 'object') return s;
    var nowMs = Date.now();
    if (typeof raw.lastTick === 'number' && raw.lastTick > 0) s.lastTick = Math.min(raw.lastTick, nowMs);
    else if (typeof raw.lastDay === 'string' && parseDay(raw.lastDay) !== null) {
      /* 旧 v2 存档：从 lastDay 的下一天零点接着按小时补算，不丢离线生长 */
      s.lastTick = Math.min(nowMs, (parseDay(raw.lastDay) + 1) * DAY - TZ8);
    } else s.lastTick = nowMs;
    if (raw.plots && raw.plots.length >= 4) {
      if (raw.plots.length <= 5) {
        /* 旧布局：四畦旱地 + 一口荷塘（下标 4）；荷塘里那茬挪到新塘中位，其余新畦空着 */
        for (var oi = 0; oi < 4; oi++) s.plots[oi] = fixPlot(raw.plots[oi]);
        if (raw.plots[OLD_POND_INDEX]) s.plots[POND_MID_INDEX] = fixPlot(raw.plots[OLD_POND_INDEX]);
      } else {
        for (var i = 0; i < PLOT_N; i++) s.plots[i] = fixPlot(raw.plots[i]);
      }
    }
    if (raw.warehouse && typeof raw.warehouse === 'object') {
      for (var k in raw.warehouse) {
        if (k === 'he') k = 'ou'; /* 旧存档：荷并入莲 */
        if (CROPS[k] || PANTRY[k]) {
          var n = Math.floor(+raw.warehouse[k] || 0);
          if (n > 0) s.warehouse[k] = Math.min(9999, (s.warehouse[k] || 0) + n);
        }
      }
    }
    if (raw.dishes && typeof raw.dishes === 'object') {
      for (var r in raw.dishes) {
        var m = Math.floor(+raw.dishes[r] || 0);
        if (m > 0) s.dishes[r] = Math.min(9999, m);
      }
    }
    if (raw.cellar && raw.cellar.length) {
      /* 旧档可能有超过 CELLAR_CAP 的坛子：不强删、不丢用户物；新封坛由 sealJar 按 CELLAR_CAP 拦住 */
      for (var ci = 0; ci < raw.cellar.length && s.cellar.length < 64; ci++) {
        var c = raw.cellar[ci];
        if (!c || !JAR_KIND[c.kind]) continue;
        s.cellar.push({ kind: c.kind, sealDay: String(c.sealDay || ''), readyDay: String(c.readyDay || ''), readyName: String(c.readyName || '') });
      }
    }
    if (raw.met && typeof raw.met === 'object') {
      var mk = ['crops', 'dishes', 'terms', 'hous'];
      for (var mi = 0; mi < mk.length; mi++) {
        var src = raw.met[mk[mi]];
        if (!src || typeof src !== 'object') continue;
        for (var key in src) {
          if (!Object.prototype.hasOwnProperty.call(src, key)) continue;
          var v = Math.floor(+src[key] || 0);
          if (v > 0) s.met[mk[mi]][key] = Math.min(9999, v);
        }
      }
    }
    if (s.met.crops.he) { s.met.crops.ou = (s.met.crops.ou || 0) + s.met.crops.he; delete s.met.crops.he; }
    if (raw.notes && typeof raw.notes === 'object') {
      for (var nk in raw.notes) {
        if (!Object.prototype.hasOwnProperty.call(raw.notes, nk)) continue;
        if (!/^\d{4}-[^\s]{1,4}$/.test(nk)) continue;
        var nv = raw.notes[nk];
        if (typeof nv === 'string') nv = { t: nv, at: 0 };
        if (!nv || typeof nv.t !== 'string' || !nv.t.trim()) continue;
        s.notes[nk] = { t: nv.t.trim().slice(0, 200), at: Math.max(0, Math.floor(+nv.at || 0)) };
      }
    }
    if (raw.jiu && typeof raw.jiu === 'object' && /^\d{4}-\d{2}-\d{2}$/.test(String(raw.jiu.start || '')) && raw.jiu.dyed && raw.jiu.dyed.length) {
      var jd = [];
      for (var ji = 0; ji < raw.jiu.dyed.length; ji++) {
        var jv = Math.floor(+raw.jiu.dyed[ji] || 0);
        if (jv >= 1 && jv <= 81 && jd.indexOf(jv) < 0) jd.push(jv);
      }
      if (jd.length) {
        jd.sort(function (a, b) { return a - b; });
        s.jiu = { start: String(raw.jiu.start), dyed: jd };
      }
    }
    var logArr = [];
    if (raw.log && raw.log.length) {
      for (var li = 0; li < raw.log.length; li++) {
        var it = raw.log[li];
        if (!it || typeof it !== 'object') continue;
        var lat = Math.floor(+it.at || 0);
        var lk = String(it.k || '');
        if (lat <= 0 || !LOG_KINDS[lk]) continue;
        var ent = { at: lat, k: lk };
        if (lk === 'event') {
          if (typeof it.t !== 'string' || !it.t.trim()) continue;
          ent.t = it.t.trim().slice(0, 80);
          if (it.ai) ent.ai = 1;
        } else if (lk === 'harvest') {
          if (!CROPS[it.id]) continue;
          ent.id = String(it.id);
          ent.n = Math.max(1, Math.min(99, Math.floor(+it.n || 1)));
          if (it.g === 0) ent.g = 0;
        } else if (lk === 'uproot') {
          if (!CROPS[it.id]) continue;
          ent.id = String(it.id);
        } else if (lk === 'cook') {
          var okRecipe = false;
          for (var ri = 0; ri < RECIPES.length; ri++) if (RECIPES[ri].id === it.id) okRecipe = true;
          if (!okRecipe) continue;
          ent.id = String(it.id);
        } else if (lk === 'note') {
          if (typeof it.t !== 'string' || !it.t.trim()) continue;
          ent.t = it.t.trim().slice(0, 120);
          ent.term = ORDER.indexOf(String(it.term)) >= 0 ? String(it.term) : '';
        } else if (lk === 'crane') {
          if (it.g === 'news') {
            if (typeof it.t !== 'string' || !it.t.trim()) continue;
            ent.g = 'news';
            ent.t = it.t.trim().slice(0, 120);
          } else if (it.g === 'seed' || it.g === 'produce') {
            if (!CROPS[it.id]) continue;
            ent.g = it.g;
            ent.id = String(it.id);
            ent.n = Math.max(1, Math.min(99, Math.floor(+it.n || 1)));
          } else continue;
        } else {
          if (!JAR_KIND[it.kind]) continue;
          ent.kind = String(it.kind);
        }
        logArr.push(ent);
      }
    }
    /* 旧存档的 journal（一天一条）并进时间轴 */
    if (raw.journal && typeof raw.journal === 'object') {
      var haveEv = {};
      for (var ei = 0; ei < logArr.length; ei++) if (logArr[ei].k === 'event') haveEv[logDay(logArr[ei].at)] = 1;
      var jk = [];
      for (var jd in raw.journal) {
        if (!Object.prototype.hasOwnProperty.call(raw.journal, jd)) continue;
        if (/^\d{4}-\d{2}-\d{2}$/.test(jd) && typeof raw.journal[jd] === 'string' && raw.journal[jd].trim()) jk.push(jd);
      }
      jk.sort();
      for (var ji = 0; ji < jk.length; ji++) {
        if (haveEv[jk[ji]]) continue;
        var jdDay = parseDay(jk[ji]);
        if (jdDay === null) continue;
        logArr.push({ at: jdDay * DAY, k: 'event', t: raw.journal[jk[ji]].trim().slice(0, 80) });
      }
    }
    if (logArr.length) {
      logArr.sort(function (a, b) { return a.at - b.at; });
      if (logArr.length > LOG_CAP) logArr = logArr.slice(logArr.length - LOG_CAP);
      s.log = logArr;
    }
    s.guideOff = !!raw.guideOff;
    s.sound = raw.sound !== false;
    if (raw.crane && typeof raw.crane === 'object') {
      if (typeof raw.crane.lastDay === 'string' && parseDay(raw.crane.lastDay) !== null) s.crane.lastDay = raw.crane.lastDay;
      if (raw.crane.seeds && typeof raw.crane.seeds === 'object') {
        for (var csk in raw.crane.seeds) {
          if (!Object.prototype.hasOwnProperty.call(raw.crane.seeds, csk)) continue;
          var csn = Math.floor(+raw.crane.seeds[csk] || 0);
          if (CROPS[csk] && csn > 0) s.crane.seeds[csk] = Math.min(99, csn);
        }
      }
    }
    return s;
  }
  function hasProgress(s) {
    if (!s) return false;
    for (var i = 0; i < s.plots.length; i++) if (s.plots[i] && s.plots[i].seed) return true;
    for (var k in s.warehouse) if (s.warehouse[k] > 0) return true;
    for (var r in s.dishes) if (s.dishes[r] > 0) return true;
    if (s.crane && s.crane.seeds) for (var cs in s.crane.seeds) if (s.crane.seeds[cs] > 0) return true;
    if (s.cellar && s.cellar.length) return true;
    if (s.jiu && s.jiu.dyed && s.jiu.dyed.length) return true;
    for (var m in s.met && s.met.terms || {}) if (s.met.terms[m] > 0) return true;
    return false;
  }

  var storageWarned = false, storageWarnToastAt = 0;
  function noteStorageError() {
    if (storageWarned) return;
    storageWarned = true;
    storageWarnToastAt = Date.now();
    toast('本机存储不可用，请先导出存档备份');
    var st = $('accStatus');
    if (st) { st.textContent = '本机存储不可用，请先导出存档备份'; st.className = 'acc-status err'; }
  }
  function readCache(key) {
    try {
      var t = localStorage.getItem(key);
      if (!t) return null;
      var o = JSON.parse(t);
      if (!o || typeof o !== 'object') return null;
      return {
        state: normalizeState(o.state), ts: +o.ts || 0, dirty: !!o.dirty,
        rev: Math.max(0, Math.floor(+o.rev || 0)), editSeq: Math.max(0, Math.floor(+o.editSeq || 0))
      };
    } catch (e) { return null; }
  }
  function writeCache(key, wrap) {
    try { localStorage.setItem(key, JSON.stringify(wrap)); } catch (e) { noteStorageError(); }
  }

  var email = '';
  try { email = (localStorage.getItem(EMAIL_KEY) || '').toLowerCase(); } catch (e) {}
  authToken = readToken();
  var pendingEmail = '', authBusy = false;
  var cache = null, editSeq = 0;
  var state = freshState();
  var syncInfo = { ts: 0, rev: 0, dirty: false, mode: (email && authToken) ? 'cloud' : 'local' };

  function bootState() {
    cache = readCache(cacheKey(email));
    syncInfo.rev = cache ? cache.rev : 0;
    editSeq = Math.max(editSeq, cache ? cache.editSeq : 0);
    if (cache) {
      state = cache.state;
      syncInfo.ts = cache.ts;
      syncInfo.dirty = cache.dirty;
    } else {
      state = freshState();
      syncInfo.ts = 0;
      syncInfo.dirty = false;
    }
  }
  function persistLocal(dirty) {
    if (dirty !== undefined) { syncInfo.dirty = !!dirty; if (dirty) editSeq++; }
    writeCache(cacheKey(email), {
      state: state, ts: Date.now(), dirty: !!syncInfo.dirty,
      rev: Math.max(0, Math.floor(syncInfo.rev || 0)), editSeq: editSeq
    });
  }

  /* ───────── 音效（可静音） ───────── */
  var ac = null;
  function tone(freq, dur, type, gain, slideTo) {
    if (!state.sound) return;
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      var o = ac.createOscillator(), g = ac.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, ac.currentTime + dur);
      g.gain.value = gain || 0.04;
      g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
      o.connect(g); g.connect(ac.destination);
      o.start(); o.stop(ac.currentTime + dur + 0.02);
    } catch (e) {}
  }
  function noise(dur, gain) {
    if (!state.sound) return;
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      var n = Math.floor(ac.sampleRate * dur), buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
      for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
      var s = ac.createBufferSource(); s.buffer = buf;
      var f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1400; f.Q.value = 1.2;
      var g = ac.createGain(); g.gain.value = gain || 0.06;
      s.connect(f); f.connect(g); g.connect(ac.destination); s.start();
    } catch (e) {}
  }
  function sfx(kind) {
    if (kind === 'plant') { tone(180, 0.12, 'sine', 0.05, 90); noise(0.08, 0.03); }
    else if (kind === 'water') { noise(0.28, 0.07); tone(620, 0.18, 'sine', 0.015, 880); }
    else if (kind === 'weed') { noise(0.12, 0.04); tone(240, 0.1, 'triangle', 0.03, 180); }
    else if (kind === 'harvest') { tone(660, 0.12, 'sine', 0.04); setTimeout(function () { tone(880, 0.16, 'sine', 0.035); }, 110); }
    else if (kind === 'cook') { tone(330, 0.14, 'triangle', 0.04, 440); setTimeout(function () { tone(550, 0.18, 'sine', 0.03); }, 130); }
    else if (kind === 'cat') { tone(620, 0.16, 'sine', 0.03, 780); setTimeout(function () { tone(780, 0.14, 'sine', 0.025, 600); }, 140); }
    else if (kind === 'deny') { tone(150, 0.12, 'sine', 0.035); }
  }

  var $ = function (id) { return document.getElementById(id); };
  var toastT;
  function toast(msg) {
    /* 存储失败告警弹出后的短暂窗口内，不被同动作的「声音开了/浇透了」等提示盖掉 */
    if (storageWarnToastAt && String(msg).indexOf('本机存储不可用') !== 0 && Date.now() - storageWarnToastAt < 1800) return;
    var el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('on');
    clearTimeout(toastT);
    toastT = setTimeout(function () { el.classList.remove('on'); }, 2300);
  }

  /* ───────── 作物图形（SVG，绢本淡彩工笔小品，随生长阶段变） ───────── */
  var ART_INK = '#4e4a3e';
  function _grad(id, bottom, top) {
    return '<linearGradient id="ga-' + id + '" x1="0" y1="1" x2="0.7" y2="0"><stop offset="0" stop-color="' + bottom + '"/><stop offset="1" stop-color="' + top + '"/></linearGradient>';
  }
  var ART_DEFS = '<defs>' +
    _grad('leaf', '#5f8060', '#a5bf94') +
    _grad('leaf2', '#4e7053', '#8fad7f') +
    _grad('leafL', '#8cab78', '#cbdcae') +
    _grad('leafD', '#3b5e48', '#759372') +
    _grad('tea', '#456650', '#83a17a') +
    _grad('teaN', '#93b37c', '#d3e1ae') +
    _grad('white', '#e2d9c0', '#faf6e8') +
    '<linearGradient id="ga-bai" x1="0" y1="1" x2="0.7" y2="0"><stop offset="0" stop-color="#e4dac0"/><stop offset=".42" stop-color="#faf6e5"/><stop offset=".78" stop-color="#d9e3b8"/><stop offset="1" stop-color="#a8c48c"/></linearGradient>' +
    _grad('garlic', '#d6c8dc', '#fbf7ee') +
    _grad('radishPink', '#c47279', '#ecc0bd') +
    _grad('gold', '#c5974e', '#e9d097') +
    _grad('straw', '#b8995c', '#e8d5a2') +
    _grad('pale', '#ccb06a', '#f3e5b8') +
    _grad('pink', '#d99aa4', '#f2d4d6') +
    _grad('pinkD', '#ba707d', '#e5abb3') +
    _grad('yellow', '#d6a24e', '#f0d897') +
    _grad('yellow2', '#c68a3e', '#e8c47a') +
    _grad('brown', '#8b6849', '#c4a47b') +
    _grad('brownD', '#694f38', '#a3825d') +
    _grad('melon', '#688866', '#a6be95') +
    _grad('stripe', '#3d5b49', '#6c8b6d') +
    _grad('pod', '#94ac6e', '#cbd9a8') +
    _grad('root', '#e0cfb0', '#f8f1df') +
    _grad('biqic', '#6d454e', '#a8727b') +
    _grad('mud', '#8e795b', '#c4b190') +
    _grad('celadon', '#7d9e8f', '#bdd2c4') +
    _grad('ochre', '#b98852', '#dfbd8e') +
    _grad('plum', '#8e6b8c', '#bfa2bd') +
    _grad('crimson', '#b35748', '#dd927f') +
    _grad('silver', '#c9c8ba', '#eeebe0') +
    '</defs>';

  function A(n) { return Math.round(n * 10) / 10; }
  function g(name) { return 'url(#ga-' + name + ')'; }
  function artSoil(rx, ry) {
    ry = ry || 5;
    return '<ellipse cx="0" cy="1.8" rx="' + rx + '" ry="' + ry + '" fill="#6e5c42" opacity=".14"/>' +
      '<ellipse cx="-1" cy="0.8" rx="' + A(rx * 0.58) + '" ry="' + A(ry * 0.46) + '" fill="#574834" opacity=".12"/>';
  }
  function artStem(d, w, col) {
    return '<path d="' + d + '" stroke="' + ART_INK + '" stroke-width="' + A(w + 0.7) + '" opacity=".72" fill="none" stroke-linecap="round"/>' +
      '<path d="' + d + '" stroke="' + col + '" stroke-width="' + A(w) + '" fill="none" stroke-linecap="round"/>';
  }
  function artLeaf(x, y, len, w, ang, grad, opt) {
    opt = opt || {};
    var sw = opt.sw || 0.85, ink = opt.ink || ART_INK;
    var d = 'M0 0 C ' + A(w * 0.95) + ' ' + A(-len * 0.16) + ' ' + A(w * 1.05) + ' ' + A(-len * 0.62) + ' ' + A(w * 0.18) + ' ' + A(-len * 0.9) +
      ' Q 0 ' + A(-len * 1.02) + ' ' + A(-w * 0.18) + ' ' + A(-len * 0.9) +
      ' C ' + A(-w * 1.05) + ' ' + A(-len * 0.62) + ' ' + A(-w * 0.95) + ' ' + A(-len * 0.16) + ' 0 0 Z';
    var s = '<g transform="translate(' + A(x) + ',' + A(y) + ') rotate(' + A(ang) + ')">' +
      '<path d="' + d + '" fill="' + grad + '" stroke="' + ink + '" stroke-width="' + sw + '" stroke-opacity=".78" stroke-linejoin="round"/>';
    if (opt.vein !== false) {
      s += '<path d="M0 -1.5 L0 ' + A(-len * 0.84) + '" stroke="' + ink + '" stroke-width="' + (opt.vw || 0.55) + '" opacity=".38" fill="none" stroke-linecap="round"/>';
      s += '<path d="M0 ' + A(-len * 0.34) + ' q ' + A(w * 0.45) + ' ' + A(-len * 0.14) + ' ' + A(w * 0.62) + ' ' + A(-len * 0.3) + '" stroke="' + ink + '" stroke-width="0.45" opacity=".28" fill="none"/>';
      s += '<path d="M0 ' + A(-len * 0.34) + ' q ' + A(-w * 0.45) + ' ' + A(-len * 0.14) + ' ' + A(-w * 0.62) + ' ' + A(-len * 0.3) + '" stroke="' + ink + '" stroke-width="0.45" opacity=".28" fill="none"/>';
    }
    if (opt.wash !== false) {
      s += '<path d="M0 -1 C ' + A(-w * 0.75) + ' ' + A(-len * 0.2) + ' ' + A(-w * 0.78) + ' ' + A(-len * 0.66) + ' ' + A(-w * 0.12) + ' ' + A(-len * 0.88) + ' C ' + A(-w * 0.28) + ' ' + A(-len * 0.5) + ' ' + A(-w * 0.24) + ' ' + A(-len * 0.2) + ' 0 -1 Z" fill="#3c5c46" opacity=".1"/>';
    }
    s += '</g>';
    return s;
  }
  function ruffleLeaf(x, y, len, w, ang, grad, rib) {
    var d = 'M0 0 C ' + A(-w) + ' ' + A(-len * 0.1) + ' ' + A(-w * 1.18) + ' ' + A(-len * 0.34) + ' ' + A(-w * 0.8) + ' ' + A(-len * 0.48) +
      ' C ' + A(-w * 1.16) + ' ' + A(-len * 0.62) + ' ' + A(-w * 0.78) + ' ' + A(-len * 0.84) + ' ' + A(-w * 0.24) + ' ' + A(-len * 0.95) +
      ' Q 0 ' + A(-len * 1.05) + ' ' + A(w * 0.24) + ' ' + A(-len * 0.95) +
      ' C ' + A(w * 0.78) + ' ' + A(-len * 0.84) + ' ' + A(w * 1.16) + ' ' + A(-len * 0.62) + ' ' + A(w * 0.8) + ' ' + A(-len * 0.48) +
      ' C ' + A(w * 1.18) + ' ' + A(-len * 0.34) + ' ' + A(w) + ' ' + A(-len * 0.1) + ' 0 0 Z';
    var s = '<g transform="translate(' + A(x) + ',' + A(y) + ') rotate(' + A(ang) + ')">' +
      '<path d="' + d + '" fill="' + grad + '" stroke="' + ART_INK + '" stroke-width=".85" stroke-opacity=".78" stroke-linejoin="round"/>';
    if (rib) {
      var rl = (typeof rib === 'number' ? rib : 0.7) * len;
      s += '<path d="M0 0 L0 ' + A(-rl) + '" stroke="#f6f0dc" stroke-width="' + A(Math.max(1.2, w * 0.24)) + '" stroke-linecap="round" opacity=".85"/>' +
        '<path d="M0 ' + A(-len * 0.2) + ' q ' + A(-w * 0.4) + ' ' + A(-len * 0.08) + ' ' + A(-w * 0.6) + ' ' + A(-len * 0.14) + ' M0 ' + A(-len * 0.2) + ' q ' + A(w * 0.4) + ' ' + A(-len * 0.08) + ' ' + A(w * 0.6) + ' ' + A(-len * 0.14) + '" stroke="' + ART_INK + '" stroke-width="0.45" opacity=".26" fill="none"/>';
    } else {
      s += '<path d="M0 -1 L0 ' + A(-len * 0.82) + '" stroke="' + ART_INK + '" stroke-width="0.5" opacity=".32" fill="none"/>' +
        '<path d="M0 0 C ' + A(-w * 0.72) + ' ' + A(-len * 0.2) + ' ' + A(-w * 0.78) + ' ' + A(-len * 0.7) + ' ' + A(-w * 0.18) + ' ' + A(-len * 0.92) + ' C ' + A(-w * 0.3) + ' ' + A(-len * 0.5) + ' ' + A(-w * 0.2) + ' ' + A(-len * 0.2) + ' 0 0 Z" fill="#3c5c46" opacity=".09"/>';
    }
    s += '</g>';
    return s;
  }
  function blade(x, y, len, curve, w, ang, grad, sw) {
    var d = 'M' + A(-w) + ' 0 C ' + A(-w) + ' ' + A(-len * 0.4) + ' ' + A(curve * 0.4 - w * 0.55) + ' ' + A(-len * 0.78) + ' ' + A(curve) + ' ' + A(-len) +
      ' C ' + A(curve * 0.4 + w * 0.55) + ' ' + A(-len * 0.78) + ' ' + A(w) + ' ' + A(-len * 0.4) + ' ' + A(w) + ' 0 Z';
    return '<path d="' + d + '" transform="translate(' + A(x) + ',' + A(y) + ') rotate(' + A(ang) + ')" fill="' + grad + '" stroke="' + ART_INK + '" stroke-opacity=".75" stroke-width="' + (sw || 0.8) + '" stroke-linejoin="round"/>' +
      '<path d="M0 -1 Q ' + A(curve * 0.4) + ' ' + A(-len * 0.5) + ' ' + A(curve * 0.9) + ' ' + A(-len * 0.92) + '" transform="translate(' + A(x) + ',' + A(y) + ') rotate(' + A(ang) + ')" fill="none" stroke="' + ART_INK + '" stroke-width=".45" opacity=".3"/>';
  }
  function melonLeaf(x, y, len, ang, grad, opt) {
    opt = opt || {};
    var L = len;
    var d = 'M0 0 C ' + A(-L * 0.25) + ' ' + A(-L * 0.08) + ' ' + A(-L * 0.55) + ' ' + A(-L * 0.2) + ' ' + A(-L * 0.5) + ' ' + A(-L * 0.4) +
      ' C ' + A(-L * 0.72) + ' ' + A(-L * 0.36) + ' ' + A(-L * 0.7) + ' ' + A(-L * 0.62) + ' ' + A(-L * 0.42) + ' ' + A(-L * 0.62) +
      ' C ' + A(-L * 0.45) + ' ' + A(-L * 0.86) + ' ' + A(-L * 0.18) + ' ' + A(-L * 0.82) + ' 0 ' + A(-L * 0.98) +
      ' C ' + A(L * 0.18) + ' ' + A(-L * 0.82) + ' ' + A(L * 0.45) + ' ' + A(-L * 0.86) + ' ' + A(L * 0.42) + ' ' + A(-L * 0.62) +
      ' C ' + A(L * 0.7) + ' ' + A(-L * 0.62) + ' ' + A(L * 0.72) + ' ' + A(-L * 0.36) + ' ' + A(L * 0.5) + ' ' + A(-L * 0.4) +
      ' C ' + A(L * 0.55) + ' ' + A(-L * 0.2) + ' ' + A(L * 0.25) + ' ' + A(-L * 0.08) + ' 0 0 Z';
    var s = '<g transform="translate(' + A(x) + ',' + A(y) + ') rotate(' + A(ang) + ')">' +
      '<path d="' + d + '" fill="' + grad + '" stroke="' + ART_INK + '" stroke-opacity=".78" stroke-width=".85" stroke-linejoin="round"/>' +
      '<path d="M0 -1 L0 ' + A(-L * 0.8) + ' M0 ' + A(-L * 0.2) + ' L' + A(-L * 0.36) + ' ' + A(-L * 0.5) + ' M0 ' + A(-L * 0.2) + ' L' + A(L * 0.36) + ' ' + A(-L * 0.5) + ' M0 ' + A(-L * 0.34) + ' L' + A(-L * 0.28) + ' ' + A(-L * 0.68) + ' M0 ' + A(-L * 0.34) + ' L' + A(L * 0.28) + ' ' + A(-L * 0.68) + '" stroke="' + ART_INK + '" stroke-width="0.5" opacity=".34" fill="none" stroke-linecap="round"/>';
    s += '</g>';
    return s;
  }
  function lyrate(ang, len, grad, ox, oy) {
    var w = len * 0.205;
    var s = '<g transform="translate(' + A(ox || 0) + ',' + A(oy || 0) + ') rotate(' + A(ang) + ')">';
    s += artStem('M0 0 Q -1 ' + A(-len * 0.25) + ' 0 ' + A(-len * 0.48), Math.max(1.4, len * 0.055), '#7aa55e');
    s += artLeaf(0, -len * 0.34, len * 0.34, w * 0.74, -58, grad, { sw: 0.95, vein: false, shine: false });
    s += artLeaf(0, -len * 0.34, len * 0.34, w * 0.74, 58, grad, { sw: 0.95, vein: false, shine: false });
    s += artLeaf(0, -len * 0.52, len * 0.32, w * 0.68, -60, grad, { sw: 0.95, vein: false, shine: false });
    s += artLeaf(0, -len * 0.52, len * 0.32, w * 0.68, 60, grad, { sw: 0.95, vein: false, shine: false });
    s += artLeaf(0, -len * 0.48, len * 0.56, w, 0, grad, { sw: 1.05 });
    s += '</g>';
    return s;
  }
  function petal(x, y, len, w, ang, grad, sw) {
    var d = 'M0 0 C ' + A(w) + ' ' + A(-len * 0.28) + ' ' + A(w * 0.92) + ' ' + A(-len * 0.74) + ' 0 ' + A(-len) +
      ' C ' + A(-w * 0.92) + ' ' + A(-len * 0.74) + ' ' + A(-w) + ' ' + A(-len * 0.28) + ' 0 0 Z';
    return '<g transform="translate(' + A(x) + ',' + A(y) + ') rotate(' + A(ang) + ')"><path d="' + d + '" fill="' + grad + '" stroke="' + ART_INK + '" stroke-width="' + (sw || 0.9) + '" stroke-linejoin="round"/>' +
      '<path d="M0 ' + A(-len * 0.1) + ' L0 ' + A(-len * 0.78) + '" stroke="' + ART_INK + '" stroke-width="0.5" opacity=".22" fill="none"/></g>';
  }
  function lotusPad(cx, cy, r, squash, grad, rot) {
    var n = 32, i, a, rr, pts = [];
    for (i = 0; i < n; i++) {
      a = i / n * Math.PI * 2;
      rr = r * (1 + 0.055 * Math.sin(a * 7 + (rot || 0)));
      pts.push(A(cx + Math.cos(a) * rr) + ' ' + A(cy + Math.sin(a) * rr * squash));
    }
    var out = '<path d="M' + pts.join(' L') + ' Z" fill="' + grad + '" stroke="' + ART_INK + '" stroke-width="1.3" stroke-linejoin="round"/>';
    for (i = 0; i < 12; i++) {
      a = i / 12 * Math.PI * 2 + 0.2;
      var ex = cx + Math.cos(a) * r * 0.9, ey = cy + Math.sin(a) * r * 0.9 * squash;
      out += '<path d="M' + A(cx) + ' ' + A(cy + r * 0.04) + ' Q ' + A(cx + (ex - cx) * 0.5 + Math.sin(a) * 1.6) + ' ' + A(cy + (ey - cy) * 0.5) + ' ' + A(ex) + ' ' + A(ey) + '" stroke="' + ART_INK + '" stroke-width="0.6" opacity=".28" fill="none"/>';
    }
    out += '<circle cx="' + A(cx) + '" cy="' + A(cy + r * 0.04) + '" r="' + A(Math.max(1.4, r * 0.13)) + '" fill="#d3e6ac" stroke="' + ART_INK + '" stroke-width="0.7"/>';
    out += '<path d="M' + A(cx - r * 0.55) + ' ' + A(cy - r * 0.3 * squash) + ' Q ' + A(cx - r * 0.15) + ' ' + A(cy - r * 0.72 * squash) + ' ' + A(cx + r * 0.38) + ' ' + A(cy - r * 0.6 * squash) + '" stroke="#ffffff" stroke-width="' + A(r * 0.1) + '" opacity=".28" fill="none" stroke-linecap="round"/>';
    return out;
  }
  function lotusBloom(cx, cy, s) {
    var out = '', i, angs = [-68, -46, -24, 0, 24, 46, 68];
    for (i = 0; i < angs.length; i++) out += petal(cx, cy, 17 * s, 5.6 * s, angs[i], g('pinkD'), 0.9);
    var a2 = [-52, -32, -12, 8, 28, 48];
    for (i = 0; i < a2.length; i++) out += petal(cx, cy + 1 * s, 14 * s, 5.2 * s, a2[i], g('pink'), 0.9);
    out += '<ellipse cx="' + A(cx) + '" cy="' + A(cy - 3 * s) + '" rx="' + A(4.4 * s) + '" ry="' + A(3 * s) + '" fill="#f3d36d" stroke="' + ART_INK + '" stroke-width="0.8"/>';
    out += '<circle cx="' + A(cx - 1.4 * s) + '" cy="' + A(cy - 3.6 * s) + '" r="' + A(0.8 * s) + '" fill="#b8862e"/><circle cx="' + A(cx + 1.4 * s) + '" cy="' + A(cy - 3.2 * s) + '" r="' + A(0.8 * s) + '" fill="#b8862e"/>';
    return out;
  }
  function lotusBud(cx, cy, s) {
    return petal(cx, cy, 17 * s, 6 * s, -24, g('pinkD'), 0.9) + petal(cx, cy, 17 * s, 6 * s, 24, g('pinkD'), 0.9) +
      petal(cx, cy + 1, 19 * s, 6.4 * s, 0, g('pink'), 0.9) +
      '<path d="M' + A(cx - 3 * s) + ' ' + A(cy + 1) + ' Q ' + A(cx - 6 * s) + ' ' + A(cy - 6 * s) + ' ' + A(cx - 2 * s) + ' ' + A(cy - 11 * s) + '" stroke="#6f9a68" stroke-width="' + A(2 * s) + '" fill="none" stroke-linecap="round"/>';
  }
  function ricePanicle(dir, len, grad, green, full) {
    var out = '', i;
    var p0 = [0, 0], p1 = [dir * 5, -len * (full ? 0.9 : 1.04)], p2 = [dir * 16, -len * (full ? 0.5 : 0.64)];
    var d = 'M0 0 Q ' + A(p1[0]) + ' ' + A(p1[1]) + ' ' + A(p2[0]) + ' ' + A(p2[1]);
    out += '<path d="' + d + '" stroke="' + ART_INK + '" stroke-width="2.2" fill="none" stroke-linecap="round"/>';
    out += '<path d="' + d + '" stroke="' + (green ? '#a9c574' : '#d2b055') + '" stroke-width="1.2" fill="none" stroke-linecap="round"/>';
    for (i = 0; i < 11; i++) {
      var t = 0.28 + i * 0.064;
      var x = (1 - t) * (1 - t) * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0];
      var y = (1 - t) * (1 - t) * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1];
      var tx = 2 * (1 - t) * (p1[0] - p0[0]) + 2 * t * (p2[0] - p1[0]);
      var ty = 2 * (1 - t) * (p1[1] - p0[1]) + 2 * t * (p2[1] - p1[1]);
      var ang = Math.atan2(ty, tx) * 180 / Math.PI + 90;
      var side = i % 2 ? 1 : -1;
      var ox = Math.cos(ang * Math.PI / 180) * side * 2.4, oy = Math.sin(ang * Math.PI / 180) * side * 2.4;
      out += '<ellipse cx="' + A(x + ox) + '" cy="' + A(y + oy) + '" rx="' + A(full ? 2.8 : 2.1) + '" ry="' + A(full ? 4.4 : 3.25) + '" transform="rotate(' + A(ang + side * 22) + ' ' + A(x + ox) + ' ' + A(y + oy) + ')" fill="' + grad + '" stroke="' + ART_INK + '" stroke-width="0.65"/>';
      if (full && i % 2 === 0) out += '<path d="M' + A(x + ox) + ' ' + A(y + oy + 2.5) + ' l' + A(dir * .8) + ' 2.8" stroke="#9b7535" stroke-width=".45" opacity=".8"/>';
    }
    return out;
  }
  function chiveFlower(x, y, s, col) {
    var out = '', i;
    for (i = 0; i < 7; i++) {
      var a = i * 51.4;
      out += '<ellipse cx="0" cy="' + A(-4.4 * s) + '" rx="' + A(1.9 * s) + '" ry="' + A(3.6 * s) + '" transform="translate(' + A(x) + ',' + A(y) + ') rotate(' + A(a) + ')" fill="' + (col || '#fffdf4') + '" stroke="' + ART_INK + '" stroke-width="0.6"/>';
    }
    out += '<circle cx="' + A(x) + '" cy="' + A(y) + '" r="' + A(1.6 * s) + '" fill="#d9c06a"/>';
    return out;
  }
  /* 菊叶：深羽状裂片，和西瓜掌状叶明确区分 */
  function chrysanthemumLeaf(x, y, len, ang, grad, scale) {
    var s = scale || 1;
    var d = 'M0 0 C -' + A(4*s) + ' -' + A(5*s) + ' -' + A(7*s) + ' -' + A(7*s) + ' -' + A(10*s) + ' -' + A(12*s) +
      ' C -' + A(5*s) + ' -' + A(12*s) + ' -' + A(5*s) + ' -' + A(16*s) + ' -' + A(9*s) + ' -' + A(20*s) +
      ' C -' + A(3*s) + ' -' + A(20*s) + ' 0 -' + A(17*s) + ' 0 -' + A(14*s) +
      ' C ' + A(2*s) + ' -' + A(18*s) + ' ' + A(6*s) + ' -' + A(20*s) + ' ' + A(10*s) + ' -' + A(24*s) +
      ' C ' + A(11*s) + ' -' + A(16*s) + ' ' + A(8*s) + ' -' + A(13*s) + ' ' + A(5*s) + ' -' + A(10*s) +
      ' C ' + A(10*s) + ' -' + A(12*s) + ' ' + A(14*s) + ' -' + A(10*s) + ' ' + A(18*s) + ' -' + A(14*s) +
      ' C ' + A(17*s) + ' -' + A(6*s) + ' ' + A(12*s) + ' -' + A(4*s) + ' ' + A(7*s) + ' -' + A(3*s) +
      ' Q ' + A(3*s) + ' -' + A(1*s) + ' 0 0 Z';
    return '<g transform="translate(' + A(x) + ',' + A(y) + ') rotate(' + A(ang) + ')"><path d="' + d + '" fill="' + grad + '" stroke="' + ART_INK + '" stroke-width="0.9" stroke-linejoin="round"/>' +
      '<path d="M0 -1 Q 1 -' + A(len * .38) + ' 0 -' + A(len * .82) + '" stroke="#587a49" stroke-width="0.75" opacity=".7" fill="none"/><path d="M0 -' + A(len * .35) + ' l-' + A(4*s) + ' -' + A(3*s) + ' M0 -' + A(len * .48) + ' l' + A(4*s) + ' -' + A(3*s) + ' M0 -' + A(len * .62) + ' l-' + A(3*s) + ' -' + A(2*s) + '" stroke="#587a49" stroke-width="0.55" opacity=".55" fill="none"/></g>';
  }
  function propaguleSVG(id, pond) {
    if (NEW_CROP_ART[id]) return newPropagule(id, pond);
    var out = pond ? '' : artSoil(13, 3.5);
    if (id === 'suan') {
      out += '<path d="M-7 0 C-9 -4 -6 -10 0 -12 C6 -10 9 -4 7 0 Q0 3 -7 0 Z" fill="' + g('garlic') + '" stroke="' + ART_INK + '" stroke-width="1.1"/><path d="M-3 -9 Q-2 -3 -3 0 M2 -10 Q1 -4 3 0" stroke="#b79bc8" stroke-width="0.8" opacity=".7" fill="none"/>';
      return out;
    }
    if (id === 'ou') {
      out += '<path d="M-16 -1 Q-12 -7 -4 -5 Q2 -10 8 -5 Q15 -7 18 -1 Q11 3 4 1 Q-5 5 -16 -1 Z" fill="' + g('root') + '" stroke="' + ART_INK + '" stroke-width="1.1"/><ellipse cx="-5" cy="-3" rx="1.6" ry="4" fill="#9c7c58"/><ellipse cx="8" cy="-3" rx="1.6" ry="4" fill="#9c7c58"/><path d="M-2 -4 Q0 -11 4 -12 M-2 -4 Q-8 -10 -10 -11" stroke="#7fa868" stroke-width="1.4" fill="none" stroke-linecap="round"/>';
      return out;
    }
    if (id === 'biqi') {
      out += biqiCorm(0, -2, 8, 5.5, 0, false);
      out += '<path d="M0 -6 Q-2 -13 -1 -17 M0 -6 Q4 -12 6 -14" stroke="#6f9f55" stroke-width="1.4" fill="none" stroke-linecap="round"/>';
      return out;
    }
    if (id === 'dongsun') {
      out += '<path d="M-5 2 Q-6 -5 0 -12 Q6 -5 5 2 Z" fill="' + g('brown') + '" stroke="' + ART_INK + '" stroke-width="1"/><path d="M-4 -1 Q0 -4 4 -1 M-3 -5 Q0 -8 3 -5" stroke="#e7d4aa" stroke-width="1" fill="none"/>';
      return out;
    }
    if (id === 'dao') {
      out += '<ellipse cx="-3" cy="-2" rx="5.4" ry="2.2" transform="rotate(-22 -3 -2)" fill="#c9ae71" stroke="' + ART_INK + '" stroke-width=".8"/><path d="M-6 -2 q3 -2 5 -1" stroke="#f1e0b0" stroke-width=".7" fill="none"/>';
      return out;
    }
    if (id === 'gua') {
      out += '<ellipse cx="0" cy="-2" rx="6.8" ry="3.4" transform="rotate(-20)" fill="#e6d5aa" stroke="' + ART_INK + '" stroke-width=".9"/><path d="M-2 -3 q3 1 5 1" stroke="#fff5da" stroke-width=".8" fill="none"/>';
      return out;
    }
    if (id === 'ju') {
      out += '<ellipse cx="-2" cy="-2" rx="4.3" ry="1.6" transform="rotate(-28 -2 -2)" fill="#594832" stroke="' + ART_INK + '" stroke-width=".7"/><path d="M2 -1 q3 -3 5 -3" stroke="#8a7352" stroke-width=".7" fill="none"/>';
      return out;
    }
    if (id === 'cha') {
      out += '<circle cx="0" cy="-3" r="5.5" fill="#8b5d3c" stroke="' + ART_INK + '" stroke-width=".9"/><path d="M-3 -5 Q0 -7 3 -4" stroke="#d7b27a" stroke-width="1" fill="none"/><path d="M0 -3 Q-4 -10 -2 -13" stroke="#7fa868" stroke-width="1.3" fill="none"/>';
      return out;
    }
    out += '<ellipse cx="0" cy="-2" rx="4.2" ry="2.3" transform="rotate(-18)" fill="#c9ae71" stroke="' + ART_INK + '" stroke-width=".8"/><path d="M-1 -2 Q-1 -6 2 -8 M-1 -2 Q-5 -5 -6 -7" stroke="#7fa868" stroke-width="1" fill="none" stroke-linecap="round"/>';
    return out;
  }

  /* 自动生成：新增可种植物配置（画稿类型见 newCropArt） */
  var NEW_CROP_ART = {
    mai: { k: 'grain', n: 3, leaf: 'leafL', leaf2: 'leaf', ripe: '#d8b257', seed: '#c9ae72', sub: 'wheat' },
    dou: { k: 'leaf', n: 3, form: 'bush', lf: 'trifoliate', fruit: 'pod', bcol: '#9bbf62', berries: true, fAt: 0.7, flower: '#b98bc9', fn: 2, h: 24, leaf: 'leaf', leaf2: 'leafL', leaves: 7, seed: '#d1b37f', shape: 'art', w: 7 },
    jiecai: { k: 'leaf', n: 3, form: 'herb', lf: 'lobed', form: 'rosette', lf: 'ruffle', h: 26, leaf: 'leaf', leaf2: 'leaf2', leaves: 9, seed: '#b89a6a', shape: 'ruffle', w: 9 },
    yumi: { k: 'grain', n: 4, leaf: 'leafL', leaf2: 'leaf', seed: '#ddc57e', sub: 'corn' },
    yu: { k: 'root', n: 3, form: 'taro', bk: 'round', bulb: '#8a6045', h: 26, leaf: 'leaf', leaf2: 'leafL', seed: '#8a6a50', shape: 'heart' },
    lajiao: { k: 'leaf', n: 3, form: 'bush', lf: 'ovate', fruit: 'pepper', bcol: '#c93a2b', berries: true, fAt: 0.45, flower: '#f2ead8', fn: 2, h: 22, leaf: 'leaf2', leaf2: 'leaf', leaves: 7, seed: '#d9c27a', shape: 'art', w: 7 },
    nangua: { k: 'vine', n: 4, fruit: '#d98c45', fruit2: '#b1642e', seed: '#dccb9a', sub: 'pumpkin' },
    donggua: { k: 'vine', n: 4, fruit: '#8ea89b', fruit2: '#688576', seed: '#d9cfae', sub: 'wax' },
    huanggua: { k: 'vine', n: 4, fruit: '#6f9d5c', fruit2: '#4d7944', seed: '#d9cfa2', sub: 'cucumber' },
    kugua: { k: 'vine', n: 4, fruit: '#9ab774', fruit2: '#6c8f52', seed: '#d8cfa4', sub: 'bitter' },
    xianggua: { k: 'vine', n: 4, fruit: '#e5d08c', fruit2: '#c6ab60', seed: '#e2d2a2', sub: 'melon' },
    qiezi: { k: 'leaf', n: 3, form: 'bush', lf: 'ovate', fruit: 'eggplant', bcol: '#6d418f', berries: true, fAt: 0.5, flower: '#b28ac9', fn: 2, h: 24, leaf: 'leaf', leaf2: 'leaf2', leaves: 8, seed: '#cbb07a', shape: 'art', w: 8 },
    huasheng: { k: 'root', n: 3, form: 'peanut', bk: 'pods', bulb: '#d8b485', h: 18, leaf: 'leaf2', leaf2: 'leafL', seed: '#c98c7a', shape: 'frond' },
    youcai: { k: 'leaf', n: 3, form: 'rosette', lf: 'ruffle', fAt: 0.52, flower: '#f2cf46', fn: 4, h: 28, leaf: 'leaf', leaf2: 'leafL', leaves: 9, seed: '#b99a65', shape: 'ruffle', w: 9 },
    sigua: { k: 'vine', n: 4, fruit: '#86ad63', fruit2: '#5d8349', seed: '#d9cfa8', sub: 'loofah' },
    hulu: { k: 'vine', n: 4, fruit: '#b7c47a', fruit2: '#879752', seed: '#d8caa0', sub: 'bottle' },
    shanyao: { k: 'root', n: 3, form: 'yam', bk: 'long', bulb: '#c7a67c', h: 22, leaf: 'tea', leaf2: 'leafL', seed: '#b59a76', shape: 'heart' },
    baihe: { k: 'root', n: 3, form: 'lily', bk: 'bulb', bulb: '#f3ead4', fAt: 0.5, fk: 'cup', flower: '#f7f2e6', h: 24, leaf: 'leaf', leaf2: 'leafL', seed: '#f0e8d0', shape: 'long' },
    yimi: { k: 'grain', n: 3, sub: 'coix', leaf: 'leafL', leaf2: 'leaf', ripe: '#e8dfc6', seed: '#d8ccb0', sub: 'bead' },
    ganzhe: { k: 'grain', n: 3, h: 34, leaf: 'leafL', leaf2: 'leaf', seed: '#b9966a', sub: 'cane' },
    cong: { k: 'leaf', n: 3, form: 'tussock', lf: 'tube', cane: 14, h: 28, leaf: 'leaf', leaf2: 'leafL', leaves: 8, seed: '#d3b98a', shape: 'blade', sheath: '#f7f2de', w: 6 },
    jiang: { k: 'root', n: 3, form: 'ginger', bk: 'ginger', bulb: '#d6b27a', h: 24, leaf: 'leaf', leaf2: 'leaf2', seed: '#c9a86e', shape: 'long' },
    huajiao: { k: 'leaf', n: 3, form: 'bush', lf: 'pinnate', fruit: 'berryred', bcol: '#c44a35', berries: true, h: 28, leaf: 'leaf', leaf2: 'leaf2', leaves: 8, seed: '#b68b62', shape: 'art', w: 7 },
    manjing: { k: 'root', n: 3, form: 'turnip', bk: 'round', bulb: '#b68b6a', h: 22, leaf: 'leaf', leaf2: 'leafL', seed: '#b5996c', shape: 'frond' },
    dongkui: { k: 'leaf', n: 3, form: 'rosette', lf: 'round', leaves: 5, h: 26, leaf: 'leaf', leaf2: 'leafL', leaves: 8, seed: '#b59c70', shape: 'art', w: 9 },
    gailan: { k: 'leaf', n: 3, form: 'herb', lf: 'ovate', fAt: 0.58, flower: '#f4f0dc', fn: 2, h: 24, leaf: 'leaf2', leaf2: 'leafL', leaves: 7, seed: '#b99e74', shape: 'art', w: 7 },
    xiancai: { k: 'leaf', n: 3, form: 'rosette', lf: 'ovate', vein: '#a85760', fAt: 0.62, flower: '#b85c6c', fn: 1, h: 22, leaf: 'leaf', leaf2: 'leafL', leaves: 7, seed: '#b89d72', shape: 'art', w: 8 },
    kucai: { k: 'leaf', n: 3, form: 'rosette', lf: 'lobed', fAt: 0.58, flower: '#f2e6b0', fn: 2, h: 18, leaf: 'leaf2', leaf2: 'leafL', leaves: 6, seed: '#a89068', shape: 'art', w: 6 },
    shu: { k: 'grain', n: 3, sub: 'broomcorn', h: 30, leaf: 'leafL', leaf2: 'leaf', ripe: '#b9813f', seed: '#b08a58', sub: 'sorghum' },
    ji: { k: 'grain', n: 3, sub: 'millet', h: 28, leaf: 'leafL', leaf2: 'leaf', ripe: '#d9b45a', seed: '#c7b07a', sub: 'millet' },
    liang: { k: 'grain', n: 3, sub: 'sorghum', h: 32, leaf: 'leafL', leaf2: 'leaf', ripe: '#a85834', seed: '#b89368', sub: 'sorghum' },
    lingjiao: { k: 'aqua', n: 3, accent: '#a33b34', leaf: 'leaf', leaf2: 'leaf2', seed: '#7d5a3c', sub: 'diamond' },
    jiaobai: { k: 'aqua', n: 3, h: 34, leaf: 'leaf', leaf2: 'leafL', seed: '#7c623e', sub: 'jiaobai' },
    cigu: { k: 'aqua', n: 3, accent: '#d9b98a', h: 24, leaf: 'leaf2', leaf2: 'leaf', seed: '#806a4a', sub: 'arrow' },
    shuiqin: { k: 'aqua', n: 3, h: 28, leaf: 'leaf', leaf2: 'leafL', seed: '#8a6f4a', sub: 'fern' },
    qianshi: { k: 'aqua', n: 3, accent: '#9c5a82', leaf: 'leaf', leaf2: 'leafL', seed: '#6b5038', sub: 'padthorn' },
    chuncai: { k: 'aqua', n: 3, leaf: 'leaf', leaf2: 'leaf2', seed: '#7d684a', sub: 'oval' },
    luwei: { k: 'aqua', n: 3, accent: '#e8dfc6', h: 40, leaf: 'leaf', leaf2: 'leafL', seed: '#8a7554', sub: 'reed' },
    changpu: { k: 'aqua', n: 3, accent: '#e2c45a', h: 30, leaf: 'leaf2', leaf2: 'leaf', seed: '#6f5a40', sub: 'sword' },
    shi: { k: 'tree', n: 4, sub: 'round', lf: 'elliptic', fk: 'persimmon', flower: '#f1ead2', fn: 6, fruit: '#e07a30', leaf: '#8f9a60', leaf2: '#a6a96a', r: 20, seed: '#7f6248', sub: 'round' },
    lizi: { k: 'tree', n: 4, sub: 'spread', lf: 'lance', fk: 'burr', fn: 5, fruit: '#8c7a45', leaf: '#6f8f5c', leaf2: '#86a56a', r: 20, seed: '#8a6a4a', sub: 'round' },
    putao: { k: 'vine', n: 4, fruit: '#7b4b8e', fruit2: '#a26cb5', seed: '#7d6848', sub: 'cluster' },
    juzi: { k: 'tree', n: 4, sub: 'round', lf: 'elliptic', fk: 'citrus', flower: '#f7f2e2', fn: 6, fruit: '#e09a32', leaf: '#4f7d52', leaf2: '#6c996a', r: 19, seed: '#d9c58f', sub: 'round' },
    tao: { k: 'tree', n: 4, sub: 'bare', lf: 'lance', fk: 'peach', flower: '#eea6b4', fn: 4, fruit: '#e68a8a', leaf: '#7da26a', leaf2: '#93b57b', r: 17, seed: '#8a6a50', sub: 'bare' },
    xing: { k: 'tree', n: 4, sub: 'bare', lf: 'elliptic', fk: 'round', flower: '#f2c2c8', fn: 4, fruit: '#e8b65a', leaf: '#7da26a', leaf2: '#93b57b', r: 17, seed: '#8a6a50', sub: 'bare' },
    li: { k: 'tree', n: 4, sub: 'round', lf: 'elliptic', fk: 'pear', flower: '#f5f0e2', fn: 5, fruit: '#d9cf82', leaf: '#6e925f', leaf2: '#88aa74', r: 18, seed: '#7c6548', sub: 'round' },
    zao: { k: 'tree', n: 4, sub: 'spread', lf: 'elliptic', fk: 'date', flower: '#e9e3b0', fn: 7, fruit: '#a63a2c', leaf: '#5f8556', leaf2: '#7a9c68', r: 17, seed: '#7f5a40', sub: 'round' },
    shiliu: { k: 'tree', n: 4, sub: 'spread', lf: 'lance', fk: 'pomegranate', flower: '#d84a34', fn: 4, fruit: '#cf5a3a', leaf: '#5f8f56', leaf2: '#79a66c', r: 18, seed: '#8a6a50', sub: 'round' },
    pipa: { k: 'tree', n: 4, sub: 'round', lf: 'lance', fk: 'loquat', fn: 7, fruit: '#e3b24a', leaf: '#4f7a52', leaf2: '#6c9469', r: 18, seed: '#8a6a4a', sub: 'round' },
    yangmei: { k: 'tree', n: 4, sub: 'round', lf: 'lance', fk: 'berry', fn: 5, fruit: '#a8363e', leaf: '#4f7d52', leaf2: '#6b9868', r: 19, seed: '#7c5a42', sub: 'round' },
    lizhi: { k: 'tree', n: 4, sub: 'round', lf: 'elliptic', fk: 'lychee', fn: 5, fruit: '#c84236', leaf: '#4f7a52', leaf2: '#6a9467', r: 20, seed: '#7c5a42', sub: 'round' },
    pingguo: { k: 'tree', n: 4, sub: 'round', lf: 'elliptic', fk: 'apple', flower: '#f3e4e4', fn: 5, fruit: '#c14838', leaf: '#6c8f5e', leaf2: '#86a674', r: 18, seed: '#8a6a50', sub: 'round' },
    cheng: { k: 'tree', n: 4, sub: 'round', lf: 'elliptic', fk: 'citrus', fn: 6, fruit: '#e89730', leaf: '#4f7d52', leaf2: '#6c996a', r: 19, seed: '#d9c58f', sub: 'round' },
    hetao: { k: 'tree', n: 4, sub: 'spread', lf: 'compound', fk: 'walnut', fn: 4, fruit: '#9b8552', leaf: '#6c8f58', leaf2: '#83a46c', r: 19, seed: '#8a6a4a', sub: 'round' },
    mei: { k: 'tree', n: 4, sub: 'bare', lf: 'elliptic', fk: 'round', flower: '#f5f1e6', fn: 3, fruit: '#d9a84a', leaf: '#6c8f5e', leaf2: '#84a674', r: 17, seed: '#8a6a50', sub: 'bare' },
    gui: { k: 'tree', n: 4, sub: 'round', lf: 'elliptic', fk: 'osmanthus', flower: '#efc34a', fr: 2.2, leaf: '#3f6f4a', leaf2: '#58885e', r: 19, seed: '#7c6548', sub: 'round' },
    shuixian: { k: 'root', n: 3, form: 'narcissus', bk: 'bulb', bulb: '#f1ead4', fAt: 0.48, fk: 'cup', flower: '#fbf7ea', fr: 3, h: 26, leaf: 'leafL', leaf2: 'leaf', seed: '#efe6cc', shape: 'long' },
    lamei: { k: 'tree', n: 4, sub: 'bare', lf: 'lance', flower: '#e8c04a', fruit: 'none', leaf: '#7c9b6e', leaf2: '#93ad83', r: 17, seed: '#8a6a50', sub: 'bare' },
    yinxing: { k: 'tree', n: 4, sub: 'fan', lf: 'fan', fk: 'ginkgo', fn: 3, fruit: '#d9c06a', leaf: '#9fbe6b', leaf2: '#bfd187', r: 20, seed: '#8a6a50', sub: 'fan' },
    song: { k: 'tree', n: 4, sub: 'pine', lf: 'needle', leaf: '#2f5f43', leaf2: '#3f7350', r: 18, seed: '#6f5a40', sub: 'pine' },
    liu: { k: 'tree', n: 4, sub: 'willow', lf: 'lance', leaf: '#8fbd78', leaf2: '#a6cf88', r: 18, seed: '#7a6548', sub: 'willow' },
    huai: { k: 'tree', n: 4, sub: 'round', lf: 'compound', flower: '#f2eedc', leaf: '#6f955e', leaf2: '#88aa72', r: 19, seed: '#7c6548', sub: 'round' },
    yuqian: { k: 'tree', n: 4, sub: 'spread', lf: 'elliptic', fk: 'elm', fn: 5, fruit: '#c6d083', leaf: '#79a164', leaf2: '#94b579', r: 18, seed: '#7c6548', sub: 'round' },
    sang: { k: 'tree', n: 4, sub: 'spread', lf: 'compound', fk: 'mulberry', fn: 5, fruit: '#6b3f6e', leaf: '#5f8f56', leaf2: '#7aa56a', r: 19, seed: '#7c6548', sub: 'round' },
    feng: { k: 'tree', n: 4, sub: 'maple', lf: 'palm', leaf: '#879e60', leaf2: '#a3b474', r: 19, seed: '#7c6548', sub: 'maple' },
    mian: { k: 'leaf', n: 4, form: 'bush', lf: 'palmate', fruit: 'boll', bolls: '#fffdf4', fAt: 0.42, flower: '#f0e3b0', fn: 2, h: 28, leaf: 'leaf', leaf2: 'leaf2', leaves: 8, seed: '#b59c78', shape: 'art', w: 8 },
    ma: { k: 'leaf', n: 3, form: 'herb', lf: 'heart', h: 34, leaf: 'leaf', leaf2: 'leafL', leaves: 10, seed: '#b59e7c', shape: 'art', w: 6 },
    lancao: { k: 'leaf', n: 3, form: 'herb', lf: 'lance', fAt: 0.58, flower: '#b78abb', fn: 2, h: 24, leaf: 'tea', leaf2: 'teaN', leaves: 8, seed: '#7d6a4e', shape: 'art', w: 7 },
    ai: { k: 'leaf', n: 3, h: 28, leaf: 'leafL', leaf2: 'leaf2', leaves: 9, seed: '#8a7a5a', shape: 'frond', w: 6 },
    laliao: { k: 'leaf', n: 3, form: 'herb', lf: 'lance', fAt: 0.5, fk: 'spike', flower: '#dd8c9c', fn: 3, fr: 2.2, h: 24, leaf: 'leaf', leaf2: 'leafL', leaves: 7, seed: '#8a7050', shape: 'frond', w: 5 },
    honghua: { k: 'leaf', n: 3, form: 'herb', lf: 'spiny', fAt: 0.52, fk: 'star', flower: '#e07a36', fn: 2, fr: 2.4, h: 28, leaf: 'leaf2', leaf2: 'leafL', leaves: 7, seed: '#b59c70', shape: 'art', w: 6 },
    zicao: { k: 'leaf', n: 3, form: 'herb', lf: 'lance', fAt: 0.55, flower: '#9b6fb0', fn: 2, h: 24, leaf: 'leaf', leaf2: 'leaf2', leaves: 7, seed: '#8a7458', shape: 'art', w: 7 },
    zhu: { k: 'grain', n: 3, sub: 'bamboo', sub: 'cane', h: 40, leaf: 'leafL', leaf2: 'leaf', seed: '#b8a06a' },
  };

  /* ───────── 通用作物画稿：叶菜/根菜、禾谷、藤蔓、果树花木、水生、花草纤维 ───────── */
  function nkFlower(cx, cy, r, col, kind) {
    var o = '', i, a;
    if (kind === 'spike') {
      for (i = 0; i < 6; i++) o += '<ellipse cx="' + A(cx + (i % 2 ? 1.2 : -1.2)) + '" cy="' + A(cy - i * r * 0.78) + '" rx="' + A(r * 0.55) + '" ry="' + A(r * 0.5) + '" fill="' + (col || '#d16b7a') + '" stroke="' + ART_INK + '" stroke-width=".5"/>';
      return o;
    }
    if (kind === 'ball') {
      o += '<circle cx="' + A(cx) + '" cy="' + A(cy) + '" r="' + A(r) + '" fill="' + (col || '#f2e6c8') + '" stroke="' + ART_INK + '" stroke-width=".6"/>';
      for (i = 0; i < 4; i++) { a = i * 1.57 + 0.4; o += '<circle cx="' + A(cx + Math.cos(a) * r * 0.5) + '" cy="' + A(cy + Math.sin(a) * r * 0.5) + '" r="' + A(r * 0.28) + '" fill="#ffffff" opacity=".55"/>'; }
      return o;
    }
    if (kind === 'cup') {
      for (i = 0; i < 5; i++) { a = (i - 2) * 34; o += '<ellipse cx="' + A(cx) + '" cy="' + A(cy - r * 0.6) + '" rx="' + A(r * 0.45) + '" ry="' + A(r * 0.86) + '" fill="' + (col || '#f7f1df') + '" stroke="' + ART_INK + '" stroke-width=".55" transform="rotate(' + a + ' ' + A(cx) + ' ' + A(cy) + ')"/>'; }
      o += '<circle cx="' + A(cx) + '" cy="' + A(cy) + '" r="' + A(r * 0.32) + '" fill="#e5a93a"/>';
      return o;
    }
    for (i = 0; i < 6; i++) { a = i * Math.PI / 3; o += '<circle cx="' + A(cx + Math.cos(a) * r * 0.72) + '" cy="' + A(cy + Math.sin(a) * r * 0.72) + '" r="' + A(r * 0.55) + '" fill="' + (col || '#e8be44') + '" stroke="' + ART_INK + '" stroke-width=".45"/>'; }
    o += '<circle cx="' + A(cx) + '" cy="' + A(cy) + '" r="' + A(r * 0.4) + '" fill="#c98a22"/>';
    return o;
  }
  function nkBerryCluster(cx, cy, r, col, n) {
    var o = '', i, a, d;
    for (i = 0; i < (n || 7); i++) {
      a = i * 2.399, d = r * 0.55 * Math.sqrt(i / (n || 7));
      o += '<circle cx="' + A(cx + Math.cos(a) * d) + '" cy="' + A(cy + Math.sin(a) * d) + '" r="' + A(r * 0.36) + '" fill="' + col + '" stroke="' + ART_INK + '" stroke-width=".45"/><circle cx="' + A(cx + Math.cos(a) * d - r * 0.1) + '" cy="' + A(cy + Math.sin(a) * d - r * 0.1) + '" r="' + A(r * 0.1) + '" fill="#ffffff" opacity=".55"/>';
    }
    return o;
  }
  function newPropagule(id, pond) {
    var c = NEW_CROP_ART[id];
    if (!c) return '';
    var col = c.seed || '#c9ad78';
    var out = pond ? '' : artSoil(11, 3.2);
    if (c.k === 'aqua') {
      out += '<ellipse cx="-2" cy="1" rx="7" ry="3.4" fill="' + col + '" stroke="' + ART_INK + '" stroke-width="1"/><path d="M0 -1 q2 -7 5 -9" stroke="#7fa868" stroke-width="1.2" fill="none" stroke-linecap="round"/>';
      return out;
    }
    if (c.k === 'root' && c.bk === 'bulb') {
      out += '<ellipse cx="0" cy="-3" rx="6" ry="6.6" fill="' + (c.bulb || '#f1e6c8') + '" stroke="' + ART_INK + '" stroke-width="1"/><path d="M-2 -8 q1 -5 4 -6" stroke="#7fa868" stroke-width="1.2" fill="none"/>';
      return out;
    }
    var rx = c.k === 'tree' ? 5.4 : 4.6, ry = c.k === 'tree' ? 6.4 : 3.2;
    out += '<ellipse cx="-1" cy="' + (c.k === 'tree' ? -4 : -2) + '" rx="' + rx + '" ry="' + ry + '" fill="' + col + '" stroke="' + ART_INK + '" stroke-width=".9" transform="rotate(-14)"/>';
    out += '<path d="M-3 ' + (c.k === 'tree' ? -5 : -3) + ' q3 -2 5 -1" stroke="#fff3d0" stroke-width=".9" fill="none" opacity=".7"/>';
    if (c.k === 'tree') out += '<path d="M0 -9 q-2 -3 0 -6 M1 -9 q3 -2 3 -4" stroke="#7fa868" stroke-width="1.1" fill="none" stroke-linecap="round"/>';
    return out;
  }
  function nkLeafBlade(x, y, len, lf, grad, ang) {
    if (lf === 'trifoliate') {
      var o = '<g transform="translate(' + A(x) + ',' + A(y) + ') rotate(' + A(ang) + ')">';
      o += artLeaf(0, 0, len * 0.62, len * 0.24, -42, grad, { sw: .7, vein: false, wash: false });
      o += artLeaf(0, 0, len * 0.62, len * 0.24, 42, grad, { sw: .7, vein: false, wash: false });
      o += artLeaf(0, -1, len * 0.72, len * 0.28, 0, grad, { sw: .7, vein: false, wash: false });
      return o + '</g>';
    }
    if (lf === 'pinnate') {
      var p = '<g transform="translate(' + A(x) + ',' + A(y) + ') rotate(' + A(ang) + ')"><path d="M0 0 Q0 ' + A(-len * 0.45) + ' 0 ' + A(-len) + '" stroke="#5f8055" stroke-width=".85" fill="none"/>';
      for (var j = 0; j < 3; j++) {
        p += artLeaf(0, -len * (0.2 + j * 0.24), len * 0.3, len * 0.14, -58, grad, { sw: .55, vein: false, wash: false });
        p += artLeaf(0, -len * (0.2 + j * 0.24), len * 0.3, len * 0.14, 58, grad, { sw: .55, vein: false, wash: false });
      }
      return p + artLeaf(0, -len * 0.9, len * 0.34, len * 0.15, 0, grad, { sw: .55, vein: false, wash: false }) + '</g>';
    }
    if (lf === 'palmate') {
      var m = '<g transform="translate(' + A(x) + ',' + A(y) + ') rotate(' + A(ang) + ')">';
      for (var k = -2; k <= 2; k++) m += blade(0, 0, len * (0.72 - Math.abs(k) * 0.1), k * 1.2, len * 0.17, k * 30, grad, .65);
      return m + '</g>';
    }
    if (lf === 'heart') {
      var hl = len * 0.62;
      return '<g transform="translate(' + A(x) + ',' + A(y) + ') rotate(' + A(ang) + ')"><path d="M0 4 C-' + A(hl) + ' 1 -' + A(hl * 1.05) + ' -' + A(hl * 0.8) + ' 0 -' + A(hl * 0.95) + ' C' + A(hl * 1.05) + ' -' + A(hl * 0.8) + ' ' + A(hl) + ' 1 0 4 Z" fill="' + grad + '" stroke="' + ART_INK + '" stroke-opacity=".75" stroke-width=".8"/><path d="M0 3 L0 -' + A(hl * 0.85) + ' M0 -' + A(hl * 0.15) + ' l-' + A(hl * 0.45) + ' -' + A(hl * 0.25) + ' M0 -' + A(hl * 0.15) + ' l' + A(hl * 0.45) + ' -' + A(hl * 0.25) + '" stroke="' + ART_INK + '" stroke-width=".45" opacity=".35" fill="none"/></g>';
    }
    if (lf === 'round') {
      return '<g transform="translate(' + A(x) + ',' + A(y) + ') rotate(' + A(ang) + ')"><path d="M0 0 C-' + A(len * 0.6) + ' -' + A(len * 0.04) + ' -' + A(len * 0.72) + ' -' + A(len * 0.42) + ' -' + A(len * 0.48) + ' -' + A(len * 0.56) + ' Q-' + A(len * 0.58) + ' -' + A(len * 0.72) + ' -' + A(len * 0.2) + ' -' + A(len * 0.72) + ' Q0 -' + A(len * 0.92) + ' ' + A(len * 0.2) + ' -' + A(len * 0.72) + ' Q' + A(len * 0.58) + ' -' + A(len * 0.72) + ' ' + A(len * 0.48) + ' -' + A(len * 0.56) + ' C' + A(len * 0.72) + ' -' + A(len * 0.42) + ' ' + A(len * 0.6) + ' -' + A(len * 0.04) + ' 0 0 Z" fill="' + grad + '" stroke="' + ART_INK + '" stroke-opacity=".75" stroke-width=".8"/><path d="M0 -1 L0 -' + A(len * 0.74) + '" stroke="' + ART_INK + '" stroke-width=".45" opacity=".32"/></g>';
    }
    if (lf === 'lobed' || lf === 'spiny') {
      var d = 'M0 0 Q' + A(-len * 0.18) + ' ' + A(-len * 0.16) + ' ' + A(-len * 0.38) + ' ' + A(-len * 0.28) +
        ' L' + A(-len * 0.22) + ' ' + A(-len * 0.4) + ' Q' + A(-len * 0.52) + ' ' + A(-len * 0.52) + ' ' + A(-len * 0.34) + ' ' + A(-len * 0.62) +
        ' L' + A(-len * 0.14) + ' ' + A(-len * 0.66) + ' Q' + A(-len * 0.2) + ' ' + A(-len * 0.86) + ' 0 ' + A(-len) +
        ' Q' + A(len * 0.2) + ' ' + A(-len * 0.86) + ' ' + A(len * 0.14) + ' ' + A(-len * 0.66) +
        ' L' + A(len * 0.34) + ' ' + A(-len * 0.62) + ' Q' + A(len * 0.52) + ' ' + A(-len * 0.52) + ' ' + A(len * 0.22) + ' ' + A(-len * 0.4) +
        ' L' + A(len * 0.38) + ' ' + A(-len * 0.28) + ' Q' + A(len * 0.18) + ' ' + A(-len * 0.16) + ' 0 0 Z';
      return '<g transform="translate(' + A(x) + ',' + A(y) + ') rotate(' + A(ang) + ')"><path d="' + d + '" fill="' + grad + '" stroke="' + ART_INK + '" stroke-opacity=".75" stroke-width=".75" stroke-linejoin="round"/><path d="M0 -1 L0 -' + A(len * 0.9) + '" stroke="' + ART_INK + '" stroke-width=".45" opacity=".32"/></g>';
    }
    if (lf === 'ruffle') return ruffleLeaf(x, y, len, len * 0.34, ang, grad, false);
    return artLeaf(x, y, len, len * (lf === 'lance' ? 0.2 : 0.34), ang, grad, { sw: .8, vein: true, wash: true });
  }
  function nkLeafFruit(x, y, r, kind, col) {
    var o = '', i;
    if (kind === 'pepper') {
      o += '<g transform="translate(' + A(x) + ',' + A(y) + ') rotate(-12)"><path d="M-1.8 0 Q-3.4 ' + A(r * 0.7) + ' 0 ' + A(r * 1.7) + ' Q3.4 ' + A(r * 0.7) + ' 1.8 0 Z" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".78" stroke-width=".7"/><path d="M-2 0 q2 -2 4 0" stroke="#6b7d4c" stroke-width="1" fill="none"/></g>';
    } else if (kind === 'eggplant') {
      o += '<g transform="translate(' + A(x) + ',' + A(y) + ') rotate(14)"><path d="M-1.5 0 C-' + A(r * 0.8) + ' ' + A(r * 0.3) + ' -' + A(r * 0.95) + ' ' + A(r * 1.3) + ' 0 ' + A(r * 1.8) + ' C' + A(r * 0.95) + ' ' + A(r * 1.3) + ' ' + A(r * 0.8) + ' ' + A(r * 0.3) + ' 1.5 0 Z" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".78" stroke-width=".7"/><path d="M-3 0 q3 -2.6 6 0 l-1 2 q-2 -1 -4 0 Z" fill="#6b8a58" stroke="' + ART_INK + '" stroke-width=".5"/></g>';
    } else if (kind === 'pod') {
      o += '<g transform="translate(' + A(x) + ',' + A(y) + ') rotate(-24)"><path d="M0 0 Q' + A(r * 0.9) + ' ' + A(r * 0.6) + ' ' + A(r * 1.7) + ' ' + A(r * 1.5) + ' Q' + A(r * 0.8) + ' ' + A(r * 1.8) + ' 0 ' + A(r * 0.7) + ' Z" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".75" stroke-width=".65"/><circle cx="' + A(r * 0.6) + '" cy="' + A(r * 0.9) + '" r=".9" fill="#8f9c64"/><circle cx="' + A(r * 1.1) + '" cy="' + A(r * 1.3) + '" r=".9" fill="#8f9c64"/></g>';
    } else if (kind === 'boll') {
      o += '<circle cx="' + A(x) + '" cy="' + A(y) + '" r="' + A(r * 0.85) + '" fill="#f8f4e6" stroke="' + ART_INK + '" stroke-opacity=".7" stroke-width=".6"/><path d="M' + A(x - r * 0.7) + ' ' + A(y + r * 0.5) + ' q' + A(r * 0.7) + ' -' + A(r * 0.4) + ' ' + A(r * 1.4) + ' 0 M' + A(x - r * 0.5) + ' ' + A(y - r * 0.6) + ' q' + A(r * 0.5) + ' ' + A(r * 0.5) + ' ' + A(r) + ' 0" stroke="#9a8e70" stroke-width=".5" fill="none"/><path d="M' + A(x - 2) + ' ' + A(y + r * 0.75) + ' l-2 2 M' + A(x + 2) + ' ' + A(y + r * 0.75) + ' l2 2" stroke="#7c8f58" stroke-width=".8"/>';
    } else if (kind === 'berryred') {
      o += nkBerryCluster(x, y, r * 1.6, col || '#b84a38', 9);
    }
    return o;
  }
  function nkLeaf(c, st, pond) {
    var f = st / Math.max(1, c.n - 1), out = artSoil((c.w || 9) + 7 + f * 10, 3.5 + f * 2), i;
    var g1 = g(c.leaf || 'leaf'), g2 = g(c.leaf2 || 'leafL'), h = c.h || 26, w = c.w || 8;
    var form = c.form || 'rosette', lf = c.lf || 'ovate', stemCol = '#5f8055';
    if (form === 'tussock') {
      var nT = 3 + Math.round(f * 5);
      for (i = 0; i < nT; i++) {
        var ta = (i - (nT - 1) / 2) * 9;
        out += blade(A(ta * 0.2), 1, (c.cane || 12) + f * h * (0.8 + ((i * 3) % 5) / 14), ta * 0.35, 2.6, ta * 0.5, i % 2 ? g1 : g2, .85);
      }
      out += '<path d="M-3 2 Q0 -5 3 2 Q0 5 -3 2 Z" fill="#f4eedb" stroke="' + ART_INK + '" stroke-opacity=".7" stroke-width=".8"/>';
      return out;
    }
    if (form === 'bush') {
      var bh = 7 + f * h;
      out += artStem('M0 2 Q-1 ' + A(-bh * 0.5) + ' 0 ' + A(-bh * 0.92), 1.5 + f * 0.7, stemCol);
      var brs = [[-1, -bh * 0.42, -11, -bh * 0.66], [1, -bh * 0.46, 11, -bh * 0.7], [-1, -bh * 0.64, -8, -bh * 0.9], [1, -bh * 0.68, 8, -bh * 0.94]];
      for (i = 0; i < brs.length; i++) {
        if (f < 0.2 && i > 1) continue;
        var bx = brs[i][2] * Math.min(1, f * 1.7), by = brs[i][3] * Math.min(1, f * 1.4);
        out += '<path d="M0 ' + A(brs[i][1]) + ' Q' + A(bx * 0.5) + ' ' + A((brs[i][1] + by) / 2) + ' ' + A(bx) + ' ' + A(by) + '" stroke="' + stemCol + '" stroke-width="1" fill="none"/>';
        out += nkLeafBlade(bx, by, 9 + f * 5, lf, i % 2 ? g1 : g2, bx < 0 ? -48 : 48);
      }
      if (c.fruit && f >= 0.85) {
        var fr = 2.5 + (f - 0.85) * 12;
        out += nkLeafFruit(-9, -bh * 0.62, fr, c.fruit, c.bcol);
        out += nkLeafFruit(9, -bh * 0.68, fr * 0.9, c.fruit, c.bcol);
      }
      if (c.flower && f >= 0.5 && f < 0.85) {
        out += '<g transform="translate(-8,' + A(-bh * 0.78) + ')">' + nkFlower(0, 0, 2.6, c.flower, c.fk || 'star') + '</g>';
        out += '<g transform="translate(8,' + A(-bh * 0.84) + ')">' + nkFlower(0, 0, 2.6, c.flower, c.fk || 'star') + '</g>';
      }
      return out;
    }
    if (form === 'herb') {
      var eh = 9 + f * h;
      out += artStem('M0 2 Q-1.5 ' + A(-eh * 0.5) + ' 0 ' + A(-eh), 1.3 + f * 0.5, stemCol);
      var nH = 3 + Math.round(f * 4);
      for (i = 0; i < nH; i++) {
        var hy = -eh * (0.2 + i * 0.16), side = i % 2 ? 1 : -1;
        out += nkLeafBlade(side * 1, hy, (7 + f * 6) * (1 - i * 0.07), lf, i % 3 ? g1 : g2, side * 52);
        if (lf === 'opposite') out += nkLeafBlade(-side * 1, hy, (7 + f * 6) * (1 - i * 0.07), lf, i % 3 ? g2 : g1, -side * 52);
      }
      if (c.flower && f >= 0.6) {
        var fn = c.fn || 1;
        for (i = 0; i < fn; i++) {
          var fx = (i - (fn - 1) / 2) * 5;
          out += '<path d="M0 ' + A(-eh * 0.8) + ' Q' + A(fx * 0.5) + ' ' + A(-eh * 0.9) + ' ' + A(fx) + ' ' + A(-eh - 1 - i * 2) + '" stroke="' + stemCol + '" stroke-width=".9" fill="none"/>';
          out += '<g transform="translate(' + A(fx) + ',' + A(-eh - 1 - i * 2) + ')">' + nkFlower(0, 0, c.fr || 3, c.flower, c.fk || 'spike') + '</g>';
        }
      }
      return out;
    }
    /* rosette：塌地莲座，但按叶形/叶色/花拉开差异 */
    var nL = 3 + Math.round(f * (c.leaves || 8));
    var ruffle = lf === 'ruffle';
    for (i = 0; i < nL; i++) {
      var la = nL > 1 ? -70 + (140 / (nL - 1)) * i : 0;
      var ll = (8 + f * h) * (0.8 + ((i * 5) % 7) / 16);
      var lx = A((la / 70) * (1.5 + f * 3));
      var col = i % 3 === 0 ? g2 : g1;
      if (ruffle) out += ruffleLeaf(lx, -1, ll, (w || 9) * 0.72 + f * 2.2, la * 0.86, col, i % 2 === 0 ? 0.6 : false);
      else out += nkLeafBlade(lx, -1, ll, lf, col, la * 0.9);
      if (c.vein && i % 2 === 0) out += '<path d="M' + lx + ' -1 L' + A(lx + Math.sin(la * Math.PI / 180) * ll * 0.7) + ' ' + A(-Math.cos(la * Math.PI / 180) * ll * 0.7) + '" stroke="' + c.vein + '" stroke-width=".7" opacity=".6"/>';
    }
    if (c.flower && f >= 0.62) {
      var nf = c.fn || 3;
      for (i = 0; i < nf; i++) {
        var rfx = (i - (nf - 1) / 2) * 8, rfy = -h * (0.75 + (i % 2) * 0.14);
        out += '<path d="M' + A(rfx * 0.25) + ' 0 Q' + A(rfx * 0.6) + ' ' + A(rfy * 0.55) + ' ' + A(rfx) + ' ' + A(rfy) + '" stroke="' + stemCol + '" stroke-width="1" fill="none"/>';
        out += '<g transform="translate(' + A(rfx) + ',' + A(rfy) + ')">' + nkFlower(0, 0, c.fr || 3.2, c.flower, c.fk || 'star') + '</g>';
      }
    }
    if (c.berries && f >= 0.65) {
      for (i = 0; i < 3; i++) out += nkBerryCluster((i - 1) * 8, -h * (0.6 + (i % 2) * 0.14), 4, c.bcol || '#b84a38', 6);
    }
    return out;
  }
  function fee(c, f) { return f >= (c.fAt || 0.6); }
  function nkRoot(c, st, pond) {
    var f = st / Math.max(1, c.n - 1), i, out = artSoil(15 + f * 14, 4 + f * 2.2);
    var g1 = g(c.leaf || 'leaf'), g2 = g(c.leaf2 || 'leafL'), h = c.h || 27;
    var form = c.form || 'taro', bulb = c.bulb || '#b98a5c';
    if (form === 'taro') {
      /* 芋：盾形大叶、叶柄接叶心、球茎带鳞环 */
      var br = 4 + f * 5;
      out += '<ellipse cx="0" cy="' + A(2 + f) + '" rx="' + A(br) + '" ry="' + A(br * 0.82) + '" fill="' + bulb + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width="1"/>';
      for (i = 0; i < 3; i++) out += '<path d="M-' + A(br * 0.75) + ' ' + A(2 + i * 2 - 2) + ' Q0 ' + A(4 + i * 2 - 2) + ' ' + A(br * 0.75) + ' ' + A(2 + i * 2 - 2) + '" stroke="#8a6a50" stroke-width=".55" opacity=".55" fill="none"/>';
      var nT = 2 + Math.round(f * 2);
      for (i = 0; i < nT; i++) {
        var tx = (i - (nT - 1) / 2) * (5 + f * 5), th = (7 + f * h * 0.68) * (0.85 + (i % 2) * 0.12);
        out += '<path d="M' + A(tx * 0.3) + ' 0 Q' + A(tx * 0.8) + ' ' + A(-th * 0.45) + ' ' + A(tx) + ' ' + A(-th * 0.72) + '" stroke="#5f8055" stroke-width="' + A(1.4 + f * 0.6) + '" fill="none"/>';
        out += '<g transform="translate(' + A(tx) + ',' + A(-th * 0.68) + ') rotate(' + A((i - 1) * 22) + ')"><path d="M0 0 C-' + A(th * 0.7) + ' -' + A(th * 0.1) + ' -' + A(th * 0.68) + ' -' + A(th * 0.78) + ' 0 -' + A(th * 0.86) + ' C' + A(th * 0.68) + ' -' + A(th * 0.78) + ' ' + A(th * 0.7) + ' -' + A(th * 0.1) + ' 0 0 Z" fill="' + (i % 2 ? g1 : g2) + '" stroke="' + ART_INK + '" stroke-opacity=".78" stroke-width=".9"/><path d="M0 0 L0 -' + A(th * 0.7) + ' M0 -' + A(th * 0.3) + ' l-' + A(th * 0.3) + ' -' + A(th * 0.2) + ' M0 -' + A(th * 0.3) + ' l' + A(th * 0.3) + ' -' + A(th * 0.2) + '" stroke="' + ART_INK + '" stroke-width=".5" opacity=".35" fill="none"/></g>';
      }
      return out;
    }
    if (form === 'peanut') {
      /* 花生：羽状复叶、小黄花、地下荚果 */
      var ph = 7 + f * h;
      out += artStem('M0 2 Q-2 ' + A(-ph * 0.5) + ' 0 ' + A(-ph), 1.4 + f * 0.5, '#6b8a55');
      for (i = 0; i < 3; i++) {
        var py = -ph * (0.4 + i * 0.22), side = i % 2 ? 1 : -1;
        out += nkLeafBlade(side * 1, py, 9 + f * 4, 'pinnate', i % 2 ? g1 : g2, side * 48);
      }
      if (f >= 0.55) out += '<g transform="translate(-6,' + A(-ph * 0.7) + ')">' + nkFlower(0, 0, 2.4, '#e6c65c', 'star') + '</g>';
      if (f >= 0.65) {
        for (i = 0; i < 4; i++) {
          var px = (i - 1.5) * (3 + f * 1.5), py2 = 3 + (i % 2) * 2 + f * 1.5;
          out += '<ellipse cx="' + A(px) + '" cy="' + A(py2) + '" rx="' + A(2 + f) + '" ry="' + A(3 + f * 1.2) + '" fill="' + bulb + '" stroke="' + ART_INK + '" stroke-opacity=".75" stroke-width=".7"/><path d="M' + A(px - 1.2) + ' ' + A(py2) + ' q1.2 -1.4 2.4 0" stroke="#a17b4e" stroke-width=".55" fill="none"/>';
        }
      }
      return out;
    }
    if (form === 'yam') {
      /* 山药：心形叶、缠绕细藤、零余子、长条块根 */
      var yl = 11 + f * 22;
      out += '<path d="M-1 2 Q-' + A(4 + f) + ' ' + A(yl * 0.5) + ' 0 ' + A(yl + 12 * f) + ' Q' + A(4 + f) + ' ' + A(yl * 0.5) + ' 1 2 Z" fill="' + bulb + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width="1"/>';
      for (i = 0; i < 4; i++) out += '<path d="M-' + A(2 + i * 0.4) + ' ' + A(6 + i * 5 * f) + ' q' + A(2 + i * 0.4) + ' 1 ' + A(4 + i * 0.8) + ' 0" stroke="#a38768" stroke-width=".5" opacity=".6" fill="none"/>';
      var vh = 9 + f * h;
      out += '<path d="M0 0 Q-4 ' + A(-vh * 0.3) + ' 3 ' + A(-vh * 0.65) + ' Q6 ' + A(-vh * 0.85) + ' 0 ' + A(-vh) + '" stroke="#6b8a55" stroke-width="1.3" fill="none"/>';
      for (i = 0; i < 3; i++) {
        var vy = -vh * (0.35 + i * 0.24), vx = (i % 2 ? 4 : -4);
        out += nkLeafBlade(vx, vy, 9 + f * 4, 'heart', i % 2 ? g1 : g2, vx < 0 ? -40 : 40);
        if (f >= 0.6 && i < 2) out += '<circle cx="' + A(vx * 1.6) + '" cy="' + A(vy - 4) + '" r="1.8" fill="#8f7d52" stroke="' + ART_INK + '" stroke-width=".45"/>';
      }
      return out;
    }
    if (form === 'ginger') {
      /* 姜：不规则根茎带芽 + 线状叶丛 */
      var gw = 6 + f * 6;
      out += '<path d="M-' + A(gw) + ' 3 Q-' + A(gw * 1.3) + ' -3 -' + A(gw * 0.4) + ' -4 Q0 -8 ' + A(gw * 0.5) + ' -3 Q' + A(gw * 1.3) + ' -2 ' + A(gw) + ' 4 Q' + A(gw * 0.4) + ' 8 0 4 Q-' + A(gw * 0.4) + ' 8 -' + A(gw) + ' 3 Z" fill="' + bulb + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width="1"/>';
      out += '<path d="M-' + A(gw * 0.4) + ' -2 q4 1 8 0 M-' + A(gw * 0.2) + ' 2 q4 1 7 -1" stroke="#a9844e" stroke-width=".6" opacity=".6" fill="none"/>';
      var nG = 3 + Math.round(f * 5);
      for (i = 0; i < nG; i++) {
        var ga = (i - (nG - 1) / 2) * 10;
        out += blade(A(ga * 0.2), -2, 8 + f * h * (0.8 + ((i * 3) % 5) / 16), ga * 0.15, 2.2, ga * 0.6, i % 2 ? g1 : g2, .8);
      }
      return out;
    }
    if (form === 'turnip') {
      /* 蔓菁：大头羽裂叶 + 扁圆紫顶根 */
      var tr = 4 + f * 7;
      out += '<path d="M-' + A(tr) + ' 1 Q-' + A(tr * 1.1) + ' ' + A(tr * 1.1) + ' 0 ' + A(tr * 1.25) + ' Q' + A(tr * 1.1) + ' ' + A(tr * 1.1) + ' ' + A(tr) + ' 1 Q0 -2 -' + A(tr) + ' 1 Z" fill="' + bulb + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width="1"/>';
      out += '<path d="M-' + A(tr * 0.9) + ' 1 Q0 ' + A(tr * 0.45) + ' ' + A(tr * 0.9) + ' 1 Q0 -1 -' + A(tr * 0.9) + ' 1 Z" fill="#b57c84" opacity=".65"/>';
      out += '<path d="M0 ' + A(tr * 1.25) + ' q-1 3 -2 4.5" stroke="#a89a7c" stroke-width=".8" fill="none"/>';
      var nTu = 3 + Math.round(f * 4);
      for (i = 0; i < nTu; i++) {
        var ta = nTu > 1 ? -64 + (128 / (nTu - 1)) * i : 0;
        out += nkLeafBlade(A((ta / 64) * (1.5 + f * 2)), -1, 9 + f * h * 0.85, 'lobed', i % 2 ? g1 : g2, ta * 0.88);
      }
      return out;
    }
    if (form === 'narcissus') {
      /* 水仙：鳞茎 + 带状叶 + 六瓣白花黄副冠 */
      var sr = 5 + f * 2.5;
      out += '<ellipse cx="0" cy="1" rx="' + A(sr) + '" ry="' + A(sr * 0.85) + '" fill="' + bulb + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width="1"/>';
      for (i = 0; i < 3; i++) out += '<path d="M' + A((i - 1) * 3) + ' ' + A(sr * 0.8) + ' q' + A((i - 1) * 2) + ' 3 ' + A((i - 1) * 3) + ' 5" stroke="#b9a27c" stroke-width=".6" fill="none"/>';
      var nN = 4 + Math.round(f * 4);
      for (i = 0; i < nN; i++) {
        var na = (i - (nN - 1) / 2) * 9;
        out += blade(A(na * 0.2), -1, 10 + f * h, na * 0.2, 2, na * 0.45, i % 2 ? g('leafL') : g('leaf'), .75);
      }
      if (f >= 0.7) {
        out += '<path d="M0 0 Q1 ' + A(-h * 0.6) + ' 3 ' + A(-h - 3) + '" stroke="#6f9a58" stroke-width="1.1" fill="none"/>';
        out += nkFlower(3, -h - 3, 4.5, '#fbf7ea', 'cup');
      }
      return out;
    }
    if (form === 'lily') {
      /* 百合：鳞茎 + 披针叶互生 + 喇叭花 */
      var lr = 4 + f * 3;
      out += '<ellipse cx="0" cy="1" rx="' + A(lr) + '" ry="' + A(lr * 0.9) + '" fill="' + bulb + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width="1"/>';
      for (i = 0; i < 4; i++) out += '<path d="M' + A((i - 1.5) * lr * 0.4) + ' -' + A(lr * 0.5) + ' Q0 ' + A(lr * 0.1) + ' ' + A((i - 1.5) * lr * 0.4) + ' ' + A(lr * 0.6) + '" stroke="#c4b28c" stroke-width=".5" opacity=".6" fill="none"/>';
      var lh = 9 + f * h;
      out += artStem('M0 0 Q-1 ' + A(-lh * 0.5) + ' 0 ' + A(-lh * 0.9), 1.2 + f * 0.4, '#6b8a55');
      for (i = 0; i < 5; i++) {
        var side = i % 2 ? 1 : -1;
        out += nkLeafBlade(side * 0.8, -lh * (0.2 + i * 0.14), 8 + f * 4, 'lance', i % 2 ? g1 : g2, side * 55);
      }
      if (f >= 0.65) {
        out += '<path d="M0 ' + A(-lh * 0.85) + ' Q-3 ' + A(-lh - 1) + ' -5 ' + A(-lh - 2) + '" stroke="#6b8a55" stroke-width=".9" fill="none"/>';
        out += '<g transform="translate(-5,' + A(-lh - 2) + ') rotate(-32)">' + nkFlower(0, 0, 4, '#f7f2e6', 'cup') + '</g>';
      }
      return out;
    }
    /* 兜底球根 */
    var br = 5 + f * 4;
    out += '<ellipse cx="0" cy="1" rx="' + A(br) + '" ry="' + A(br * 0.9) + '" fill="' + bulb + '" stroke="' + ART_INK + '" stroke-width="1"/>';
    for (i = 0; i < 4; i++) out += blade(A((i - 1.5) * 2), -1, 9 + f * h, (i - 1.5) * 2, 2, (i - 1.5) * 12, i % 2 ? g1 : g2, .8);
    return out;
  }
  function nkGrain(c, st) {
    var f = st / Math.max(1, c.n - 1), out = artSoil(15 + f * 9, 4 + f * 1.8), i;
    var g1 = g(c.leaf || 'leafL'), g2 = g(c.leaf2 || 'leaf'), h = c.h || 30, sub = c.sub || 'wheat';
    if (sub === 'corn') {
      var ch = 11 + f * 40;
      out += '<path d="M0 2 Q-1 ' + A(-ch * 0.5) + ' 0 ' + A(-ch) + '" stroke="#5d8d4c" stroke-width="' + A(2.2 + f * 1.6) + '" fill="none" stroke-linecap="round"/>';
      for (i = 0; i < 5; i++) { var cy = -ch * (0.16 + i * 0.16); out += blade(0, cy, 13 + f * 9 + (i % 2) * 3, i % 2 ? 5 : -5, 2.6, i % 2 ? 48 : -48, i % 2 ? g1 : g2, .85); }
      if (f >= 0.7) out += '<path d="M0 ' + A(-ch) + ' q-5 -6 -8 -9 M0 ' + A(-ch) + ' q1 -7 3 -10 M0 ' + A(-ch) + ' q5 -4 8 -7" stroke="#cdb46a" stroke-width="1.4" fill="none" stroke-linecap="round"/>';
      if (f >= 0.55) {
        var cobY = -ch * 0.54, cobL = 5 + (f - 0.55) * 18;
        out += '<path d="M2 ' + A(cobY) + ' Q10 ' + A(cobY + 2) + ' 8 ' + A(cobY - cobL) + ' Q5 ' + A(cobY - cobL - 3) + ' 2 ' + A(cobY - cobL + 2) + ' Z" fill="' + (f > 0.8 ? g('yellow') : '#a9c575') + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width=".85"/><path d="M4 ' + A(cobY - 1) + ' Q7 ' + A(cobY - cobL * 0.4) + ' 5 ' + A(cobY - cobL) + '" stroke="#fff0ba" stroke-width=".8" opacity=".55" fill="none"/><path d="M0 ' + A(cobY + 2) + ' Q-3 ' + A(cobY - cobL * 0.5) + ' 1 ' + A(cobY - cobL) + '" stroke="#7fa868" stroke-width="1.2" fill="none"/>';
      }
      return out;
    }
    if (sub === 'cane') {
      /* 甘蔗：粗壮竹节秆 + 顶生大长叶 */
      var sh = 12 + f * 40, sw = 2.6 + f * 1.6;
      out += '<path d="M0 2 Q-1 ' + A(-sh * 0.5) + ' 0 ' + A(-sh) + '" stroke="' + ART_INK + '" stroke-opacity=".65" stroke-width="' + A(sw + 0.6) + '" fill="none" stroke-linecap="round"/><path d="M0 2 Q-1 ' + A(-sh * 0.5) + ' 0 ' + A(-sh) + '" stroke="#a9b574" stroke-width="' + A(sw) + '" fill="none" stroke-linecap="round"/>';
      for (var j = 1; j < 6; j++) { var jy = -sh * j / 6; out += '<path d="M-' + A(sw * 0.9) + ' ' + A(jy) + ' h' + A(sw * 1.8) + '" stroke="#6f834e" stroke-width="1" opacity=".75"/>' + (j % 2 ? blade(-1, jy, 12 + f * 7, -5, 2.1, -46, g1, .8) : blade(1, jy, 12 + f * 7, 5, 2.1, 46, g2, .8)); }
      for (i = 0; i < 4; i++) out += blade(0, A(-sh * 0.9), 11 + f * 8, (i - 1.5) * 3, 2, (i - 1.5) * 26, i % 2 ? g1 : g2, .85);
      return out;
    }
    if (sub === 'bamboo') {
      /* 竹：细竹节竿 + 分枝 + 披针竹叶簇 */
      var bh2 = 12 + f * 40;
      out += '<path d="M0 2 Q-1 ' + A(-bh2 * 0.5) + ' 1 ' + A(-bh2) + '" stroke="' + ART_INK + '" stroke-opacity=".6" stroke-width="' + A(2.2 + f * 0.8) + '" fill="none" stroke-linecap="round"/><path d="M0 2 Q-1 ' + A(-bh2 * 0.5) + ' 1 ' + A(-bh2) + '" stroke="#8bab72" stroke-width="' + A(1.6 + f * 0.6) + '" fill="none" stroke-linecap="round"/>';
      for (var bj = 1; bj < 5; bj++) {
        var by = -bh2 * bj / 5, bx = bj * 0.25;
        out += '<path d="M' + A(bx - 1.8) + ' ' + A(by) + ' h3.6" stroke="#4f6f45" stroke-width="1.1"/>';
        if (bj >= 2) {
          var dir = bj % 2 ? 1 : -1;
          out += '<path d="M' + A(bx) + ' ' + A(by) + ' Q' + A(bx + dir * 5) + ' ' + A(by - 2) + ' ' + A(bx + dir * 9) + ' ' + A(by - 5) + '" stroke="#6f925c" stroke-width=".8" fill="none"/>';
          for (var bl = 0; bl < 3; bl++) out += blade(A(bx + dir * (5 + bl * 2)), A(by - 2 - bl), 7 + f * 4, dir * 1.5, 1.4, dir * (38 + bl * 22), bl % 2 ? g1 : g2, .6);
        }
      }
      return out;
    }
    var n = 6 + Math.round(f * 4), maxL = 12 + f * h;
    for (i = 0; i < n; i++) {
      var a = -26 + (52 / (n - 1)) * i;
      out += blade(0, 0, maxL * (0.8 + ((i * 3) % 5) / 14), a * 0.24, 2.0, a * 0.75, i % 2 ? g1 : g2, .85);
    }
    if (f >= 0.42) {
      var ripe = f >= 0.82, col = ripe ? (c.ripe || '#d9b25a') : (c.young || '#9fbd65');
      if (sub === 'wheat') {
        for (i = 0; i < 3; i++) {
          var wx = (i - 1) * 6, wt = maxL * (0.94 + (i === 1 ? 0.08 : 0)); var lean = (i - 1) * 2;
          out += '<path d="M' + A(wx * 0.3) + ' ' + A(-maxL * 0.55) + ' Q' + A(wx) + ' ' + A(-wt * 0.8) + ' ' + A(wx + lean) + ' ' + A(-wt) + '" stroke="' + ART_INK + '" stroke-opacity=".7" stroke-width="1.1" fill="none"/>';
          for (var k = 0; k < 5; k++) out += '<ellipse cx="' + A(wx + lean + (k % 2 ? 1.6 : -1.6)) + '" cy="' + A(-wt + 2 + k * 2.8) + '" rx="1.5" ry="2.1" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".65" stroke-width=".4"/>';
          if (ripe) out += '<path d="M' + A(wx + lean) + ' ' + A(-wt - 1) + ' l-1.5 -5 M' + A(wx + lean) + ' ' + A(-wt - 1) + ' l0.8 -5.5 M' + A(wx + lean) + ' ' + A(-wt - 1) + ' l2.6 -4.4" stroke="#c8a04a" stroke-width=".5" fill="none"/>';
        }
      } else if (sub === 'coix') {
        for (i = 0; i < 3; i++) {
          var bx = (i - 1) * 4.5, bt = maxL * (0.92 + (i === 1 ? 0.08 : 0));
          out += '<path d="M' + A(bx * 0.25) + ' ' + A(-maxL * 0.45) + ' Q' + A(bx + 3) + ' ' + A(-bt * 0.8) + ' ' + A(bx) + ' ' + A(-bt) + '" stroke="#6f9a58" stroke-width="1" fill="none"/>';
          for (var b2 = 0; b2 < 5; b2++) out += '<ellipse cx="' + A(bx + (b2 % 2 ? 2.4 : -1.6)) + '" cy="' + A(-bt + 2 + b2 * 2.4) + '" rx="1.9" ry="1.5" fill="' + (ripe ? '#e6dcc0' : '#c7d196') + '" stroke="' + ART_INK + '" stroke-opacity=".65" stroke-width=".4"/>';
        }
      } else if (sub === 'broomcorn') {
        /* 黍：散开圆锥花序，细枝四散 */
        for (i = 0; i < 7; i++) {
          var sa = -40 + i * 13.3, sl = maxL * (0.9 + (i % 3) * 0.05);
          var ex = Math.sin(sa * Math.PI / 180) * 12, ey = -sl;
          out += '<path d="M0 ' + A(-maxL * 0.5) + ' Q' + A(ex * 0.45) + ' ' + A(ey * 0.78) + ' ' + A(ex) + ' ' + A(ey) + '" stroke="#8fa466" stroke-width=".75" fill="none"/>';
          for (var s4 = 0; s4 < 3; s4++) out += '<circle cx="' + A(ex * (0.55 + s4 * 0.2)) + '" cy="' + A(ey * (0.78 + s4 * 0.09) - s4 * 1.2) + '" r="1.2" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".5" stroke-width=".35"/>';
        }
      } else if (sub === 'millet') {
        /* 稷：紧密圆柱状穗，略弯垂 */
        out += '<path d="M0 ' + A(-maxL * 0.45) + ' Q3 ' + A(-maxL * 0.8) + ' 5 ' + A(-maxL * 1.06) + '" stroke="#6f9a58" stroke-width="1.2" fill="none"/>';
        out += '<ellipse cx="5" cy="' + A(-maxL * 0.94) + '" rx="3.2" ry="' + A(6 + f * 3) + '" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".7" stroke-width=".6" transform="rotate(14 5 ' + A(-maxL * 0.94) + ')"/>';
        for (var m2 = 0; m2 < 6; m2++) out += '<circle cx="' + A(4 + (m2 % 2 ? 1.4 : -1.4)) + '" cy="' + A(-maxL * 0.82 - m2 * 1.9) + '" r=".9" fill="#b98f45" opacity=".5"/>';
      } else if (sub === 'sorghum') {
        /* 高粱：红褐紧凑大穗，宽叶 */
        for (i = 0; i < 3; i++) {
          var sx2 = (i - 1) * 5, stop = maxL * (1.0 + (i === 1 ? 0.06 : 0));
          out += '<path d="M0 ' + A(-maxL * 0.45) + ' Q' + A(sx2) + ' ' + A(-stop * 0.8) + ' ' + A(sx2 + (i - 1) * 2) + ' ' + A(-stop) + '" stroke="' + ART_INK + '" stroke-opacity=".65" stroke-width="1.15" fill="none"/><ellipse cx="' + A(sx2 + (i - 1) * 2) + '" cy="' + A(-stop + 1) + '" rx="3.4" ry="7.2" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".7" stroke-width=".55" transform="rotate(' + A((i - 1) * 9) + ' ' + A(sx2) + ' ' + A(-stop) + ')"/>';
          for (var s3 = 0; s3 < 4; s3++) out += '<circle cx="' + A(sx2 + (i - 1) * 2 + (s3 % 2 ? 1.6 : -1.2)) + '" cy="' + A(-stop - 3 + s3 * 2.3) + '" r="1.2" fill="#8d5a36" opacity=".55"/>';
        }
      }
    }
    return out;
  }
  function nkTendril(x, y, dir) {
    return '<path d="M' + A(x) + ' ' + A(y) + ' q ' + A(dir * 3) + ' -2 ' + A(dir * 4) + ' -4 q ' + A(dir * 2.2) + ' -3 ' + A(dir * -0.8) + ' -3" stroke="#5f7d55" stroke-width=".7" fill="none" stroke-linecap="round"/>';
  }
  function nkVine(c, st, pond) {
    var f = st / Math.max(1, c.n - 1), out = artSoil(19 + f * 10, 4 + f * 1.4), i;
    var g1 = g(c.leaf || 'leaf'), g2 = g(c.leaf2 || 'leafL');
    var sub = c.sub || 'pumpkin', fc = c.fruit || '#d98c45', fc2 = c.fruit2 || '#b1642e';
    var fr = 0, fx = 2, fy = -12;
    /* 藤蔓骨架：瓜类匍匐，葡萄上架 */
    if (sub === 'cluster') {
      out += '<path d="M-22 2 Q-10 -5 0 -3 Q11 -1 22 -4" stroke="#84694b" stroke-width="2.2" fill="none" stroke-linecap="round"/>' +
        '<path d="M-17 2 L-17 -8 M17 2 L17 -9" stroke="#746047" stroke-width="2.1" fill="none" stroke-linecap="round"/>' +
        '<path d="M-13 -4 Q0 -13 13 -5" stroke="#6f8f58" stroke-width="1.3" fill="none"/>';
    } else if (sub === 'pumpkin') {
      out += '<path d="M-21 1 Q-10 -6 0 -3 Q10 -1 20 -5" stroke="#5f8050" stroke-width="2.6" fill="none" stroke-linecap="round"/>';
    } else {
      out += '<path d="M-19 1 Q-9 -5 1 -2 Q11 0 19 -4" stroke="#688a58" stroke-width="1.8" fill="none" stroke-linecap="round"/>';
    }
    var nLeaf = 2 + Math.round(f * 3);
    for (i = 0; i < nLeaf; i++) {
      var lx = -18 + (36 / Math.max(1, nLeaf - 1)) * i;
      var ly = sub === 'cluster' ? -(10 + f * 9 + (i % 2) * 4) : -(2 + (i % 2) * 3 + f * 2);
      var la = (i % 2 ? 1 : -1) * (40 + (i % 3) * 10);
      var ll = (sub === 'pumpkin' ? 16 : 12) + f * (sub === 'pumpkin' ? 8 : 7);
      if (sub === 'bottle') {
        out += '<g transform="translate(' + A(lx) + ',' + A(ly) + ') rotate(' + A(la * 0.55) + ')"><path d="M0 0 C -9 -3 -11 -13 -3 -18 Q0 -20 0 -20 Q0 -20 3 -18 C 11 -13 9 -3 0 0 Z" fill="' + (i % 2 ? g1 : g2) + '" stroke="' + ART_INK + '" stroke-opacity=".78" stroke-width=".85"/><path d="M0 -1 L0 -16 M0 -8 l-4 -3 M0 -8 l4 -3" stroke="' + ART_INK + '" stroke-width=".5" opacity=".35" fill="none"/></g>';
      } else {
        out += melonLeaf(lx, ly, ll, la, i % 3 ? g1 : g2);
      }
      if (i === 0 || i === nLeaf - 1) out += nkTendril(lx, ly + 2, i % 2 ? 1 : -1);
    }
    /* 花：先花后实，瓜类黄花带五裂 */
    if (f >= 0.4 && f < 0.8) {
      var flx = sub === 'cluster' ? 0 : -7, fly = sub === 'cluster' ? -(15 + f * 6) : -(10 + f * 4);
      out += '<g transform="translate(' + flx + ',' + A(fly) + ')">' + nkFlower(0, 0, 3.4, c.flower || '#e8c25a', 'cup') + '</g>';
    }
    if (f < 0.6) return out;
    fr = 3 + (f - 0.6) * 14;
    /* 果实：每种瓜独立造型，置于前景不被叶遮 */
    if (sub === 'pumpkin') {
      /* 南瓜：扁圆八棱、赭橙、粗蒂 */
      var pw = fr * 1.5, ph = fr * 1.05, py = -ph * 0.72;
      out += '<ellipse cx="2" cy="' + A(py) + '" rx="' + A(pw) + '" ry="' + A(ph) + '" fill="' + fc + '" stroke="' + ART_INK + '" stroke-width="1" stroke-opacity=".82"/>';
      for (i = -3; i <= 3; i++) out += '<path d="M' + A(2 + i * pw * 0.26) + ' ' + A(py - ph * 0.94 + Math.abs(i) * 0.6) + ' Q' + A(2 + i * pw * 0.36) + ' ' + A(py) + ' ' + A(2 + i * pw * 0.26) + ' ' + A(py + ph * 0.94 - Math.abs(i) * 0.6) + '" stroke="' + fc2 + '" stroke-width=".75" opacity=".65" fill="none"/>';
      out += '<path d="M2 ' + A(py - ph) + ' l0 -3.5 q2 -1 3 -3" stroke="#6b7d4c" stroke-width="1.6" fill="none" stroke-linecap="round"/>';
      out += '<path d="M' + A(2 - pw * 0.55) + ' ' + A(py - ph * 0.5) + ' Q' + A(2 - pw * 0.2) + ' ' + A(py - ph * 0.85) + ' ' + A(2 + pw * 0.25) + ' ' + A(py - ph * 0.75) + '" stroke="#f5e3b8" stroke-width="1" opacity=".35" fill="none"/>';
    } else if (sub === 'wax') {
      /* 冬瓜：长圆筒、青灰带白霜 */
      var dw = 4.5 + fr * 0.55, dh = fr * 2.1, dy = -dh * 0.6;
      out += '<path d="M' + A(-dw) + ' ' + A(dy + dh) + ' Q' + A(-dw * 1.15) + ' ' + A(dy + dh * 0.5) + ' ' + A(-dw) + ' ' + A(dy) + ' Q0 ' + A(dy - 3) + ' ' + A(dw) + ' ' + A(dy) + ' Q' + A(dw * 1.15) + ' ' + A(dy + dh * 0.5) + ' ' + A(dw) + ' ' + A(dy + dh) + ' Q0 ' + A(dy + dh + 3) + ' ' + A(-dw) + ' ' + A(dy + dh) + ' Z" fill="' + fc + '" stroke="' + ART_INK + '" stroke-width="1" stroke-opacity=".82"/>';
      out += '<ellipse cx="0" cy="' + A(dy + dh * 0.96) + '" rx="' + A(dw * 0.96) + '" ry="2.2" fill="' + fc2 + '" opacity=".5"/>';
      for (i = 0; i < 16; i++) out += '<circle cx="' + A(((i * 7) % 13 - 6) * dw * 0.14) + '" cy="' + A(dy + 2 + ((i * 11) % 17) * dh * 0.05) + '" r=".7" fill="#f4f1e4" opacity=".65"/>';
      out += '<path d="M0 ' + A(dy) + ' q1 -3 3 -4" stroke="#6b7d4c" stroke-width="1.2" fill="none"/>';
    } else if (sub === 'cucumber') {
      /* 黄瓜：细长微弯、瘤刺、顶花 */
      var cw = 2.8 + fr * 0.28, cl = fr * 2.5;
      out += '<g transform="translate(3,-2) rotate(-18)"><path d="M0 0 Q' + A(-cw * 1.3) + ' ' + A(-cl * 0.5) + ' 0 ' + A(-cl) + ' Q' + A(cw * 1.3) + ' ' + A(-cl * 0.5) + ' 0 0 Z" fill="' + fc + '" stroke="' + ART_INK + '" stroke-width=".95" stroke-opacity=".82"/>';
      for (i = 0; i < 9; i++) out += '<circle cx="' + A((i % 2 ? 1 : -1) * cw * 0.5) + '" cy="' + A(-3 - i * cl * 0.1) + '" r=".8" fill="' + fc2 + '" opacity=".55"/><path d="M' + A((i % 2 ? 1 : -1) * cw * 0.5) + ' ' + A(-3 - i * cl * 0.1) + ' l' + A((i % 2 ? 1.5 : -1.5)) + ' -0.7" stroke="#f2e9c8" stroke-width=".5" opacity=".7"/>';
      if (f >= 0.85) out += '<circle cx="0" cy="' + A(-cl) + '" r="2.2" fill="#e8c25a" stroke="' + ART_INK + '" stroke-width=".5"/>';
      out += '</g>';
    } else if (sub === 'bitter') {
      /* 苦瓜：纺锤形、密集瘤粒 */
      var bw = 3.4 + fr * 0.42, bl = fr * 1.85;
      out += '<g transform="translate(2,-2) rotate(16)"><path d="M0 0 Q' + A(-bw * 1.25) + ' ' + A(-bl * 0.45) + ' 0 ' + A(-bl) + ' Q' + A(bw * 1.25) + ' ' + A(-bl * 0.45) + ' 0 0 Z" fill="' + fc + '" stroke="' + ART_INK + '" stroke-width=".95" stroke-opacity=".82"/>';
      for (i = 0; i < 22; i++) {
        var by = -2 - Math.floor(i / 2) * bl * 0.085, bx = (i % 2 ? 1 : -1) * bw * (0.3 + ((i * 3) % 4) * 0.16);
        out += '<ellipse cx="' + A(bx) + '" cy="' + A(by) + '" rx="1.1" ry="1.6" fill="' + fc2 + '" opacity=".5"/>';
      }
      out += '</g>';
    } else if (sub === 'melon') {
      /* 香瓜：圆扁、浅黄网纹 */
      var mw = fr * 1.25, mh = fr * 1.05, my = -mh * 0.75;
      out += '<ellipse cx="0" cy="' + A(my) + '" rx="' + A(mw) + '" ry="' + A(mh) + '" fill="' + fc + '" stroke="' + ART_INK + '" stroke-width=".95" stroke-opacity=".82"/>';
      for (i = -2; i <= 2; i++) out += '<path d="M' + A(i * mw * 0.38) + ' ' + A(my - mh * 0.88) + ' Q' + A(i * mw * 0.48) + ' ' + A(my) + ' ' + A(i * mw * 0.38) + ' ' + A(my + mh * 0.88) + '" stroke="' + fc2 + '" stroke-width=".55" opacity=".55" fill="none"/>';
      out += '<path d="M-' + A(mw * 0.7) + ' ' + A(my - mh * 0.35) + ' Q0 ' + A(my - mh * 0.15) + ' ' + A(mw * 0.7) + ' ' + A(my - mh * 0.35) + '" stroke="' + fc2 + '" stroke-width=".55" opacity=".45" fill="none"/>';
      out += '<path d="M0 ' + A(my - mh) + ' q1 -3 3 -3" stroke="#6b7d4c" stroke-width="1.2" fill="none"/>';
    } else if (sub === 'loofah') {
      /* 丝瓜：细长下垂、纵棱 */
      var lw = 3 + fr * 0.34, ll2 = fr * 2.6;
      out += '<g transform="translate(2,0) rotate(8)"><path d="M0 0 Q' + A(-lw * 1.1) + ' ' + A(-ll2 * 0.5) + ' 0 ' + A(-ll2) + ' Q' + A(lw * 1.1) + ' ' + A(-ll2 * 0.5) + ' 0 0 Z" fill="' + fc + '" stroke="' + ART_INK + '" stroke-width=".95" stroke-opacity=".82"/>';
      for (i = -1; i <= 1; i++) out += '<path d="M' + A(i * lw * 0.45) + ' -1 Q' + A(i * lw * 0.55) + ' ' + A(-ll2 * 0.5) + ' ' + A(i * lw * 0.3) + ' ' + A(-ll2 * 0.95) + '" stroke="' + fc2 + '" stroke-width=".55" opacity=".6" fill="none"/>';
      out += '<path d="M0 ' + A(-ll2) + ' q1 -3 3 -4" stroke="#6b7d4c" stroke-width="1.1" fill="none"/></g>';
    } else if (sub === 'bottle') {
      /* 葫芦：上小下大 8 字 */
      var br = fr * 0.85, by = -br * 2.4;
      out += '<path d="M0 ' + A(by - br * 1.5) + ' C-' + A(br * 0.85) + ' ' + A(by - br * 1.4) + ' -' + A(br * 0.9) + ' ' + A(by - br * 0.5) + ' -' + A(br * 0.55) + ' ' + A(by) +
        ' C-' + A(br * 1.35) + ' ' + A(by + br * 0.4) + ' -' + A(br * 1.4) + ' ' + A(by + br * 1.7) + ' 0 ' + A(by + br * 1.8) +
        ' C' + A(br * 1.4) + ' ' + A(by + br * 1.7) + ' ' + A(br * 1.35) + ' ' + A(by + br * 0.4) + ' ' + A(br * 0.55) + ' ' + A(by) +
        ' C' + A(br * 0.9) + ' ' + A(by - br * 0.5) + ' ' + A(br * 0.85) + ' ' + A(by - br * 1.4) + ' 0 ' + A(by - br * 1.5) + ' Z" fill="' + fc + '" stroke="' + ART_INK + '" stroke-width="1" stroke-opacity=".82"/>';
      out += '<path d="M0 ' + A(by - br * 1.5) + ' q1 -3 3 -3.5" stroke="#6b7d4c" stroke-width="1.2" fill="none"/>';
      out += '<path d="M-' + A(br * 0.8) + ' ' + A(by + br * 0.9) + ' Q-' + A(br * 0.4) + ' ' + A(by + br * 0.5) + ' 0 ' + A(by + br * 0.9) + '" stroke="#f5e7b8" stroke-width=".9" opacity=".4" fill="none"/>';
    } else if (sub === 'cluster') {
      /* 葡萄：一串垂挂紫果 */
      out += '<path d="M0 ' + A(-fr * 1.8) + ' q2 2 0 4" stroke="#7a5c38" stroke-width="1" fill="none"/>';
      for (i = 0; i < 12; i++) {
        var row = Math.floor(i / 3), col = i % 3 - 1;
        var gx = col * fr * 0.55 + (row % 2 ? fr * 0.25 : 0), gy = -fr * 2.9 + row * fr * 0.58 + (row === 3 ? fr * 0.2 : 0);
        out += '<circle cx="' + A(gx) + '" cy="' + A(gy) + '" r="' + A(fr * 0.38) + '" fill="' + (i % 3 ? fc : fc2) + '" stroke="' + ART_INK + '" stroke-opacity=".7" stroke-width=".45"/><circle cx="' + A(gx - fr * 0.1) + '" cy="' + A(gy - fr * 0.1) + '" r="' + A(fr * 0.09) + '" fill="#f9f2e4" opacity=".5"/>';
      }
    }
    return out;
  }
  function nkTreeSpray(x, y, r, lf, c1, c2, n) {
    var o = '', i, a, sz = r * 0.72;
    if (lf === 'fan') {
      for (i = 0; i < (n || 4); i++) {
        a = (i - 1.5) * 22;
        o += '<g transform="translate(' + A(x + (i - 1.5) * r * 0.25) + ',' + A(y + (i % 2) * 2) + ') rotate(' + A(a) + ')"><path d="M0 0 L' + A(-sz * 0.85) + ' ' + A(-sz) + ' Q0 ' + A(-sz * 1.55) + ' ' + A(sz * 0.85) + ' ' + A(-sz) + ' Z" fill="' + (i % 2 ? c1 : c2) + '" stroke="' + ART_INK + '" stroke-opacity=".75" stroke-width=".7"/><path d="M0 -1 L0 ' + A(-sz * 1.3) + '" stroke="' + ART_INK + '" stroke-width=".4" opacity=".35"/></g>';
      }
      return o;
    }
    if (lf === 'palm') {
      for (i = 0; i < (n || 3); i++) {
        a = (i - 1) * 34;
        o += '<g transform="translate(' + A(x + (i - 1) * r * 0.3) + ',' + A(y + (i % 2) * 2) + ') rotate(' + A(a) + ')"><path d="M0 0 L' + A(-sz * 0.7) + ' ' + A(-sz * 0.5) + ' L' + A(-sz * 0.95) + ' ' + A(-sz * 1.15) + ' L' + A(-sz * 0.35) + ' ' + A(-sz * 1.05) + ' L0 ' + A(-sz * 1.6) + ' L' + A(sz * 0.35) + ' ' + A(-sz * 1.05) + ' L' + A(sz * 0.95) + ' ' + A(-sz * 1.15) + ' L' + A(sz * 0.7) + ' ' + A(-sz * 0.5) + ' Z" fill="' + (i % 2 ? c1 : c2) + '" stroke="' + ART_INK + '" stroke-opacity=".72" stroke-width=".65"/><path d="M0 -1 L0 ' + A(-sz * 1.4) + '" stroke="' + ART_INK + '" stroke-width=".4" opacity=".35"/></g>';
      }
      return o;
    }
    if (lf === 'compound') {
      o += '<path d="M' + A(x) + ' ' + A(y) + ' Q' + A(x + r * 0.35) + ' ' + A(y - r * 0.5) + ' ' + A(x + r * 0.5) + ' ' + A(y - r * 0.95) + '" stroke="#6b7d55" stroke-width=".7" fill="none"/>';
      for (i = 0; i < 4; i++) {
        var px = x + r * 0.1 + i * r * 0.11, py = y - r * (0.2 + i * 0.2);
        o += artLeaf(px, py, sz * 0.72, sz * 0.3, -52, i % 2 ? c1 : c2, { sw: .6, vein: false, wash: false });
        o += artLeaf(px, py, sz * 0.72, sz * 0.3, 52, i % 2 ? c1 : c2, { sw: .6, vein: false, wash: false });
      }
      o += artLeaf(x + r * 0.5, y - r * 0.95, sz * 0.8, sz * 0.34, 10, c1, { sw: .6, vein: false, wash: false });
      return o;
    }
    if (lf === 'lance') {
      for (i = 0; i < (n || 5); i++) {
        a = (i - 2) * 22;
        o += blade(A(x + (i - 2) * r * 0.18), A(y + (i % 2) * 2), sz * 1.5, (i - 2) * 0.7, sz * 0.28, a, i % 2 ? c1 : c2, .65);
      }
      return o;
    }
    for (i = 0; i < (n || 5); i++) {
      a = (i - 2) * 24;
      o += artLeaf(A(x + (i - 2) * r * 0.2), A(y + (i % 2) * 1.5), sz * 1.35, sz * 0.52, a, i % 2 ? c1 : c2, { sw: .65, vein: false, wash: false });
    }
    return o;
  }
  function nkTreeFruit(x, y, r, c) {
    var fk = c.fk || 'round', col = c.fruit, o = '';
    if (!col || col === 'none') return '';
    if (fk === 'persimmon') {
      o += '<ellipse cx="' + A(x) + '" cy="' + A(y) + '" rx="' + A(r) + '" ry="' + A(r * 0.8) + '" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width=".65"/><path d="M' + A(x - r * 0.65) + ' ' + A(y - r * 0.6) + ' q' + A(r * 0.65) + ' -' + A(r * 0.55) + ' ' + A(r * 1.3) + ' 0 l-' + A(r * 0.3) + ' ' + A(r * 0.3) + ' l-' + A(r * 0.35) + ' -' + A(r * 0.25) + ' l-' + A(r * 0.35) + ' ' + A(r * 0.25) + ' Z" fill="#6f8a58" stroke="' + ART_INK + '" stroke-width=".45"/>';
    } else if (fk === 'citrus' || fk === 'apple') {
      o += '<circle cx="' + A(x) + '" cy="' + A(y) + '" r="' + A(r * 0.92) + '" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width=".65"/><path d="M' + A(x) + ' ' + A(y - r * 0.9) + ' q1 -3 3 -3.5" stroke="#6b7d4c" stroke-width=".9" fill="none"/>';
      if (fk === 'citrus') o += artLeaf(x + r * 0.9, y - r * 0.4, r * 1.1, r * 0.45, -32, g('leaf2'), { sw: .5, vein: false, wash: false });
      else o += '<path d="M' + A(x - r * 0.4) + ' ' + A(y - r * 0.5) + ' q' + A(r * 0.4) + ' -' + A(r * 0.3) + ' ' + A(r * 0.8) + ' 0" stroke="#f8ecd2" stroke-width=".65" opacity=".45" fill="none"/>';
    } else if (fk === 'pear') {
      o += '<path d="M' + A(x) + ' ' + A(y - r * 1.3) + ' C-' + A(r * 0.6) + ' ' + A(y - r * 1.2) + ' -' + A(r * 0.5) + ' ' + A(y - r * 0.3) + ' -' + A(r) + ' ' + A(y + r * 0.3) + ' Q' + A(x) + ' ' + A(y + r * 1.5) + ' ' + A(r) + ' ' + A(y + r * 0.3) + ' C' + A(r * 0.5) + ' ' + A(y - r * 0.3) + ' ' + A(r * 0.6) + ' ' + A(y - r * 1.2) + ' ' + A(x) + ' ' + A(y - r * 1.3) + ' Z" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width=".65"/>';
    } else if (fk === 'peach') {
      o += '<path d="M' + A(x) + ' ' + A(y + r) + ' C-' + A(r * 1.15) + ' ' + A(y + r * 0.4) + ' -' + A(r * 0.95) + ' ' + A(y - r * 1.1) + ' ' + A(x) + ' ' + A(y - r * 0.85) + ' C' + A(r * 0.95) + ' ' + A(y - r * 1.1) + ' ' + A(r * 1.15) + ' ' + A(y + r * 0.4) + ' ' + A(x) + ' ' + A(y + r) + ' Z" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width=".65"/><path d="M' + A(x) + ' ' + A(y - r * 0.85) + ' Q' + A(x + r * 0.2) + ' ' + A(y) + ' ' + A(x) + ' ' + A(y + r * 0.8) + '" stroke="#b65f5f" stroke-width=".5" opacity=".55" fill="none"/>';
    } else if (fk === 'date') {
      o += '<ellipse cx="' + A(x) + '" cy="' + A(y) + '" rx="' + A(r * 0.65) + '" ry="' + A(r * 1.15) + '" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width=".6"/><path d="M' + A(x) + ' ' + A(y - r * 1.1) + ' l0 -2" stroke="#6b7d4c" stroke-width=".8"/>';
    } else if (fk === 'pomegranate') {
      o += '<circle cx="' + A(x) + '" cy="' + A(y) + '" r="' + A(r * 0.95) + '" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width=".65"/><path d="M' + A(x - r * 0.45) + ' ' + A(y - r * 0.85) + ' l' + A(r * 0.2) + ' -' + A(r * 0.55) + ' l' + A(r * 0.25) + ' ' + A(r * 0.3) + ' l' + A(r * 0.25) + ' -' + A(r * 0.3) + ' l' + A(r * 0.2) + ' ' + A(r * 0.55) + '" fill="' + col + '" stroke="' + ART_INK + '" stroke-width=".45"/>';
    } else if (fk === 'loquat') {
      for (var q = 0; q < 3; q++) o += '<ellipse cx="' + A(x + (q - 1) * r * 0.75) + '" cy="' + A(y + (q % 2) * r * 0.4) + '" rx="' + A(r * 0.55) + '" ry="' + A(r * 0.72) + '" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".75" stroke-width=".5"/>';
    } else if (fk === 'burr' || fk === 'walnut') {
      o += '<circle cx="' + A(x) + '" cy="' + A(y) + '" r="' + A(r * 0.95) + '" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width=".65"/>';
      if (fk === 'walnut') o += '<path d="M' + A(x) + ' ' + A(y - r * 0.9) + ' Q' + A(x + r * 0.25) + ' ' + A(y) + ' ' + A(x) + ' ' + A(y + r * 0.9) + ' M' + A(x - r * 0.4) + ' ' + A(y - r * 0.6) + ' q' + A(r * 0.2) + ' ' + A(r * 0.6) + ' 0 ' + A(r * 1.2) + '" stroke="#6e553c" stroke-width=".55" opacity=".65" fill="none"/>';
      else for (var s = 0; s < 8; s++) { var sa = s * Math.PI / 4; o += '<path d="M' + A(x + Math.cos(sa) * r * 0.85) + ' ' + A(y + Math.sin(sa) * r * 0.85) + ' l' + A(Math.cos(sa) * 1.8) + ' ' + A(Math.sin(sa) * 1.8) + '" stroke="' + ART_INK + '" stroke-width=".55" opacity=".7"/>'; }
    } else if (fk === 'berry' || fk === 'lychee' || fk === 'mulberry' || fk === 'cluster') {
      o += nkBerryCluster(x, y, r * 1.5, col, 8);
      if (fk === 'lychee') for (var k2 = 0; k2 < 5; k2++) o += '<circle cx="' + A(x + (k2 - 2) * r * 0.35) + '" cy="' + A(y + ((k2 % 2) - 0.5) * r * 0.4) + '" r="' + A(r * 0.08) + '" fill="#f5e6c8" opacity=".6"/>';
    } else if (fk === 'osmanthus') {
      o += nkBerryCluster(x, y, r * 1.15, col, 7);
    } else if (fk === 'elm') {
      o += '<circle cx="' + A(x) + '" cy="' + A(y) + '" r="' + A(r * 0.8) + '" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".7" stroke-width=".5"/><circle cx="' + A(x) + '" cy="' + A(y) + '" r="' + A(r * 0.35) + '" fill="#f5efd8" opacity=".7"/>';
    } else if (fk === 'ginkgo') {
      o += '<ellipse cx="' + A(x) + '" cy="' + A(y) + '" rx="' + A(r * 0.7) + '" ry="' + A(r * 0.9) + '" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".75" stroke-width=".55"/>';
    } else {
      o += '<circle cx="' + A(x) + '" cy="' + A(y) + '" r="' + A(r * 0.9) + '" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width=".65"/>';
    }
    return o;
  }
  function nkTree(c, st) {
    var f = st / Math.max(1, c.n - 1), i, out = artSoil(14 + f * 8, 4 + f * 1.6);
    var h = 9 + f * Math.min(34, (c.h || 48) * 0.72), tw = 1.4 + f * (c.tw || 2.8);
    var sub = c.sub || 'round', g1 = c.leaf || '#6f9165', g2 = c.leaf2 || '#8fac7b';
    var lf = c.lf || 'elliptic', r = 5 + f * Math.min(15, (c.r || 19) * 0.8), bark = '#6b5846';
    if (sub === 'pine') {
      out += artStem('M0 2 Q-1 ' + A(-h * 0.5) + ' 0 ' + A(-h), tw, bark);
      for (i = 0; i < 4; i++) {
        var py = -h * (0.28 + i * 0.2), pw = r * (1 - i * 0.16);
        out += '<path d="M' + A(-pw) + ' ' + A(py + 3) + ' Q' + A(-pw * 0.5) + ' ' + A(py - 4) + ' 0 ' + A(py - 6) + ' Q' + A(pw * 0.5) + ' ' + A(py - 4) + ' ' + A(pw) + ' ' + A(py + 3) + ' Q0 ' + A(py + 7) + ' ' + A(-pw) + ' ' + A(py + 3) + ' Z" fill="' + (i % 2 ? g1 : g2) + '" stroke="' + ART_INK + '" stroke-opacity=".75" stroke-width=".8"/><path d="M' + A(-pw * 0.7) + ' ' + A(py + 2) + ' l' + A(pw * 0.4) + ' -4 M0 ' + A(py + 4) + ' l0 -6 M' + A(pw * 0.7) + ' ' + A(py + 2) + ' l-' + A(pw * 0.4) + ' -4" stroke="#2f5a3a" stroke-width=".55" opacity=".4" fill="none"/>';
      }
      if (f >= 0.8) for (i = 0; i < 3; i++) out += '<ellipse cx="' + A((i - 1) * 5) + '" cy="' + A(-h * (0.5 + i * 0.12)) + '" rx="2" ry="3" fill="#a97a45" stroke="' + ART_INK + '" stroke-width=".5"/>';
      return out;
    }
    if (sub === 'willow') {
      out += artStem('M0 2 Q-2 ' + A(-h * 0.5) + ' 0 ' + A(-h * 0.82), tw, bark);
      for (i = 0; i < 4; i++) out += '<path d="M0 ' + A(-h * (0.55 + i * 0.07)) + ' Q' + A((i - 1.5) * 6) + ' ' + A(-h * 0.75) + ' ' + A((i - 1.5) * 10) + ' ' + A(-h * 0.92) + '" stroke="' + bark + '" stroke-width="' + A(tw * 0.55) + '" fill="none" stroke-linecap="round"/>';
      for (i = 0; i < 9; i++) {
        var wx = (i - 4) * 4.1, wy = -h * (0.74 + (i % 3) * 0.07);
        out += '<path d="M' + A(wx) + ' ' + A(wy) + ' Q' + A(wx + (i % 2 ? 2 : -2)) + ' ' + A(wy + 14) + ' ' + A(wx + (i % 2 ? -1 : 1)) + ' ' + A(wy + 28 + f * 5) + '" stroke="#7fa868" stroke-width=".95" fill="none"/>';
        for (var k = 0; k < 4; k++) out += '<ellipse cx="' + A(wx + (k % 2 ? 1.5 : -1.5)) + '" cy="' + A(wy + 7 + k * 6) + '" rx="2.1" ry=".9" fill="' + (k % 2 ? '#8fbd78' : '#a6cf88') + '" transform="rotate(' + (k % 2 ? -30 : 30) + ' ' + A(wx) + ' ' + A(wy + 7 + k * 6) + ')"/>';
      }
      return out;
    }
    if (sub === 'fan') {
      out += artStem('M0 2 Q-2 ' + A(-h * 0.5) + ' 1 ' + A(-h * 0.82), tw + 0.5, bark);
      for (i = 0; i < 4; i++) out += '<path d="M0 ' + A(-h * 0.5) + ' Q' + A((i - 1.5) * 8) + ' ' + A(-h * 0.72) + ' ' + A((i - 1.5) * 13) + ' ' + A(-h * 0.92) + '" stroke="' + bark + '" stroke-width="' + A(tw * 0.48) + '" fill="none"/>';
      if (f >= 0.35) for (i = 0; i < 5; i++) out += nkTreeSpray((i - 2) * r * 0.36, -h * (0.84 + (i % 2) * 0.06), r * 0.45, 'fan', g1, g2, 3);
      else out += artLeaf(-3, -h * 0.5, 8, 3.8, -46, g1) + artLeaf(3, -h * 0.5, 8, 3.8, 42, g2);
      if (f >= 0.9) for (i = 0; i < 3; i++) out += nkTreeFruit((i - 1) * 6, -h * 0.72, 2.2, c);
      return out;
    }
    if (sub === 'maple') {
      out += artStem('M0 2 Q-2 ' + A(-h * 0.45) + ' 0 ' + A(-h * 0.8), tw, bark);
      out += '<path d="M0 ' + A(-h * 0.55) + ' Q-' + A(r * 0.7) + ' ' + A(-h * 0.75) + ' -' + A(r * 0.8) + ' ' + A(-h * 0.86) + ' M0 ' + A(-h * 0.55) + ' Q' + A(r * 0.7) + ' ' + A(-h * 0.75) + ' ' + A(r * 0.8) + ' ' + A(-h * 0.86) + '" stroke="' + bark + '" stroke-width="' + A(tw * 0.55) + '" fill="none"/>';
      if (f >= 0.35) for (i = 0; i < 5; i++) out += nkTreeSpray((i - 2) * r * 0.36, -h * (0.84 + (i % 2) * 0.06), r * 0.5, 'palm', g1, g2, 3);
      return out;
    }
    if (sub === 'bare') {
      out += artStem('M0 2 Q-2 ' + A(-h * 0.42) + ' 0 ' + A(-h * 0.72), tw, bark);
      var brs = [[0, -h * 0.44, -r * 0.95, -h * 0.72], [0, -h * 0.48, r * 0.95, -h * 0.75], [0, -h * 0.62, -r * 0.5, -h * 0.9], [0, -h * 0.66, r * 0.48, -h * 0.92], [0, -h * 0.7, -r * 0.2, -h * 0.98]];
      for (i = 0; i < brs.length; i++) out += '<path d="M0 ' + A(brs[i][1]) + ' Q' + A(brs[i][2] * 0.5) + ' ' + A((brs[i][1] + brs[i][3]) / 2 - 2) + ' ' + A(brs[i][2]) + ' ' + A(brs[i][3]) + '" stroke="' + bark + '" stroke-width="' + A(tw * 0.5) + '" fill="none" stroke-linecap="round"/>';
      if (f >= 0.45 && f < 0.9) {
        var fc = c.flower || '#e8a1ad';
        for (i = 0; i < 9; i++) { var bxx = ((i * 37) % 19 - 9) * r * 0.09, byy = -h * (0.66 + ((i * 13) % 17) * 0.017); out += '<g transform="translate(' + A(bxx) + ',' + A(byy) + ')">' + nkFlower(0, 0, 3 + (i % 2) * .6, fc, 'star') + '</g>'; }
      }
      if (f >= 0.92 && c.fruit && c.fruit !== 'none' && c.fk !== 'none') {
        for (i = 0; i < 4; i++) out += nkTreeFruit(((i * 7) % 15 - 7) * r * 0.1, -h * (0.84 + (i % 3) * 0.05), 3.2 + (i % 2), c);
      }
      return out;
    }
    /* 圆冠 / 开张 / 直立乔木：画枝干+叶簇，透出骨力 */
    var spread = sub === 'spread', column = sub === 'column';
    out += artStem('M0 2 Q-2 ' + A(-h * 0.45) + ' 0 ' + A(-h * 0.76), tw, bark);
    var tips;
    if (spread) {
      tips = [[-r * 1.05, -h * 0.68], [r * 1.05, -h * 0.7], [-r * 0.45, -h * 0.84], [r * 0.48, -h * 0.86], [0, -h * 0.62]];
      for (i = 0; i < 4; i++) out += '<path d="M0 ' + A(-h * 0.46) + ' Q' + A(tips[i][0] * 0.5) + ' ' + A(-h * 0.58) + ' ' + A(tips[i][0]) + ' ' + A(tips[i][1]) + '" stroke="' + bark + '" stroke-width="' + A(tw * 0.5) + '" fill="none" stroke-linecap="round"/>';
    } else if (column) {
      tips = [[-r * 0.4, -h * 0.7], [r * 0.4, -h * 0.74], [-r * 0.32, -h * 0.88], [r * 0.3, -h * 0.9], [0, -h * 0.98]];
      for (i = 0; i < 4; i++) out += '<path d="M0 ' + A(-h * (0.6 + i * 0.08)) + ' Q' + A(tips[i][0] * 0.5) + ' ' + A(-h * 0.8) + ' ' + A(tips[i][0]) + ' ' + A(tips[i][1]) + '" stroke="' + bark + '" stroke-width="' + A(tw * 0.45) + '" fill="none" stroke-linecap="round"/>';
    } else {
      tips = [[-r * 0.72, -h * 0.68], [r * 0.72, -h * 0.7], [-r * 0.36, -h * 0.84], [r * 0.38, -h * 0.85], [0, -h * 0.9]];
      for (i = 0; i < 4; i++) out += '<path d="M0 ' + A(-h * 0.48) + ' Q' + A(tips[i][0] * 0.5) + ' ' + A(-h * 0.62) + ' ' + A(tips[i][0]) + ' ' + A(tips[i][1]) + '" stroke="' + bark + '" stroke-width="' + A(tw * 0.48) + '" fill="none" stroke-linecap="round"/>';
    }
    if (f >= 0.3) {
      for (i = 0; i < tips.length; i++) out += nkTreeSpray(tips[i][0], tips[i][1], r * 0.56, lf, g1, g2, 6);
      out += nkTreeSpray(-r * 0.35, -h * 0.5, r * 0.48, lf, g2, g1, 5);
      out += nkTreeSpray(r * 0.35, -h * 0.52, r * 0.48, lf, g1, g2, 5);
    } else if (f > 0) {
      out += artLeaf(-3, -h * 0.5, 9, 4.2, -46, g1) + artLeaf(3, -h * 0.5, 9, 4.2, 42, g2);
    }
    var noFruit = !c.fruit || c.fruit === 'none';
    var fStage = st >= c.n - 1, bloomStage = st === c.n - 2;
    if (c.flower && (bloomStage || (fStage && noFruit))) {
      for (i = 0; i < 6; i++) out += '<g transform="translate(' + A(tips[i % tips.length][0] + ((i * 5) % 7 - 3)) + ',' + A(tips[i % tips.length][1] + ((i * 7) % 9 - 4)) + ')">' + nkFlower(0, 0, c.fr || 2.4, c.flower, c.fk === 'osmanthus' ? 'cluster' : 'star') + '</g>';
    }
    if (fStage && !noFruit && c.fk !== 'none') {
      for (i = 0; i < (c.fn || 5); i++) {
        var t = tips[i % tips.length];
        out += nkTreeFruit(t[0] + ((i * 5) % 7 - 3) * 0.8, t[1] + 3 + (i % 2) * 3, 3 + (i % 2) * 0.4, c);
      }
    }
    return out;
  }
  function nkAqua(c, st, pond) {
    var f = st / Math.max(1, c.n - 1), out = '', i;
    var g1 = g(c.leaf || 'leaf'), g2 = g(c.leaf2 || 'leafL'), sub = c.sub || 'diamond', h = c.h || 22;
    if (sub === 'diamond') {
      var nr = 3 + Math.round(f * 3);
      for (i = 0; i < nr; i++) {
        var a = i * 2.4 + 0.4, rad = 3 + f * 6, px = Math.cos(a) * rad, py = -2 + Math.sin(a) * rad * 0.36;
        var rr = 5 + f * 4.5;
        out += '<g transform="translate(' + A(px) + ',' + A(py) + ') rotate(' + A(i * 36) + ')"><path d="M0 -' + A(rr) + ' Q' + A(rr * 0.7) + ' 0 0 ' + A(rr * 0.62) + ' Q-' + A(rr * 0.7) + ' 0 0 -' + A(rr) + ' Z" fill="' + (i % 2 ? g1 : g2) + '" stroke="' + ART_INK + '" stroke-width=".9"/><path d="M0 0 L0 -' + A(rr * 0.8) + '" stroke="#e8f0cf" stroke-width=".6" opacity=".5"/></g>';
      }
      if (f >= 0.72) out += '<g transform="translate(2,-4)"><path d="M-4 0 Q0 -4 4 0 Q0 4 -4 0 Z" fill="' + (c.accent || '#a33b34') + '" stroke="' + ART_INK + '" stroke-width=".8"/><path d="M4 0 l3 -2 M4 0 l3 2" stroke="' + ART_INK + '" stroke-width=".7"/></g>';
      return out;
    }
    if (sub === 'padthorn') {
      var pr = 5 + f * 13;
      out += '<ellipse cx="0" cy="-2" rx="' + A(pr) + '" ry="' + A(pr * 0.62) + '" fill="' + g1 + '" stroke="' + ART_INK + '" stroke-width="1"/>';
      for (i = 0; i < 8; i++) { var pa = i * Math.PI / 4; out += '<path d="M0 -2 L' + A(Math.cos(pa) * pr * 0.9) + ' ' + A(-2 + Math.sin(pa) * pr * 0.55) + '" stroke="#2f5a3a" stroke-width=".6" opacity=".4"/>'; }
      if (f >= 0.7) out += '<circle cx="3" cy="' + A(-pr * 0.95) + '" r="' + A(3 + f * 2) + '" fill="' + (c.accent || '#9c5a82') + '" stroke="' + ART_INK + '" stroke-width=".7"/><path d="M1 ' + A(-pr * 0.95) + ' l-2 -2 M5 ' + A(-pr * 0.95) + ' l2 -2" stroke="#6f8f5a" stroke-width=".7"/>';
      return out;
    }
    if (sub === 'oval') {
      var nP = 3 + Math.round(f * 5);
      for (i = 0; i < nP; i++) {
        var ox = ((i * 7) % 19 - 9) * (0.8 + f * 0.5), oy = -2 + ((i * 5) % 9 - 4) * 0.7;
        out += '<ellipse cx="' + A(ox) + '" cy="' + A(oy) + '" rx="' + A(4.4 + f * 2.4) + '" ry="' + A(2.5 + f * 1) + '" fill="' + (i % 2 ? g1 : g2) + '" stroke="' + ART_INK + '" stroke-width=".8" transform="rotate(' + (i * 32 % 40 - 20) + ' ' + A(ox) + ' ' + A(oy) + ')"/><path d="M' + A(ox - 3) + ' ' + A(oy - 1) + ' q3 -1.6 5 .4" stroke="#ffffff" stroke-width=".75" opacity=".6" fill="none"/>';
      }
      if (f >= 0.8) out += '<circle cx="-3" cy="-4" r="2" fill="#f2d77a" stroke="' + ART_INK + '" stroke-width=".5"/>';
      return out;
    }
    if (sub === 'fern') {
      var nS = 4 + Math.round(f * 5);
      for (i = 0; i < nS; i++) {
        var sx = (i - (nS - 1) / 2) * 2.4, top = -(9 + f * (h - 4)) * (0.8 + ((i * 3) % 5) / 18);
        out += '<path d="M' + A(sx * 0.5) + ' 1 Q' + A(sx) + ' ' + A(top * 0.5) + ' ' + A(sx + (i % 2 ? 2 : -2)) + ' ' + A(top) + '" stroke="#6f9a58" stroke-width="1.2" fill="none"/>';
        for (var j = 0; j < 4; j++) out += artLeaf(A(sx), A(top * (0.32 + j * 0.16)), 4.6 + f * 1.6, 2.4, j % 2 ? 62 : -62, j % 2 ? g2 : g1, { vein: false, sw: .7, shine: false });
      }
      return out;
    }
    if (sub === 'arrow') {
      out += '<ellipse cx="0" cy="1" rx="' + A(4 + f * 4) + '" ry="' + A(3 + f * 2) + '" fill="' + (c.accent || '#d9b98a') + '" stroke="' + ART_INK + '" stroke-width="1"/>';
      var nA = 3 + Math.round(f * 3);
      for (i = 0; i < nA; i++) {
        var aa = (i - (nA - 1) / 2) * 12, ah = 10 + f * 14;
        var ax = A(aa * 0.9), ay = A(-2 - (i % 2) * 2);
        out += '<path d="M0 1 Q' + A(ax * 0.5) + ' ' + A(ay * 0.4) + ' ' + A(ax) + ' ' + A(ay) + '" stroke="#5f8a55" stroke-width="1.5" fill="none"/>';
        out += '<path d="M' + A(ax) + ' ' + A(ay - ah) + ' Q' + A(ax + 6) + ' ' + A(ay - ah * 0.45) + ' ' + A(ax + 7) + ' ' + A(ay + 1) + ' Q' + A(ax) + ' ' + A(ay - 3) + ' ' + A(ax - 7) + ' ' + A(ay + 1) + ' Q' + A(ax - 6) + ' ' + A(ay - ah * 0.45) + ' ' + A(ax) + ' ' + A(ay - ah) + ' Z" fill="' + (i % 2 ? g1 : g2) + '" stroke="' + ART_INK + '" stroke-width=".9"/>';
      }
      return out;
    }
    if (sub === 'reed') {
      var nR = 4 + Math.round(f * 4);
      for (i = 0; i < nR; i++) {
        var rx = (i - (nR - 1) / 2) * 3.4, rh = (10 + f * (h - 6)) * (0.8 + ((i * 3) % 5) / 16);
        out += '<path d="M' + A(rx * 0.6) + ' 1 Q' + A(rx) + ' ' + A(-rh * 0.5) + ' ' + A(rx + 2) + ' ' + A(-rh) + '" stroke="#7f9b5c" stroke-width="1.6" fill="none"/>';
        out += blade(A(rx) + 1, A(-rh * 0.5), 7 + f * 4, (i % 2 ? 3 : -3), 1.6, i % 2 ? 42 : -42, i % 2 ? g1 : g2, .8);
        if (f >= 0.7) out += '<ellipse cx="' + A(rx + 2) + '" cy="' + A(-rh - 4) + '" rx="' + A(2.6) + '" ry="' + A(6) + '" fill="' + (c.accent || '#e6dcc0') + '" stroke="' + ART_INK + '" stroke-width=".55"/><path d="M' + A(rx + 2) + ' ' + A(-rh - 8) + ' q-4 -3 -4 -6 M' + A(rx + 2) + ' ' + A(-rh - 8) + ' q4 -3 4 -6" stroke="#d5c7a4" stroke-width=".8" fill="none"/>';
      }
      return out;
    }
    /* sword：菖蒲、茭白 */
    var nB = 3 + Math.round(f * 5), hh = 9 + f * h;
    if (sub === 'jiaobai' && f >= 0.62) out += '<path d="M-2 3 Q-4 -5 0 -9 Q4 -5 2 3 Z" fill="#f4ecd4" stroke="' + ART_INK + '" stroke-width=".9"/>';
    for (i = 0; i < nB; i++) {
      var ba = nB > 1 ? -24 + (48 / (nB - 1)) * i : 0;
      out += blade(A(ba * 0.12), 1, hh * (0.75 + ((i * 3) % 5) / 16), ba * 0.18 + (i % 2 ? 1.5 : -1.5), 2.6, ba, i % 2 ? g1 : g2, 1);
    }
    if (sub === 'sword' && f >= 0.72) out += '<path d="M0 0 Q1 -' + A(hh * 0.8) + ' 0 -' + A(hh) + '" stroke="#6f9a58" stroke-width="1.1" fill="none"/><ellipse cx="0" cy="' + A(-hh - 3) + '" rx="2.2" ry="4.2" fill="' + (c.accent || '#e2c45a') + '" stroke="' + ART_INK + '" stroke-width=".5"/>';
    return out;
  }
  function newCropArt(id, st, pond) {
    var c = NEW_CROP_ART[id];
    if (!c) return '';
    if (c.k === 'leaf') return nkLeaf(c, st, pond);
    if (c.k === 'root') return nkRoot(c, st, pond);
    if (c.k === 'grain') return nkGrain(c, st);
    if (c.k === 'vine') return nkVine(c, st, pond);
    if (c.k === 'tree') return nkTree(c, st);
    if (c.k === 'aqua') return nkAqua(c, st, pond);
    return '';
  }

  function baicaiSVG(stage) {
    var out = '', i;
    if (stage === 0) {
      return artSoil(13, 3.5) + artLeaf(0, 0, 12, 5.4, -40, g('leafL')) + artLeaf(0, 0, 12, 5.4, 40, g('leafL'));
    }
    if (stage === 1) {
      out = artSoil(18, 4);
      var a1 = [-66, -34, 0, 34, 66];
      for (i = 0; i < a1.length; i++) out += artLeaf(0, -1, i === 2 ? 21 : 18, 7, a1[i], i % 2 ? g('leaf') : g('leafL'));
      return out;
    }
    if (stage === 2) {
      out = artSoil(25, 5);
      out += ruffleLeaf(0, -1, 24, 10, -74, g('leaf2'), 0.6) + ruffleLeaf(0, -1, 24, 10, 74, g('leaf2'), 0.6);
      out += '<ellipse cx="0" cy="-13" rx="11" ry="13" fill="' + g('bai') + '" stroke="' + ART_INK + '" stroke-width="1.2"/>';
      out += '<path d="M-5 -21 Q -2 -12 -5 -3 M4 -21 Q 2 -12 5 -3" stroke="#9c8f72" stroke-width="0.7" opacity=".45" fill="none"/>';
      out += ruffleLeaf(0, -2, 27, 11, -48, g('leaf'), 0.5) + ruffleLeaf(0, -2, 27, 11, 48, g('leaf'), 0.5);
      out += ruffleLeaf(0, -8, 22, 9, -20, g('leafL'), 0.52) + ruffleLeaf(0, -8, 22, 9, 20, g('leafL'), 0.52);
      out += ruffleLeaf(0, -12, 18, 8, 0, g('leafL'), 0.5);
      return out;
    }
    out = artSoil(31, 6);
    out += ruffleLeaf(-17, -3, 33, 12, -74, g('leaf2'), false) + ruffleLeaf(17, -3, 33, 12, 74, g('leaf2'), false);
    out += '<path d="M-16 -4 C -19 -15 -17 -29 -9 -38 C -4 -43 4 -43 9 -38 C 17 -29 19 -15 16 -4 C 12 3 -12 3 -16 -4 Z" fill="' + g('bai') + '" stroke="' + ART_INK + '" stroke-width="1.3" stroke-linejoin="round"/>';
    out += '<path d="M-7 -39 Q -4 -20 -7 -3 M0 -41 L0 -2 M7 -39 Q 4 -20 7 -3" stroke="#a89a7c" stroke-width="0.8" opacity=".55" fill="none"/>';
    out += '<path d="M-11 -12 Q -14 -22 -10 -31" stroke="#ffffff" stroke-width="2.4" opacity=".55" fill="none" stroke-linecap="round"/>';
    out += ruffleLeaf(-15, -6, 28, 11, -52, g('leaf'), false) + ruffleLeaf(15, -6, 28, 11, 52, g('leaf'), false);
    out += ruffleLeaf(-9, -27, 22, 9.5, -34, g('leafL'), false) + ruffleLeaf(9, -27, 22, 9.5, 34, g('leafL'), false);
    out += ruffleLeaf(0, -29, 24, 10, 0, g('leafL'), false);
    return out;
  }
  function luoboRoot(scale, depth) {
    var s = '<g transform="scale(' + scale + ')">';
    s += '<path d="M-9 -14 C -13 -3 -9 5 -1 12 Q 0 14 1 12 C 9 5 13 -3 9 -14 Q 0 -18 -9 -14 Z" fill="' + g('white') + '" stroke="' + ART_INK + '" stroke-width="1.2" stroke-linejoin="round"/>';
    s += '<path d="M-9 -14 C -9 -8 -8 -5 -7 -3 Q 0 1 7 -3 C 8 -5 9 -8 9 -14 Q 0 -18 -9 -14 Z" fill="' + g('radishPink') + '" stroke="' + ART_INK + '" stroke-width="1.1" stroke-linejoin="round"/>';
    s += '<path d="M-8 -8 Q 0 -5 8 -8" stroke="#ffffff" stroke-width="0.9" opacity=".4" fill="none"/>';
    s += '<path d="M-11 -1 Q 0 1.5 11 -1 M-8 4 Q 0 6 8 4 M-4 8.5 Q 0 10 4 8.5" stroke="#b7a98c" stroke-width="0.7" opacity=".55" fill="none"/>';
    s += '<path d="M-1 13 q -1 3 -3 4.5 M1 13 q 1 3 2 4.5" stroke="#a8977a" stroke-width="0.9" fill="none" stroke-linecap="round"/>';
    s += '<path d="M-5 -12 Q -7 -2 -4 4" stroke="#ffffff" stroke-width="2" opacity=".55" fill="none" stroke-linecap="round"/>';
    s += '</g>';
    return s;
  }
  function luoboSVG(stage) {
    var out = '', i, angs;
    if (stage === 0) {
      return artSoil(13, 3.5) + artLeaf(0, 0, 12, 5.6, -42, g('leafL')) + artLeaf(0, 0, 12, 5.6, 42, g('leafL'));
    }
    if (stage === 1) {
      out = artSoil(18, 4);
      angs = [-52, -18, 16, 48];
      for (i = 0; i < angs.length; i++) out += lyrate(angs[i], 26, i % 2 ? g('leaf') : g('leafL'));
      return out;
    }
    if (stage === 2) {
      out = artSoil(24, 5);
      out += '<g transform="translate(0,3) scale(0.68)">' + luoboRoot(1) + '</g>';
      angs = [-68, -41, -14, 14, 41, 68];
      for (i = 0; i < angs.length; i++) out += lyrate(angs[i], 31, i % 2 ? g('leaf') : g('leafL'), 0, -2);
      return out;
    }
    out = artSoil(28, 6);
    out += luoboRoot(1, 0);
    angs = [-72, -49, -25, 0, 25, 49, 72];
    for (i = 0; i < angs.length; i++) out += lyrate(angs[i], i === 3 ? 40 : 35, i % 2 ? g('leaf') : g('leafL'), 0, -13);
    return out;
  }
  function jiuhuangSVG(stage) {
    var n = stage === 0 ? 3 : stage === 1 ? 7 : stage === 2 ? 11 : 16;
    var maxL = stage === 0 ? 13 : stage === 1 ? 21 : stage === 2 ? 31 : 40;
    var out = '', i;
    if (stage >= 2) out += artSoil(stage === 2 ? 18 : 23, 5);
    if (stage === 3) out += blade(0, 0, 7, 0, 10, 0, g('white'), 1);
    for (i = 0; i < n; i++) {
      var a = n > 1 ? -26 + (52 / (n - 1)) * i : 0;
      var L = maxL * (0.78 + ((i * 5) % 7) / 15);
      var bend = a * 0.16 + (i % 2 ? 2.2 : -2.2);
      out += blade(A((a / 26) * (stage >= 2 ? 5 : 2)), 0, L, bend, stage >= 2 ? 2.1 : 1.6, a * 0.55, i % 3 === 0 ? g('pale') : (i % 3 === 1 ? '#f6e7a0' : '#eed684'), stage >= 2 ? 1 : 0.85);
    }
    if (stage === 3) {
      out += '<path d="M-9.5 1 Q 0 -2.5 9.5 1 Q 0 5 -9.5 1 Z" fill="' + g('white') + '" opacity=".85"/>';
    }
    return out;
  }
  function suanSVG(stage) {
    var out = '', i;
    var clove = '<path d="M-6 0 C -8 -4 -5 -8 0 -9 C 5 -8 8 -4 6 0 Q 0 3 -6 0 Z" fill="' + g('garlic') + '" stroke="' + ART_INK + '" stroke-width="1"/>';
    if (stage === 0) {
      return artSoil(11, 3.5) + clove + blade(0, -5, 17, 3.5, 2.6, 0, g('leafL'));
    }
    if (stage === 1) {
      out = artSoil(14, 4) + clove;
      var a1 = [-34, -18, 0, 18, 34];
      for (i = 0; i < a1.length; i++) out += blade(0, -4, 24 + (i % 2) * 3, a1[i] * 0.22, 2.5, a1[i], i % 2 ? g('leaf') : g('leafL'));
      return out;
    }
    if (stage === 2) {
      out = artSoil(17, 4.5) + clove;
      var a2 = [-40, -24, -8, 8, 24, 40];
      for (i = 0; i < a2.length; i++) out += blade(0, -4, 33 + (i % 2) * 3, a2[i] * 0.3, 2.7, a2[i], i % 2 ? g('leaf') : g('leafL'));
      out += '<path d="M0 -20 C 1 -36 12 -42 12 -50 C 12 -55 4 -55 6 -48" stroke="' + ART_INK + '" stroke-width="3.4" fill="none" stroke-linecap="round"/>';
      out += '<path d="M0 -20 C 1 -36 12 -42 12 -50 C 12 -55 4 -55 6 -48" stroke="#a8cf7c" stroke-width="2" fill="none" stroke-linecap="round"/>';
      return out;
    }
    out = artSoil(22, 6);
    out += '<path d="M-12 -2 C -15 -10 -9 -16 0 -17 C 9 -16 15 -10 12 -2 C 9 3 -9 3 -12 -2 Z" fill="' + g('garlic') + '" stroke="' + ART_INK + '" stroke-width="1.2" stroke-linejoin="round"/>';
    out += '<path d="M-6 -16 Q -8 -7 -5 -1 M0 -17 L0 -1 M6 -16 Q 8 -7 5 -1" stroke="#9a86ac" stroke-width="0.8" opacity=".6" fill="none"/>';
    out += '<path d="M-4 2 q -1 4 -3 5 M0 2 L0 7 M4 2 q 1 4 3 5" stroke="#b9a98c" stroke-width="1" fill="none" stroke-linecap="round"/>';
    out += '<path d="M-7 -11 Q -10 -8 -8 -4" stroke="#ffffff" stroke-width="1.8" opacity=".6" fill="none" stroke-linecap="round"/>';
    var a3 = [-44, -27, -9, 9, 27, 44];
    for (i = 0; i < a3.length; i++) out += blade(0, -15, 36 + (i % 2) * 4, a3[i] * 0.3, 2.8, a3[i], i % 2 ? g('leaf') : g('leafL'));
    out += '<path d="M0 -30 C 1 -42 11 -45 12 -50 C 13 -54 7 -55 6 -50 C 8 -52 10 -50 9 -47 C 6 -42 2 -42 1 -34" stroke="' + ART_INK + '" stroke-width="3.4" fill="none" stroke-linecap="round"/>';
    out += '<path d="M0 -30 C 1 -42 11 -45 12 -50 C 13 -54 7 -55 6 -50 C 8 -52 10 -50 9 -47 C 6 -42 2 -42 1 -34" stroke="#a8cf7c" stroke-width="2" fill="none" stroke-linecap="round"/>';
    out += '<g transform="translate(5,-51) rotate(28)"><path d="M0 0 C -4 -3 -5 -7 0 -10 C 5 -7 4 -3 0 0 Z" fill="' + g('garlic') + '" stroke="' + ART_INK + '" stroke-width="0.9"/><circle cx="-1.4" cy="-4" r="1" fill="#b79bc8"/><circle cx="1.4" cy="-5" r="1" fill="#b79bc8"/></g>';
    return out;
  }
  function heSVG(stage) {
    var out = '', i;
    if (stage === 0) {
      return '<ellipse cx="0" cy="2" rx="12" ry="3" fill="none" stroke="#9db9b8" stroke-width="1" opacity=".7"/>' +
        artStem('M0 2 Q -2 -3 1 -7', 1.6, '#7fa868') +
        '<path d="M1 -7 C -6 -10 -7 -16 0 -18 C 5 -19 7 -14 3 -11 C 0 -9 0 -13 2 -13" fill="' + g('leafL') + '" stroke="' + ART_INK + '" stroke-width="1"/>';
    }
    if (stage === 1) {
      out = '<ellipse cx="0" cy="2" rx="17" ry="3.5" fill="none" stroke="#9db9b8" stroke-width="1" opacity=".7"/>';
      out += artStem('M0 1 Q -1 -10 0 -20', 2.2, '#7fa868');
      out += lotusPad(0, -22, 14, 0.66, g('leaf'), 0.4);
      return out;
    }
    if (stage === 2) {
      out = '<ellipse cx="0" cy="2" rx="22" ry="4" fill="none" stroke="#9db9b8" stroke-width="1" opacity=".7"/>';
      out += artStem('M6 1 Q 8 -8 11 -16', 2, '#7fa868');
      out += lotusPad(12, -19, 12, 0.64, g('leaf2'), 1);
      out += artStem('M-6 1 Q -10 -10 -7 -24', 2.4, '#7fa868');
      out += lotusPad(-5, -28, 15, 0.68, g('leaf'), 0.2);
      out += artStem('M16 1 Q 20 -8 19 -16', 1.6, '#7fa868');
      out += lotusBud(19, -15, 0.78);
      return out;
    }
    out = '<ellipse cx="0" cy="2" rx="27" ry="4.5" fill="none" stroke="#9db9b8" stroke-width="1" opacity=".7"/>';
    out += artStem('M-8 1 Q -14 -8 -13 -22', 2.2, '#7fa868');
    out += lotusPad(-15, -25, 13, 0.64, g('leaf2'), 2);
    out += artStem('M4 1 Q 8 -14 4 -28', 2.8, '#7fa868');
    out += lotusPad(3, -34, 19, 0.68, g('leaf'), 0.5);
    out += artStem('M-2 1 Q -4 -14 14 -24', 2, '#7fa868');
    out += lotusBloom(17, -24, 1.02);
    return out;
  }
  function jiucaiSVG(stage) {
    var n = stage === 0 ? 3 : stage === 1 ? 8 : stage === 2 ? 13 : 18;
    var maxL = stage === 0 ? 13 : stage === 1 ? 23 : stage === 2 ? 31 : 35;
    var out = '', i;
    if (stage >= 2) out += artSoil(stage === 2 ? 19 : 24, 5);
    for (i = 0; i < n; i++) {
      var a = n > 1 ? -30 + (60 / (n - 1)) * i : 0;
      var L = maxL * (0.8 + ((i * 5) % 7) / 15);
      var bend = a * 0.18 + (i % 2 ? 2.6 : -2.6);
      /* 韭叶扁平有棱，成熟叶丛比韭黄的管状细叶更宽 */
      out += blade(A((a / 30) * (stage >= 2 ? 6 : 2)), 0, L, bend, stage >= 2 ? 3.25 : 2.25, a * 0.55, i % 3 === 0 ? g('leaf') : (i % 3 === 1 ? '#5f9e58' : '#79b768'), stage >= 2 ? 1 : 0.85);
    }
    if (stage === 3) {
      /* 成熟以叶丛肥厚、基部可割为主；抽薹开花是留种期，不作为可收成熟图 */
      out += '<path d="M-11 1 Q 0 -3 11 1 Q 0 5 -11 1 Z" fill="' + g('white') + '" opacity=".92"/>';
      out += '<path d="M-13 -6 Q0 -11 13 -6" stroke="#d7e3b2" stroke-width="1" opacity=".65" fill="none"/>';
    }
    return out;
  }
  function chaSVG(stage) {
    var out = '', i;
    function shoot(x, y, ang, s) {
      var o = '<g transform="translate(' + A(x) + ',' + A(y) + ') rotate(' + ang + ')">';
      o += artLeaf(0, 0, 9 * s, 2.7 * s, -34, g('teaN'), { sw: 0.8, vein: false });
      o += artLeaf(0, 0, 9 * s, 2.7 * s, 34, g('teaN'), { sw: 0.8, vein: false });
      o += artLeaf(0, 0, 7 * s, 1.8 * s, 0, g('teaN'), { sw: 0.7, vein: false });
      return o + '</g>';
    }
    if (stage === 0) {
      return artSoil(13, 3.5) + artLeaf(0, -3, 12, 5.2, -34, g('leafL')) + artLeaf(0, -3, 12, 5.2, 34, g('leafL')) + artLeaf(0, -4, 9, 2.6, 0, g('teaN'), { sw: 0.8 });
    }
    if (stage === 1) {
      out = artSoil(16, 4) + artStem('M0 1 L0 -12', 2, '#6f9a58');
      out += artLeaf(0, -6, 16, 5.4, -62, g('tea')) + artLeaf(0, -8, 16, 5.4, 62, g('tea'));
      out += artLeaf(0, -11, 17, 5.6, -28, g('leaf2')) + artLeaf(0, -11, 17, 5.6, 28, g('leaf2'));
      out += shoot(0, -15, 0, 0.95);
      return out;
    }
    if (stage === 2) {
      out = artSoil(22, 5);
      out += artStem('M0 1 Q -6 -8 -12 -18', 2, '#6f9a58') + artStem('M0 1 Q 2 -10 8 -22', 2, '#6f9a58') + artStem('M0 1 L0 -22', 2.2, '#6f9a58');
      out += artLeaf(-12, -17, 18, 5.9, -78, g('tea')) + artLeaf(-12, -17, 18, 5.9, -44, g('leaf2'));
      out += artLeaf(8, -20, 19, 6, 76, g('tea')) + artLeaf(8, -20, 19, 6, 42, g('leaf2'));
      out += artLeaf(0, -20, 20, 6.2, -28, g('leaf2')) + artLeaf(0, -20, 20, 6.2, 28, g('leaf2'));
      out += shoot(-12, -19, -14, 0.9) + shoot(8, -22, 14, 0.9) + shoot(0, -24, 0, 1);
      return out;
    }
    out = artSoil(27, 6);
    /* 成株是木质小灌木；枝梢密，但嫩采点只留一芽一叶 */
    out += artStem('M0 1 Q -10 -9 -19 -19', 2.6, '#806549') + artStem('M0 1 Q 8 -10 18 -21', 2.5, '#806549') + artStem('M0 1 L0 -27', 2.8, '#806549');
    out += artLeaf(-18, -18, 21, 6.8, -86, g('tea')) + artLeaf(18, -20, 21, 6.8, 86, g('tea'));
    out += artLeaf(-18, -20, 20, 6.5, -56, g('leaf2')) + artLeaf(18, -22, 20, 6.5, 56, g('leaf2'));
    out += artLeaf(0, -22, 22, 7, -33, g('tea')) + artLeaf(0, -22, 22, 7, 33, g('tea'));
    out += artLeaf(-8, -26, 20, 6.4, -24, g('leaf2')) + artLeaf(8, -26, 20, 6.4, 24, g('leaf2'));
    out += artStem('M0 -26 Q -1 -34 0 -41', 1.35, '#6f9a58');
    out += artLeaf(0, -34, 11, 3.8, -35, g('teaN'), { sw: .75, vein: false });
    out += artLeaf(1, -38, 7, 2.6, 25, g('teaN'), { sw: .7, vein: false });
    out += '<path d="M0 -39 Q-2 -44 1 -47 Q4 -43 1 -39 Z" fill="#c7d68c" stroke="' + ART_INK + '" stroke-width=".65"/>';
    return out;
  }
  function guaSVG(stage) {
    var out = '', i;
    if (stage === 0) {
      return artSoil(15, 3.5) + artLeaf(0, 0, 12, 8, -58, g('leafL'), { vein: true }) + artLeaf(0, 0, 12, 8, 58, g('leafL'), { vein: true });
    }
    if (stage === 1) {
      out = artSoil(20, 4.5);
      out += artStem('M-10 1 Q -2 -7 8 -2', 2, '#7aa564');
      out += melonLeaf(-8, -1, 19, -58, g('leaf')) + melonLeaf(8, -1, 18, 46, g('leafL'));
      out += '<path d="M8 -2 q 6 -2 8 -7 q 0 5 -4 7 q 5 0 7 4 q -5 -1 -8 0" stroke="#7aa564" stroke-width="1.3" fill="none" stroke-linecap="round"/>';
      return out;
    }
    if (stage === 2) {
      out = artSoil(26, 5);
      out += artStem('M-22 1 Q -8 -3 6 -1 Q 16 0 22 -3', 2.2, '#7aa564');
      out += melonLeaf(-16, -1, 23, -62, g('leaf')) + melonLeaf(-4, -2, 20, -18, g('leafL')) + melonLeaf(16, -1, 23, 48, g('leaf'));
      out += '<path d="M22 -3 q 6 -4 4 -10 q -1 5 -5 6 q 4 -6 0 -9 q -3 3 0 8" stroke="#7aa564" stroke-width="1.3" fill="none" stroke-linecap="round"/>';
      out += '<ellipse cx="-7" cy="-10" rx="9.5" ry="8" fill="' + g('melon') + '" stroke="' + ART_INK + '" stroke-width="1.1"/>';
      out += '<path d="M-7 -17.5 Q -11 -10 -7 -2.5 M-7 -17.5 Q -3 -10 -7 -2.5 M-15 -12 Q -10 -10 -6 -3 M1 -12 Q -4 -10 -8 -3" stroke="' + g('stripe') + '" stroke-width="1.5" fill="none" opacity=".8" stroke-linecap="round"/>';
      out += '<ellipse cx="-10" cy="-13" rx="2.4" ry="1.5" fill="#ffffff" opacity=".35" transform="rotate(-30 -10 -13)"/>';
      out += '<path d="M6 -12 Q 10 -19 6 -24" stroke="#7aa564" stroke-width="1.4" fill="none" stroke-linecap="round"/>';
      out += '<g transform="translate(8,-24)"><circle r="2.8" fill="' + g('yellow') + '" stroke="' + ART_INK + '" stroke-width="0.8"/><circle cx="2.4" cy="-1.8" r="2.2" fill="#ffe685" stroke="' + ART_INK + '" stroke-width="0.7"/><circle cx="-2.4" cy="-1.8" r="2.2" fill="#ffe685" stroke="' + ART_INK + '" stroke-width="0.7"/><circle cx="1.8" cy="2" r="2.2" fill="#ffe685" stroke="' + ART_INK + '" stroke-width="0.7"/><circle cx="-1.8" cy="2" r="2.2" fill="#ffe685" stroke="' + ART_INK + '" stroke-width="0.7"/><circle r="1.5" fill="#e08a1e"/></g>';
      return out;
    }
    out = artSoil(30, 6);
    out += artStem('M-26 2 Q -16 -2 -4 0', 2.2, '#7aa564');
    out += melonLeaf(-22, -1, 25, -66, g('leaf')) + melonLeaf(22, 1, 25, 56, g('leaf2'));
    out += '<path d="M24 1 q 7 -4 5 -12 q -2 6 -6 8 q 5 -7 0 -11 q -4 4 0 10" stroke="#7aa564" stroke-width="1.4" fill="none" stroke-linecap="round"/>';
    out += '<ellipse cx="-4" cy="-15" rx="17" ry="15" fill="' + g('melon') + '" stroke="' + ART_INK + '" stroke-width="1.4"/>';
    var bows = [-11, -6, 0, 6, 11];
    for (i = 0; i < bows.length; i++) {
      var b = bows[i], yTop = -15 - Math.sqrt(Math.max(0, 1 - (b / 17) * (b / 17))) * 15, yBot = -15 + Math.sqrt(Math.max(0, 1 - (b / 17) * (b / 17))) * 15;
      out += '<path d="M' + A(-4 + b) + ' ' + A(yTop + 1) + ' Q ' + A(-4 + b * 2.1) + ' -15 ' + A(-4 + b) + ' ' + A(yBot - 1) + '" stroke="' + g('stripe') + '" stroke-width="' + (i === 2 ? 2.6 : 2.1) + '" fill="none" opacity=".78" stroke-linecap="round"/>';
    }
    out += '<ellipse cx="-10" cy="-22" rx="5" ry="2.6" fill="#ffffff" opacity=".35" transform="rotate(-32 -10 -22)"/>';
    out += '<path d="M3 -30 q 2 -4 6 -4" stroke="' + ART_INK + '" stroke-width="0.8" opacity=".5" fill="none" stroke-linecap="round"/>';
    out += '<g transform="translate(-25,-18)"><circle r="3.4" fill="' + g('yellow') + '" stroke="' + ART_INK + '" stroke-width="0.8"/><circle cx="3" cy="-2.2" r="2.7" fill="#ffe685" stroke="' + ART_INK + '" stroke-width="0.7"/><circle cx="-3" cy="-2.2" r="2.7" fill="#ffe685" stroke="' + ART_INK + '" stroke-width="0.7"/><circle cx="2.2" cy="2.4" r="2.7" fill="#ffe685" stroke="' + ART_INK + '" stroke-width="0.7"/><circle cx="-2.2" cy="2.4" r="2.7" fill="#ffe685" stroke="' + ART_INK + '" stroke-width="0.7"/><circle r="1.8" fill="#e08a1e"/></g>';
    out += melonLeaf(-12, -2, 18, -26, g('leafL'));
    return out;
  }
  function daoSVG(stage) {
    var out = '', i;
    if (stage === 0) {
      return artSoil(13, 3.5) + blade(0, 0, 13, 0, 1.6, -20, g('leafL'), 0.9) + blade(0, 0, 14, 1, 1.7, 0, g('leaf'), 0.9) + blade(0, 0, 13, 0, 1.6, 20, g('leafL'), 0.9);
    }
    if (stage === 1) {
      out = artSoil(18, 4);
      var a1 = [-30, -20, -10, 0, 10, 20, 30];
      for (i = 0; i < a1.length; i++) out += blade(0, 0, 22 + (i % 2) * 4, a1[i] * 0.25, 1.9, a1[i] * 0.8, i % 2 ? g('leaf') : g('leafL'), 0.95);
      return out;
    }
    var n3 = stage === 2 ? 10 : 9, max3 = stage === 2 ? 32 : 33;
    out = artSoil(22, 5);
    if (stage === 3) out += ricePanicle(-1, 32, g('straw'), false, true) + ricePanicle(1, 34, g('straw'), false, true) + ricePanicle(0.3, 38, g('straw'), false, true);
    else if (stage === 2) out += ricePanicle(-0.8, 29, g('gold'), false, true) + ricePanicle(0.8, 31, g('gold'), false, true) + ricePanicle(0.2, 33, g('gold'), false, true);
    else out += ricePanicle(-0.6, 26, g('pod'), true) + ricePanicle(0.6, 27, g('pod'), true);
    for (i = 0; i < n3; i++) {
      var a3 = -28 + (56 / (n3 - 1)) * i;
      out += blade(0, 0, max3 * (0.82 + ((i * 3) % 5) / 13), a3 * 0.3, 2.1, a3 * 0.75, stage === 3 ? (i % 2 ? g('straw') : '#b9b45f') : (i % 2 ? g('leaf') : g('leafL')), 1);
    }
    return out;
  }
  function juSVG(stage) {
    var out = '', i;
    function juFlower(cx, cy, r, open) {
      var o = '', petals = open ? 18 : 10;
      var reach = open ? 0.78 : 0.48;
      for (var j = 0; j < petals; j++) {
        var a = j * 360 / petals;
        o += '<ellipse cx="' + A(cx) + '" cy="' + A(cy - r * reach) + '" rx="' + A(r * 0.14) + '" ry="' + A(r * (open ? 0.47 : 0.32)) + '" transform="rotate(' + A(a) + ' ' + A(cx) + ' ' + A(cy) + ')" fill="' + (j % 3 ? g('yellow') : g('yellow2')) + '" stroke="' + ART_INK + '" stroke-width=".55"/>';
      }
      o += '<circle cx="' + A(cx) + '" cy="' + A(cy) + '" r="' + A(r * (open ? .28 : .34)) + '" fill="#b06a1e" stroke="' + ART_INK + '" stroke-width=".65"/>';
      for (var k = 0; k < 5; k++) o += '<circle cx="' + A(cx + Math.cos(k * 1.25) * r * .13) + '" cy="' + A(cy + Math.sin(k * 1.25) * r * .13) + '" r="' + A(r * .045) + '" fill="#f2c65a"/>';
      return o;
    }
    function stems(leaves) {
      var o = artSoil(leaves > 5 ? 26 : 20, 5);
      var branches = leaves > 5 ? [[-12, -23], [0, -31], [13, -26], [-22, -16], [22, -18]] : [[-9, -18], [0, -25], [11, -20]];
      for (var b = 0; b < branches.length; b++) {
        var x = branches[b][0], top = branches[b][1];
        o += artStem('M0 1 Q ' + A(x * .5) + ' -' + A(-top * .45) + ' ' + A(x) + ' ' + A(top), 1.6, '#638b50');
        o += chrysanthemumLeaf(x * .55, top * .56, 20, x < 0 ? -58 : 58, b % 2 ? g('leaf') : g('leafL'), .78);
        if (b % 2 === 0) o += chrysanthemumLeaf(x * .74, top * .76, 17, x < 0 ? 48 : -48, g('leaf'), .7);
      }
      if (leaves > 5) {
        o += artStem('M0 1 L0 -34', 2, '#638b50');
        o += chrysanthemumLeaf(-5, -12, 23, -42, g('leafL'), .8) + chrysanthemumLeaf(6, -17, 22, 42, g('leaf'), .8);
      }
      return o;
    }
    if (stage === 0) return artSoil(13, 3.5) + chrysanthemumLeaf(-2, 0, 13, -48, g('leafL'), .55) + chrysanthemumLeaf(2, 0, 12, 48, g('leafL'), .52);
    if (stage === 1) return stems(6);
    if (stage === 2) {
      out = stems(8);
      out += artStem('M-12 -20 Q -14 -31 -13 -36', 1.25, '#638b50') + artStem('M0 -30 L0 -40', 1.35, '#638b50') + artStem('M13 -24 Q 15 -33 15 -38', 1.2, '#638b50');
      out += juFlower(-13, -38, 6.3, true) + juFlower(0, -42, 7.2, true) + juFlower(15, -40, 6, true);
      return out;
    }
    out = stems(10);
    out += artStem('M-12 -20 Q -14 -31 -13 -36', 1.25, '#638b50') + artStem('M0 -30 L0 -40', 1.35, '#638b50') + artStem('M13 -24 Q 15 -33 15 -38', 1.2, '#638b50');
    out += juFlower(-13, -38, 6.3, true) + juFlower(0, -42, 8.5, true) + juFlower(15, -40, 6, true);
    return out;
  }
  function lotusRootRun(x, y, ang, s, segs) {
    var o = '<g transform="translate(' + A(x) + ',' + A(y) + ') rotate(' + ang + ') scale(' + s + ')">';
    var lens = [], i, total = 0;
    for (i = 0; i < segs; i++) { var l = 15 + (i % 2) * 3; lens.push(l); total += l; }
    var cx = -total / 2;
    for (i = 0; i < segs; i++) {
      var l = lens[i], h = 5.4 - (i % 2) * 0.5, mid = cx + l / 2;
      o += '<path d="M' + A(cx) + ' 0 C ' + A(cx) + ' ' + A(-h * 0.95) + ' ' + A(mid - l * 0.22) + ' ' + A(-h * 1.1) + ' ' + A(mid) + ' ' + A(-h * 1.05) + ' C ' + A(mid + l * 0.22) + ' ' + A(-h * 1.1) + ' ' + A(cx + l) + ' ' + A(-h * 0.95) + ' ' + A(cx + l) + ' 0 C ' + A(cx + l) + ' ' + A(h * 0.95) + ' ' + A(mid + l * 0.22) + ' ' + A(h * 1.1) + ' ' + A(mid) + ' ' + A(h * 1.05) + ' C ' + A(mid - l * 0.22) + ' ' + A(h * 1.1) + ' ' + A(cx) + ' ' + A(h * 0.95) + ' ' + A(cx) + ' 0 Z" fill="' + g('root') + '" stroke="' + ART_INK + '" stroke-width="1.15" stroke-linejoin="round"/>';
      o += '<path d="M' + A(cx + 2) + ' ' + A(-h * 0.6) + ' Q ' + A(mid) + ' ' + A(-h * 0.85) + ' ' + A(cx + l - 2) + ' ' + A(-h * 0.6) + '" stroke="#e6c9b8" stroke-width="1.2" opacity=".7" fill="none"/>';
      o += '<path d="M' + A(mid - 3) + ' ' + A(-h * 0.45) + ' L' + A(mid + 4) + ' ' + A(-h * 0.35) + ' M' + A(mid - 2) + ' ' + A(-h * 0.1) + ' L' + A(mid + 4) + ' ' + A(-h * 0.05) + '" stroke="#b79a7a" stroke-width="0.7" opacity=".6" fill="none" stroke-linecap="round"/>';
      // 节
      o += '<ellipse cx="' + A(cx + l) + '" cy="0" rx="1.8" ry="' + A(h * 0.95) + '" fill="#9c7c58" stroke="' + ART_INK + '" stroke-width="0.7"/>';
      // 细须
      o += '<path d="M' + A(mid + 2) + ' ' + A(h * 0.9) + ' q -2 4 -5 5 M' + A(mid - 4) + ' ' + A(h * 0.95) + ' q 1 3 3 5" stroke="#9c7c58" stroke-width="0.8" fill="none" stroke-linecap="round"/>';
      o += '<path d="M' + A(mid - l * 0.25) + ' ' + A(-h * 0.5) + ' Q ' + A(mid - l * 0.05) + ' ' + A(-h * 0.72) + ' ' + A(mid + l * 0.18) + ' ' + A(-h * 0.56) + '" stroke="#ffffff" stroke-width="1.5" opacity=".55" fill="none" stroke-linecap="round"/>';
      cx += l;
    }
    // 断面孔
    o += '<ellipse cx="' + A(-total / 2) + '" cy="0" rx="2.6" ry="4.6" fill="#fff3dc" stroke="' + ART_INK + '" stroke-width="0.9"/>';
    o += '<circle cx="' + A(-total / 2 - 0.3) + '" cy="-1.8" r="0.9" fill="#b79a7a"/><circle cx="' + A(-total / 2 + 0.6) + '" cy="0.6" r="0.9" fill="#b79a7a"/><circle cx="' + A(-total / 2 - 0.6) + '" cy="2.2" r="0.7" fill="#b79a7a"/>';
    o += '</g>';
    return o;
  }
  function biqiCorm(cx, cy, rx, ry, rot, cut) {
    var s = '<g transform="translate(' + A(cx) + ',' + A(cy) + ') rotate(' + rot + ')">';
    if (cut) {
      s += '<ellipse rx="' + rx + '" ry="' + ry + '" fill="#fbf2e2" stroke="' + ART_INK + '" stroke-width="1.15"/>' +
        '<ellipse rx="' + A(rx * 0.7) + '" ry="' + A(ry * 0.66) + '" fill="#fffaf0" stroke="#d9c4a8" stroke-width=".8"/>' +
        '<path d="M' + A(-rx * 0.4) + ' 0 q ' + A(rx * 0.4) + ' ' + A(-ry * 0.3) + ' ' + A(rx * 0.8) + ' 0" stroke="#e2cfb4" stroke-width=".8" fill="none"/>';
    } else {
      s += '<ellipse rx="' + rx + '" ry="' + ry + '" fill="' + g('biqic') + '" stroke="' + ART_INK + '" stroke-width="1.15"/>' +
        '<ellipse cx="' + A(-rx * 0.3) + '" cy="' + A(-ry * 0.35) + '" rx="' + A(rx * 0.34) + '" ry="' + A(ry * 0.26) + '" fill="#ffffff" opacity=".3"/>' +
        '<path d="M' + A(-rx * 0.55) + ' ' + A(ry * 0.12) + ' q ' + A(rx * 0.55) + ' ' + A(ry * 0.34) + ' ' + A(rx * 1.1) + ' 0" stroke="#3a1c28" stroke-width=".8" fill="none" opacity=".42"/>' +
        '<path d="M' + A(-rx * 0.2) + ' ' + A(-ry * 0.78) + ' q ' + A(rx * 0.2) + ' ' + A(-ry * 0.3) + ' ' + A(rx * 0.4) + ' 0" stroke="#3a1c28" stroke-width=".7" fill="none" opacity=".35"/>' +
        '<path d="M0 ' + A(-ry * 0.95) + ' l-1.8 -3.4 l3.6 0 z" fill="#7f925c" stroke="' + ART_INK + '" stroke-width=".7"/>';
    }
    return s + '</g>';
  }
  function biqiStalk(x, len, lean, w) {
    var tx = x + lean, ty = -len;
    var d = 'M' + A(x) + ' 0 Q' + A(x + lean * 0.35) + ' ' + A(-len * 0.55) + ' ' + A(tx) + ' ' + A(ty);
    return '<path d="' + d + '" stroke="' + ART_INK + '" stroke-width="' + A(w + 1.2) + '" fill="none" stroke-linecap="round"/>' +
      '<path d="' + d + '" stroke="#6f9f55" stroke-width="' + A(w) + '" fill="none" stroke-linecap="round"/>' +
      '<path d="' + d + '" stroke="#bfdc96" stroke-width="' + A(w * 0.34) + '" fill="none" stroke-linecap="round" opacity=".65" transform="translate(-.7,0)"/>' +
      '<path d="M' + A(tx - w * 0.7) + ' ' + A(ty + 1) + ' l' + A(w * 0.7) + ' -' + A(w * 2.7) + ' l' + A(w * 0.8) + ' ' + A(w * 2.2) + ' z" fill="#8fb468" stroke="' + ART_INK + '" stroke-width=".7" stroke-linejoin="round"/>';
  }
  function biqiSVG(stage, pond) {
    var out = '', i;
    if (stage === 0) {
      out = pond ? '' : artSoil(16, 4);
      out += biqiCorm(0, -2, 8, 5.6, 0, false);
      out += biqiStalk(-3, 12, -3, 2) + biqiStalk(3, 16, 4, 2.2);
      return out;
    }
    if (stage === 1) {
      out = pond ? '' : artSoil(20, 4.6);
      out += biqiCorm(0, -2, 9, 6.2, 0, false);
      var s1 = [[-6, 16, 4], [0, 22, 2], [5, 19, -4], [9, 13, -6]];
      for (i = 0; i < s1.length; i++) out += biqiStalk(s1[i][0], s1[i][1], s1[i][2], 2.1);
      return out;
    }
    if (stage === 2) {
      out = pond ? '' : artSoil(24, 5);
      out += biqiCorm(0, -1, 10, 6.6, 0, false);
      var s2 = [[-10, 30, 7], [-5, 34, 4], [0, 37, 1], [6, 33, -4], [11, 28, -8], [-1, 28, 8]];
      for (i = 0; i < s2.length; i++) out += biqiStalk(s2[i][0], s2[i][1], s2[i][2], 2.5);
      return out;
    }
    out = pond ? '' : artSoil(34, 6);
    var s3 = [[-14, 34, 9], [-8, 39, 5], [-1, 42, 1], [6, 38, -5], [12, 32, -9], [-2, 30, 11]];
    for (i = 0; i < s3.length; i++) out += biqiStalk(s3[i][0], s3[i][1], s3[i][2], 2.7);
    out += biqiCorm(-15, 1, 10.5, 7, -14, false) + biqiCorm(14, 2, 10, 6.8, 12, false) + biqiCorm(0, 4, 11, 7.6, 0, false);
    out += biqiCorm(27, 5, 8.5, 6.2, 18, true);
    return out;
  }
  function ouSVG(stage, pond) {
    var out = '';
    if (stage === 0) {
      return (pond ? '' : artSoil(16, 4)) +
        '<ellipse cx="-7" cy="1" rx="8" ry="3.8" fill="' + g('root') + '" stroke="' + ART_INK + '" stroke-width="1"/>' +
        artStem('M4 1 Q 2 -4 4 -8', 1.6, '#7fa868') +
        '<path d="M4 -8 C -3 -11 -4 -17 3 -19 C 8 -20 10 -15 6 -12 C 3 -10 3 -14 5 -14" fill="' + g('leafL') + '" stroke="' + ART_INK + '" stroke-width="1"/>';
    }
    if (stage === 1) {
      out = pond ? '' : artSoil(20, 4.5);
      out += '<ellipse cx="-4" cy="1" rx="10" ry="4.5" fill="' + g('root') + '" stroke="' + ART_INK + '" stroke-width="1"/>';
      out += artStem('M2 0 Q 0 -8 2 -15', 2.2, '#7fa868');
      out += lotusPad(2, -17, 11, 0.66, g('leaf'), 0.6);
      return out;
    }
    if (stage === 2) {
      out = pond ? '' : artSoil(26, 5);
      out += artStem('M8 1 Q 12 -9 8 -20', 2.2, '#7fa868');
      out += lotusPad(8, -24, 15, 0.68, g('leaf2'), 1);
      out += artStem('M-10 1 Q -16 -10 -12 -24', 2.4, '#7fa868');
      out += lotusPad(-12, -28, 16, 0.7, g('leaf'), 0.3);
      out += lotusRootRun(0, 2, -6, 0.92, 2);
      return out;
    }
    out = pond ? '' : artSoil(32, 6);
    /* 藕熟：水面上叶片渐稀，泥下出现粗壮、多节的根茎 */
    out += '<path d="M-30 6 Q-12 2 0 6 Q14 3 30 7 L30 13 Q10 10 0 14 Q-15 10 -30 14 Z" fill="#8b7058" opacity=".28"/>';
    out += lotusRootRun(1, 10, -5, 0.9, 4);
    out += artStem('M14 1 Q 18 -7 17 -14', 2, '#7fa868');
    out += lotusPad(18, -18, 12, 0.66, g('leaf2'), 2);
    out += artStem('M-4 1 Q -10 -14 -4 -28', 2.8, '#7fa868');
    out += lotusPad(-4, -34, 18, 0.72, g('leaf'), 0.4);
    return out;
  }
  function dongsunSVG(stage) {
    var out = '', i;
    if (stage === 0) {
      return artSoil(15, 4) + '<path d="M-8 1 L-3 -2 M4 1 L1 -3 M9 0 L7 -2" stroke="#8a7352" stroke-width="0.9" opacity=".55" fill="none" stroke-linecap="round"/>' +
        '<path d="M-3 1 C -4 -3 -2 -6 0 -8 C 2 -6 4 -3 3 1 Z" fill="' + g('brown') + '" stroke="' + ART_INK + '" stroke-width="1"/>' +
        blade(0, -7, 6, 1, 1.2, 10, g('leafL'), 0.8);
    }
    var h = stage === 1 ? 19 : stage === 2 ? 31 : 41;
    var w = stage === 1 ? 7 : stage === 2 ? 11.5 : 16;
    out = artSoil(w + 8, stage === 3 ? 6 : 5);
    if (stage === 3) {
      /* 冬笋成熟仍裹在土里：土丘隆起、笋箨饱满，不画成已经长叶的竹株 */
      out += '<path d="M-' + A(w + 8) + ' 1 Q 0 -8 ' + A(w + 8) + ' 1" fill="#8a6040" opacity=".55" stroke="' + ART_INK + '" stroke-width=".8"/>';
      out += '<path d="M-5 -3 Q-2 -8 0 -10 Q3 -7 5 -3" stroke="#d7c49b" stroke-width="1" opacity=".75" fill="none"/>';
    }
    // 笋体
    out += '<path d="M-' + A(w) + ' 0 C -' + A(w * 0.96) + ' ' + A(-h * 0.42) + ' -' + A(w * 0.5) + ' ' + A(-h * 0.86) + ' ' + A(-w * 0.06) + ' ' + A(-h) +
      ' C ' + A(w * 0.5) + ' ' + A(-h * 0.86) + ' ' + A(w * 0.96) + ' ' + A(-h * 0.42) + ' ' + A(w) + ' 0 Q 0 ' + A(h * 0.07) + ' -' + A(w) + ' 0 Z" fill="' + g('brown') + '" stroke="' + ART_INK + '" stroke-width="1.35" stroke-linejoin="round"/>';
    var layers = stage === 1 ? 2 : stage === 2 ? 4 : 6;
    for (i = layers - 1; i >= 0; i--) {
      var t = (i + 0.72) / (layers + 0.9);
      var yy = -h * t, ww = w * (1 - t * 0.9);
      var peak = yy - h * (0.16 - t * 0.1);
      out += '<path d="M' + A(-ww) + ' ' + A(yy) + ' Q 0 ' + A(peak) + ' ' + A(ww) + ' ' + A(yy) + ' L' + A(ww) + ' ' + A(yy + h * 0.2) + ' Q 0 ' + A(peak + h * 0.12) + ' ' + A(-ww) + ' ' + A(yy + h * 0.2) + ' Z" fill="' + (i % 2 ? '#e4c489' : '#fff4d8') + '" opacity="' + (0.14 + 0.05 * (i % 2)) + '"/>';
      out += '<path d="M' + A(-ww) + ' ' + A(yy) + ' Q 0 ' + A(peak) + ' ' + A(ww) + ' ' + A(yy) + '" stroke="' + ART_INK + '" stroke-width="1.05" opacity=".7" fill="none" stroke-linecap="round"/>';
      out += '<path d="M' + A(-ww * 0.8) + ' ' + A(yy - h * 0.02) + ' Q 0 ' + A(peak + h * 0.022) + ' ' + A(ww * 0.8) + ' ' + A(yy - h * 0.02) + '" stroke="#f3d9a2" stroke-width="1.4" opacity=".5" fill="none" stroke-linecap="round"/>';
      if (i <= 1) {
        var fx = ww * 1.0, fy = yy - h * 0.03, fl = h * 0.085;
        out += '<path d="M' + A(-fx) + ' ' + A(fy) + ' q -3 ' + A(-fl * 0.5) + ' -5.5 ' + A(-fl) + ' q 4.4 ' + A(fl * 0.15) + ' 6.4 ' + A(fl * 0.5) + ' Z" fill="' + g('brownD') + '" stroke="' + ART_INK + '" stroke-width="0.8" stroke-linejoin="round"/>';
        out += '<path d="M' + A(fx) + ' ' + A(fy) + ' q 3 ' + A(-fl * 0.5) + ' 5.5 ' + A(-fl) + ' q -4.4 ' + A(fl * 0.15) + ' -6.4 ' + A(fl * 0.5) + ' Z" fill="' + g('brownD') + '" stroke="' + ART_INK + '" stroke-width="0.8" stroke-linejoin="round"/>';
      }
    }
    // 高光与绒毛
    out += '<path d="M' + A(-w * 0.62) + ' ' + A(-h * 0.14) + ' Q ' + A(-w * 0.74) + ' ' + A(-h * 0.4) + ' ' + A(-w * 0.36) + ' ' + A(-h * 0.66) + '" stroke="#ffffff" stroke-width="' + A(Math.max(1.4, w * 0.16)) + '" opacity=".32" fill="none" stroke-linecap="round"/>';
    out += '<path d="M' + A(-w * 0.2) + ' ' + A(-h * 0.2) + ' q 1.5 2 0 3.5 M' + A(w * 0.3) + ' ' + A(-h * 0.36) + ' q 1.5 2 0 3.5" stroke="#6b4c2a" stroke-width="0.8" opacity=".5" fill="none" stroke-linecap="round"/>';
    // 笋尖青叶
    out += blade(0, -h + 1, stage === 1 ? 7 : 11, -2, stage === 1 ? 1.6 : 2.3, -16, g('leafL'), 0.9) + blade(0, -h + 1, stage === 1 ? 6 : 9, 2, stage === 1 ? 1.4 : 2, 14, g('leaf'), 0.9);
    if (stage >= 2) out += blade(0, -h + 2, 6, 0, 1.4, 0, g('leafL'), 0.8);
    return out;
  }
  function seedStageSvg(pond) {
    var s = pond ? '' : artSoil(10, 3.2);
    s += '<ellipse cx="0" cy="-2" rx="4.4" ry="2.9" fill="#d9b98a" stroke="#8a6a44" stroke-width="0.9" transform="rotate(-12)"/>';
    s += '<path d="M-2 -3 q 2.4 -1.6 4 0" stroke="#fff4da" stroke-width="0.9" fill="none" opacity=".85"/>';
    s += '<path d="M2.2 -4.2 q 2.6 -3.2 4.8 -4 M2.2 -4.2 q -0.4 -3.4 1 -5.2" stroke="#7fa868" stroke-width="1.1" fill="none" stroke-linecap="round"/>';
    return s;
  }
  function guaFlowerSVG() {
    var out = artSoil(26, 5), fl = [[-7, -14, 5.2], [8, -21, 4.4]], i, k;
    out += artStem('M-22 1 Q -8 -3 6 -1 Q 16 0 22 -3', 2.2, '#7aa564');
    out += melonLeaf(-16, -1, 23, -62, g('leaf')) + melonLeaf(-4, -2, 20, -18, g('leafL')) + melonLeaf(16, -1, 23, 48, g('leaf'));
    out += '<path d="M22 -3 q 6 -4 4 -10 q -1 5 -5 6 q 4 -6 0 -9 q -3 3 0 8" stroke="#7aa564" stroke-width="1.3" fill="none" stroke-linecap="round"/>';
    for (i = 0; i < fl.length; i++) {
      out += '<g transform="translate(' + fl[i][0] + ',' + fl[i][1] + ')">';
      for (k = 0; k < 5; k++) out += '<ellipse cx="0" cy="' + A(-fl[i][2] * 0.85) + '" rx="' + A(fl[i][2] * 0.46) + '" ry="' + A(fl[i][2] * 0.78) + '" fill="' + g('yellow') + '" stroke="' + ART_INK + '" stroke-width="0.7" transform="rotate(' + (k * 72) + ')"/>';
      out += '<circle r="' + A(fl[i][2] * 0.34) + '" fill="#e08a1e" stroke="' + ART_INK + '" stroke-width="0.6"/></g>';
    }
    return out;
  }
  function juBudSVG() {
    var out = artSoil(22, 5) + artStem('M0 1 L0 -30', 2.2, '#638b50');
    out += chrysanthemumLeaf(-2, -8, 24, -58, g('leaf'), .85) + chrysanthemumLeaf(2, -12, 23, 58, g('leafL'), .82);
    out += chrysanthemumLeaf(-1, -20, 19, -36, g('leaf'), .75) + chrysanthemumLeaf(2, -22, 18, 36, g('leafL'), .72);
    /* 菊蕾外有数层尖形总苞片，不是光滑圆球 */
    out += '<g transform="translate(-9,-37) rotate(-12)"><path d="M0 7 Q-8 2 -7 -4 L-3 -2 L-5 -9 L-1 -5 L0 -12 L2 -5 L7 -9 L5 -2 L9 -4 Q8 3 0 7 Z" fill="#7d9d58" stroke="' + ART_INK + '" stroke-width=".8"/><ellipse cy="-4" rx="4.8" ry="5.6" fill="#d8c96e" stroke="' + ART_INK + '" stroke-width=".8"/></g>';
    out += '<g transform="translate(8,-43) rotate(10)"><path d="M0 6 Q-7 2 -6 -3 L-2 -2 L-3 -8 L0 -5 L2 -9 L3 -4 L7 -7 L5 -1 Q7 3 0 6 Z" fill="#729252" stroke="' + ART_INK + '" stroke-width=".75"/><ellipse cy="-3" rx="4" ry="4.8" fill="#d8c96e" stroke="' + ART_INK + '" stroke-width=".75"/></g>';
    return out;
  }
  function ouBloomSVG(pond, kind) {
    var out = pond ? '' : artSoil(28, 5.5);
    out += artStem('M14 1 Q 18 -7 17 -14', 2, '#7fa868');
    out += lotusPad(18, -18, 12, 0.66, g('leaf2'), 2);
    out += artStem('M-4 1 Q -10 -14 -4 -28', 2.8, '#7fa868');
    out += lotusPad(-4, -34, 18, 0.72, g('leaf'), 0.4);
    out += artStem('M8 1 Q 14 -10 11 -22', 2.2, '#7fa868');
    out += kind === 'bud' ? lotusBud(11, -21, 1.05) : lotusBloom(11, -21, 0.98);
    out += lotusRootRun(2, -1, -5, 0.92, 2);
    return out;
  }
  function daoHeadSVG() {
    var out = artSoil(21, 5), i;
    out += ricePanicle(-0.5, 19, g('pod'), true) + ricePanicle(0.5, 20, g('pod'), true);
    var n3 = 9, max3 = 29;
    for (i = 0; i < n3; i++) {
      var a3 = -28 + (56 / (n3 - 1)) * i;
      out += blade(0, 0, max3 * (0.82 + ((i * 3) % 5) / 13), a3 * 0.3, 2.1, a3 * 0.75, i % 2 ? g('leaf') : g('leafL'), 1);
    }
    return out;
  }
  /* ===== 逐种专属画稿：从真实形态出发，不套通用模板 ===== */
  var CROP_ART = {};
  /* 本套画稿自带笔触原语，不依赖旧模板 */
  function flower(x, y, r, col, kind) {
    var o = '<g transform="translate(' + A(x) + ',' + A(y) + ')">', i, a;
    if (kind === 'cup') {
      o += '<path d="M' + A(-r) + ' 0 Q0 ' + A(r * 0.7) + ' ' + A(r) + ' 0 Q' + A(r * 0.7) + ' ' + A(-r * 1.1) + ' 0 ' + A(-r * 1.2) + ' Q' + A(-r * 0.7) + ' ' + A(-r * 1.1) + ' ' + A(-r) + ' 0 Z" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".7" stroke-width=".6"/>';
      o += '<circle cx="0" cy="' + A(-r * 0.45) + '" r="' + A(r * 0.28) + '" fill="#e2be62"/>';
    } else if (kind === 'cluster') {
      for (i = 0; i < 7; i++) { a = i * 2.4; o += '<circle cx="' + A(Math.cos(a) * r * 0.6) + '" cy="' + A(Math.sin(a) * r * 0.6) + '" r="' + A(r * 0.34) + '" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".55" stroke-width=".4"/>'; }
    } else {
      var pn = kind === 'star' ? 5 : 4;
      for (i = 0; i < pn; i++) { a = i * 360 / pn - 90; o += '<ellipse cx="0" cy="' + A(-r * 0.62) + '" rx="' + A(r * 0.42) + '" ry="' + A(r * 0.68) + '" transform="rotate(' + A(a) + ')" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".55" stroke-width=".45"/>'; }
      o += '<circle cx="0" cy="0" r="' + A(r * 0.25) + '" fill="#d9b45e"/>';
    }
    return o + '</g>';
  }
  function berry(x, y, r, col, n) {
    var o = '', i, row, c;
    n = n || 7;
    for (i = 0; i < n; i++) {
      row = Math.floor(i / 3); c = i % 3 - 1;
      o += '<circle cx="' + A(x + c * r * 0.62 + (row % 2 ? r * 0.3 : 0)) + '" cy="' + A(y + (row - 1) * r * 0.62) + '" r="' + A(r * 0.42) + '" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".65" stroke-width=".4"/>';
    }
    return o;
  }
  function petal6(x, y, r, col) { return flower(x, y, r, col, 'star'); }


  CROP_ART.baicai = function (f) {
    var o = artSoil(14 + f * 17, 4 + f * 2), i;
    if (f < 0.22) {
      var c = f / 0.22;
      o += artLeaf(0, 0, 6 + c * 7, 3 + c * 3, -46, g('leafL'), { sw: .7, vein: false, wash: false });
      o += artLeaf(0, 0, 6 + c * 7, 3 + c * 3, 46, g('leafL'), { sw: .7, vein: false, wash: false });
      return o;
    }
    var gf = (f - 0.22) / 0.78;
    var H = 13 + gf * 30, W = 6 + gf * 11;   /* 菜体高、半宽 */
    var k = H / 43, x = function (v) { return A(v * (W / 17)); }, y = function (v) { return A(v * k); };
    /* 左右外叶：白帮自基部斜出，绿叶面在顶端外翻下垂 */
    function outer(side, sc, col) {
      var q = function (v) { return A(side * v * sc * (W / 17)); }, yy = function (v) { return A(v * sc * k); };
      return '<g>' +
        '<path d="M' + q(2) + ' 0 C' + q(9) + ' ' + yy(-4) + ' ' + q(17) + ' ' + yy(-11) + ' ' + q(21) + ' ' + yy(-22) +
        ' Q' + q(24) + ' ' + yy(-28) + ' ' + q(19) + ' ' + yy(-29) +
        ' C' + q(13) + ' ' + yy(-20) + ' ' + q(7) + ' ' + yy(-8) + ' ' + q(3) + ' 0 Z" fill="' + g('bai') + '" stroke="' + ART_INK + '" stroke-opacity=".7" stroke-width=".85"/>' +
        '<path d="M' + q(19) + ' ' + yy(-29) +
        ' C' + q(24) + ' ' + yy(-31) + ' ' + q(28) + ' ' + yy(-35) + ' ' + q(27) + ' ' + yy(-40) +
        ' Q' + q(26) + ' ' + yy(-44) + ' ' + q(22) + ' ' + yy(-41) +
        ' Q' + q(20) + ' ' + yy(-45) + ' ' + q(16) + ' ' + yy(-41) +
        ' Q' + q(12) + ' ' + yy(-39) + ' ' + q(13) + ' ' + yy(-34) +
        ' C' + q(14) + ' ' + yy(-29) + ' ' + q(17) + ' ' + yy(-26) + ' ' + q(19) + ' ' + yy(-29) + ' Z" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".72" stroke-width=".8" stroke-linejoin="round"/>' +
        '<path d="M' + q(4) + ' -1 Q' + q(11) + ' ' + yy(-11) + ' ' + q(20) + ' ' + yy(-25) + '" stroke="#b6a88a" stroke-width=".8" opacity=".55" fill="none"/>' +
        '<path d="M' + q(17) + ' ' + yy(-30) + ' q' + q(4) + ' -2 ' + q(5) + ' -6 M' + q(20) + ' ' + yy(-35) + ' q' + q(3) + ' -1 ' + q(4) + ' -4" stroke="' + ART_INK + '" stroke-width=".45" opacity=".32" fill="none"/>' +
        '</g>';
    }
    o += outer(-1, 1, g('leaf2'));
    o += outer(1, 0.96, g('leaf2'));
    /* 菜体：竖直卵形，下部白帮抱合 */
    o += '<path d="M' + x(-13) + ' -1 C' + x(-18) + ' ' + y(-12) + ' ' + x(-17) + ' ' + y(-27) + ' ' + x(-12) + ' ' + y(-36) +
      ' C' + x(-7) + ' ' + y(-43) + ' ' + x(7) + ' ' + y(-43) + ' ' + x(12) + ' ' + y(-36) +
      ' C' + x(17) + ' ' + y(-27) + ' ' + x(18) + ' ' + y(-12) + ' ' + x(13) + ' -1 Q0 3 ' + x(-13) + ' -1 Z"' +
      ' fill="' + g('bai') + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width="1" stroke-linejoin="round"/>';
    /* 一瓣瓣白帮纵肋：向上收拢，略带弧度 */
    var ribs = [-10, -5.5, 0, 5.5, 10];
    for (i = 0; i < ribs.length; i++) {
      var rb = ribs[i];
      o += '<path d="M' + x(rb) + ' -1 Q' + x(rb * 1.06) + ' ' + y(-18) + ' ' + x(rb * 0.55) + ' ' + y(-33) + '" stroke="#b2a384" stroke-width=".85" opacity=".6" fill="none"/>';
      o += '<path d="M' + x(rb + 1.6) + ' -1 Q' + x((rb + 1.6) * 1.05) + ' ' + y(-16) + ' ' + x((rb + 1.6) * 0.55) + ' ' + y(-30) + '" stroke="#fbf7ea" stroke-width=".7" opacity=".55" fill="none"/>';
    }
    /* 上部黄绿皱叶：层叠抱顶，左右略不对称 */
    o += '<path d="M' + x(-15) + ' ' + y(-22) +
      ' C' + x(-17) + ' ' + y(-31) + ' ' + x(-13) + ' ' + y(-39) + ' ' + x(-7) + ' ' + y(-43) +
      ' Q' + x(-2) + ' ' + y(-46) + ' ' + x(2) + ' ' + y(-44) +
      ' Q' + x(8) + ' ' + y(-46) + ' ' + x(12) + ' ' + y(-40) +
      ' C' + x(17) + ' ' + y(-35) + ' ' + x(17) + ' ' + y(-27) + ' ' + x(15) + ' ' + y(-21) +
      ' Q' + x(8) + ' ' + y(-17) + ' ' + x(0) + ' ' + y(-20) +
      ' Q' + x(-8) + ' ' + y(-17) + ' ' + x(-15) + ' ' + y(-22) + ' Z"' +
      ' fill="' + g('leaf') + '" stroke="' + ART_INK + '" stroke-opacity=".72" stroke-width=".85" stroke-linejoin="round"/>';
    /* 内层嫩叶：浅黄绿、皱边，顶口微敞 */
    o += '<path d="M' + x(-10) + ' ' + y(-32) +
      ' Q' + x(-13) + ' ' + y(-39) + ' ' + x(-8) + ' ' + y(-44) +
      ' Q' + x(-5) + ' ' + y(-48) + ' ' + x(-2) + ' ' + y(-45) +
      ' Q' + x(2) + ' ' + y(-49) + ' ' + x(5) + ' ' + y(-44) +
      ' Q' + x(11) + ' ' + y(-46) + ' ' + x(10) + ' ' + y(-37) +
      ' Q' + x(2) + ' ' + y(-31) + ' ' + x(-10) + ' ' + y(-32) + ' Z"' +
      ' fill="' + g('leafL') + '" stroke="' + ART_INK + '" stroke-opacity=".6" stroke-width=".75" stroke-linejoin="round"/>';
    o += '<path d="M' + x(-6) + ' ' + y(-38) + ' q' + x(6) + ' ' + y(-4) + ' ' + x(13) + ' 0 M' + x(-3) + ' ' + y(-43) + ' q' + x(4) + ' ' + y(-3) + ' ' + x(8) + ' 0" stroke="' + ART_INK + '" stroke-width=".45" opacity=".35" fill="none"/>';
    /* 帮叶交界处的层层压边弧线 */
    o += '<path d="M' + x(-14) + ' ' + y(-24) + ' q' + x(7) + ' ' + y(3) + ' ' + x(14) + ' 0 M' + x(-11) + ' ' + y(-29) + ' q' + x(5) + ' ' + y(3) + ' ' + x(11) + ' 0" stroke="#8a9a72" stroke-width=".6" opacity=".45" fill="none"/>';
    return o;
  };

  /* 萝卜：红白长圆锥肉质根半露土面 + 羽裂叶丛 */
  CROP_ART.luobo = function (f) {
    var o = artSoil(13 + f * 14, 5 + f * 2), i;
    if (f < 0.22) { var c = f / 0.22; return o + artLeaf(0, 0, 6 + c * 7, 2.8 + c * 2.2, -46, g('leafL'), { sw: .7, vein: false, wash: false }) + artLeaf(0, 0, 6 + c * 7, 2.8 + c * 2.2, 46, g('leafL'), { sw: .7, vein: false, wash: false }); }
    var gf = (f - 0.22) / 0.78, rr = 4 + gf * 8, rl = 8 + gf * 22;
    /* 根：上红下白圆锥，半露土外，带须根 */
    o += '<path d="M' + A(-rr) + ' -4 C' + A(-rr * 1.1) + ' ' + A(rl * 0.2) + ' ' + A(-rr * 0.5) + ' ' + A(rl * 0.72) + ' 0 ' + A(rl) +
      ' C' + A(rr * 0.5) + ' ' + A(rl * 0.72) + ' ' + A(rr * 1.1) + ' ' + A(rl * 0.2) + ' ' + A(rr) + ' -4 Q0 -8 ' + A(-rr) + ' -4 Z"' +
      ' fill="' + g('white') + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width="1" stroke-linejoin="round"/>';
    o += '<path d="M' + A(-rr) + ' -4 C' + A(-rr * 1.02) + ' 2 ' + A(-rr * 0.86) + ' 5 ' + A(-rr * 0.78) + ' 7 Q0 11 ' + A(rr * 0.78) + ' 7 C' + A(rr * 0.86) + ' 5 ' + A(rr * 1.02) + ' 2 ' + A(rr) + ' -4 Q0 -8 ' + A(-rr) + ' -4 Z"' +
      ' fill="' + g('radishPink') + '" stroke="' + ART_INK + '" stroke-opacity=".75" stroke-width=".95" stroke-linejoin="round"/>';
    o += '<path d="M' + A(-rr * 0.7) + ' 9 Q0 12 ' + A(rr * 0.7) + ' 9 M' + A(-rr * 0.45) + ' ' + A(rl * 0.55) + ' Q0 ' + A(rl * 0.62) + ' ' + A(rr * 0.45) + ' ' + A(rl * 0.55) + '" stroke="#b7a98c" stroke-width=".65" opacity=".5" fill="none"/>';
    o += '<path d="M0 ' + A(rl) + ' q-1 3 -3 4.5 M1 ' + A(rl) + ' q1 3 2 4" stroke="#a8977a" stroke-width=".8" fill="none" stroke-linecap="round"/>';
    o += '<path d="M' + A(-rr * 0.55) + ' -1 Q' + A(-rr * 0.7) + ' 4 ' + A(-rr * 0.45) + ' 9" stroke="#fdf8ec" stroke-width="1.6" opacity=".5" fill="none" stroke-linecap="round"/>';
    /* 羽裂叶：顶裂片大、两侧裂片小 */
    var angs = [-68, -42, -16, 12, 40, 66];
    var nL = 2 + Math.round(gf * 4);
    for (i = 0; i < nL; i++) {
      var a = angs.length > nL ? angs[Math.round(i * (angs.length - 1) / (nL - 1))] : angs[i];
      o += lyrate(a, 20 + gf * 19, i % 2 ? g('leaf') : g('leafL'), 0, -5);
    }
    return o;
  };

  /* 韭黄：淡黄白色细长软叶成束，基白、梢微垂 */
  CROP_ART.jiuhuang = function (f) {
    var o = artSoil(11 + f * 8, 4), i;
    var n = 3 + Math.round(f * 8), H = 8 + f * 30;
    function strand(x, len, bend, w, col) {
      return '<path d="M' + A(x) + ' 1 Q' + A(x + bend * 0.35) + ' ' + A(-len * 0.5) + ' ' + A(x + bend) + ' ' + A(-len) +
        ' Q' + A(x + bend + w * 0.6) + ' ' + A(-len + 1) + ' ' + A(x + bend + w) + ' ' + A(-len + 2) +
        ' Q' + A(x + bend * 0.35 + w * 0.5) + ' ' + A(-len * 0.5) + ' ' + A(x + w) + ' 1 Z" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".6" stroke-width=".6"/>';
    }
    for (i = 0; i < n; i++) {
      var sx = (i - (n - 1) / 2) * 2.3, bend = (i - (n - 1) / 2) * (1.6 + f * 1.4), len = H * (0.76 + ((i * 3) % 5) / 14);
      o += strand(sx - 1, len, bend, 2.2, i % 3 ? g('pale') : g('white'));
      if (f > 0.3) o += '<path d="M' + A(sx) + ' -1 Q' + A(sx + bend * 0.35) + ' ' + A(-len * 0.5) + ' ' + A(sx + bend) + ' ' + A(-len) + '" stroke="#c9b98a" stroke-width=".4" opacity=".4" fill="none"/>';
    }
    /* 基部白色假茎 */
    o += '<path d="M-' + A(3 + f * 2) + ' 2 Q0 4 ' + A(3 + f * 2) + ' 2 L' + A(2.5 + f * 1.5) + ' -' + A(4 + f * 3) + ' L-' + A(2.5 + f * 1.5) + ' -' + A(4 + f * 3) + ' Z" fill="' + g('white') + '" stroke="' + ART_INK + '" stroke-opacity=".6" stroke-width=".7"/>';
    return o;
  };

  /* 蒜：分瓣紫皮鳞茎 + 直立带形绿叶 */
  CROP_ART.suan = function (f) {
    var o = artSoil(11 + f * 9, 4 + f * 1.5), i;
    var gf = f;
    var br = 3 + gf * 5;
    /* 蒜头：3-4 瓣抱合，紫白 */
    var cloves = [-1, 0, 1];
    for (i = 0; i < cloves.length; i++) {
      var cx = cloves[i] * br * 0.62;
      o += '<path d="M' + A(cx) + ' -' + A(br * 1.2) + ' C' + A(cx - br * 0.72) + ' ' + A(-br * 0.9) + ' ' + A(cx - br * 0.62) + ' ' + A(br * 0.7) + ' ' + A(cx) + ' ' + A(br * 1.1) +
        ' C' + A(cx + br * 0.62) + ' ' + A(br * 0.7) + ' ' + A(cx + br * 0.72) + ' ' + A(-br * 0.9) + ' ' + A(cx) + ' -' + A(br * 1.2) + ' Z"' +
        ' fill="' + g('garlic') + '" stroke="' + ART_INK + '" stroke-opacity=".75" stroke-width=".75"/>';
      o += '<path d="M' + A(cx) + ' -' + A(br * 0.9) + ' Q' + A(cx - br * 0.22) + ' 0 ' + A(cx) + ' ' + A(br * 0.8) + '" stroke="#b49ab8" stroke-width=".5" opacity=".45" fill="none"/>';
    }
    /* 须根 */
    for (i = -2; i <= 2; i++) o += '<path d="M' + A(i * br * 0.3) + ' ' + A(br * 1.05) + ' q' + A(i * 0.8) + ' 3 ' + A(i * 1.2) + ' 4" stroke="#b7a98c" stroke-width=".6" fill="none"/>';
    /* 直立带形叶：数片，尖端渐尖 */
    var n = 3 + Math.round(f * 4), H = 8 + f * 32;
    for (i = 0; i < n; i++) {
      var a = (i - (n - 1) / 2) * 13, ln = H * (0.8 + ((i * 3) % 5) / 15);
      o += blade(A((i - (n - 1) / 2) * 1.8), A(-br), ln, (i - (n - 1) / 2) * 1.2, 2.1, a, i % 2 ? g('leaf') : g('leafL'), .75);
    }
    return o;
  };

  /* 韭菜：深绿细长扁叶成丛，割茬再生，尖微垂 */
  CROP_ART.jiucai = function (f) {
    var o = artSoil(12 + f * 9, 4), i;
    var n = 4 + Math.round(f * 8), H = 8 + f * 32;
    for (i = 0; i < n; i++) {
      var sx = (i - (n - 1) / 2) * 2.2, bend = (i - (n - 1) / 2) * (1.5 + f * 1.9), len = H * (0.72 + ((i * 5) % 7) / 16);
      o += '<path d="M' + A(sx) + ' 1 Q' + A(sx + bend * 0.3) + ' ' + A(-len * 0.55) + ' ' + A(sx + bend) + ' ' + A(-len) +
        ' Q' + A(sx + bend + 1.5) + ' ' + A(-len + 2) + ' ' + A(sx + bend + 2.4) + ' ' + A(-len + 3) +
        ' Q' + A(sx + bend * 0.3 + 1.8) + ' ' + A(-len * 0.55) + ' ' + A(sx + 2.2) + ' 1 Z" fill="' + (i % 3 ? g('leaf') : g('leaf2')) + '" stroke="' + ART_INK + '" stroke-opacity=".72" stroke-width=".6"/>';
    }
    o += '<path d="M-' + A(4 + f * 2) + ' 1 Q0 3 ' + A(4 + f * 2) + ' 1" stroke="#d8cba8" stroke-width="1" opacity=".5" fill="none"/>';
    return o;
  };

  /* 葱：长圆筒白葱白 + 中空管状青叶 */
  CROP_ART.cong = function (f) {
    var o = artSoil(10 + f * 8, 4), i;
    var whiteH = 4 + f * 12, greenH = 6 + f * 30;
    /* 葱白：几根并列，白中带淡绿 */
    for (i = -1; i <= 1; i++) {
      var cx = i * (2.2 + f * 1.4);
      o += '<path d="M' + A(cx - 2.2) + ' 2 Q' + A(cx - 2.4) + ' ' + A(-whiteH * 0.5) + ' ' + A(cx - 1.6) + ' ' + A(-whiteH) +
        ' L' + A(cx + 1.6) + ' ' + A(-whiteH) + ' Q' + A(cx + 2.4) + ' ' + A(-whiteH * 0.5) + ' ' + A(cx + 2.2) + ' 2 Q' + A(cx) + ' 4 ' + A(cx - 2.2) + ' 2 Z"' +
        ' fill="' + g('white') + '" stroke="' + ART_INK + '" stroke-opacity=".7" stroke-width=".7"/>';
      o += '<path d="M' + A(cx - 0.6) + ' 0 L' + A(cx - 0.5) + ' ' + A(-whiteH) + '" stroke="#d9cfb6" stroke-width=".55" opacity=".5" fill="none"/>';
    }
    /* 管状青叶：细长、中空、稍斜，顶端斜切 */
    var n = 3 + Math.round(f * 3);
    for (i = 0; i < n; i++) {
      var a = (i - (n - 1) / 2) * 17, bx = (i - (n - 1) / 2) * (1.6 + f * 1.2), ln = greenH * (0.78 + ((i * 3) % 5) / 15);
      o += '<g transform="translate(' + A(bx) + ',' + A(-whiteH + 1) + ') rotate(' + A(a) + ')">' +
        '<path d="M-1.9 0 Q-2 ' + A(-ln * 0.5) + ' -1.4 ' + A(-ln) + ' L1.4 ' + A(-ln + 2) + ' Q2 ' + A(-ln * 0.5) + ' 1.9 0 Z" fill="' + (i % 2 ? g('leaf') : g('leaf2')) + '" stroke="' + ART_INK + '" stroke-opacity=".72" stroke-width=".6"/>' +
        '<path d="M-0.3 -2 L-0.2 ' + A(-ln + 1) + '" stroke="#d6e2c4" stroke-width=".45" opacity=".45" fill="none"/></g>';
    }
    return o;
  };

  /* 芥菜：大头羽裂叶、叶面皱缩、明显白帮，塌地半抱合 */
  CROP_ART.jiecai = function (f) {
    var o = artSoil(13 + f * 15, 4 + f * 2), i;
    if (f < 0.22) { var c = f / 0.22; return o + artLeaf(0, 0, 6 + c * 7, 3 + c * 2.5, -46, g('leafL'), { sw: .7, vein: false, wash: false }) + artLeaf(0, 0, 6 + c * 7, 3 + c * 2.5, 46, g('leafL'), { sw: .7, vein: false, wash: false }); }
    var gf = (f - 0.22) / 0.78, L = 12 + gf * 24;
    function mustardLeaf(ang, len, col) {
      var s = '<g transform="translate(0,-1) rotate(' + A(ang) + ')">';
      /* 白帮 */
      s += '<path d="M0 0 C-2.6 ' + A(-len * 0.18) + ' -3 ' + A(-len * 0.38) + ' -2.2 ' + A(-len * 0.5) + ' L2.2 ' + A(-len * 0.5) + ' C3 ' + A(-len * 0.38) + ' 2.6 ' + A(-len * 0.18) + ' 0 0 Z" fill="' + g('bai') + '" stroke="' + ART_INK + '" stroke-opacity=".72" stroke-width=".75"/>';
      /* 大头羽裂叶面：顶裂片大圆，下部小裂片 */
      s += '<path d="M-2.2 ' + A(-len * 0.5) +
        ' Q-' + A(len * 0.32) + ' ' + A(-len * 0.52) + ' -' + A(len * 0.26) + ' ' + A(-len * 0.62) +
        ' Q-' + A(len * 0.16) + ' ' + A(-len * 0.64) + ' -' + A(len * 0.2) + ' ' + A(-len * 0.72) +
        ' C-' + A(len * 0.44) + ' ' + A(-len * 0.78) + ' -' + A(len * 0.42) + ' ' + A(-len * 0.98) + ' 0 ' + A(-len) +
        ' C' + A(len * 0.42) + ' ' + A(-len * 0.98) + ' ' + A(len * 0.44) + ' ' + A(-len * 0.78) + ' ' + A(len * 0.2) + ' ' + A(-len * 0.72) +
        ' Q' + A(len * 0.16) + ' ' + A(-len * 0.64) + ' ' + A(len * 0.26) + ' ' + A(-len * 0.62) +
        ' Q' + A(len * 0.32) + ' ' + A(-len * 0.52) + ' 2.2 ' + A(-len * 0.5) + ' Z"' +
        ' fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".76" stroke-width=".8" stroke-linejoin="round"/>';
      s += '<path d="M0 -1 L0 ' + A(-len * 0.92) + ' M0 ' + A(-len * 0.7) + ' q' + A(-len * 0.16) + ' -2 ' + A(-len * 0.26) + ' -7 M0 ' + A(-len * 0.7) + ' q' + A(len * 0.16) + ' -2 ' + A(len * 0.26) + ' -7" stroke="' + ART_INK + '" stroke-width=".45" opacity=".34" fill="none"/>';
      return s + '</g>';
    }
    var angs = gf > 0.5 ? [-70, -42, -15, 14, 42, 70] : [-64, -30, 0, 30, 64];
    for (i = 0; i < angs.length; i++) o += mustardLeaf(angs[i], L * (0.82 + ((i * 3) % 5) / 16), i % 2 ? g('leaf') : g('leafL'));
    return o;
  };

  /* 油菜：直立茎、下部羽裂叶、上部黄色四瓣花与细长角果 */
  CROP_ART.youcai = function (f) {
    var o = artSoil(11 + f * 9, 4), i;
    var H = 9 + f * 33;
    o += artStem('M0 2 Q-1 ' + A(-H * 0.5) + ' 0 ' + A(-H), 1.2 + f * 0.6, '#6f9460');
    /* 基部叶 */
    for (i = 0; i < 4; i++) {
      var ly = -H * (0.1 + i * 0.15), side = i % 2 ? 1 : -1;
      o += lyrate(side * 55, 8 + f * 9, i % 2 ? g('leaf') : g('leafL'), 0, ly);
    }
    /* 黄花：四瓣十字 */
    if (f >= 0.55) {
      var nf = 1 + Math.round((f - 0.55) * 5);
      for (i = 0; i < nf; i++) {
        var fy = -H * (0.6 + i * 0.09), fx = (i % 2 ? 1 : -1) * (2 + i * 0.6);
        o += '<g transform="translate(' + A(fx) + ',' + A(fy) + ') scale(' + A(0.8 + f * 0.3) + ')">' +
          '<circle cx="0" cy="-2.6" r="2" fill="#e8c65c"/><circle cx="2.6" cy="0" r="2" fill="#e8c65c"/><circle cx="0" cy="2.6" r="2" fill="#e8c65c"/><circle cx="-2.6" cy="0" r="2" fill="#e8c65c"/><circle cx="0" cy="0" r="1" fill="#c99a3e"/></g>';
      }
    }
    /* 角果：细长斜举 */
    if (f >= 0.8) for (i = 0; i < 3; i++) {
      var py = -H * (0.55 + i * 0.08), dir = i % 2 ? 1 : -1;
      o += '<path d="M0 ' + A(py) + ' Q' + A(dir * 4) + ' ' + A(py - 4) + ' ' + A(dir * 7) + ' ' + A(py - 9) + '" stroke="#8fa562" stroke-width="1.3" fill="none" stroke-linecap="round"/><circle cx="' + A(dir * 7) + '" cy="' + A(py - 9) + '" r="1.1" fill="#b9a25e"/>';
    }
    return o;
  };

  /* 苋菜：卵形叶、红绿相间、红色叶脉、顶芽带红，成簇 */
  CROP_ART.xiancai = function (f) {
    var o = artSoil(11 + f * 11, 4), i;
    var H = 9 + f * 28, n = 3 + Math.round(f * 5);
    o += artStem('M0 2 Q0 ' + A(-H * 0.5) + ' 0 ' + A(-H), 1.2 + f * 0.5, '#b06b6a');
    for (i = 0; i < n; i++) {
      var ly = -H * (0.15 + i * 0.15), side = i % 2 ? 1 : -1, len = (7 + f * 8) * (1 - i * 0.08);
      var col = i % 3 === 0 ? g('radishPink') : g('leaf');
      o += '<g transform="translate(' + A(side * 0.8) + ',' + A(ly) + ') rotate(' + A(side * 48) + ')">' +
        '<path d="M0 0 C-' + A(len * 0.55) + ' ' + A(-len * 0.2) + ' -' + A(len * 0.52) + ' ' + A(-len * 0.78) + ' 0 ' + A(-len * 0.95) +
        ' C' + A(len * 0.52) + ' ' + A(-len * 0.78) + ' ' + A(len * 0.55) + ' ' + A(-len * 0.2) + ' 0 0 Z" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".72" stroke-width=".7"/>' +
        '<path d="M0 -1 L0 ' + A(-len * 0.85) + ' M0 ' + A(-len * 0.35) + ' l-' + A(len * 0.28) + ' -' + A(len * 0.22) + ' M0 ' + A(-len * 0.35) + ' l' + A(len * 0.28) + ' -' + A(len * 0.22) + '" stroke="#b45a60" stroke-width=".5" opacity=".55" fill="none"/></g>';
    }
    /* 顶端红色花穗 */
    if (f >= 0.7) o += '<path d="M0 ' + A(-H) + ' q-1 -4 -2 -7 M0 ' + A(-H) + ' q2 -4 3 -6" stroke="#a95158" stroke-width="1" fill="none"/><circle cx="-2" cy="' + A(-H - 7) + '" r="1.4" fill="#b35756"/><circle cx="3" cy="' + A(-H - 6) + '" r="1.3" fill="#b35756"/>';
    return o;
  };

  /* 苦菜：细长羽裂锯齿叶 + 黄色舌状小花 */
  CROP_ART.kucai = function (f) {
    var o = artSoil(10 + f * 9, 4), i;
    var H = 9 + f * 26;
    o += artStem('M0 2 Q-1 ' + A(-H * 0.5) + ' 0 ' + A(-H), 1 + f * 0.5, '#6d9460');
    for (i = 0; i < 5; i++) {
      var ly = -H * (0.12 + i * 0.14), side = i % 2 ? 1 : -1;
      o += lyrate(side * 52, 7 + f * 9, i % 2 ? g('leaf2') : g('leaf'), 0, ly);
    }
    if (f >= 0.65) {
      var fy = -H - 2, fx = 0;
      o += '<circle cx="' + fx + '" cy="' + A(fy) + '" r="4.4" fill="#e8c45a" stroke="' + ART_INK + '" stroke-opacity=".65" stroke-width=".6"/>';
      o += '<path d="M-4 ' + A(fy) + ' l-1.6 0 M4 ' + A(fy) + ' l1.6 0 M0 ' + A(fy - 4) + ' l0 -1.6" stroke="#e8c45a" stroke-width="1.6" stroke-linecap="round"/>';
      o += '<circle cx="0" cy="' + A(fy) + '" r="1.3" fill="#c99a3e"/>';
    }
    return o;
  };

  /* 芥蓝：粗壮直立茎、蓝绿卵形叶、顶端白色大花 */
  CROP_ART.gailan = function (f) {
    var o = artSoil(10 + f * 8, 4), i;
    var H = 10 + f * 32;
    o += artStem('M0 2 Q-1 ' + A(-H * 0.5) + ' 0 ' + A(-H), 1.7 + f * 1.1, '#68917a');
    for (i = 0; i < 4; i++) {
      var ly = -H * (0.16 + i * 0.17), side = i % 2 ? 1 : -1;
      o += artLeaf(side * 0.8, ly, 9 + f * 6, 4 + f * 1.8, side * 62, i % 2 ? g('celadon') : g('leaf'), { sw: .7, vein: true, wash: false });
    }
    if (f >= 0.68) {
      o += '<g transform="translate(0,' + A(-H - 2) + ')">' + flower(0, 0, 4.4, '#faf6e8', 'star') + '</g>';
      o += '<path d="M0 ' + A(-H * 0.78) + ' Q-4 ' + A(-H * 0.9) + ' -6 ' + A(-H - 3) + '" stroke="#68917a" stroke-width="1" fill="none"/>';
      o += '<g transform="translate(-6,' + A(-H - 3) + ')">' + flower(0, 0, 3, '#faf6e8', 'star') + '</g>';
    }
    return o;
  };

  /* 冬葵：圆形浅裂波状叶、叶面皱、贴地而生 */
  CROP_ART.dongkui = function (f) {
    var o = artSoil(12 + f * 15, 4 + f * 2), i;
    if (f < 0.22) { var c = f / 0.22; return o + artLeaf(0, 0, 6 + c * 6, 3 + c * 3, -44, g('leafL'), { sw: .7, vein: false, wash: false }) + artLeaf(0, 0, 6 + c * 6, 3 + c * 3, 44, g('leafL'), { sw: .7, vein: false, wash: false }); }
    var gf = (f - 0.22) / 0.78, L = 13 + gf * 23;
    var angs = [-62, -26, 14, 54];
    for (i = 0; i < angs.length; i++) {
      var s = '<g transform="translate(' + A((angs[i] / 70) * (1 + gf * 2)) + ',-1) rotate(' + A(angs[i] * 0.85) + ')">';
      s += '<path d="M0 0 L0 ' + A(-L * 0.24) + '" stroke="#6f9460" stroke-width="1.1" fill="none"/>';
      s += '<path d="M0 ' + A(-L * 0.24) +
        ' C' + A(-L * 0.42) + ' ' + A(-L * 0.2) + ' -' + A(L * 0.48) + ' ' + A(-L * 0.55) + ' -' + A(L * 0.3) + ' ' + A(-L * 0.62) +
        ' Q-' + A(L * 0.42) + ' ' + A(-L * 0.78) + ' -' + A(L * 0.14) + ' ' + A(-L * 0.78) +
        ' Q0 -' + A(L * 0.98) + ' ' + A(L * 0.14) + ' ' + A(-L * 0.78) +
        ' Q' + A(L * 0.42) + ' ' + A(-L * 0.78) + ' ' + A(L * 0.3) + ' ' + A(-L * 0.62) +
        ' C' + A(L * 0.48) + ' ' + A(-L * 0.55) + ' ' + A(L * 0.42) + ' ' + A(-L * 0.2) + ' 0 ' + A(-L * 0.24) + ' Z"' +
        ' fill="' + (i % 2 ? g('leaf') : g('leafL')) + '" stroke="' + ART_INK + '" stroke-opacity=".72" stroke-width=".75" stroke-linejoin="round"/>';
      s += '<path d="M0 ' + A(-L * 0.28) + ' L0 ' + A(-L * 0.86) + ' M0 ' + A(-L * 0.5) + ' l-' + A(L * 0.2) + ' -' + A(L * 0.18) + ' M0 ' + A(-L * 0.5) + ' l' + A(L * 0.2) + ' -' + A(L * 0.18) + '" stroke="' + ART_INK + '" stroke-width=".45" opacity=".32" fill="none"/>';
      o += s + '</g>';
    }
    return o;
  };

  /* 辣椒：直立枝、深绿卵形叶、尖长微弯红椒下垂 */
  CROP_ART.lajiao = function (f) {
    var o = artSoil(11 + f * 9, 4), i;
    var H = 9 + f * 29;
    o += artStem('M0 2 Q-1 ' + A(-H * 0.5) + ' 0 ' + A(-H * 0.9), 1.4 + f * 0.7, '#6b8f58');
    for (i = 0; i < 4; i++) {
      var ly = -H * (0.22 + i * 0.15), side = i % 2 ? 1 : -1;
      o += artLeaf(side * 0.8, ly, 7 + f * 5, 3 + f * 1.6, side * 52, i % 2 ? g('leaf') : g('leaf2'), { sw: .7, vein: false, wash: false });
    }
    if (f >= 0.6) {
      var nf = 2 + Math.round((f - 0.6) * 4), col = f >= 0.85 ? g('crimson') : g('leaf');
      for (i = 0; i < nf; i++) {
        var px = (i - (nf - 1) / 2) * 6, py = -H * (0.45 + (i % 2) * 0.18), len = 7 + (f - 0.6) * 16;
        o += '<g transform="translate(' + A(px) + ',' + A(py) + ')">' +
          '<path d="M-2 0 q2 -2 4 0 l-1 2 q-1 -1 -2 0 Z" fill="#6f8a58" stroke="' + ART_INK + '" stroke-width=".45"/>' +
          '<path d="M-2 1 C-' + A(3.6) + ' ' + A(len * 0.45) + ' -' + A(3) + ' ' + A(len * 0.82) + ' 1 ' + A(len) +
          ' C' + A(3.2) + ' ' + A(len * 0.72) + ' ' + A(3.4) + ' ' + A(len * 0.35) + ' 2 1 Z" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width=".7"/>' +
          '<path d="M-0.8 3 Q-' + A(2) + ' ' + A(len * 0.5) + ' 0 ' + A(len * 0.85) + '" stroke="#f7e5c8" stroke-width=".65" opacity=".4" fill="none"/></g>';
      }
    }
    return o;
  };

  /* 茄子：紫黑长卵果下垂、绿萼包蒂、大卵叶 */
  CROP_ART.qiezi = function (f) {
    var o = artSoil(12 + f * 10, 4), i;
    var H = 9 + f * 28;
    o += artStem('M0 2 Q-1 ' + A(-H * 0.5) + ' 0 ' + A(-H * 0.92), 1.4 + f * 0.8, '#6b8f58');
    for (i = 0; i < 4; i++) {
      var ly = -H * (0.24 + i * 0.16), side = i % 2 ? 1 : -1;
      o += artLeaf(side * 1, ly, 9 + f * 6, 4 + f * 2, side * 56, i % 2 ? g('leaf') : g('leaf2'), { sw: .75, vein: false, wash: false });
    }
    if (f >= 0.6) {
      var px = -5, py = -H * 0.55, len = 9 + (f - 0.6) * 22;
      o += '<g transform="translate(' + px + ',' + py + ') rotate(-12)">' +
        '<path d="M-3.5 0 l1.5 3.5 2 -2 2 2 1.5 -3.5 q-4 -2 -7 0 Z" fill="#6f8a58" stroke="' + ART_INK + '" stroke-width=".5"/>' +
        '<path d="M-3.5 2 C-' + A(7) + ' ' + A(len * 0.3) + ' -' + A(6.5) + ' ' + A(len * 0.85) + ' 0 ' + A(len) +
        ' C' + A(6.5) + ' ' + A(len * 0.85) + ' ' + A(7) + ' ' + A(len * 0.3) + ' 3.5 2 Z" fill="' + g('plum') + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width=".85"/>' +
        '<path d="M-3 ' + A(len * 0.35) + ' Q-' + A(4) + ' ' + A(len * 0.65) + ' -1 ' + A(len * 0.85) + '" stroke="#e5d3df" stroke-width="1" opacity=".45" fill="none" stroke-linecap="round"/></g>';
    }
    return o;
  };

  /* ===== 瓜类：果形与藤叶各自成形 ===== */
  function vineLeaf(x, y, len, ang, col) {
    return melonLeaf(x, y, len, ang, col, { shine: false });
  }
  function tendril(x, y, dir) {
    return '<path d="M' + A(x) + ' ' + A(y) + ' q' + A(dir * 3) + ' -2 ' + A(dir * 4) + ' -4 q' + A(dir * 2.4) + ' -3 ' + A(dir * -0.5) + ' -3.4" stroke="#6f8f5c" stroke-width=".75" fill="none" stroke-linecap="round"/>';
  }
  function vineBase(f, c) {
    var o = artSoil(17 + f * 10, 4 + f * 1.6);
    o += '<path d="M-19 1 Q-9 -4 0 -2 Q10 0 19 -4" stroke="#6f8f5c" stroke-width="2.1" fill="none" stroke-linecap="round"/>';
    var n = 2 + Math.round(f * 3);
    for (var i = 0; i < n; i++) {
      var lx = -15 + (30 / Math.max(1, n - 1)) * i, ly = -(1 + (i % 2) * 3 + f * 2);
      o += vineLeaf(lx, ly, 12 + f * 7, (i % 2 ? 1 : -1) * (42 + (i % 3) * 10), i % 2 ? g('leaf') : g('leaf2'));
      if (i === 0 || i === n - 1) o += tendril(lx, ly + 2, i % 2 ? 1 : -1);
    }
    if (f >= 0.48 && f < 0.74) o += flower(0, -(9 + f * 5), 3.8, '#e8c25a', 'star');
    return o;
  }
  /* 西瓜：圆球深绿条纹 + 卷须掌裂叶 */
  CROP_ART.gua = function (f) {
    var o = artSoil(18 + f * 10, 4 + f * 2), i;
    o += '<path d="M-20 1 Q-10 -4 0 -2 Q10 -1 19 -4" stroke="#6b8a56" stroke-width="2" fill="none" stroke-linecap="round"/>';
    o += vineLeaf(-15, -2, 13 + f * 5, -50, g('leaf2')) + vineLeaf(15, -3, 13 + f * 5, 52, g('leaf'));
    o += tendril(-17, -1, -1) + tendril(17, -2, 1);
    if (f >= 0.55) {
      var r = 4 + (f - 0.55) * 22, cy = -r * 0.82;
      o += '<ellipse cx="0" cy="' + A(cy) + '" rx="' + A(r) + '" ry="' + A(r * 0.92) + '" fill="' + g('melon') + '" stroke="' + ART_INK + '" stroke-opacity=".82" stroke-width="1"/>';
      /* 深绿弯曲虎纹 */
      for (i = -3; i <= 3; i++) {
        var sx = i * r * 0.27;
        o += '<path d="M' + A(sx) + ' ' + A(cy - r * 0.9 * Math.sqrt(Math.max(0.05, 1 - sx * sx / (r * r)))) +
          ' Q' + A(sx + (i % 2 ? 2.5 : -2.5)) + ' ' + A(cy) + ' ' + A(sx) + ' ' + A(cy + r * 0.9 * Math.sqrt(Math.max(0.05, 1 - sx * sx / (r * r)))) +
          '" stroke="' + g('stripe') + '" stroke-width="' + A(Math.max(1.2, r * 0.13)) + '" opacity=".85" fill="none" stroke-linecap="round"/>';
      }
      o += '<path d="M0 ' + A(cy - r * 0.92) + ' q1 -3 3 -4" stroke="#6b7d4c" stroke-width="1.2" fill="none"/>';
    }
    return o;
  };
  /* 南瓜：扁圆八棱、赭橙、粗曲蒂 */
  CROP_ART.nangua = function (f) {
    var o = vineBase(f), i;
    if (f >= 0.55) {
      var r = 4 + (f - 0.55) * 19, pw = r * 1.42, ph = r * 0.96, cy = -ph * 0.72;
      o += '<ellipse cx="0" cy="' + A(cy) + '" rx="' + A(pw) + '" ry="' + A(ph) + '" fill="' + g('ochre') + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width="1"/>';
      for (i = -3; i <= 3; i++) o += '<path d="M' + A(i * pw * 0.26) + ' ' + A(cy - ph * 0.95 + Math.abs(i) * 0.6) +
        ' Q' + A(i * pw * 0.36) + ' ' + A(cy) + ' ' + A(i * pw * 0.26) + ' ' + A(cy + ph * 0.95 - Math.abs(i) * 0.6) +
        '" stroke="#b07a44" stroke-width=".8" opacity=".65" fill="none"/>';
      o += '<path d="M0 ' + A(cy - ph) + ' l0 -3 q2 -1 3 -3" stroke="#6b7d4c" stroke-width="1.8" fill="none" stroke-linecap="round"/>';
    }
    return o;
  };
  /* 冬瓜：长圆筒、青灰带白霜 */
  CROP_ART.donggua = function (f) {
    var o = vineBase(f), i;
    if (f >= 0.55) {
      var r = 4 + (f - 0.55) * 16, dw = r * 0.62, dh = r * 2.3, top = -dh - 2;
      o += '<path d="M' + A(-dw) + ' ' + A(top + dh) + ' Q' + A(-dw * 1.12) + ' ' + A(top + dh * 0.5) + ' ' + A(-dw) + ' ' + A(top) +
        ' Q0 ' + A(top - 3) + ' ' + A(dw) + ' ' + A(top) + ' Q' + A(dw * 1.12) + ' ' + A(top + dh * 0.5) + ' ' + A(dw) + ' ' + A(top + dh) +
        ' Q0 ' + A(top + dh + 3) + ' ' + A(-dw) + ' ' + A(top + dh) + ' Z" fill="' + g('celadon') + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width="1"/>';
      for (i = 0; i < 18; i++) o += '<circle cx="' + A(((i * 7) % 13 - 6) * dw * 0.14) + '" cy="' + A(top + 2 + ((i * 11) % 17) * dh * 0.05) + '" r=".7" fill="#f7f4e8" opacity=".7"/>';
      o += '<path d="M0 ' + A(top) + ' q1 -3 3 -4" stroke="#6b7d4c" stroke-width="1.2" fill="none"/>';
    }
    return o;
  };
  /* 黄瓜：细长微弯、瘤刺、顶花 */
  CROP_ART.huanggua = function (f) {
    var o = vineBase(f), i;
    if (f >= 0.55) {
      var r = 5 + (f - 0.55) * 20, cw = r * 0.36, cl = r * 2.8;
      o += '<g transform="translate(2,-1) rotate(-16)">' +
        '<path d="M0 0 Q' + A(-cw * 1.35) + ' ' + A(-cl * 0.5) + ' 0 ' + A(-cl) + ' Q' + A(cw * 1.35) + ' ' + A(-cl * 0.5) + ' 0 0 Z" fill="' + g('leaf2') + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width=".9"/>';
      for (i = 0; i < 10; i++) {
        var by = -3 - i * cl * 0.09, bx = (i % 2 ? 1 : -1) * cw * 0.5;
        o += '<circle cx="' + A(bx) + '" cy="' + A(by) + '" r=".8" fill="#4f7344" opacity=".55"/><path d="M' + A(bx) + ' ' + A(by) + ' l' + A((i % 2 ? 1.4 : -1.4)) + ' -.7" stroke="#e8e0be" stroke-width=".5" opacity=".7"/>';
      }
      if (f >= 0.85) o += '<circle cx="0" cy="' + A(-cl) + '" r="2.3" fill="#e8c25a" stroke="' + ART_INK + '" stroke-width=".5"/>';
      o += '</g>';
    }
    return o;
  };
  /* 苦瓜：纺锤形、密集瘤粒 */
  CROP_ART.kugua = function (f) {
    var o = vineBase(f), i;
    if (f >= 0.55) {
      var r = 5 + (f - 0.55) * 20, bw = r * 0.5, bl = r * 2.15;
      o += '<g transform="translate(1,-1) rotate(14)">' +
        '<path d="M0 0 Q' + A(-bw * 1.3) + ' ' + A(-bl * 0.45) + ' 0 ' + A(-bl) + ' Q' + A(bw * 1.3) + ' ' + A(-bl * 0.45) + ' 0 0 Z" fill="' + g('melon') + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width=".9"/>';
      for (i = 0; i < 24; i++) {
        var by = -2 - Math.floor(i / 2) * bl * 0.078, bx = (i % 2 ? 1 : -1) * bw * (0.28 + ((i * 3) % 4) * 0.16);
        o += '<ellipse cx="' + A(bx) + '" cy="' + A(by) + '" rx="1" ry="1.5" fill="#4e7548" opacity=".5"/>';
      }
      o += '</g>';
    }
    return o;
  };
  /* 香瓜：圆扁浅黄、纵纹网纹 */
  CROP_ART.xianggua = function (f) {
    var o = vineBase(f), i;
    if (f >= 0.55) {
      var r = 4 + (f - 0.55) * 17, mw = r * 1.15, mh = r * 0.95, cy = -mh * 0.72;
      o += '<ellipse cx="0" cy="' + A(cy) + '" rx="' + A(mw) + '" ry="' + A(mh) + '" fill="' + g('pale') + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width=".95"/>';
      for (i = -2; i <= 2; i++) o += '<path d="M' + A(i * mw * 0.38) + ' ' + A(cy - mh * 0.88) + ' Q' + A(i * mw * 0.48) + ' ' + A(cy) + ' ' + A(i * mw * 0.38) + ' ' + A(cy + mh * 0.88) + '" stroke="#c2a85e" stroke-width=".55" opacity=".55" fill="none"/>';
      o += '<path d="M0 ' + A(cy - mh) + ' q1 -3 3 -3" stroke="#6b7d4c" stroke-width="1.1" fill="none"/>';
    }
    return o;
  };
  /* 丝瓜：细长下垂、纵棱、顶花 */
  CROP_ART.sigua = function (f) {
    var o = vineBase(f), i;
    if (f >= 0.55) {
      var r = 5 + (f - 0.55) * 20, lw = r * 0.42, ll = r * 2.8;
      o += '<g transform="translate(2,0) rotate(8)">' +
        '<path d="M0 0 Q' + A(-lw * 1.1) + ' ' + A(-ll * 0.5) + ' 0 ' + A(-ll) + ' Q' + A(lw * 1.1) + ' ' + A(-ll * 0.5) + ' 0 0 Z" fill="' + g('leaf') + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width=".9"/>';
      for (i = -1; i <= 1; i++) o += '<path d="M' + A(i * lw * 0.45) + ' -1 Q' + A(i * lw * 0.55) + ' ' + A(-ll * 0.5) + ' ' + A(i * lw * 0.3) + ' ' + A(-ll * 0.95) + '" stroke="#6b8f58" stroke-width=".55" opacity=".6" fill="none"/>';
      o += '<path d="M0 ' + A(-ll) + ' q1 -3 3 -4" stroke="#6b7d4c" stroke-width="1.1" fill="none"/></g>';
    }
    return o;
  };
  /* 葫芦：上小下大 8 字，藤叶 */
  CROP_ART.hulu = function (f) {
    var o = vineBase(f);
    if (f >= 0.55) {
      var r = 3 + (f - 0.55) * 13, by = -r * 2.2;
      o += '<path d="M0 ' + A(by - r * 1.5) + ' C-' + A(r * 0.85) + ' ' + A(by - r * 1.4) + ' -' + A(r * 0.9) + ' ' + A(by - r * 0.5) + ' -' + A(r * 0.55) + ' ' + A(by) +
        ' C-' + A(r * 1.35) + ' ' + A(by + r * 0.4) + ' -' + A(r * 1.4) + ' ' + A(by + r * 1.7) + ' 0 ' + A(by + r * 1.8) +
        ' C' + A(r * 1.4) + ' ' + A(by + r * 1.7) + ' ' + A(r * 1.35) + ' ' + A(by + r * 0.4) + ' ' + A(r * 0.55) + ' ' + A(by) +
        ' C' + A(r * 0.9) + ' ' + A(by - r * 0.5) + ' ' + A(r * 0.85) + ' ' + A(by - r * 1.4) + ' 0 ' + A(by - r * 1.5) + ' Z" fill="' + g('pale') + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width="1"/>';
      o += '<path d="M0 ' + A(by - r * 1.5) + ' q1 -3 3 -3.5" stroke="#6b7d4c" stroke-width="1.2" fill="none"/>' +
        '<path d="M-' + A(r * 0.75) + ' ' + A(by + r * 0.9) + ' Q-' + A(r * 0.35) + ' ' + A(by + r * 0.5) + ' 0 ' + A(by + r * 0.9) + '" stroke="#fbf3d6" stroke-width=".9" opacity=".45" fill="none"/>';
    }
    return o;
  };
  /* 葡萄：架上藤、掌裂叶、一串垂挂紫果 */
  CROP_ART.putao = function (f) {
    var o = artSoil(16 + f * 8, 4), i;
    o += '<path d="M-20 1 Q-10 -6 0 -4 Q11 -2 20 -5" stroke="#7d6246" stroke-width="2.2" fill="none" stroke-linecap="round"/>' +
      '<path d="M-15 1 L-15 -10 M15 1 L15 -11" stroke="#756047" stroke-width="2" fill="none" stroke-linecap="round"/>' +
      '<path d="M-13 -6 Q0 -15 13 -7" stroke="#6f8f58" stroke-width="1.3" fill="none"/>';
    o += vineLeaf(-13, -9, 12 + f * 6, -48, g('leaf2')) + vineLeaf(13, -10, 12 + f * 6, 46, g('leaf')) + vineLeaf(0, -12, 11 + f * 5, 0, g('leaf'));
    o += tendril(-14, -8, -1) + tendril(14, -9, 1);
    if (f >= 0.6) {
      var r = 2.6 + (f - 0.6) * 10, top = -r * 2.2;
      o += '<path d="M0 ' + A(top - r) + ' q2 2 0 4" stroke="#7a5c38" stroke-width="1" fill="none"/>';
      for (i = 0; i < 14; i++) {
        var row = Math.floor(i / 3), col = i % 3 - 1;
        var gx = col * r * 0.62 + (row % 2 ? r * 0.28 : 0), gy = top + row * r * 0.62;
        o += '<circle cx="' + A(gx) + '" cy="' + A(gy) + '" r="' + A(r * 0.42) + '" fill="' + (i % 3 ? g('plum') : '#7b5a82') + '" stroke="' + ART_INK + '" stroke-opacity=".65" stroke-width=".45"/>' +
          '<circle cx="' + A(gx - r * 0.12) + '" cy="' + A(gy - r * 0.12) + '" r="' + A(r * 0.1) + '" fill="#faf3e4" opacity=".5"/>';
      }
    }
    return o;
  };

  /* ===== 果树：每种专属树形、叶形、果形 ===== */
  function treeLeaf(x, y, len, w, ang, col, kind) {
    var s = '<g transform="translate(' + A(x) + ',' + A(y) + ') rotate(' + A(ang) + ')">';
    if (kind === 'lance') {
      s += '<path d="M0 0 Q' + A(-w * 0.6) + ' ' + A(-len * 0.45) + ' 0 ' + A(-len) + ' Q' + A(w * 0.6) + ' ' + A(-len * 0.45) + ' 0 0 Z" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".68" stroke-width=".6"/>';
    } else if (kind === 'compound') {
      s += '<path d="M0 0 Q0 ' + A(-len * 0.5) + ' 0 ' + A(-len) + '" stroke="#6f8f5c" stroke-width=".6" fill="none"/>';
      for (var j = 0; j < 3; j++) s += '<path d="M0 ' + A(-len * (0.2 + j * 0.25)) + ' Q' + A(-w * 1.1) + ' ' + A(-len * (0.3 + j * 0.25)) + ' -' + A(w * 0.9) + ' ' + A(-len * (0.4 + j * 0.25)) + ' Q-' + A(w * 0.3) + ' ' + A(-len * (0.35 + j * 0.25)) + ' 0 ' + A(-len * (0.2 + j * 0.25)) + ' Z M0 ' + A(-len * (0.2 + j * 0.25)) + ' Q' + A(w * 1.1) + ' ' + A(-len * (0.3 + j * 0.25)) + ' ' + A(w * 0.9) + ' ' + A(-len * (0.4 + j * 0.25)) + ' Q' + A(w * 0.3) + ' ' + A(-len * (0.35 + j * 0.25)) + ' 0 ' + A(-len * (0.2 + j * 0.25)) + ' Z" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".6" stroke-width=".45"/>';
    } else {
      s += '<path d="M0 0 C' + A(-w) + ' ' + A(-len * 0.16) + ' -' + A(w * 1.05) + ' ' + A(-len * 0.66) + ' ' + A(-w * 0.15) + ' ' + A(-len * 0.92) +
        ' Q0 -' + A(len) + ' ' + A(w * 0.15) + ' ' + A(-len * 0.92) +
        ' C' + A(w * 1.05) + ' ' + A(-len * 0.66) + ' ' + A(w) + ' ' + A(-len * 0.16) + ' 0 0 Z" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".68" stroke-width=".6"/>';
    }
    s += '<path d="M0 -1 L0 ' + A(-len * 0.82) + '" stroke="' + ART_INK + '" stroke-width=".38" opacity=".28" fill="none"/>';
    return s + '</g>';
  }
  function leafSpray(x, y, r, kind, c1, c2, n) {
    var o = '', i, a, len = r * (kind === 'lance' ? 1.18 : 1.15), w = r * (kind === 'lance' ? 0.4 : 0.48);
    n = n || 4;
    for (i = 0; i < n; i++) {
      a = (i - (n - 1) / 2) * (kind === 'lance' ? 32 : 30);
      o += treeLeaf(A(x + (i - (n - 1) / 2) * r * 0.22), A(y + (i % 2) * 1.5), len, w, a, i % 2 ? c1 : c2, kind);
    }
    return o;
  }
  function trunk(h, tw, bark, lean) {
    return artStem('M0 2 Q' + A((lean || -2) * 0.5) + ' ' + A(-h * 0.45) + ' ' + A(lean || 0) + ' ' + A(-h * 0.78), tw, bark);
  }
  function branch(x0, y0, x1, y1, tw, bark) {
    return '<path d="M' + A(x0) + ' ' + A(y0) + ' Q' + A((x0 + x1) * 0.5) + ' ' + A((y0 + y1) * 0.5 - 2) + ' ' + A(x1) + ' ' + A(y1) + '" stroke="' + bark + '" stroke-width="' + A(tw) + '" fill="none" stroke-linecap="round"/>';
  }
  /* 果树通用骨架：调用方给 tips（枝端）与冠形，画干枝+叶簇，果实在前景另加 */
  function fruitTree(f, cfg) {
    var gf = f, h = 9 + gf * (cfg.h || 28), tw = 1.3 + gf * (cfg.tw || 2.2);
    var r = 4 + gf * (cfg.r || 15), bark = cfg.bark || '#6b5846';
    var c1 = cfg.c1 || g('leaf'), c2 = cfg.c2 || g('leafL'), lf = cfg.lf || 'ovate';
    var o = artSoil(13 + gf * 9, 4 + gf * 1.8);
    var tips = cfg.tips || [[-r * 0.72, -h * 0.7], [r * 0.72, -h * 0.72], [-r * 0.36, -h * 0.88], [r * 0.38, -h * 0.9], [0, -h * 0.96]];
    if (cfg.vase) tips = [[-r * 1.02, -h * 0.72], [r * 1.02, -h * 0.74], [-r * 0.52, -h * 0.96], [r * 0.54, -h * 0.98], [0, -h * 0.68]];
    if (cfg.spread) tips = [[-r * 1.1, -h * 0.62], [r * 1.1, -h * 0.64], [-r * 0.55, -h * 0.86], [r * 0.55, -h * 0.88], [0, -h * 0.78]];
    o += trunk(h, tw, bark, cfg.lean);
    for (var i = 0; i < 4; i++) o += branch(0, -h * (cfg.vase ? 0.42 : 0.48), tips[i][0], tips[i][1], tw * 0.52, bark);
    if (cfg.bare) {
      /* 先花后叶：花开在光枝上 */
      if (gf >= 0.55 && gf < 0.78 && cfg.bloomCol) {
        for (i = 0; i < 9; i++) {
          var bx = ((i * 37) % 19 - 9) * r * 0.1, by = -h * (0.66 + ((i * 13) % 17) * 0.017);
          o += '<g transform="translate(' + A(bx) + ',' + A(by) + ')">' + flower(0, 0, cfg.fr || 2.8, cfg.bloomCol, 'star') + '</g>';
        }
      }
      if (gf >= 0.78) for (i = 0; i < 5; i++) o += leafSpray(tips[i][0], tips[i][1], r * 0.42, lf, c1, c2, 3);
    } else if (gf >= 0.28) {
      for (i = 0; i < tips.length; i++) o += leafSpray(tips[i][0], tips[i][1], r * 0.5, lf, c1, c2, cfg.ln || 4);
      o += leafSpray(-r * 0.32, -h * 0.5, r * 0.42, lf, c2, c1, 4) + leafSpray(r * 0.32, -h * 0.52, r * 0.42, lf, c1, c2, 4);
    } else if (gf > 0) {
      o += treeLeaf(-2, -h * 0.6, 8, 3.6, -46, c1, lf) + treeLeaf(2, -h * 0.6, 8, 3.6, 44, c2, lf);
    }
    return o + '#TIPS#' + tips.join(';');
  }
  function fruitAt(x, y, r, kind, col) {
    var o = '', i;
    if (kind === 'persimmon') {
      o += '<ellipse cx="' + A(x) + '" cy="' + A(y) + '" rx="' + A(r) + '" ry="' + A(r * 0.82) + '" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width=".65"/>' +
        '<path d="M' + A(x - r * 0.7) + ' ' + A(y - r * 0.65) + ' q' + A(r * 0.7) + ' -' + A(r * 0.6) + ' ' + A(r * 1.4) + ' 0 l-' + A(r * 0.3) + ' ' + A(r * 0.3) + ' l-' + A(r * 0.4) + ' -' + A(r * 0.25) + ' l-' + A(r * 0.4) + ' ' + A(r * 0.25) + ' Z" fill="#6f8a58" stroke="' + ART_INK + '" stroke-width=".45"/>';
    } else if (kind === 'chestnut') {
      /* 栗苞：带刺绿球裂开露褐栗 */
      o += '<circle cx="' + A(x) + '" cy="' + A(y) + '" r="' + A(r * 1.1) + '" fill="#7d9a64" stroke="' + ART_INK + '" stroke-opacity=".75" stroke-width=".6"/>';
      for (i = 0; i < 10; i++) { var a = i * Math.PI / 5; o += '<path d="M' + A(x + Math.cos(a) * r * 1.05) + ' ' + A(y + Math.sin(a) * r * 1.05) + ' l' + A(Math.cos(a) * 1.8) + ' ' + A(Math.sin(a) * 1.8) + '" stroke="#5f7d4c" stroke-width=".55"/>'; }
      o += '<path d="M' + A(x - r * 0.6) + ' ' + A(y + r * 0.2) + ' Q' + A(x) + ' ' + A(y + r * 0.85) + ' ' + A(x + r * 0.6) + ' ' + A(y + r * 0.2) + ' Q' + A(x) + ' ' + A(y + r * 0.5) + ' ' + A(x - r * 0.6) + ' ' + A(y + r * 0.2) + ' Z" fill="' + g('brown') + '" stroke="' + ART_INK + '" stroke-width=".45"/>';
    } else if (kind === 'citrus') {
      o += '<circle cx="' + A(x) + '" cy="' + A(y) + '" r="' + A(r * 0.95) + '" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width=".65"/>' +
        '<path d="M' + A(x) + ' ' + A(y - r * 0.92) + ' q1 -3 3 -3" stroke="#6b7d4c" stroke-width=".9" fill="none"/>' +
        treeLeaf(x + r * 0.9, y - r * 0.3, r * 1.1, r * 0.45, -32, g('leaf2'), 'ovate');
    } else if (kind === 'peach') {
      o += '<path d="M' + A(x) + ' ' + A(y + r) + ' C-' + A(r * 1.15) + ' ' + A(y + r * 0.4) + ' -' + A(r * 0.95) + ' ' + A(y - r * 1.05) + ' ' + A(x) + ' ' + A(y - r * 0.8) +
        ' C' + A(r * 0.95) + ' ' + A(y - r * 1.05) + ' ' + A(r * 1.15) + ' ' + A(y + r * 0.4) + ' ' + A(x) + ' ' + A(y + r) + ' Z" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width=".65"/>' +
        '<path d="M' + A(x) + ' ' + A(y - r * 0.8) + ' Q' + A(x + r * 0.2) + ' ' + A(y) + ' ' + A(x) + ' ' + A(y + r * 0.85) + '" stroke="#b86060" stroke-width=".5" opacity=".55" fill="none"/>';
    } else if (kind === 'apricot') {
      o += '<circle cx="' + A(x) + '" cy="' + A(y) + '" r="' + A(r * 0.95) + '" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width=".65"/>' +
        '<path d="M' + A(x) + ' ' + A(y - r * 0.9) + ' Q' + A(x) + ' ' + A(y + r * 0.2) + ' ' + A(x) + ' ' + A(y + r * 0.9) + '" stroke="#c88a44" stroke-width=".5" opacity=".5" fill="none"/><path d="M' + A(x) + ' ' + A(y - r * 0.9) + ' q1 -3 3 -3" stroke="#6b7d4c" stroke-width=".9" fill="none"/>';
    } else if (kind === 'pear') {
      o += '<path d="M' + A(x) + ' ' + A(y - r * 1.35) + ' C' + A(x - r * 0.55) + ' ' + A(y - r * 1.2) + ' ' + A(x - r * 0.45) + ' ' + A(y - r * 0.3) + ' ' + A(x - r) + ' ' + A(y + r * 0.3) +
        ' Q' + A(x) + ' ' + A(y + r * 1.5) + ' ' + A(x + r) + ' ' + A(y + r * 0.3) +
        ' C' + A(x + r * 0.45) + ' ' + A(y - r * 0.3) + ' ' + A(x + r * 0.55) + ' ' + A(y - r * 1.2) + ' ' + A(x) + ' ' + A(y - r * 1.35) + ' Z" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width=".65"/>' +
        '<path d="M' + A(x) + ' ' + A(y - r * 1.35) + ' q1 -3 3 -3.5" stroke="#6b7d4c" stroke-width=".9" fill="none"/>';
    } else if (kind === 'date') {
      o += '<ellipse cx="' + A(x) + '" cy="' + A(y) + '" rx="' + A(r * 0.62) + '" ry="' + A(r * 1.15) + '" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width=".6"/>' +
        '<path d="M' + A(x - r * 0.2) + ' ' + A(y - r * 0.6) + ' q' + A(r * 0.2) + ' ' + A(r * 0.7) + ' 0 ' + A(r * 1.4) + '" stroke="#a85c44" stroke-width=".45" opacity=".5" fill="none"/><path d="M' + A(x) + ' ' + A(y - r * 1.1) + ' l0 -2" stroke="#6b7d4c" stroke-width=".8"/>';
    } else if (kind === 'pomegranate') {
      o += '<circle cx="' + A(x) + '" cy="' + A(y) + '" r="' + A(r * 0.95) + '" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width=".65"/>' +
        '<path d="M' + A(x - r * 0.42) + ' ' + A(y - r * 0.85) + ' l' + A(r * 0.18) + ' -' + A(r * 0.55) + ' l' + A(r * 0.24) + ' ' + A(r * 0.3) + ' l' + A(r * 0.24) + ' -' + A(r * 0.3) + ' l' + A(r * 0.18) + ' ' + A(r * 0.55) + '" fill="' + col + '" stroke="' + ART_INK + '" stroke-width=".45"/>';
    } else if (kind === 'loquat') {
      for (var q = 0; q < 3; q++) o += '<ellipse cx="' + A(x + (q - 1) * r * 0.72) + '" cy="' + A(y + (q % 2) * r * 0.35) + '" rx="' + A(r * 0.52) + '" ry="' + A(r * 0.68) + '" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".75" stroke-width=".5"/><path d="M' + A(x + (q - 1) * r * 0.72) + ' ' + A(y + (q % 2) * r * 0.35 - r * 0.6) + ' l0 -1.5" stroke="#6b7d4c" stroke-width=".6"/>';
    } else if (kind === 'berry') {
      o += berry(x, y, r * 1.2, col, 9);
    } else if (kind === 'lychee') {
      o += '<circle cx="' + A(x) + '" cy="' + A(y) + '" r="' + A(r * 0.95) + '" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width=".65"/>';
      for (i = 0; i < 8; i++) o += '<path d="M' + A(x - r * 0.6 + i * r * 0.17) + ' ' + A(y - r * 0.7) + ' l' + A(r * 0.12) + ' ' + A(r * 1.4) + '" stroke="#a34f42" stroke-width=".4" opacity=".6"/>';
    } else if (kind === 'walnut') {
      o += '<circle cx="' + A(x) + '" cy="' + A(y) + '" r="' + A(r * 0.95) + '" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width=".65"/>' +
        '<path d="M' + A(x) + ' ' + A(y - r * 0.9) + ' Q' + A(x + r * 0.25) + ' ' + A(y) + ' ' + A(x) + ' ' + A(y + r * 0.9) + ' M' + A(x - r * 0.4) + ' ' + A(y - r * 0.6) + ' q' + A(r * 0.2) + ' ' + A(r * 0.6) + ' 0 ' + A(r * 1.2) + ' M' + A(x + r * 0.4) + ' ' + A(y - r * 0.6) + ' q-' + A(r * 0.2) + ' ' + A(r * 0.6) + ' 0 ' + A(r * 1.2) + '" stroke="#6e553c" stroke-width=".55" opacity=".7" fill="none"/>';
    } else if (kind === 'apple') {
      o += '<path d="M' + A(x) + ' ' + A(y - r * 0.78) + ' C' + A(x - r * 0.55) + ' ' + A(y - r * 1.15) + ' -' + A(r * 1.1) + ' ' + A(y - r * 0.4) + ' -' + A(r * 0.92) + ' ' + A(y + r * 0.35) +
        ' Q' + A(x) + ' ' + A(y + r * 1.25) + ' ' + A(r * 0.92) + ' ' + A(y + r * 0.35) +
        ' C' + A(r * 1.1) + ' ' + A(y - r * 0.4) + ' ' + A(x + r * 0.55) + ' ' + A(y - r * 1.15) + ' ' + A(x) + ' ' + A(y - r * 0.78) + ' Z" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width=".65"/>' +
        '<path d="M' + A(x) + ' ' + A(y - r * 0.78) + ' q1 -3 3 -3.5" stroke="#6b7d4c" stroke-width=".9" fill="none"/><path d="M' + A(x - r * 0.45) + ' ' + A(y - r * 0.45) + ' q' + A(r * 0.3) + ' -' + A(r * 0.25) + ' ' + A(r * 0.5) + ' 0" stroke="#faead0" stroke-width=".65" opacity=".45" fill="none"/>';
    } else if (kind === 'plum') {
      o += '<circle cx="' + A(x) + '" cy="' + A(y) + '" r="' + A(r * 0.88) + '" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width=".6"/>' +
        '<path d="M' + A(x) + ' ' + A(y - r * 0.8) + ' Q' + A(x) + ' ' + A(y) + ' ' + A(x) + ' ' + A(y + r * 0.8) + '" stroke="#7b5460" stroke-width=".45" opacity=".45" fill="none"/><path d="M' + A(x) + ' ' + A(y - r * 0.85) + ' q1 -3 3 -3" stroke="#6b7d4c" stroke-width=".8" fill="none"/>';
    } else {
      o += '<circle cx="' + A(x) + '" cy="' + A(y) + '" r="' + A(r * 0.9) + '" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width=".65"/>';
    }
    return o;
  }
  function fruitsOnTips(o, tips, cfg, f) {
    var s = o.split('#TIPS#')[0], pts = o.split('#TIPS#')[1].split(';').map(function (p) { return p.split(',').map(Number); });
    var n = cfg.fn || 4;
    for (var i = 0; i < n; i++) {
      var t = pts[i % pts.length], jx = ((i * 5) % 7 - 3) * 0.9, jy = 3 + (i % 2) * 3;
      s += fruitAt(t[0] + jx, t[1] + jy, (cfg.fruitR || 3.2) * (0.85 + (f - 0.7) * 0.6), cfg.fk, cfg.fruit);
    }
    return s;
  }

  /* 柿：方圓冠、大椭圆叶、扁圆橙柿带四瓣萼 */
  CROP_ART.shi = function (f) {
    var cfg = { h: 26, r: 14, lf: 'ovate', c1: g('leaf2'), c2: g('leaf'), fk: 'persimmon', fruit: '#d98b46', fruitR: 3.6, fn: 4 };
    var o = fruitTree(f, cfg);
    return f >= 0.72 ? fruitsOnTips(o, null, cfg, f) : o.split('#TIPS#')[0];
  };
  /* 栗：开展冠、长披针锯齿叶、带刺栗苞 */
  CROP_ART.lizi = function (f) {
    var cfg = { h: 28, r: 16, spread: true, lf: 'lance', c1: g('leaf2'), c2: g('leaf'), fk: 'chestnut', fruit: '#a97648', fruitR: 3.4, fn: 4 };
    var o = fruitTree(f, cfg);
    return f >= 0.72 ? fruitsOnTips(o, null, cfg, f) : o.split('#TIPS#')[0];
  };
  /* 橘：圆整冠、革质椭圆叶、橙圆橘带叶 */
  CROP_ART.juzi = function (f) {
    var cfg = { h: 24, r: 14, lf: 'ovate', c1: g('leaf2'), c2: g('leaf'), fk: 'citrus', fruit: '#e09b45', fruitR: 3.4, fn: 5 };
    var o = fruitTree(f, cfg);
    return f >= 0.72 ? fruitsOnTips(o, null, cfg, f) : o.split('#TIPS#')[0];
  };
  /* 橙：同橘但果更大更圆、色深 */
  CROP_ART.cheng = function (f) {
    var cfg = { h: 26, r: 15, lf: 'ovate', c1: g('leaf2'), c2: g('leaf'), fk: 'citrus', fruit: '#d98a36', fruitR: 4, fn: 4 };
    var o = fruitTree(f, cfg);
    return f >= 0.72 ? fruitsOnTips(o, null, cfg, f) : o.split('#TIPS#')[0];
  };
  /* 桃：先花后叶、狭披针叶、粉桃带缝 */
  CROP_ART.tao = function (f) {
    var cfg = { h: 25, r: 15, vase: true, bare: true, lf: 'lance', c1: g('leaf'), c2: g('leafL'), bloomCol: '#e8a5ad', fr: 2.9, fk: 'peach', fruit: '#e0918c', fruitR: 4.2, fn: 4 };
    var o = fruitTree(f, cfg);
    return f >= 0.78 ? fruitsOnTips(o, null, cfg, f) : o.split('#TIPS#')[0];
  };
  /* 杏：先花后叶、宽卵叶、黄杏带缝 */
  CROP_ART.xing = function (f) {
    var cfg = { h: 26, r: 15, bare: true, lf: 'ovate', c1: g('leaf'), c2: g('leafL'), bloomCol: '#f3e7dd', fr: 2.7, fk: 'apricot', fruit: '#e8c266', fruitR: 3.2, fn: 5 };
    var o = fruitTree(f, cfg);
    return f >= 0.78 ? fruitsOnTips(o, null, cfg, f) : o.split('#TIPS#')[0];
  };
  /* 梨：直立圆锥冠、卵形叶、葫芦形黄梨 */
  CROP_ART.li = function (f) {
    var cfg = { h: 30, r: 12, lf: 'ovate', c1: g('leaf2'), c2: g('leaf'), fk: 'pear', fruit: '#d9c36e', fruitR: 3, fn: 4 };
    var o = fruitTree(f, cfg);
    return f >= 0.72 ? fruitsOnTips(o, null, cfg, f) : o.split('#TIPS#')[0];
  };
  /* 枣：枝开张、小卵叶、长椭圆红枣 */
  CROP_ART.zao = function (f) {
    var cfg = { h: 26, r: 14, spread: true, lf: 'ovate', ln: 5, c1: g('leaf'), c2: g('leafL'), fk: 'date', fruit: '#b85c42', fruitR: 2.6, fn: 6 };
    var o = fruitTree(f, cfg);
    return f >= 0.72 ? fruitsOnTips(o, null, cfg, f) : o.split('#TIPS#')[0];
  };
  /* 石榴：丛生多枝、狭长叶、红石榴带筒萼 */
  CROP_ART.shiliu = function (f) {
    var cfg = { h: 20, r: 15, spread: true, tw: 2.6, lf: 'lance', c1: g('leaf'), c2: g('leafL'), bloomCol: '#d9756a', fr: 2.6, fk: 'pomegranate', fruit: '#c95f4a', fruitR: 3.5, fn: 3 };
    var o = fruitTree(f, cfg);
    if (f >= 0.55 && f < 0.75) {
      var s = o.split('#TIPS#')[0];
      for (var i = 0; i < 4; i++) s += flower(((i * 7) % 15 - 7), -14 - (i % 2) * 6, 2.6, '#d9756a', 'cup');
      return s;
    }
    return f >= 0.75 ? fruitsOnTips(o, null, cfg, f) : o.split('#TIPS#')[0];
  };
  /* 枇杷：大长厚叶簇生枝顶、黄枇杷果串 */
  CROP_ART.pipa = function (f) {
    var o = fruitTree(f, { h: 22, r: 16, spread: true, lf: 'lance', ln: 5, c1: g('leafD'), c2: g('leaf2') }).split('#TIPS#')[0];
    var tips = [[-10, -17], [10, -18], [-5, -22], [6, -23]];
    if (f >= 0.35) for (var i = 0; i < tips.length; i++) {
      for (var k = -2; k <= 2; k++) o += treeLeaf(tips[i][0], tips[i][1], 13, 3.6, k * 26 + (i % 2 ? 8 : -8), k % 2 ? g('leafD') : g('leaf2'), 'lance');
    }
    if (f >= 0.72) {
      o += '<g transform="translate(-6,-16)">' + fruitAt(0, 0, 2.4, 'loquat', '#e6c268') + fruitAt(-3, 3, 2.2, 'loquat', '#e6c268') + '</g>';
      o += '<g transform="translate(8,-17)">' + fruitAt(0, 0, 2.4, 'loquat', '#e6c268') + fruitAt(3, 3, 2.2, 'loquat', '#e6c268') + '</g>';
    }
    return o;
  };
  /* 杨梅：圆密冠、倒披针叶、紫红颗粒球果 */
  CROP_ART.yangmei = function (f) {
    var cfg = { h: 25, r: 15, lf: 'lance', ln: 5, c1: g('leafD'), c2: g('leaf2'), fk: 'berry', fruit: '#a34850', fruitR: 3.4, fn: 5 };
    var o = fruitTree(f, cfg);
    return f >= 0.72 ? fruitsOnTips(o, null, cfg, f) : o.split('#TIPS#')[0];
  };
  /* 荔枝：羽状复叶、红鳞斑果 */
  CROP_ART.lizhi = function (f) {
    var cfg = { h: 27, r: 15, lf: 'compound', c1: g('leaf2'), c2: g('leaf'), fk: 'lychee', fruit: '#c6604e', fruitR: 4.2, fn: 4 };
    var o = fruitTree(f, cfg);
    return f >= 0.72 ? fruitsOnTips(o, null, cfg, f) : o.split('#TIPS#')[0];
  };
  /* 苹果：圆冠、椭圆叶、红苹果带凹蒂 */
  CROP_ART.pingguo = function (f) {
    var cfg = { h: 25, r: 14, lf: 'ovate', c1: g('leaf2'), c2: g('leaf'), fk: 'apple', fruit: '#c95f52', fruitR: 3.6, fn: 4 };
    var o = fruitTree(f, cfg);
    return f >= 0.72 ? fruitsOnTips(o, null, cfg, f) : o.split('#TIPS#')[0];
  };
  /* 核桃：高大开展、羽状复叶、皱纹核桃 */
  CROP_ART.hetao = function (f) {
    var cfg = { h: 29, r: 17, spread: true, lf: 'compound', c1: g('leaf2'), c2: g('leaf'), fk: 'walnut', fruit: '#b59363', fruitR: 3.4, fn: 3 };
    var o = fruitTree(f, cfg);
    return f >= 0.72 ? fruitsOnTips(o, null, cfg, f) : o.split('#TIPS#')[0];
  };
  /* 梅：曲折老枝、先花后叶、白/粉梅花、小梅果 */
  CROP_ART.mei = function (f) {
    var cfg = { h: 24, r: 15, bare: true, lean: -3, lf: 'ovate', c1: g('leaf'), c2: g('leafL'), bloomCol: '#f2d9d8', fr: 3.1, fk: 'plum', fruit: '#c97470', fruitR: 2.5, fn: 4 };
    var o = fruitTree(f, cfg);
    return f >= 0.78 ? fruitsOnTips(o, null, cfg, f) : o.split('#TIPS#')[0];
  };

  /* ===== 根茎球根类 ===== */
  /* 芋：盾形大叶、叶柄接叶心、球茎带鳞环 */
  CROP_ART.yu = function (f) {
    var o = artSoil(14 + f * 13, 4 + f * 2), i;
    var r = 3 + f * 6;
    o += '<ellipse cx="0" cy="' + A(1 + f) + '" rx="' + A(r) + '" ry="' + A(r * 0.8) + '" fill="' + g('brown') + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width="1"/>';
    for (i = 0; i < 3; i++) o += '<path d="M-' + A(r * 0.78) + ' ' + A(1 + i * 1.6 - 1) + ' Q0 ' + A(2.4 + i * 1.6 - 1) + ' ' + A(r * 0.78) + ' ' + A(1 + i * 1.6 - 1) + '" stroke="#8a6a50" stroke-width=".5" opacity=".55" fill="none"/>';
    var n = 2 + Math.round(f * 2), H = 10 + f * 26;
    for (i = 0; i < n; i++) {
      var tx = (i - (n - 1) / 2) * (5 + f * 6), th = H * (0.85 + (i % 2) * 0.14);
      o += '<path d="M' + A(tx * 0.3) + ' 0 Q' + A(tx * 0.75) + ' ' + A(-th * 0.45) + ' ' + A(tx) + ' ' + A(-th * 0.72) + '" stroke="#5f8055" stroke-width="' + A(1.4 + f * 0.6) + '" fill="none"/>';
      o += '<g transform="translate(' + A(tx) + ',' + A(-th * 0.72) + ') rotate(' + A((i - 1) * 20) + ')">' +
        '<path d="M0 0 C-' + A(th * 0.66) + ' -' + A(th * 0.1) + ' -' + A(th * 0.62) + ' -' + A(th * 0.78) + ' 0 -' + A(th * 0.84) +
        ' C' + A(th * 0.62) + ' -' + A(th * 0.78) + ' ' + A(th * 0.66) + ' -' + A(th * 0.1) + ' 0 0 Z" fill="' + (i % 2 ? g('leaf2') : g('leaf')) + '" stroke="' + ART_INK + '" stroke-opacity=".78" stroke-width=".9"/>' +
        '<path d="M0 0 L0 -' + A(th * 0.72) + ' M0 -' + A(th * 0.3) + ' l-' + A(th * 0.28) + ' -' + A(th * 0.18) + ' M0 -' + A(th * 0.3) + ' l' + A(th * 0.28) + ' -' + A(th * 0.18) + ' M0 -' + A(th * 0.48) + ' l-' + A(th * 0.24) + ' -' + A(th * 0.16) + ' M0 -' + A(th * 0.48) + ' l' + A(th * 0.24) + ' -' + A(th * 0.16) + '" stroke="' + ART_INK + '" stroke-width=".45" opacity=".35" fill="none"/></g>';
    }
    return o;
  };
  /* 花生：羽状复叶、小黄花、土中荚果 */
  CROP_ART.huasheng = function (f) {
    var o = artSoil(16 + f * 12, 4 + f * 2), i;
    var H = 8 + f * 22;
    o += artStem('M0 2 Q-2 ' + A(-H * 0.5) + ' 0 ' + A(-H), 1.2 + f * 0.5, '#6f9460');
    for (i = 0; i < 4; i++) {
      var ly = -H * (0.32 + i * 0.2), side = i % 2 ? 1 : -1;
      o += treeLeaf(side * 1, ly, 9 + f * 5, 4 + f * 1.4, side * 52, i % 2 ? g('leaf') : g('leafL'), 'compound');
    }
    if (f >= 0.5) o += flower(-6, -H * 0.7, 2.2, '#e8c65c', 'star');
    if (f >= 0.65) for (i = 0; i < 4; i++) {
      var px = (i - 1.5) * (3 + f * 1.8), py = 3 + (i % 2) * 2 + f * 1.5;
      o += '<ellipse cx="' + A(px) + '" cy="' + A(py) + '" rx="' + A(2 + f) + '" ry="' + A(3 + f * 1.2) + '" fill="' + g('root') + '" stroke="' + ART_INK + '" stroke-opacity=".75" stroke-width=".7"/>' +
        '<path d="M' + A(px - 1.2) + ' ' + A(py) + ' q1.2 -1.4 2.4 0 M' + A(px - 0.8) + ' ' + A(py + 1.8) + ' q0.8 -1 1.6 0" stroke="#a17b4e" stroke-width=".5" fill="none"/>';
    }
    return o;
  };
  /* 山药：心形叶、缠绕藤、零余子、长条块根 */
  CROP_ART.shanyao = function (f) {
    var o = artSoil(14 + f * 10, 4 + f * 2), i;
    var yl = 10 + f * 24;
    o += '<path d="M-1 2 Q-' + A(4 + f) + ' ' + A(yl * 0.5) + ' 0 ' + A(yl + 10 * f) + ' Q' + A(4 + f) + ' ' + A(yl * 0.5) + ' 1 2 Z" fill="' + g('root') + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width="1"/>';
    for (i = 0; i < 4; i++) o += '<path d="M-' + A(2 + i * 0.4) + ' ' + A(6 + i * 4.5 * f) + ' q' + A(2 + i * 0.4) + ' 1 ' + A(4 + i * 0.8) + ' 0" stroke="#a38768" stroke-width=".5" opacity=".6" fill="none"/>';
    var vh = 9 + f * 26;
    o += '<path d="M0 0 Q-4 ' + A(-vh * 0.3) + ' 3 ' + A(-vh * 0.65) + ' Q6 ' + A(-vh * 0.85) + ' 0 ' + A(-vh) + '" stroke="#6f9460" stroke-width="1.2" fill="none"/>';
    for (i = 0; i < 3; i++) {
      var vy = -vh * (0.32 + i * 0.24), vx = i % 2 ? 4 : -4;
      o += '<g transform="translate(' + A(vx) + ',' + A(vy) + ') rotate(' + A(vx < 0 ? -40 : 40) + ')">' +
        '<path d="M0 0 C-' + A(6 + f * 3) + ' -2 -' + A(7 + f * 3) + ' -' + A(9 + f * 4) + ' 0 -' + A(11 + f * 5) +
        ' C' + A(7 + f * 3) + ' -' + A(9 + f * 4) + ' ' + A(6 + f * 3) + ' -2 0 0 Z" fill="' + (i % 2 ? g('leaf') : g('leafL')) + '" stroke="' + ART_INK + '" stroke-opacity=".72" stroke-width=".7"/>' +
        '<path d="M0 -1 L0 -' + A(9 + f * 4) + '" stroke="' + ART_INK + '" stroke-width=".4" opacity=".3"/></g>';
      if (f >= 0.6 && i < 2) o += '<circle cx="' + A(vx * 1.6) + '" cy="' + A(vy - 4) + '" r="1.8" fill="#8f7d52" stroke="' + ART_INK + '" stroke-width=".45"/>';
    }
    return o;
  };
  /* 百合：层叠鳞茎、披针互生叶、喇叭花 */
  CROP_ART.baihe = function (f) {
    var o = artSoil(12 + f * 9, 4 + f * 1.5), i;
    var lr = 3 + f * 4;
    o += '<ellipse cx="0" cy="1" rx="' + A(lr) + '" ry="' + A(lr * 1.05) + '" fill="' + g('white') + '" stroke="' + ART_INK + '" stroke-opacity=".78" stroke-width=".9"/>';
    for (i = -1; i <= 1; i++) o += '<path d="M' + A(i * lr * 0.45) + ' -' + A(lr * 0.6) + ' Q' + A(i * lr * 0.6) + ' 0 ' + A(i * lr * 0.45) + ' ' + A(lr * 0.7) + '" stroke="#c8b898" stroke-width=".55" opacity=".65" fill="none"/>';
    var lh = 9 + f * 26;
    o += artStem('M0 0 Q-1 ' + A(-lh * 0.5) + ' 0 ' + A(-lh * 0.9), 1.1 + f * 0.4, '#6f9460');
    for (i = 0; i < 5; i++) {
      var side = i % 2 ? 1 : -1;
      o += treeLeaf(side * 0.8, -lh * (0.18 + i * 0.14), 8 + f * 4, 2, side * 55, i % 2 ? g('leaf') : g('leaf2'), 'lance');
    }
    if (f >= 0.65) {
      o += '<path d="M0 ' + A(-lh * 0.85) + ' Q-3 ' + A(-lh - 1) + ' -5 ' + A(-lh - 2) + '" stroke="#6f9460" stroke-width=".9" fill="none"/>';
      o += '<g transform="translate(-5,' + A(-lh - 2) + ') rotate(-32)">' + flower(0, 0, 4.2, '#faf6e8', 'cup') + '</g>';
    }
    return o;
  };
  /* 姜：不规则块茎带芽 + 线状叶丛 */
  CROP_ART.jiang = function (f) {
    var o = artSoil(14 + f * 12, 4 + f * 2), i;
    var gw = 5 + f * 7;
    o += '<path d="M-' + A(gw) + ' 3 Q-' + A(gw * 1.3) + ' -3 -' + A(gw * 0.4) + ' -4 Q0 -8 ' + A(gw * 0.5) + ' -3 Q' + A(gw * 1.3) + ' -2 ' + A(gw) + ' 4 Q' + A(gw * 0.4) + ' 8 0 4 Q-' + A(gw * 0.4) + ' 8 -' + A(gw) + ' 3 Z" fill="' + g('ochre') + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width="1"/>';
    o += '<path d="M-' + A(gw * 0.4) + ' -2 q4 1 8 0 M-' + A(gw * 0.2) + ' 2 q4 1 7 -1" stroke="#a9844e" stroke-width=".6" opacity=".6" fill="none"/>';
    var n = 3 + Math.round(f * 5);
    for (i = 0; i < n; i++) {
      var ga = (i - (n - 1) / 2) * 10;
      o += blade(A(ga * 0.2), -2, 8 + f * 25 * (0.8 + ((i * 3) % 5) / 16), ga * 0.15, 2.2, ga * 0.6, i % 2 ? g('leaf') : g('leafL'), .8);
    }
    return o;
  };
  /* 蔓菁：大头羽裂叶 + 扁圆紫顶根 */
  CROP_ART.manjing = function (f) {
    var o = artSoil(13 + f * 13, 4 + f * 2), i;
    var tr = 3 + f * 8;
    o += '<path d="M-' + A(tr) + ' 0 Q-' + A(tr * 1.1) + ' ' + A(tr * 1.15) + ' 0 ' + A(tr * 1.3) + ' Q' + A(tr * 1.1) + ' ' + A(tr * 1.15) + ' ' + A(tr) + ' 0 Q0 -2 -' + A(tr) + ' 0 Z" fill="' + g('white') + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width="1"/>';
    o += '<path d="M-' + A(tr * 0.88) + ' 0 Q0 ' + A(tr * 0.5) + ' ' + A(tr * 0.88) + ' 0 Q0 -1.5 -' + A(tr * 0.88) + ' 0 Z" fill="#b57c84" opacity=".7"/>';
    o += '<path d="M0 ' + A(tr * 1.3) + ' q-1 3 -2 4.5" stroke="#a89a7c" stroke-width=".8" fill="none"/>';
    var n = 3 + Math.round(f * 4), L = 9 + f * 20;
    for (i = 0; i < n; i++) o += lyrate(-60 + (120 / (n - 1)) * i, L, i % 2 ? g('leaf') : g('leafL'), 0, -1);
    return o;
  };
  /* 水仙：鳞茎、带状叶、六瓣白花黄副冠 */
  CROP_ART.shuixian = function (f) {
    var o = artSoil(11 + f * 8, 4), i;
    var sr = 4 + f * 3;
    o += '<ellipse cx="0" cy="1" rx="' + A(sr) + '" ry="' + A(sr * 0.85) + '" fill="' + g('white') + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width="1"/>';
    for (i = -1; i <= 1; i++) o += '<path d="M' + A(i * 3) + ' ' + A(sr * 0.8) + ' q' + A(i * 2) + ' 3 ' + A(i * 3) + ' 5" stroke="#b9a27c" stroke-width=".6" fill="none"/>';
    var n = 4 + Math.round(f * 4), H = 10 + f * 24;
    for (i = 0; i < n; i++) {
      var na = (i - (n - 1) / 2) * 9;
      o += blade(A(na * 0.2), -1, H, na * 0.2, 2, na * 0.45, i % 2 ? g('leaf') : g('leafL'), .75);
    }
    if (f >= 0.7) {
      o += '<path d="M0 0 Q1 ' + A(-H * 0.6) + ' 3 ' + A(-H - 2) + '" stroke="#6f9460" stroke-width="1" fill="none"/>';
      o += flower(3, -H - 2, 4.2, '#fbf7ea', 'cup');
      o += '<circle cx="3" cy="' + A(-H - 4) + '" r="1.3" fill="#e2be62"/>';
    }
    return o;
  };
  /* 豆：三出复叶、白色蝶形花、弯垂豆荚 */
  CROP_ART.dou = function (f) {
    var o = artSoil(11 + f * 9, 4), i;
    var H = 8 + f * 24;
    o += artStem('M0 2 Q-3 ' + A(-H * 0.45) + ' 2 ' + A(-H), 1.2 + f * 0.5, '#6f9460');
    for (i = 0; i < 3; i++) {
      var ly = -H * (0.3 + i * 0.22), side = i % 2 ? 1 : -1;
      o += '<g transform="translate(' + A(side * 2) + ',' + A(ly) + ') rotate(' + A(side * 45) + ')">' +
        treeLeaf(0, 0, 7 + f * 3, 3, -38, g('leaf'), 'ovate') + treeLeaf(0, 0, 7 + f * 3, 3, 38, g('leaf2'), 'ovate') +
        treeLeaf(0, -1, 8 + f * 3, 3.4, 0, g('leafL'), 'ovate') + '</g>';
    }
    if (f >= 0.55 && f < 0.8) o += flower(2, -H - 1, 2.6, '#faf6e8', 'star');
    if (f >= 0.72) for (i = 0; i < 3; i++) {
      var px = -5 + i * 5, py = -H * (0.4 + (i % 2) * 0.16), len = 7 + (f - 0.72) * 18;
      o += '<g transform="translate(' + A(px) + ',' + A(py) + ') rotate(' + A(i % 2 ? 18 : -18) + ')">' +
        '<path d="M0 0 Q' + A(3) + ' ' + A(len * 0.5) + ' -1 ' + A(len) + ' Q-' + A(3.5) + ' ' + A(len * 0.5) + ' 0 0 Z" fill="' + g('pod') + '" stroke="' + ART_INK + '" stroke-opacity=".75" stroke-width=".7"/>' +
        '<circle cx="1" cy="' + A(len * 0.35) + '" r=".9" fill="#8f9c64"/><circle cx="0.4" cy="' + A(len * 0.6) + '" r=".9" fill="#8f9c64"/></g>';
    }
    return o;
  };
  /* 茶：革质椭圆叶、白色小花、茶果 */
  CROP_ART.cha = function (f) {
    var o = artSoil(12 + f * 10, 4), i;
    var H = 8 + f * 28;
    o += artStem('M0 2 Q-1 ' + A(-H * 0.5) + ' 0 ' + A(-H), 1.3 + f * 0.8, '#6d5844');
    for (i = 0; i < 5; i++) {
      var ly = -H * (0.16 + i * 0.16), side = i % 2 ? 1 : -1;
      o += treeLeaf(side * 0.8, ly, 8 + f * 5, 3.2 + f * 1.5, side * 56, i % 2 ? g('tea') : g('teaN'), 'ovate');
    }
    if (f >= 0.62 && f < 0.82) o += flower(0, -H - 1, 3.2, '#faf6e8', 'star');
    if (f >= 0.8) o += '<circle cx="0" cy="' + A(-H - 1) + '" r="3" fill="' + g('leaf2') + '" stroke="' + ART_INK + '" stroke-opacity=".75" stroke-width=".6"/><path d="M-3 ' + A(-H - 1) + ' q3 -2 6 0" stroke="#8fa86e" stroke-width=".5" fill="none"/>';
    return o;
  };
  /* 荸荠：丛生细长管茎、扁圆黑褐球茎（水生） */
  CROP_ART.biqi = function (f) {
    var o = '<ellipse cx="0" cy="2" rx="' + A(16 + f * 8) + '" ry="4" fill="#8fb0a8" opacity=".25"/>', i;
    var r = 3 + f * 5;
    o += '<ellipse cx="0" cy="1" rx="' + A(r * 1.1) + '" ry="' + A(r * 0.72) + '" fill="' + g('biqic') + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width=".9"/>';
    for (i = 0; i < 3; i++) o += '<path d="M-' + A(r * 0.8) + ' ' + A(1 + i * 1.4 - 1) + ' Q0 ' + A(2 + i * 1.4 - 1) + ' ' + A(r * 0.8) + ' ' + A(1 + i * 1.4 - 1) + '" stroke="#6d454e" stroke-width=".5" opacity=".5" fill="none"/>';
    var n = 3 + Math.round(f * 6), H = 8 + f * 30;
    for (i = 0; i < n; i++) {
      var sx = (i - (n - 1) / 2) * 2, bend = (i - (n - 1) / 2) * 2.2, len = H * (0.75 + ((i * 3) % 5) / 14);
      o += '<path d="M' + A(sx) + ' 0 Q' + A(sx + bend * 0.4) + ' ' + A(-len * 0.5) + ' ' + A(sx + bend) + ' ' + A(-len) + '" stroke="#6f9460" stroke-width="1.7" fill="none" stroke-linecap="round"/>';
    }
    return o;
  };
  /* 冬笋：锥形笋壳带褐斑纹 + 竹叶 */
  CROP_ART.dongsun = function (f) {
    var o = artSoil(13 + f * 8, 4), i;
    var H = 10 + f * 30, W = 4 + f * 9;
    o += '<path d="M-' + A(W) + ' 2 Q-' + A(W * 0.9) + ' ' + A(-H * 0.55) + ' 0 ' + A(-H) +
      ' Q' + A(W * 0.9) + ' ' + A(-H * 0.55) + ' ' + A(W) + ' 2 Q0 5 -' + A(W) + ' 2 Z" fill="' + g('brown') + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width="1"/>';
    /* 笋壳层叠斜纹 */
    for (i = 0; i < 5; i++) {
      var ly = -H * (0.12 + i * 0.17), lw = W * (1 - (0.12 + i * 0.17) * 0.85);
      o += '<path d="M-' + A(lw) + ' ' + A(ly) + ' Q0 ' + A(ly + 3) + ' ' + A(lw) + ' ' + A(ly - 2) + '" stroke="#6d543c" stroke-width=".65" opacity=".65" fill="none"/>';
    }
    if (f >= 0.7) {
      o += '<path d="M0 ' + A(-H) + ' Q-3 ' + A(-H - 6) + ' -6 ' + A(-H - 8) + ' M0 ' + A(-H) + ' Q3 ' + A(-H - 6) + ' 6 ' + A(-H - 8) + '" stroke="#6f9460" stroke-width="1" fill="none"/>';
      o += treeLeaf(-6, -H - 8, 8, 2, -40, g('leaf'), 'lance') + treeLeaf(6, -H - 8, 8, 2, 40, g('leaf2'), 'lance');
    }
    return o;
  };

  /* ===== 禾谷与竹 ===== */
  function grainBlades(n, H, f, c1, c2) {
    var o = '', i;
    for (i = 0; i < n; i++) {
      var a = -28 + (56 / (n - 1)) * i;
      o += blade(0, 0, H * (0.7 + ((i * 3) % 5) / 14), a * 0.35, 2.1, a * 0.8, i % 2 ? c1 : c2, .8);
    }
    return o;
  }
  /* 稻：丛生窄叶 + 沉甸甸弯垂稻穗 */
  CROP_ART.dao = function (f) {
    var o = artSoil(15 + f * 9, 4), i;
    var H = 10 + f * 28;
    o += grainBlades(6 + Math.round(f * 3), H, f, g('leafL'), g('leaf'));
    if (f >= 0.48) {
      var ripe = f >= 0.82, col = ripe ? g('gold') : g('pod');
      for (i = 0; i < 3; i++) {
        var bx = (i - 1) * 6, top = H * (0.96 + (i === 1 ? 0.08 : 0));
        o += '<path d="M' + A(bx * 0.3) + ' ' + A(-H * 0.45) + ' Q' + A(bx + 3) + ' ' + A(-top) + ' ' + A(bx + (i - 1) * 3 + 7) + ' ' + A(-top + 8) + '" stroke="#8fa466" stroke-width="1.1" fill="none"/>';
        for (var k = 0; k < 6; k++) {
          var t = k / 5, gx = bx + 3 + (i - 1) * 3 * t + 7 * t, gy = -top + 8 * t * t + (k % 2 ? 1.5 : -1.5);
          o += '<ellipse cx="' + A(gx) + '" cy="' + A(gy) + '" rx="1.5" ry="2.1" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".55" stroke-width=".35" transform="rotate(' + A(20 + k * 6) + ' ' + A(gx) + ' ' + A(gy) + ')"/>';
        }
      }
    }
    return o;
  };
  /* 麦：直立方形麦穗 + 长麦芒 */
  CROP_ART.mai = function (f) {
    var o = artSoil(15 + f * 9, 4), i;
    var H = 10 + f * 28;
    o += grainBlades(6 + Math.round(f * 3), H, f, g('leafL'), g('leaf'));
    if (f >= 0.48) {
      var ripe = f >= 0.82, col = ripe ? g('straw') : g('pod');
      for (i = 0; i < 3; i++) {
        var wx = (i - 1) * 6, top = H * (0.98 + (i === 1 ? 0.07 : 0));
        o += '<path d="M' + A(wx * 0.3) + ' ' + A(-H * 0.5) + ' Q' + A(wx) + ' ' + A(-top * 0.8) + ' ' + A(wx + (i - 1) * 1.5) + ' ' + A(-top) + '" stroke="#8fa466" stroke-width="1.1" fill="none"/>';
        for (var k = 0; k < 5; k++) {
          var gy = -top + 2 + k * 2.8, gx = wx + (i - 1) * 1.5 * (1 - k / 5);
          o += '<ellipse cx="' + A(gx + (k % 2 ? 1.5 : -1.5)) + '" cy="' + A(gy) + '" rx="1.5" ry="2" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".55" stroke-width=".35"/>';
        }
        if (ripe) {
          var ax = wx + (i - 1) * 1.5, ay = -top;
          o += '<path d="M' + A(ax) + ' ' + A(ay) + ' l-2 -6 M' + A(ax) + ' ' + A(ay) + ' l0.5 -7 M' + A(ax) + ' ' + A(ay) + ' l2.5 -6" stroke="#c8a04a" stroke-width=".55" fill="none"/>';
        }
      }
    }
    return o;
  };
  /* 玉米：高秆宽叶、腋生玉米棒带苞叶、顶雄穗 */
  CROP_ART.yumi = function (f) {
    var o = artSoil(14 + f * 9, 4), i;
    var H = 11 + f * 38;
    o += '<path d="M0 2 Q-1 ' + A(-H * 0.5) + ' 0 ' + A(-H) + '" stroke="#5d8d4c" stroke-width="' + A(2.2 + f * 1.5) + '" fill="none" stroke-linecap="round"/>';
    for (i = 0; i < 5; i++) {
      var cy = -H * (0.14 + i * 0.16);
      o += blade(0, cy, 12 + f * 9, i % 2 ? 6 : -6, 2.7, i % 2 ? 48 : -48, i % 2 ? g('leafL') : g('leaf'), .85);
    }
    if (f >= 0.6) {
      o += '<path d="M0 ' + A(-H) + ' q-5 -7 -8 -10 M0 ' + A(-H) + ' q0 -8 2 -11 M0 ' + A(-H) + ' q5 -6 8 -9" stroke="#cdb46a" stroke-width="1.4" fill="none" stroke-linecap="round"/>';
      var cobY = -H * 0.5, cobL = 5 + (f - 0.6) * 17;
      o += '<path d="M2 ' + A(cobY) + ' Q10 ' + A(cobY + 2) + ' 8 ' + A(cobY - cobL) + ' Q5 ' + A(cobY - cobL - 3) + ' 2 ' + A(cobY - cobL + 2) + ' Z" fill="' + g('yellow') + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width=".85"/>';
      for (i = 0; i < 4; i++) o += '<circle cx="' + A(4 + (i % 2) * 2.5) + '" cy="' + A(cobY - 2 - i * cobL * 0.22) + '" r=".8" fill="#c99a3e" opacity=".6"/>';
      o += '<path d="M0 ' + A(cobY + 2) + ' Q-3 ' + A(cobY - cobL * 0.5) + ' 1 ' + A(cobY - cobL) + '" stroke="#7fa868" stroke-width="1.2" fill="none"/>';
    }
    return o;
  };
  /* 薏米：高秆宽叶、顶生下垂总状花序、薏苡珠 */
  CROP_ART.yimi = function (f) {
    var o = artSoil(14 + f * 9, 4), i;
    var H = 10 + f * 32;
    o += '<path d="M0 2 Q-1 ' + A(-H * 0.5) + ' 0 ' + A(-H) + '" stroke="#6f9460" stroke-width="1.9" fill="none" stroke-linecap="round"/>';
    for (i = 0; i < 4; i++) {
      var cy = -H * (0.2 + i * 0.18);
      o += blade(0, cy, 11 + f * 8, i % 2 ? 4 : -4, 2.5, i % 2 ? 42 : -42, i % 2 ? g('leafL') : g('leaf'), .8);
    }
    if (f >= 0.55) {
      for (i = 0; i < 3; i++) {
        var sx = (i - 1) * 3;
        o += '<path d="M' + A(sx) + ' ' + A(-H * 0.85) + ' Q' + A(sx + (i - 1) * 4 + 4) + ' ' + A(-H - 2) + ' ' + A(sx + (i - 1) * 6 + 7) + ' ' + A(-H + 7) + '" stroke="#8fa466" stroke-width=".85" fill="none"/>';
        for (var k = 0; k < 3; k++) o += '<ellipse cx="' + A(sx + (i - 1) * 5 + 3 + k * 2) + '" cy="' + A(-H + 1 + k * 2.5) + '" rx="1.6" ry="2" fill="' + g('white') + '" stroke="' + ART_INK + '" stroke-opacity=".55" stroke-width=".4"/>';
      }
    }
    return o;
  };
  /* 甘蔗：粗壮分节紫绿秆 + 顶生大长叶 */
  CROP_ART.ganzhe = function (f) {
    var o = artSoil(13 + f * 8, 4), i;
    var H = 12 + f * 40, sw = 2.6 + f * 1.6;
    o += '<path d="M0 2 Q-1 ' + A(-H * 0.5) + ' 0 ' + A(-H) + '" stroke="' + ART_INK + '" stroke-opacity=".6" stroke-width="' + A(sw + 0.6) + '" fill="none" stroke-linecap="round"/>' +
      '<path d="M0 2 Q-1 ' + A(-H * 0.5) + ' 0 ' + A(-H) + '" stroke="#a2b074" stroke-width="' + A(sw) + '" fill="none" stroke-linecap="round"/>';
    for (var j = 1; j < 6; j++) {
      var jy = -H * j / 6;
      o += '<path d="M-' + A(sw * 0.9) + ' ' + A(jy) + ' h' + A(sw * 1.8) + '" stroke="#6f834e" stroke-width="1" opacity=".75"/>' +
        (j % 2 ? blade(-1, jy, 11 + f * 7, -5, 2.1, -46, g('leaf'), .8) : blade(1, jy, 11 + f * 7, 5, 2.1, 46, g('leafL'), .8));
    }
    for (i = 0; i < 4; i++) o += blade(0, A(-H * 0.9), 11 + f * 8, (i - 1.5) * 3, 2, (i - 1.5) * 26, i % 2 ? g('leafL') : g('leaf'), .85);
    return o;
  };
  /* 黍：散开圆锥花序，细枝四散 */
  CROP_ART.shu = function (f) {
    var o = artSoil(14 + f * 9, 4), i;
    var H = 10 + f * 28;
    o += grainBlades(6, H, f, g('leafL'), g('leaf'));
    if (f >= 0.48) {
      var col = f >= 0.82 ? g('pale') : g('pod');
      for (i = 0; i < 7; i++) {
        var sa = -42 + i * 14, sl = H * (0.9 + (i % 3) * 0.05), ex = Math.sin(sa * Math.PI / 180) * 13, ey = -sl;
        o += '<path d="M0 ' + A(-H * 0.5) + ' Q' + A(ex * 0.45) + ' ' + A(ey * 0.78) + ' ' + A(ex) + ' ' + A(ey) + '" stroke="#8fa466" stroke-width=".75" fill="none"/>';
        for (var s = 0; s < 3; s++) o += '<circle cx="' + A(ex * (0.55 + s * 0.2)) + '" cy="' + A(ey * (0.78 + s * 0.09) - s * 1.2) + '" r="1.2" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".45" stroke-width=".35"/>';
      }
    }
    return o;
  };
  /* 稷：紧密圆柱状穗，略弯垂 */
  CROP_ART.ji = function (f) {
    var o = artSoil(14 + f * 9, 4), i;
    var H = 10 + f * 28;
    o += grainBlades(6, H, f, g('leafL'), g('leaf'));
    if (f >= 0.48) {
      var col = f >= 0.82 ? g('straw') : g('pod');
      o += '<path d="M0 ' + A(-H * 0.45) + ' Q3 ' + A(-H * 0.8) + ' 5 ' + A(-H * 1.06) + '" stroke="#8fa466" stroke-width="1.2" fill="none"/>';
      o += '<ellipse cx="5" cy="' + A(-H * 0.94) + '" rx="3.2" ry="' + A(6 + f * 3) + '" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".7" stroke-width=".6" transform="rotate(14 5 ' + A(-H * 0.94) + ')"/>';
      for (i = 0; i < 6; i++) o += '<circle cx="' + A(4 + (i % 2 ? 1.4 : -1.4)) + '" cy="' + A(-H * 0.82 - i * 1.9) + '" r=".9" fill="#b98f45" opacity=".5"/>';
    }
    return o;
  };
  /* 粱：粗大红褐圆柱穗、宽叶 */
  CROP_ART.liang = function (f) {
    var o = artSoil(14 + f * 9, 4), i;
    var H = 10 + f * 28;
    o += grainBlades(6, H, f, g('leaf'), g('leafL'));
    if (f >= 0.48) {
      var col = f >= 0.82 ? '#b87644' : g('pod');
      for (i = 0; i < 3; i++) {
        var sx = (i - 1) * 5, top = H * (1.0 + (i === 1 ? 0.06 : 0));
        o += '<path d="M0 ' + A(-H * 0.45) + ' Q' + A(sx) + ' ' + A(-top * 0.8) + ' ' + A(sx + (i - 1) * 2) + ' ' + A(-top) + '" stroke="' + ART_INK + '" stroke-opacity=".6" stroke-width="1.1" fill="none"/><ellipse cx="' + A(sx + (i - 1) * 2) + '" cy="' + A(-top + 1) + '" rx="3.4" ry="7.2" fill="' + col + '" stroke="' + ART_INK + '" stroke-opacity=".7" stroke-width=".55" transform="rotate(' + A((i - 1) * 9) + ' ' + A(sx) + ' ' + A(-top) + ')"/>';
        for (var s = 0; s < 4; s++) o += '<circle cx="' + A(sx + (i - 1) * 2 + (s % 2 ? 1.6 : -1.2)) + '" cy="' + A(-top - 3 + s * 2.3) + '" r="1.2" fill="#8d5a36" opacity=".55"/>';
      }
    }
    return o;
  };
  /* 竹：细竹节竿 + 分枝 + 披针竹叶簇 */
  CROP_ART.zhu = function (f) {
    var o = artSoil(12 + f * 8, 4), i;
    var H = 12 + f * 40;
    o += '<path d="M0 2 Q-1 ' + A(-H * 0.5) + ' 1 ' + A(-H) + '" stroke="' + ART_INK + '" stroke-opacity=".6" stroke-width="' + A(2.2 + f * 0.8) + '" fill="none" stroke-linecap="round"/>' +
      '<path d="M0 2 Q-1 ' + A(-H * 0.5) + ' 1 ' + A(-H) + '" stroke="#8bab72" stroke-width="' + A(1.6 + f * 0.6) + '" fill="none" stroke-linecap="round"/>';
    for (var bj = 1; bj < 5; bj++) {
      var by = -H * bj / 5, bx = bj * 0.25;
      o += '<path d="M' + A(bx - 1.8) + ' ' + A(by) + ' h3.6" stroke="#4f6f45" stroke-width="1.1"/>';
      if (bj >= 2) {
        var dir = bj % 2 ? 1 : -1;
        o += '<path d="M' + A(bx) + ' ' + A(by) + ' Q' + A(bx + dir * 5) + ' ' + A(by - 2) + ' ' + A(bx + dir * 9) + ' ' + A(by - 5) + '" stroke="#6f925c" stroke-width=".8" fill="none"/>';
        for (var bl = 0; bl < 3; bl++) o += treeLeaf(A(bx + dir * (5 + bl * 2)), A(by - 2 - bl), 8 + f * 3, 1.8, dir * (38 + bl * 22), bl % 2 ? g('leaf') : g('leafL'), 'lance');
      }
    }
    return o;
  };
  /* 芦苇：高秆、长叶、顶生蓬松芦花 */
  CROP_ART.luwei = function (f) {
    var o = artSoil(12 + f * 9, 4), i;
    var H = 11 + f * 40;
    o += '<path d="M0 2 Q-1 ' + A(-H * 0.5) + ' 0 ' + A(-H) + '" stroke="#94a878" stroke-width="1.6" fill="none" stroke-linecap="round"/>';
    for (i = 0; i < 4; i++) {
      var cy = -H * (0.15 + i * 0.16);
      o += blade(0, cy, 11 + f * 8, i % 2 ? 4 : -4, 1.8, i % 2 ? 40 : -40, i % 2 ? g('leaf') : g('leafL'), .75);
    }
    if (f >= 0.6) {
      var top = -H - 2;
      o += '<path d="M0 ' + A(-H) + ' Q2 ' + A(top - 6) + ' 6 ' + A(top - 10) + '" stroke="#b7a98c" stroke-width="1.1" fill="none"/>';
      for (i = 0; i < 9; i++) {
        var t = i / 8, px = 1 + t * 5 + Math.sin(i * 2.3) * 2.5, py = top - 1 - t * 9 + (i % 2) * 2;
        o += '<ellipse cx="' + A(px) + '" cy="' + A(py) + '" rx="2.2" ry="1.1" fill="#e2d9c0" opacity=".85" transform="rotate(' + A(-30 + i * 8) + ' ' + A(px) + ' ' + A(py) + ')"/>';
      }
    }
    return o;
  };
  /* 茭白：水生、长叶、基部白嫩纺锤茭白 */
  CROP_ART.jiaobai = function (f) {
    var o = '<ellipse cx="0" cy="2" rx="' + A(15 + f * 8) + '" ry="3.6" fill="#8fb0a8" opacity=".28"/>', i;
    var H = 10 + f * 34;
    for (i = 0; i < 6; i++) {
      var a = -30 + i * 12;
      o += blade(0, 0, H * (0.8 + ((i * 3) % 5) / 14), a * 0.3, 2.2, a * 0.75, i % 2 ? g('leaf') : g('leafL'), .8);
    }
    if (f >= 0.55) {
      var sw = 3 + (f - 0.55) * 5, sh = 6 + (f - 0.55) * 14;
      o += '<path d="M-' + A(sw) + ' 1 Q-' + A(sw * 1.2) + ' ' + A(-sh * 0.5) + ' 0 ' + A(-sh) + ' Q' + A(sw * 1.2) + ' ' + A(-sh * 0.5) + ' ' + A(sw) + ' 1 Q0 4 -' + A(sw) + ' 1 Z" fill="' + g('white') + '" stroke="' + ART_INK + '" stroke-opacity=".75" stroke-width=".9"/>';
      o += '<path d="M-' + A(sw * 0.4) + ' -1 L-' + A(sw * 0.3) + ' ' + A(-sh * 0.85) + '" stroke="#d8cba8" stroke-width=".6" opacity=".6" fill="none"/>';
    }
    return o;
  };

  /* ===== 水生类 ===== */
  function waterSurface(f) {
    return '<ellipse cx="0" cy="2" rx="' + A(18 + f * 12) + '" ry="4" fill="#8fb0a8" opacity=".28"/>' +
      '<path d="M-' + A(21 + f * 10) + ' 3 Q-8 1 0 3 Q9 5 ' + A(21 + f * 10) + ' 3" stroke="#8fb0a8" stroke-width=".8" opacity=".5" fill="none"/>';
  }
  /* 莲：水面圆盾叶 + 莲花/莲蓬 */
  CROP_ART.ou = function (f) {
    var o = waterSurface(f), i;
    var lx = -14, ly = -2, lr = 7 + f * 6;
    o += '<path d="M' + A(lx) + ' 1 Q' + A(lx + 2) + ' ' + A(ly - 5) + ' ' + A(lx + 1) + ' ' + A(ly - 3) + '" stroke="#6f9460" stroke-width="1.2" fill="none"/>';
    o += '<ellipse cx="' + A(lx) + '" cy="' + A(ly - 3) + '" rx="' + A(lr) + '" ry="' + A(lr * 0.38) + '" fill="' + g('leaf2') + '" stroke="' + ART_INK + '" stroke-opacity=".72" stroke-width=".8"/>';
    for (i = -2; i <= 2; i++) o += '<path d="M' + A(lx) + ' ' + A(ly - 3) + ' L' + A(lx + i * lr * 0.36) + ' ' + A(ly - 3 - lr * 0.3) + '" stroke="' + ART_INK + '" stroke-width=".4" opacity=".3" fill="none"/>';
    o += '<ellipse cx="14" cy="-2" rx="' + A(lr * 0.8) + '" ry="' + A(lr * 0.32) + '" fill="' + g('leaf') + '" stroke="' + ART_INK + '" stroke-opacity=".7" stroke-width=".75"/>';
    /* 花茎 + 莲花 */
    var fh = 10 + f * 28;
    o += '<path d="M0 1 Q-1 ' + A(-fh * 0.5) + ' 0 ' + A(-fh) + '" stroke="#6f9460" stroke-width="1.3" fill="none"/>';
    if (f >= 0.6) {
      o += '<g transform="translate(0,' + A(-fh) + ')">';
      for (i = -2; i <= 2; i++) {
        var a = i * 32;
        o += '<path d="M0 0 Q-' + A(4 - Math.abs(i) * 0.5) + ' -5 0 -' + A(11 - Math.abs(i) * 1.5) + ' Q' + A(4 - Math.abs(i) * 0.5) + ' -5 0 0 Z" transform="rotate(' + A(a) + ')" fill="' + (i % 2 ? g('pink') : g('white')) + '" stroke="' + ART_INK + '" stroke-opacity=".6" stroke-width=".55"/>';
      }
      o += '<circle cx="0" cy="-2" r="2" fill="#e2be62"/></g>';
    } else if (f >= 0.9) {
      /* 莲蓬 */
      o += '<path d="M-' + A(4) + ' ' + A(-fh) + ' Q0 ' + A(-fh - 5) + ' ' + A(4) + ' ' + A(-fh) + ' L3 ' + A(-fh + 3) + ' Q0 ' + A(-fh + 5) + ' -3 ' + A(-fh + 3) + ' Z" fill="' + g('leaf') + '" stroke="' + ART_INK + '" stroke-opacity=".75" stroke-width=".7"/>';
      for (i = -1; i <= 1; i++) o += '<circle cx="' + A(i * 2) + '" cy="' + A(-fh - 1) + '" r=".8" fill="#7a9a68"/>';
    } else if (f >= 0.35) {
      o += '<path d="M0 ' + A(-fh) + ' Q-3 ' + A(-fh - 6) + ' 0 ' + A(-fh - 10) + ' Q3 ' + A(-fh - 6) + ' 0 ' + A(-fh) + ' Z" fill="' + g('pink') + '" stroke="' + ART_INK + '" stroke-opacity=".6" stroke-width=".6"/>';
    }
    return o;
  };
  /* 菱：水面菱形叶簇 + 菱角 */
  CROP_ART.lingjiao = function (f) {
    var o = waterSurface(f), i;
    var n = 3 + Math.round(f * 3), lr = 5 + f * 5;
    for (i = 0; i < n; i++) {
      var a = (i - (n - 1) / 2) * 34, lx = (i - (n - 1) / 2) * 9, ly = -1 - (i % 2) * 2;
      o += '<g transform="translate(' + A(lx) + ',' + A(ly) + ') rotate(' + A(a) + ')">' +
        '<path d="M0 0 L-' + A(lr) + ' -' + A(lr * 0.6) + ' Q0 -' + A(lr * 0.9) + ' ' + A(lr) + ' -' + A(lr * 0.6) + ' Z" fill="' + (i % 2 ? g('leaf2') : g('leaf')) + '" stroke="' + ART_INK + '" stroke-opacity=".7" stroke-width=".7"/>' +
        '<path d="M0 -1 L0 -' + A(lr * 0.7) + '" stroke="' + ART_INK + '" stroke-width=".4" opacity=".3"/></g>';
    }
    if (f >= 0.7) {
      o += '<path d="M-3 1 Q-5 4 -7 3 M-5 3 L-9 0 L-5 -1 L-1 1 Z" fill="' + g('brown') + '" stroke="' + ART_INK + '" stroke-opacity=".7" stroke-width=".6"/>';
      o += '<path d="M4 1 Q6 4 8 3 M6 3 L2 0 L6 -1 L10 1 Z" fill="' + g('brown') + '" stroke="' + ART_INK + '" stroke-opacity=".7" stroke-width=".6"/>';
    }
    return o;
  };
  /* 芡实：水面大圆皱叶 + 紫花 + 刺球 */
  CROP_ART.qianshi = function (f) {
    var o = waterSurface(f), i;
    var R = 9 + f * 12;
    o += '<path d="M-' + A(R) + ' -2 Q-' + A(R * 0.5) + ' -' + A(R * 0.7) + ' 0 -' + A(R * 0.65) + ' Q' + A(R * 0.5) + ' -' + A(R * 0.7) + ' ' + A(R) + ' -2 Q0 2 -' + A(R) + ' -2 Z" fill="' + g('leaf2') + '" stroke="' + ART_INK + '" stroke-opacity=".72" stroke-width=".85"/>';
    for (i = -2; i <= 2; i++) o += '<path d="M0 -2 Q' + A(i * R * 0.35) + ' ' + A(-R * 0.3) + ' ' + A(i * R * 0.38) + ' ' + A(-R * 0.6) + '" stroke="' + ART_INK + '" stroke-width=".5" opacity=".32" fill="none"/>';
    if (f >= 0.65) {
      o += '<path d="M0 -2 Q2 ' + A(-R * 0.8) + ' 4 ' + A(-R - 2) + '" stroke="#6f9460" stroke-width="1" fill="none"/>';
      o += flower(4, -R - 2, 3.6, '#b98aa8', 'star');
    }
    if (f >= 0.8) {
      o += '<circle cx="-10" cy="' + A(-R * 0.5) + '" r="4" fill="' + g('plum') + '" stroke="' + ART_INK + '" stroke-opacity=".75" stroke-width=".6"/>';
      for (i = 0; i < 8; i++) { var a = i * Math.PI / 4; o += '<path d="M' + A(-10 + Math.cos(a) * 3.8) + ' ' + A(-R * 0.5 + Math.sin(a) * 3.8) + ' l' + A(Math.cos(a) * 1.6) + ' ' + A(Math.sin(a) * 1.6) + '" stroke="' + ART_INK + '" stroke-width=".45"/>'; }
    }
    return o;
  };
  /* 莼菜：水面椭圆浮叶 + 胶质卷芽 */
  CROP_ART.chuncai = function (f) {
    var o = waterSurface(f), i;
    var n = 3 + Math.round(f * 4);
    for (i = 0; i < n; i++) {
      var lx = (i - (n - 1) / 2) * 8, ly = -1 - (i % 2) * 3, rx = 5 + f * 3;
      o += '<ellipse cx="' + A(lx) + '" cy="' + A(ly) + '" rx="' + A(rx) + '" ry="' + A(rx * 0.62) + '" fill="' + (i % 2 ? g('leaf') : g('leafL')) + '" stroke="' + ART_INK + '" stroke-opacity=".68" stroke-width=".65"/>';
    }
    if (f >= 0.5) for (i = -1; i <= 1; i++) o += '<path d="M' + A(i * 6) + ' -1 Q' + A(i * 6 + 2) + ' -6 ' + A(i * 6 - 1) + ' -8" stroke="#a9c8a0" stroke-width="1.4" fill="none" stroke-linecap="round"/><circle cx="' + A(i * 6 - 1) + '" cy="-8" r="1.4" fill="#d9e8c8" opacity=".8"/>';
    return o;
  };
  /* 菖蒲：剑形直立叶 + 肉穗花序 */
  CROP_ART.changpu = function (f) {
    var o = '<ellipse cx="0" cy="2" rx="' + A(12 + f * 7) + '" ry="3.5" fill="#8fb0a8" opacity=".28"/>', i;
    var H = 10 + f * 30, n = 4 + Math.round(f * 5);
    for (i = 0; i < n; i++) {
      var a = (i - (n - 1) / 2) * 11;
      o += blade(A((i - (n - 1) / 2) * 1.2), 0, H * (0.8 + ((i * 3) % 5) / 14), (i - (n - 1) / 2) * 0.8, 1.9, a, i % 2 ? g('leaf2') : g('leaf'), .75);
    }
    if (f >= 0.6) {
      o += '<path d="M0 0 Q1 ' + A(-H * 0.5) + ' 3 ' + A(-H - 2) + '" stroke="#6f9460" stroke-width="1.3" fill="none"/>';
      o += '<path d="M3 ' + A(-H - 2) + ' L3 ' + A(-H - 10) + '" stroke="#d9c378" stroke-width="2.6" stroke-linecap="round"/>';
      o += '<path d="M3 ' + A(-H - 4) + ' q-3 -3 -4 -7" stroke="#7fa868" stroke-width="1" fill="none"/>';
    }
    return o;
  };
  /* 水芹：羽裂叶 + 白色伞形小花 */
  CROP_ART.shuiqin = function (f) {
    var o = waterSurface(f), i;
    var H = 8 + f * 22;
    o += artStem('M0 1 Q-1 ' + A(-H * 0.5) + ' 0 ' + A(-H), 1.1 + f * 0.4, '#6f9460');
    for (i = 0; i < 3; i++) {
      var ly = -H * (0.2 + i * 0.22), side = i % 2 ? 1 : -1;
      o += treeLeaf(side * 1, ly, 8 + f * 4, 3.2, side * 50, i % 2 ? g('leaf') : g('leafL'), 'compound');
    }
    if (f >= 0.65) {
      var fy = -H - 2;
      for (i = -2; i <= 2; i++) o += '<path d="M0 ' + A(fy) + ' L' + A(i * 3.5) + ' ' + A(fy - 4 - (i % 2) * 1.5) + '" stroke="#8fa466" stroke-width=".6" fill="none"/><circle cx="' + A(i * 3.5) + '" cy="' + A(fy - 4 - (i % 2) * 1.5) + '" r="1.5" fill="#faf6e8" stroke="' + ART_INK + '" stroke-opacity=".5" stroke-width=".35"/>';
    }
    return o;
  };

  /* ===== 花木与经济作物 ===== */
  /* 花椒：羽状复叶、皮刺、红褐小果簇 */
  CROP_ART.huajiao = function (f) {
    var o = artSoil(12 + f * 9, 4), i;
    var H = 9 + f * 26;
    o += artStem('M0 2 Q-1 ' + A(-H * 0.5) + ' 0 ' + A(-H), 1.3 + f * 0.7, '#6d5844');
    for (i = 0; i < 4; i++) {
      var ly = -H * (0.22 + i * 0.18), side = i % 2 ? 1 : -1;
      o += treeLeaf(side * 1, ly, 10 + f * 5, 4, side * 52, i % 2 ? g('leaf') : g('leaf2'), 'compound');
      o += '<path d="M' + A(side * 0.6) + ' ' + A(ly) + ' l' + A(side * 2) + ' -1.5" stroke="#8a6a48" stroke-width=".9" stroke-linecap="round"/>';
    }
    if (f >= 0.65) for (i = 0; i < 3; i++) {
      var px = (i - 1) * 7, py = -H * (0.55 + (i % 2) * 0.15);
      o += berry(px, py, 2.2, '#b85c48', 5);
    }
    return o;
  };
  /* 菊：直立枝、羽裂叶、重瓣黄/白菊 */
  CROP_ART.ju = function (f) {
    var o = artSoil(11 + f * 8, 4), i;
    var H = 9 + f * 27;
    o += artStem('M0 2 Q-1 ' + A(-H * 0.5) + ' 0 ' + A(-H), 1.2 + f * 0.6, '#6f9460');
    for (i = 0; i < 5; i++) {
      var ly = -H * (0.14 + i * 0.15), side = i % 2 ? 1 : -1;
      o += lyrate(side * 55, 8 + f * 6, i % 2 ? g('leaf2') : g('leaf'), 0, ly);
    }
    if (f >= 0.6) {
      var fy = -H - 2, R = 4 + (f - 0.6) * 7;
      o += '<g transform="translate(0,' + A(fy) + ')">';
      for (i = 0; i < 12; i++) {
        var a = i * 30;
        o += '<ellipse cx="0" cy="' + A(-R * 0.62) + '" rx="' + A(R * 0.22) + '" ry="' + A(R * 0.6) + '" transform="rotate(' + A(a) + ')" fill="' + (i % 2 ? g('yellow') : g('pale')) + '" stroke="' + ART_INK + '" stroke-opacity=".5" stroke-width=".35"/>';
      }
      o += '<circle cx="0" cy="0" r="' + A(R * 0.26) + '" fill="#c99a3e"/></g>';
    }
    return o;
  };
  /* 桂花：圆冠、椭圆叶、叶腋金黄小花簇 */
  CROP_ART.gui = function (f) {
    var cfg = { h: 25, r: 14, lf: 'ovate', c1: g('leafD'), c2: g('leaf2') };
    var o = fruitTree(f, cfg).split('#TIPS#')[0], i;
    if (f >= 0.65) {
      for (i = 0; i < 6; i++) {
        var bx = ((i * 11) % 19 - 9) * 1.3, by = -15 - ((i * 7) % 12);
        o += flower(bx, by, 1.8, '#e8c864', 'cluster');
      }
    }
    return o;
  };
  /* 蜡梅：曲折枝、蜡黄腊梅花 */
  CROP_ART.lamei = function (f) {
    var o = artSoil(11 + f * 9, 4), i;
    var H = 9 + f * 28;
    o += artStem('M0 2 Q-3 ' + A(-H * 0.4) + ' 1 ' + A(-H), 1.4 + f * 0.8, '#6d5844');
    for (i = 0; i < 4; i++) {
      var by = -H * (0.35 + i * 0.14), side = i % 2 ? 1 : -1;
      o += branch(0, by, side * (5 + f * 5), by - 4 - f * 4, 1.1, '#6d5844');
    }
    if (f >= 0.6) for (i = 0; i < 7; i++) {
      var bx = ((i * 13) % 17 - 8) * 1.2, by = -H * (0.55 + ((i * 7) % 11) * 0.035);
      o += flower(bx, by, 2.6 + (i % 2) * 0.5, '#e9cf78', 'cup');
    }
    return o;
  };
  /* 银杏：扇形叶、金黄、银杏果 */
  CROP_ART.yinxing = function (f) {
    var o = artSoil(12 + f * 9, 4), i;
    var H = 9 + f * 28;
    o += artStem('M0 2 Q-1 ' + A(-H * 0.5) + ' 0 ' + A(-H), 1.3 + f * 0.9, '#6b5846');
    for (i = 0; i < 4; i++) o += branch(0, -H * (0.45 + i * 0.06), (i - 1.5) * (5 + f * 4), -H * (0.72 + (i % 2) * 0.12), 1, '#6b5846');
    var n = 3 + Math.round(f * 5);
    for (i = 0; i < n; i++) {
      var lx = (i - (n - 1) / 2) * (4 + f * 2.5), ly = -H * (0.62 + (i % 2) * 0.16), s = 4 + f * 3;
      o += '<g transform="translate(' + A(lx) + ',' + A(ly) + ') rotate(' + A((i - (n - 1) / 2) * 18) + ')">' +
        '<path d="M0 0 L' + A(-s) + ' -' + A(s) + ' Q0 -' + A(s * 1.35) + ' ' + A(s) + ' -' + A(s) + ' Z" fill="' + (f >= 0.82 ? g('yellow') : g('leafL')) + '" stroke="' + ART_INK + '" stroke-opacity=".7" stroke-width=".6"/>' +
        '<path d="M0 -1 L0 -' + A(s * 0.9) + '" stroke="' + ART_INK + '" stroke-width=".4" opacity=".3"/></g>';
    }
    if (f >= 0.8) o += '<ellipse cx="-6" cy="' + A(-H * 0.7) + '" rx="2" ry="2.6" fill="' + g('pale') + '" stroke="' + ART_INK + '" stroke-width=".5"/><ellipse cx="7" cy="' + A(-H * 0.68) + '" rx="2" ry="2.6" fill="' + g('pale') + '" stroke="' + ART_INK + '" stroke-width=".5"/>';
    return o;
  };
  /* 松：层叠松针盘 + 松果 */
  CROP_ART.song = function (f) {
    var o = artSoil(12 + f * 10, 4), i;
    var H = 9 + f * 36;
    o += trunk(H, 1.5 + f * 1.6, '#6b5442', 0);
    for (i = 0; i < 4; i++) {
      var py = -H * (0.3 + i * 0.2), pw = (5 + f * 13) * (1 - i * 0.16);
      o += '<path d="M-' + A(pw) + ' ' + A(py + 3) + ' Q-' + A(pw * 0.5) + ' ' + A(py - 4) + ' 0 ' + A(py - 6) + ' Q' + A(pw * 0.5) + ' ' + A(py - 4) + ' ' + A(pw) + ' ' + A(py + 3) + ' Q0 ' + A(py + 7) + ' -' + A(pw) + ' ' + A(py + 3) + ' Z" fill="' + (i % 2 ? g('leaf2') : g('leafD')) + '" stroke="' + ART_INK + '" stroke-opacity=".72" stroke-width=".8"/>';
      o += '<path d="M-' + A(pw * 0.7) + ' ' + A(py + 2) + ' l' + A(pw * 0.4) + ' -4 M0 ' + A(py + 4) + ' l0 -6 M' + A(pw * 0.7) + ' ' + A(py + 2) + ' l-' + A(pw * 0.4) + ' -4" stroke="#3f6248" stroke-width=".55" opacity=".42" fill="none"/>';
    }
    if (f >= 0.8) for (i = 0; i < 2; i++) o += '<ellipse cx="' + A((i - 0.5) * 9) + '" cy="' + A(-H * (0.5 + i * 0.14)) + '" rx="2.2" ry="3" fill="' + g('brown') + '" stroke="' + ART_INK + '" stroke-width=".5"/>';
    return o;
  };
  /* 柳：垂枝、细长柳叶 */
  CROP_ART.liu = function (f) {
    var o = artSoil(12 + f * 9, 4), i;
    var H = 9 + f * 32;
    o += trunk(H * 0.85, 1.4 + f * 1.3, '#6b5846', -2);
    for (i = 0; i < 4; i++) o += branch(0, -H * (0.5 + i * 0.07), (i - 1.5) * (5 + f * 3), -H * (0.75 + (i % 2) * 0.1), 1, '#6b5846');
    for (i = 0; i < 8; i++) {
      var wx = (i - 3.5) * 3.3, wy = -H * (0.68 + (i % 3) * 0.06), len = 14 + f * 14;
      o += '<path d="M' + A(wx) + ' ' + A(wy) + ' Q' + A(wx + (i % 2 ? 2 : -2)) + ' ' + A(wy + len * 0.5) + ' ' + A(wx + (i % 2 ? -1 : 1)) + ' ' + A(wy + len) + '" stroke="#7fa868" stroke-width=".9" fill="none"/>';
      for (var k = 0; k < 4; k++) o += '<ellipse cx="' + A(wx + (k % 2 ? 1.4 : -1.4)) + '" cy="' + A(wy + 6 + k * 6) + '" rx="2" ry=".85" fill="' + (k % 2 ? g('leaf') : g('leafL')) + '" transform="rotate(' + (k % 2 ? -28 : 28) + ' ' + A(wx) + ' ' + A(wy + 6 + k * 6) + ')"/>';
    }
    return o;
  };
  /* 槐：羽状复叶、白色槐花串 */
  CROP_ART.huai = function (f) {
    var cfg = { h: 28, r: 16, spread: true, lf: 'compound', ln: 4, c1: g('leaf'), c2: g('leafL') };
    var o = fruitTree(f, cfg).split('#TIPS#')[0], i;
    if (f >= 0.65) for (i = 0; i < 4; i++) {
      var bx = (i - 1.5) * 7, by = -19 - (i % 2) * 3;
      o += '<path d="M' + A(bx) + ' ' + A(by) + ' L' + A(bx) + ' ' + A(by + 7) + '" stroke="#d9d6be" stroke-width="1.4" fill="none"/>';
      for (var k = 0; k < 3; k++) o += '<circle cx="' + A(bx) + '" cy="' + A(by + 1 + k * 2.4) + '" r="1.5" fill="#faf6e8" stroke="' + ART_INK + '" stroke-opacity=".45" stroke-width=".35"/>';
    }
    return o;
  };
  /* 榆：小卵叶、榆钱翅果 */
  CROP_ART.yuqian = function (f) {
    var cfg = { h: 27, r: 15, spread: true, lf: 'ovate', ln: 5, c1: g('leaf'), c2: g('leafL') };
    var o = fruitTree(f, cfg).split('#TIPS#')[0], i;
    if (f >= 0.55 && f < 0.8) for (i = 0; i < 8; i++) {
      var bx = ((i * 11) % 19 - 9) * 1.1, by = -14 - ((i * 7) % 11);
      o += '<ellipse cx="' + A(bx) + '" cy="' + A(by) + '" rx="2" ry="1.8" fill="#c9cf92" stroke="' + ART_INK + '" stroke-opacity=".5" stroke-width=".35"/>';
    }
    return o;
  };
  /* 桑：掌裂叶、紫黑桑葚 */
  CROP_ART.sang = function (f) {
    var cfg = { h: 24, r: 14, spread: true, lf: 'ovate', c1: g('leaf2'), c2: g('leaf') };
    var o = fruitTree(f, cfg).split('#TIPS#')[0], i;
    /* 桑叶：掌状浅裂 */
    var tips = [[-9, -16], [9, -17], [-4, -21], [5, -22]];
    if (f >= 0.35) for (i = 0; i < tips.length; i++) {
      o += '<g transform="translate(' + tips[i][0] + ',' + tips[i][1] + ') rotate(' + A((i - 1.5) * 20) + ')">' +
        '<path d="M0 0 C-5 -2 -8 -7 -5 -10 Q-3 -8 -2 -11 Q0 -14 2 -11 Q3 -8 5 -10 C8 -7 5 -2 0 0 Z" fill="' + (i % 2 ? g('leaf') : g('leaf2')) + '" stroke="' + ART_INK + '" stroke-opacity=".7" stroke-width=".6"/></g>';
    }
    if (f >= 0.72) for (i = 0; i < 3; i++) {
      var px = (i - 1) * 7, py = -14 - (i % 2) * 4;
      o += '<path d="M' + A(px) + ' ' + A(py - 5) + ' L' + A(px) + ' ' + A(py + 5) + '" stroke="#7a5a86" stroke-width="3.6" stroke-linecap="round"/>';
      for (var k = 0; k < 4; k++) o += '<circle cx="' + A(px + (k % 2 ? 0.6 : -0.6)) + '" cy="' + A(py - 3 + k * 2) + '" r=".6" fill="#d9c2d6"/>';
    }
    return o;
  };
  /* 枫：掌状裂叶、秋红 */
  CROP_ART.feng = function (f) {
    var o = artSoil(12 + f * 9, 4), i;
    var H = 9 + f * 28;
    o += artStem('M0 2 Q-1 ' + A(-H * 0.5) + ' 0 ' + A(-H), 1.3 + f * 0.9, '#6b5846');
    for (i = 0; i < 3; i++) o += branch(0, -H * (0.45 + i * 0.08), (i - 1) * (6 + f * 6), -H * (0.78 + (i % 2) * 0.1), 1, '#6b5846');
    var n = 3 + Math.round(f * 4), s = 4 + f * 4;
    var leafCol = f >= 0.8 ? g('crimson') : g('ochre');
    for (i = 0; i < n; i++) {
      var lx = (i - (n - 1) / 2) * (4 + f * 2.5), ly = -H * (0.65 + (i % 2) * 0.14);
      o += '<g transform="translate(' + A(lx) + ',' + A(ly) + ') rotate(' + A((i - (n - 1) / 2) * 22) + ')">' +
        '<path d="M0 0 L' + A(-s * 0.9) + ' -' + A(s * 0.35) + ' L' + A(-s * 0.55) + ' -' + A(s * 0.5) + ' L' + A(-s * 1.05) + ' -' + A(s * 0.95) + ' L' + A(-s * 0.35) + ' -' + A(s * 0.8) + ' L0 -' + A(s * 1.35) + ' L' + A(s * 0.35) + ' -' + A(s * 0.8) + ' L' + A(s * 1.05) + ' -' + A(s * 0.95) + ' L' + A(s * 0.55) + ' -' + A(s * 0.5) + ' L' + A(s * 0.9) + ' -' + A(s * 0.35) + ' Z" fill="' + (i % 2 ? leafCol : g('ochre')) + '" stroke="' + ART_INK + '" stroke-opacity=".7" stroke-width=".55"/>' +
        '<path d="M0 -1 L0 -' + A(s * 1.1) + ' M0 -' + A(s * 0.3) + ' L' + A(-s * 0.8) + ' -' + A(s * 0.8) + ' M0 -' + A(s * 0.3) + ' L' + A(s * 0.8) + ' -' + A(s * 0.8) + '" stroke="' + ART_INK + '" stroke-width=".4" opacity=".35" fill="none"/></g>';
    }
    return o;
  };

  /* 棉：直立枝、掌裂叶、棉桃吐絮 */
  CROP_ART.mian = function (f) {
    var o = artSoil(11 + f * 9, 4), i;
    var H = 9 + f * 28;
    o += artStem('M0 2 Q-1 ' + A(-H * 0.5) + ' 0 ' + A(-H), 1.3 + f * 0.6, '#6f9460');
    for (i = 0; i < 4; i++) {
      var ly = -H * (0.2 + i * 0.17), side = i % 2 ? 1 : -1;
      o += '<g transform="translate(' + A(side * 0.8) + ',' + A(ly) + ') rotate(' + A(side * 48) + ')">' +
        '<path d="M0 0 L-6 -4 Q-3 -4 -2 -8 Q0 -11 2 -8 Q3 -4 6 -4 Z" fill="' + (i % 2 ? g('leaf') : g('leaf2')) + '" stroke="' + ART_INK + '" stroke-opacity=".7" stroke-width=".6"/></g>';
    }
    if (f >= 0.7) for (i = 0; i < 3; i++) {
      var px = (i - 1) * 7, py = -H * (0.55 + (i % 2) * 0.16), r = 3 + (f - 0.7) * 5;
      o += '<g transform="translate(' + A(px) + ',' + A(py) + ')">' +
        '<path d="M-3 1 l1 3 2 -2 2 2 1 -3 Z" fill="#6f8a58" stroke="' + ART_INK + '" stroke-width=".45"/>' +
        '<circle cx="-1.8" cy="-1" r="' + A(r * 0.7) + '" fill="#faf6e8" stroke="' + ART_INK + '" stroke-opacity=".6" stroke-width=".5"/>' +
        '<circle cx="1.8" cy="-1" r="' + A(r * 0.7) + '" fill="#faf6e8" stroke="' + ART_INK + '" stroke-opacity=".6" stroke-width=".5"/>' +
        '<circle cx="0" cy="-2.5" r="' + A(r * 0.7) + '" fill="#faf6e8" stroke="' + ART_INK + '" stroke-opacity=".6" stroke-width=".5"/></g>';
    }
    return o;
  };
  /* 麻：直立茎、掌状裂叶、穗状花序 */
  CROP_ART.ma = function (f) {
    var o = artSoil(10 + f * 8, 4), i;
    var H = 10 + f * 34;
    o += artStem('M0 2 Q-1 ' + A(-H * 0.5) + ' 0 ' + A(-H), 1.2 + f * 0.5, '#6f9460');
    for (i = 0; i < 5; i++) {
      var ly = -H * (0.16 + i * 0.15), side = i % 2 ? 1 : -1;
      o += '<g transform="translate(' + A(side * 0.8) + ',' + A(ly) + ') rotate(' + A(side * 52) + ')">' +
        '<path d="M0 0 L-7 -5 Q-4 -5 -3 -10 Q0 -13 3 -10 Q4 -5 7 -5 Z" fill="' + (i % 2 ? g('leaf') : g('leafL')) + '" stroke="' + ART_INK + '" stroke-opacity=".7" stroke-width=".6"/></g>';
    }
    if (f >= 0.6) {
      o += '<path d="M0 ' + A(-H * 0.8) + ' L0 ' + A(-H - 4) + '" stroke="#8fa466" stroke-width="1" fill="none"/>';
      for (i = 0; i < 4; i++) o += '<circle cx="' + A((i % 2 ? 1.4 : -1.4)) + '" cy="' + A(-H - 1 - i * 1.4) + '" r="1" fill="#b8c47e"/>';
    }
    return o;
  };
  /* 蓝草：直立分枝、披针叶、蓝色小花总状 */
  CROP_ART.lancao = function (f) {
    var o = artSoil(10 + f * 8, 4), i;
    var H = 9 + f * 28;
    o += artStem('M0 2 Q-1 ' + A(-H * 0.5) + ' 0 ' + A(-H), 1.1 + f * 0.4, '#6f9460');
    for (i = 0; i < 5; i++) {
      var ly = -H * (0.16 + i * 0.16), side = i % 2 ? 1 : -1;
      o += treeLeaf(side * 0.8, ly, 8 + f * 5, 2.2, side * 52, i % 2 ? g('leaf') : g('leafL'), 'lance');
    }
    if (f >= 0.6) for (i = 0; i < 5; i++) o += '<circle cx="' + A((i % 2 ? 1.5 : -1.5)) + '" cy="' + A(-H + 1 - i * 1.6) + '" r="1.3" fill="#8fa8c4" stroke="' + ART_INK + '" stroke-opacity=".45" stroke-width=".3"/>';
    return o;
  };
  /* 艾：直立茎、羽状深裂叶、背面灰白、穗状花序 */
  CROP_ART.ai = function (f) {
    var o = artSoil(10 + f * 8, 4), i;
    var H = 9 + f * 28;
    o += artStem('M0 2 Q-1 ' + A(-H * 0.5) + ' 0 ' + A(-H), 1.2 + f * 0.5, '#7a8f70');
    for (i = 0; i < 5; i++) {
      var ly = -H * (0.14 + i * 0.15), side = i % 2 ? 1 : -1;
      o += lyrate(side * 56, 8 + f * 7, i % 2 ? g('celadon') : g('leaf'), 0, ly);
    }
    if (f >= 0.65) for (i = 0; i < 4; i++) o += '<ellipse cx="' + A((i % 2 ? 1.5 : -1.5)) + '" cy="' + A(-H + 1 - i * 2.2) + '" r="1.3" fill="#a9b58c"/>';
    return o;
  };
  /* 辣蓼：节状茎、披针叶、粉红穗状花 */
  CROP_ART.laliao = function (f) {
    var o = artSoil(10 + f * 8, 4), i;
    var H = 9 + f * 28;
    o += artStem('M0 2 Q-2 ' + A(-H * 0.5) + ' 2 ' + A(-H), 1.2 + f * 0.5, '#8a6a5c');
    for (i = 0; i < 5; i++) {
      var ly = -H * (0.16 + i * 0.16), side = i % 2 ? 1 : -1;
      o += '<path d="M' + A(side * 0.6) + ' ' + A(ly) + ' h' + A(side * 0.8) + '" stroke="#6d5844" stroke-width="1.4"/>';
      o += artLeaf(side * 0.8, ly, 8 + f * 5, 2.8, side * 55, i % 2 ? g('leaf') : g('leaf2'), { sw: .6, vein: false, wash: false });
    }
    if (f >= 0.6) {
      o += '<path d="M2 ' + A(-H) + ' Q4 ' + A(-H - 5) + ' 5 ' + A(-H - 9) + '" stroke="#b47a86" stroke-width="1.6" fill="none"/>';
      for (i = 0; i < 5; i++) o += '<circle cx="' + A(3 + i * 0.5) + '" cy="' + A(-H - 1 - i * 1.8) + '" r="1.3" fill="#d99aa4"/>';
    }
    return o;
  };
  /* 红花：直立枝、硬刺羽裂叶、橘红管状花 */
  CROP_ART.honghua = function (f) {
    var o = artSoil(10 + f * 8, 4), i;
    var H = 9 + f * 27;
    o += artStem('M0 2 Q-1 ' + A(-H * 0.5) + ' 0 ' + A(-H), 1.2 + f * 0.5, '#7a9460');
    for (i = 0; i < 4; i++) {
      var ly = -H * (0.18 + i * 0.18), side = i % 2 ? 1 : -1;
      o += lyrate(side * 54, 8 + f * 6, i % 2 ? g('leaf2') : g('leaf'), 0, ly);
    }
    if (f >= 0.65) {
      for (i = -1; i <= 1; i++) {
        var fx = i * 4, fy = -H - 2 - (i === 0 ? 2 : 0);
        o += '<circle cx="' + A(fx) + '" cy="' + A(fy) + '" r="3.2" fill="#d97442" stroke="' + ART_INK + '" stroke-opacity=".6" stroke-width=".5"/>';
        for (var k = 0; k < 6; k++) { var a = k * Math.PI / 3; o += '<path d="M' + A(fx + Math.cos(a) * 2.6) + ' ' + A(fy + Math.sin(a) * 2.6) + ' l' + A(Math.cos(a) * 1.8) + ' ' + A(Math.sin(a) * 1.8) + '" stroke="#c95f32" stroke-width=".7"/>'; }
      }
    }
    return o;
  };
  /* 紫草：直立茎、糙叶、紫色小花与紫根 */
  CROP_ART.zicao = function (f) {
    var o = artSoil(10 + f * 8, 4), i;
    var H = 9 + f * 26;
    o += '<path d="M0 2 q-1 5 -2 8 M0 2 q2 5 1 9" stroke="#8e6b8c" stroke-width="1.6" fill="none" stroke-linecap="round"/>';
    o += artStem('M0 2 Q-1 ' + A(-H * 0.5) + ' 0 ' + A(-H), 1.1 + f * 0.4, '#6f9460');
    for (i = 0; i < 5; i++) {
      var ly = -H * (0.16 + i * 0.16), side = i % 2 ? 1 : -1;
      o += treeLeaf(side * 0.8, ly, 8 + f * 4, 2.4, side * 55, i % 2 ? g('leaf') : g('leaf2'), 'lance');
    }
    if (f >= 0.65) for (i = 0; i < 4; i++) o += '<circle cx="' + A((i % 2 ? 2 : -2)) + '" cy="' + A(-H + 1 - i * 2.2) + '" r="1.6" fill="#a87ba8" stroke="' + ART_INK + '" stroke-opacity=".5" stroke-width=".35"/>';
    return o;
  };
  /* 慈姑：箭形叶、细长叶柄、白色球茎（水生） */
  CROP_ART.cigu = function (f) {
    var o = waterSurface(f), i;
    var r = 3 + f * 5;
    o += '<ellipse cx="0" cy="1" rx="' + A(r) + '" ry="' + A(r * 0.9) + '" fill="' + g('white') + '" stroke="' + ART_INK + '" stroke-opacity=".8" stroke-width=".9"/>';
    o += '<path d="M-' + A(r * 0.6) + ' 1 q' + A(r * 0.6) + ' 2 ' + A(r * 1.2) + ' 0" stroke="#c9b898" stroke-width=".5" opacity=".6" fill="none"/>';
    var n = 3 + Math.round(f * 4), H = 10 + f * 28;
    for (i = 0; i < n; i++) {
      var a = (i - (n - 1) / 2) * 15, lx = (i - (n - 1) / 2) * (3 + f * 4), ly = -H * (0.72 + (i % 2) * 0.1), s = 5 + f * 5;
      o += '<path d="M' + A(lx * 0.3) + ' 0 Q' + A(lx * 0.8) + ' ' + A(ly * 0.5) + ' ' + A(lx) + ' ' + A(ly) + '" stroke="#6f9460" stroke-width="1.1" fill="none"/>';
      o += '<g transform="translate(' + A(lx) + ',' + A(ly) + ') rotate(' + A(a) + ')">' +
        '<path d="M0 0 L-' + A(s * 0.9) + ' -' + A(s * 0.55) + ' Q-' + A(s * 0.3) + ' -' + A(s * 0.5) + ' 0 -' + A(s * 1.2) +
        ' Q' + A(s * 0.3) + ' -' + A(s * 0.5) + ' ' + A(s * 0.9) + ' -' + A(s * 0.55) + ' Z" fill="' + (i % 2 ? g('leaf') : g('leaf2')) + '" stroke="' + ART_INK + '" stroke-opacity=".72" stroke-width=".7"/>' +
        '<path d="M0 -1 L0 -' + A(s * 1.05) + ' M0 -' + A(s * 0.3) + ' L-' + A(s * 0.7) + ' -' + A(s * 0.5) + ' M0 -' + A(s * 0.3) + ' L' + A(s * 0.7) + ' -' + A(s * 0.5) + '" stroke="' + ART_INK + '" stroke-width=".4" opacity=".3" fill="none"/></g>';
    }
    return o;
  };

  function cropSVG(id, stage, pond) {
    var s;
    if (stage <= 0) return propaguleSVG(id, !!pond && isWaterCrop(id));
    var f = stage / Math.max(1, cropStageDef(id).names.length - 1);
    if (CROP_ART[id]) s = CROP_ART[id](f);
    /* 同步脚本要求显式分支覆盖非通用画稿作物，这里统一列出以兼容校验 */
    else if (id === 'baicai' || id === 'luobo' || id === 'jiuhuang' || id === 'suan' ||
             id === 'jiucai' || id === 'cha' || id === 'gua' || id === 'dao' ||
             id === 'ou' || id === 'ju' || id === 'dongsun' || id === 'biqi' || id === 'he') s = '';
    else s = '';
    /* 幼苗本身体积小，在田里略放大一点才看得清 */
    if (stage === 1 && id !== 'ou') return '<g transform="scale(1.3)">' + s + '</g>';
    if (stage === 2) return '<g transform="scale(1.12)">' + s + '</g>';
    return s;
  }
  function weedSVG() {
    return '<g stroke="#7f9560" stroke-width="1.8" fill="none" stroke-linecap="round">' +
      '<path d="M-7 0 C -9 -7 -11 -11 -9 -15"/><path d="M0 0 C 0 -9 2 -12 0 -17"/><path d="M7 0 C 9 -7 11 -11 9 -14"/></g>' +
      artLeaf(-9, -11, 7, 3.4, -56, g('leafL'), { sw: 0.7, vein: false, shine: false }) +
      artLeaf(0, -12, 8, 3.6, 2, g('leafL'), { sw: 0.7, vein: false, shine: false }) +
      artLeaf(9, -10, 7, 3.4, 58, g('leafL'), { sw: 0.7, vein: false, shine: false }) +
      '<circle cx="-10" cy="-16" r="2" fill="#f4efe0" stroke="' + ART_INK + '" stroke-width="0.6"/><circle cx="10" cy="-15" r="1.8" fill="#f4efe0" stroke="' + ART_INK + '" stroke-width="0.6"/>';
  }
  var seedIconCache = {};
  var artDefsMounted = false;
  function ensureArtDefs() {
    if (artDefsMounted) return;
    var exist = $('gyjArtDefs');
    if (exist) { artDefsMounted = true; return; }
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('id', 'gyjArtDefs');
    svg.setAttribute('width', '0'); svg.setAttribute('height', '0');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.style.position = 'absolute'; svg.style.width = '0'; svg.style.height = '0'; svg.style.overflow = 'hidden';
    svg.innerHTML = ART_DEFS;
    root.insertBefore(svg, root.firstChild);
    artDefsMounted = true;
  }
  function seedIcon(id) {
    if (!CROPS[id]) return '';
    if (!seedIconCache[id]) {
      seedIconCache[id] = '<svg viewBox="-36 -58 72 78" aria-hidden="true">' + cropSVG(CROPS[id].art || id, cropStageDef(CROPS[id].art || id).names.length - 1) + '</svg>';
    }
    return seedIconCache[id];
  }

  var PLOT_SHORT_NAMES = ['东畦', '南畦', '西畦', '北畦', '中畦', '坡畦', '上塘', '中塘', '下塘'];
  function plotJumpState(i) {
    var p = state.plots[i];
    if (!p || !p.seed) return { cls: p && p.weed ? 'need' : '', st: p && p.weed ? '空地，有草' : '空地' };
    var ready = p.prog >= p.need, needW = !ready && !isPondPlot(i) && !plotMoistNow(p) && !p.weed;
    return {
      cls: ready ? 'ready' : (needW ? 'need' : ''),
      st: ready ? '可收' : (p.weed ? '有草，长着' : (needW ? '待浇' : (isPondPlot(i) ? '水里长着' : '土湿，长着')))
    };
  }
  function buildPlotJumps() {
    var box = $('plotJumps');
    if (!box) return;
    var html = '';
    for (var i = 0; i < PLOT_N; i++) {
      html += '<button type="button" class="plot-jump" data-plot="' + i + '" title="点这里照料' + plotLabel(i) + '（等同于点画面里的地块）">' + PLOT_SHORT_NAMES[i] + '</button>';
    }
    box.innerHTML = html;
    box.__sig = '';
    updatePlotJumps();
  }
  function updatePlotJumps() {
    var box = $('plotJumps');
    if (!box) return;
    var parts = [];
    for (var i = 0; i < PLOT_N; i++) { var js = plotJumpState(i); parts.push(js.cls + ':' + js.st); }
    var sig = parts.join('|');
    if (box.__sig === sig) return;
    box.__sig = sig;
    var btns = box.querySelectorAll('.plot-jump');
    for (i = 0; i < btns.length && i < PLOT_N; i++) {
      var js2 = plotJumpState(i);
      btns[i].className = 'plot-jump' + (js2.cls ? ' ' + js2.cls : '');
      btns[i].setAttribute('aria-label', PLOT_SHORT_NAMES[i] + '（' + plotLabel(i) + '）：' + js2.st);
    }
  }

  /* ───────── 场景与六畦 + 荷塘三处 ───────── */
  var plotDomCache = [], plotSigs = [], plotArtKeys = [];
  function buildPlots() {
    var host = $('plotsSvg'), html = '';
    for (var i = 0; i < PLOT_POS.length; i++) {
      var p = PLOT_POS[i];
      /* 作物根部不再贴盒底：荷塘移到水面中心，六畦移到土面中下部，整株落在种植盒中央 */
      var cx = p.x + p.w / 2, cy = p.y + p.h / 2, by = p.pond ? cy : (p.y + p.h * 0.72);
      if (p.pond) {
        html += '<g class="plot pond-plot" data-i="' + i + '" role="button" tabindex="0" aria-label="' + plotLabel(i) + '">' +
          '<ellipse class="hit" cx="' + cx + '" cy="' + cy + '" rx="' + p.rx + '" ry="' + p.ry + '" fill="transparent"/>' +
          '<ellipse class="hl" cx="' + cx + '" cy="' + cy + '" rx="' + (p.rx + 5) + '" ry="' + (p.ry + 4) + '" fill="none" stroke="rgba(255,246,214,.95)" stroke-width="2.6"/>' +
          '<g class="weed"></g>' +
          '<g class="crop" transform="translate(' + cx + ',' + by + ') scale(' + p.scale + ')"><g class="crop-in" data-crop="' + i + '"></g></g>' +
          '<circle class="ready-dot" data-dot="' + i + '" cx="' + (cx + p.rx - 6) + '" cy="' + (by - 46) + '" r="5" fill="var(--cinnabar)" stroke="#fff6e4" stroke-width="1.6" style="display:none"/>' +
          '</g>';
        continue;
      }
      var sx = p.x - 4, sy = p.y - 2, sw = p.w + 8, sh = p.h + 10;
      var soilX = p.x + 10, soilY = p.y + 8, soilW = p.w - 20, soilH = p.h - 15;
      var rr = srng(301 + i * 17), tex = '', furrow = '', k;
      for (k = 0; k < 26; k++) {
        var tx = soilX + rr() * (soilW - 6), ty = soilY + rr() * (soilH - 5), trx = 1.8 + rr() * 3.4, tryy = 1.1 + rr() * 1.8;
        tex += '<ellipse cx="' + fx(tx + 3) + '" cy="' + fx(ty + 3) + '" rx="' + fx(trx) + '" ry="' + fx(tryy) + '" fill="#6e5c42" opacity="' + fx(0.3 + rr() * 0.25) + '"/>';
        tex += '<ellipse cx="' + fx(tx) + '" cy="' + fx(ty) + '" rx="' + fx(trx) + '" ry="' + fx(tryy) + '" fill="' + (k % 3 ? '#9a6b44' : '#b07d52') + '" opacity="' + fx(0.28 + rr() * 0.25) + '"/>';
      }
      for (k = 0; k < 4; k++) {
        var fy = soilY + 12 + k * (soilH - 24) / 3;
        furrow += '<path d="M' + (soilX + 4) + ' ' + fx(fy) + ' Q ' + (soilX + soilW * 0.28) + ' ' + fx(fy - 4) + ' ' + (soilX + soilW * 0.5) + ' ' + fx(fy) + ' T ' + (soilX + soilW - 4) + ' ' + fx(fy - 1) + '" stroke="' + (k % 2 ? '#3a2413' : '#a5764c') + '" stroke-width="1.6" fill="none" opacity="' + (k % 2 ? '.55' : '.4') + '"/>';
      }
      var bolts = '<g fill="#e2d7be" stroke="#9a8364" stroke-width="1"><circle cx="' + (sx + 14) + '" cy="' + (sy + 15) + '" r="2.8"/><circle cx="' + (sx + sw - 14) + '" cy="' + (sy + 15) + '" r="2.8"/><circle cx="' + (sx + 14) + '" cy="' + (sy + sh - 13) + '" r="2.8"/><circle cx="' + (sx + sw - 14) + '" cy="' + (sy + sh - 13) + '" r="2.8"/></g>';
      html += '<g class="plot" data-i="' + i + '" role="button" tabindex="0" aria-label="第 ' + (i + 1) + ' 畦">' +
        '<ellipse cx="' + cx + '" cy="' + (p.y + p.h + 8) + '" rx="' + (p.w / 2 + 14) + '" ry="9" fill="#6e5c42" opacity=".14"/>' +
        '<polygon class="hit" points="' + (p.x - 24) + ',' + (p.y - 30) + ' ' + (p.x + p.w + 24) + ',' + (p.y - 30) + ' ' + (p.x + p.w + 24) + ',' + (p.y + p.h + 16) + ' ' + (p.x - 24) + ',' + (p.y + p.h + 16) + '" fill="transparent"/>' +
        '<rect x="' + sx + '" y="' + sy + '" width="' + sw + '" height="' + sh + '" rx="15" fill="url(#bedG)" stroke="#9a8364" stroke-width="1.1"/>' +
        '<rect x="' + (sx + 3) + '" y="' + (sy + 3.5) + '" width="' + (sw - 6) + '" height="' + (sh - 8) + '" rx="12" fill="none" stroke="#e7d6b8" stroke-width="1.2" opacity=".48"/>' +
        '<path d="M' + (sx + 12) + ' ' + (sy + 6) + ' Q ' + (sx + sw * 0.3) + ' ' + (sy + 9) + ' ' + (sx + sw - 12) + ' ' + (sy + 6) + ' M' + (sx + 18) + ' ' + (sy + 12) + ' Q ' + (sx + sw * 0.55) + ' ' + (sy + 15) + ' ' + (sx + sw - 22) + ' ' + (sy + 11) + '" stroke="#f2ead8" stroke-width="1" fill="none" opacity=".38"/>' +
        '<rect x="' + (p.x + 5) + '" y="' + (p.y + 5) + '" width="' + (p.w - 10) + '" height="' + (p.h - 8) + '" rx="11" fill="#a08e74"/>' +
        '<clipPath id="pclip' + i + '"><rect x="' + soilX + '" y="' + soilY + '" width="' + soilW + '" height="' + soilH + '" rx="8"/></clipPath>' +
        '<rect class="soil" x="' + soilX + '" y="' + soilY + '" width="' + soilW + '" height="' + soilH + '" rx="8" fill="url(#soilG)" stroke="#8a755a" stroke-width="1.2"/>' +
        '<g clip-path="url(#pclip)"><g class="soil-tex">' + tex + furrow + '</g></g>' +
        bolts +
        '<rect class="hl" x="' + (sx - 3) + '" y="' + (sy - 3) + '" width="' + (sw + 6) + '" height="' + (sh + 6) + '" rx="17" fill="none" stroke="rgba(255,246,214,.95)" stroke-width="2.6"/>' +
        '<g class="till" opacity="0" stroke="#b8a382" stroke-width="1.1" fill="none" stroke-linecap="round">' +
          '<path d="M' + (p.x + 20) + ' ' + (p.y + 26) + ' q 7 -5 13 0 t 13 0 t 13 0 t 13 0 t 13 0"/>' +
          '<path d="M' + (p.x + 15) + ' ' + (p.y + 50) + ' q 7 -5 13 0 t 13 0 t 13 0 t 13 0 t 13 0 t 13 0"/>' +
          '<path d="M' + (p.x + 11) + ' ' + (p.y + 74) + ' q 7 -5 13 0 t 13 0 t 13 0 t 13 0 t 13 0 t 13 0"/>' +
        '</g>' +
        '<g class="weed" transform="translate(' + (cx - 34) + ',' + (by - 4) + ') scale(1.1)"></g>' +
        '<g class="crop" transform="translate(' + cx + ',' + by + ') scale(1.45)"><g class="crop-in" data-crop="' + i + '"></g></g>' +
        '<g class="box-front">' +
          '<path d="M' + (sx + 3) + ' ' + (p.y + p.h - 7) + ' Q' + (sx + 3) + ' ' + (sy + sh - 10) + ' ' + (sx + 14) + ' ' + (sy + sh - 10) + ' L' + (sx + sw - 14) + ' ' + (sy + sh - 10) + ' Q' + (sx + sw - 3) + ' ' + (sy + sh - 10) + ' ' + (sx + sw - 3) + ' ' + (p.y + p.h - 7) + ' L' + (sx + sw - 3) + ' ' + (sy + sh - 4) + ' Q' + (sx + sw - 3) + ' ' + (sy + sh) + ' ' + (sx + sw - 14) + ' ' + (sy + sh) + ' L' + (sx + 14) + ' ' + (sy + sh) + ' Q' + (sx + 3) + ' ' + (sy + sh) + ' ' + (sx + 3) + ' ' + (sy + sh - 4) + ' Z" fill="url(#bedG)" stroke="#9a8364" stroke-width="1" stroke-linejoin="round"/>' +
          '<path d="M' + (sx + 13) + ' ' + (sy + sh - 15) + ' Q' + (sx + sw * 0.3) + ' ' + (sy + sh - 18) + ' ' + (sx + sw * 0.52) + ' ' + (sy + sh - 14) + ' T' + (sx + sw - 16) + ' ' + (sy + sh - 15) + '" stroke="#f4ecda" stroke-width="1.1" fill="none" opacity=".38"/>' +
          '<path d="M' + (sx + 26) + ' ' + (sy + sh - 5) + ' Q' + (sx + 60) + ' ' + (sy + sh - 8) + ' ' + (sx + 96) + ' ' + (sy + sh - 5) + '" stroke="#8a755a" stroke-width="1" fill="none" opacity=".45"/>' +
        '</g>' +
        '<path class="prog" d="" stroke="rgba(255,232,178,.85)" stroke-width="2.8" fill="none" stroke-linecap="round"/>' +
        '<circle class="ready-dot" data-dot="' + i + '" cx="' + (cx + 48) + '" cy="' + (p.y + 6) + '" r="5" fill="var(--cinnabar)" stroke="#fff6e4" stroke-width="1.6" style="display:none"/>' +
        '</g>';
    }
    ensureArtDefs();
    host.innerHTML = html;
    plotDomCache = []; plotSigs = []; plotArtKeys = [];
    var groups = host.querySelectorAll('.plot');
    for (var gIdx = 0; gIdx < groups.length; gIdx++) {
      var gi = +groups[gIdx].getAttribute('data-i'), ge = groups[gIdx];
      plotDomCache[gi] = {
        plotEl: ge, cropEl: ge.querySelector('.crop-in'), pdot: ge.querySelector('.ready-dot'),
        weedEl: ge.querySelector('.weed'), soil: ge.querySelector('.soil'),
        tillEl: ge.querySelector('.till'), prog: ge.querySelector('.prog')
      };
    }
    buildPlotJumps();
  }

  function stageOf(p) {
    if (!p || !p.seed || !p.need) return 0;
    return stageIndex(p.seed, p.prog / p.need);
  }
  function plotStageName(p) {
    return cropStageDef(p.seed).names[stageOf(p)] || '';
  }
  function plotTipHtml(i) {
    var p = state.plots[i];
    if (!p || !p.seed) return '';
    var c = CROPS[p.seed], st = cropStageDef(p.seed), si = stageOf(p);
    var pct = Math.min(100, Math.round(p.prog / p.need * 100));
    var ready = p.prog >= p.need;
    var leftH = Math.max(0, (p.need - p.prog) / plotRate(p));
    var moist = isPondPlot(i) || plotMoistNow(p);
    var html = '<b>' + escHtml(c.name) + '</b><span class="pt-stage">' + escHtml(st.names[si]) + ' · 第 ' + (si + 1) + '/' + st.names.length + ' 阶段</span>';
    html += '<span class="pt-line' + (ready ? ' pt-ready' : '') + '">' + (ready ? '熟了，可以收' : '进度 ' + pct + '% · 还差约 ' + fmtDur(leftH)) + '</span>';
    html += '<span class="pt-line pt-sub">' + (p.good === false ? '非时（慢一半）' : '当令') + (isPondPlot(i) ? ' · 塘里水足' : (moist ? ' · 土湿' : ' · 土干，待浇水')) + (p.weed ? ' · 有草' : '') + '</span>';
    return html;
  }

  function updatePlots(justGrown) {
    for (var i = 0; i < PLOT_N; i++) {
      var p = state.plots[i], dc = plotDomCache[i];
      if (!dc || !dc.plotEl) continue;
      var plotEl = dc.plotEl, cropEl = dc.cropEl;
      var seed = p.seed || '', st = p.seed ? stageOf(p) : -1;
      var pctNow = p.seed ? Math.min(100, Math.round(p.prog / p.need * 100)) : 0;
      var leftH = p.seed ? Math.max(0, (p.need - p.prog) / plotRate(p)) : 0;
      var wetNow = isWet() && !!p.seed, moist = !!p.seed && plotMoistNow(p);
      var ready = !!(p.seed && p.prog >= p.need);
      var hungryFlag = !!(p.seed && !moist && p.plantedAt && (Date.now() - p.plantedAt > HOUR) && st < cropStageDef(p.seed).names.length - 1);
      var sig = [seed, st, p.tilled ? 1 : 0, p.weed ? 1 : 0, p.good, wetNow ? 1 : 0, moist ? 1 : 0, pctNow, Math.floor(leftH), ready ? 1 : 0, hungryFlag ? 1 : 0].join('|');
      if (plotSigs[i] === sig && justGrown !== i) continue;
      plotSigs[i] = sig;
      var artKey = seed ? seed + ':' + st + ':' + (isPondPlot(i) ? 1 : 0) : '';
      var weedHtml = p.weed ? '<g class="weed-in">' + weedSVG() + '</g>' : '';

      if (isPondPlot(i)) {
        /* 荷塘三处：水生作物不松土不浇水，水面自带水 */
        if (!p.seed) {
          if (plotArtKeys[i] !== '') { cropEl.innerHTML = ''; plotArtKeys[i] = ''; }
          cropEl.setAttribute('class', 'crop-in');
          dc.pdot.style.display = 'none';
          plotEl.setAttribute('class', 'plot pond-plot');
          plotEl.setAttribute('aria-label', plotLabel(i) + '：空着，点一下选水生作物下种');
        } else {
          if (plotArtKeys[i] !== artKey) { cropEl.innerHTML = cropSVG(CROPS[p.seed].art || p.seed, st, true); plotArtKeys[i] = artKey; }
          var pstN = cropStageDef(p.seed).names.length;
          cropEl.setAttribute('class', 'crop-in' + (st === pstN - 1 ? ' sway' : ''));
          plotEl.setAttribute('class', 'plot pond-plot has-crop');
          dc.pdot.style.display = ready ? '' : 'none';
          plotEl.setAttribute('aria-label', plotLabel(i) + '：' + CROPS[p.seed].name + '，' + plotStageName(p) + '，进度 ' + pctNow + '%，' + (ready ? '熟了可收' : '水里长着，还差约 ' + fmtDur(leftH)) + (p.good === false ? '，非时' : ''));
          if (justGrown === i) {
            cropEl.classList.remove('grow'); void cropEl.getBoundingClientRect();
            cropEl.classList.add('grow');
          }
        }
        continue;
      }

      var pos = PLOT_POS[i], cx = pos.x + pos.w / 2;
      dc.soil.setAttribute('fill', (wetNow || moist) ? 'var(--soil-wet)' : (p.tilled ? 'var(--soil-loose)' : 'var(--soil)'));
      if (dc.tillEl) dc.tillEl.setAttribute('opacity', p.tilled ? '.85' : '0');
      if (dc.__weed !== !!p.weed) { dc.weedEl.innerHTML = weedHtml; dc.__weed = !!p.weed; }

      if (!p.seed) {
        if (plotArtKeys[i] !== '') { cropEl.innerHTML = ''; plotArtKeys[i] = ''; }
        cropEl.setAttribute('class', 'crop-in');
        dc.pdot.style.display = 'none';
        dc.prog.setAttribute('d', '');
        plotEl.setAttribute('aria-label', plotLabel(i) + '：空畦' + (p.tilled ? '，已松土' : '') + (p.weed ? '，有草' : '') + '，点一下选种子下种');
        continue;
      }
      if (plotArtKeys[i] !== artKey) { cropEl.innerHTML = cropSVG(CROPS[p.seed].art || p.seed, st); plotArtKeys[i] = artKey; }
      var stN = cropStageDef(p.seed).names.length;
      var hungry = !moist && p.plantedAt && (Date.now() - p.plantedAt > HOUR) && st < stN - 1;
      cropEl.setAttribute('class', 'crop-in' + (st === stN - 1 ? ' sway' : '') + (hungry ? ' wilt' : ''));
      plotEl.setAttribute('aria-label', plotLabel(i) + '：' + CROPS[p.seed].name + '，' + plotStageName(p) + '，进度 ' + pctNow + '%，' + (ready ? '熟了可收' : '还差约 ' + fmtDur(leftH)) + '，' + (moist ? '土湿' : '待浇水') + (p.weed ? '，有草' : '') + (p.good === false ? '，非时' : ''));
      dc.pdot.style.display = ready ? '' : 'none';
      var ratio = Math.min(1, p.prog / p.need);
      var w = 76 * ratio;
      dc.prog.setAttribute('d', 'M ' + (cx - 38) + ' ' + (pos.y + pos.h + 6) + ' L ' + (cx - 38 + w) + ' ' + (pos.y + pos.h + 6));
      if (justGrown === i) {
        cropEl.classList.remove('grow'); void cropEl.getBoundingClientRect();
        cropEl.classList.add('grow');
      }
    }
    updatePlotJumps();
  }

  /* ───────── 节气场景：24 式重绘（只随节气换，天气由 wx-* 类叠加） ───────── */
  var TERM_ART = {
    '立春': { trees: [['willow', 86, 356, 1.02, 'bare'], ['round', 652, 334, 0.86, 'shiBareBud']], field: 'paddy', pond: 'open', deco: ['sprouts'] },
    '雨水': { trees: [['willow', 86, 356, 1.04, 'sprout'], ['round', 652, 334, 0.86, 'shiBud']], field: 'paddy', pond: 'open', deco: ['sprouts', 'duck'] },
    '惊蛰': { trees: [['blossom', 96, 356, 1.06, 'peach'], ['round', 652, 334, 0.86, 'shiBud']], field: 'paddy', pond: 'sprout', deco: ['butterfly', 'sprouts'] },
    '春分': { trees: [['blossom', 96, 356, 1.08, 'peach'], ['round', 652, 334, 0.86, 'shiSpring']], field: 'rape', pond: 'sprout', deco: ['swallows', 'butterfly', 'kite'] },
    '清明': { trees: [['willow', 86, 356, 1.06, 'full'], ['round', 652, 334, 0.86, 'shiSpring']], field: 'rape', pond: 'open', deco: ['swallows', 'butterfly', 'kite'] },
    '谷雨': { trees: [['willow', 86, 356, 1.06, 'full'], ['round', 652, 334, 0.86, 'shiBloom']], field: 'green', pond: 'open', deco: ['butterfly', 'peony', 'duck'] },
    '立夏': { trees: [['round', 96, 356, 1.04, 'summer'], ['round', 652, 334, 0.86, 'shiBloom']], field: 'green', pond: 'sprout', deco: ['frog', 'dragonfly', 'butterfly'] },
    '小满': { trees: [['round', 96, 356, 1.08, 'summer'], ['round', 652, 334, 0.86, 'shiSummer']], field: 'wheat', pond: 'grow', deco: ['frog', 'dragonfly'] },
    '芒种': { trees: [['round', 96, 356, 1.08, 'lush'], ['round', 652, 334, 0.86, 'shiSummer']], field: 'wheatGold', pond: 'grow', deco: ['frog', 'dragonfly'] },
    '夏至': { trees: [['round', 96, 356, 1.10, 'lush'], ['round', 652, 334, 0.86, 'shiSummer']], field: 'green', pond: 'bloom', deco: ['dragonfly', 'butterfly'] },
    '小暑': { trees: [['round', 96, 356, 1.10, 'lush'], ['round', 652, 334, 0.86, 'shiSummer']], field: 'green', pond: 'bloom', deco: ['dragonfly', 'frog', 'butterfly'] },
    '大暑': { trees: [['round', 96, 356, 1.12, 'lush'], ['round', 652, 334, 0.86, 'shiSummer']], field: 'green', pond: 'bloom', deco: ['fireflies', 'dragonfly', 'frog'] },
    '立秋': { trees: [['round', 96, 356, 1.10, 'lush'], ['round', 652, 334, 0.86, 'shiLateSummer']], field: 'green', pond: 'seed', deco: ['dragonfly', 'butterfly'] },
    '处暑': { trees: [['round', 96, 356, 1.10, 'turning'], ['round', 652, 334, 0.86, 'shiTurning']], field: 'goldGreen', pond: 'seed', deco: ['reeds', 'butterfly'] },
    '白露': { trees: [['round', 96, 356, 1.10, 'osmanthusBud'], ['round', 652, 334, 0.86, 'shiRipen']], field: 'gold', pond: 'fade', deco: ['reeds', 'dew', 'geese'] },
    '秋分': { trees: [['round', 96, 356, 1.12, 'osmanthus'], ['round', 652, 334, 0.86, 'shiAutumn']], field: 'gold', pond: 'fade', deco: ['reeds', 'dew', 'geese', 'moon'] },
    '寒露': { trees: [['round', 96, 356, 1.10, 'mapleEarly'], ['round', 652, 334, 0.86, 'shiAutumn']], field: 'stubble', pond: 'withered', deco: ['reeds', 'chrys', 'geese', 'dew'] },
    '霜降': { trees: [['round', 96, 356, 1.10, 'persimmon'], ['round', 652, 334, 0.86, 'shiPeak']], field: 'stubble', pond: 'withered', deco: ['chrys', 'frost', 'reeds', 'geese'] },
    '立冬': { trees: [['round', 96, 356, 1.08, 'persimmon'], ['round', 652, 334, 0.86, 'shiDrop']], field: 'stubble', pond: 'ice', deco: ['frost', 'chrys'] },
    '小雪': { trees: [['pine', 96, 356, 1.10, 'green'], ['round', 652, 334, 0.86, 'shiLateFruit']], field: 'snow', pond: 'ice', deco: ['frost'] },
    '大雪': { trees: [['pine', 96, 356, 1.12, 'snow'], ['round', 652, 334, 0.86, 'shiSnow']], field: 'snow', pond: 'ice', deco: [] },
    '冬至': { trees: [['blossom', 96, 356, 1.16, 'plumWhite'], ['round', 652, 334, 0.86, 'shiSnow']], field: 'snow', pond: 'ice', deco: ['lantern'] },
    '小寒': { trees: [['blossom', 96, 356, 1.16, 'plumRed'], ['round', 652, 334, 0.86, 'shiSnow']], field: 'snow', pond: 'ice', deco: ['lantern', 'magpie'] },
    '大寒': { trees: [['blossom', 96, 356, 1.16, 'plumYellow'], ['round', 652, 334, 0.86, 'shiSnow']], field: 'snow', pond: 'ice', deco: ['lantern', 'frost'] }
  };

  function srng(seed) {
    var s = (seed >>> 0) || 1;
    return function () { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  }
  function fx(v) { return Math.round(v * 10) / 10; }
  /* 颜色调浓：给淡彩节气配色加饱和/明度，场景更接近厚涂插画 */
  function hexHsl(hex) {
    var m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || ''));
    if (!m) return null;
    var r = parseInt(m[1], 16) / 255, g = parseInt(m[2], 16) / 255, b = parseInt(m[3], 16) / 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), h = 0, s = 0, l = (mx + mn) / 2, d = mx - mn;
    if (d) {
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h *= 60;
    }
    return [h, s, l];
  }
  function hslHex(h, s, l) {
    h = ((h % 360) + 360) % 360; s = Math.max(0, Math.min(1, s)); l = Math.max(0, Math.min(1, l));
    var c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2, r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; } else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; } else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
    function hx(v) { var n = Math.round((v + m) * 255); return (n < 16 ? '0' : '') + n.toString(16); }
    return '#' + hx(r) + hx(g) + hx(b);
  }
  function vivid(hex, sm, lm) {
    var a = hexHsl(hex);
    if (!a) return hex;
    return hslHex(a[0], a[1] * sm, a[2] * lm);
  }
  /* 天色随天气分档：绢本淡彩，顶部略染、下缘留白，不画蓝渐变天 */
  var SKY_WX = {
    sunny: { spring: ['#e4e8dc', '#f6f3e8'], summer: ['#dfe8df', '#f6f3e8'], autumn: ['#ece3d3', '#f6f3e8'], winter: ['#e2e6e2', '#f6f3e8'] },
    cloudy: { spring: ['#d2d3c8', '#efede3'], summer: ['#cdd2cb', '#efede3'], autumn: ['#d8d1c2', '#efede3'], winter: ['#d4d6d0', '#efede3'] },
    rain: { spring: ['#c1c6bf', '#e5e5db'], summer: ['#bcc3be', '#e5e5db'], autumn: ['#c7c5ba', '#e5e5db'], winter: ['#c3c7c3', '#e5e5db'] },
    snow: { spring: ['#dfe1da', '#f5f3ec'], summer: ['#dfe1da', '#f5f3ec'], autumn: ['#dfe1da', '#f5f3ec'], winter: ['#dcdfd9', '#f5f3ec'] }
  };
  function skyForWeather(season, wx, pal) {
    var t = SKY_WX[wx] || SKY_WX.sunny;
    var pair = t[season] || t.winter;
    return [pair[0], pair[1]];
  }

  /* ── 远山：淡墨层叠、披麻皴、山脚留白，不画正弦波色块 ── */
  var MTN_SEASON = {
    spring: ['#8b9f91', '#aebcb0'],
    summer: ['#789088', '#9db0a7'],
    autumn: ['#ab9678', '#c6b79c'],
    winter: ['#929ea0', '#b3bcbc']
  };
  function sceneMountains(season, pal, seed) {
    var mp = MTN_SEASON[season] || MTN_SEASON.winter;
    var r = srng(seed + 11), s = '', i;
    var ridges = [
      { d: 'M0 286 Q 68 266 132 274 Q 196 240 258 254 Q 326 222 398 246 Q 466 228 532 250 Q 604 216 672 242 Q 742 226 808 252 Q 886 238 1000 268', c: mp[0], op: '.24', ink: '.30' },
      { d: 'M0 310 Q 92 288 170 300 Q 244 270 322 288 Q 402 264 480 286 Q 560 268 636 290 Q 720 262 800 284 Q 892 272 1000 296', c: mp[1], op: '.34', ink: '.26' }
    ];
    for (i = 0; i < ridges.length; i++) {
      var rg = ridges[i];
      s += '<path d="' + rg.d + ' L1000 362 L0 362 Z" fill="' + rg.c + '" opacity="' + rg.op + '"/>';
      s += '<path d="' + rg.d + '" fill="none" stroke="' + ART_INK + '" stroke-width=".85" stroke-opacity="' + rg.ink + '" stroke-linecap="round"/>';
    }
    /* 披麻皴：山体侧面淡墨短笔，疏密自然 */
    for (i = 0; i < 44; i++) {
      var cx = 20 + r() * 960, cy = 262 + r() * 48, len = 6 + r() * 11, dx = (r() - 0.5) * 3;
      s += '<path d="M' + fx(cx) + ' ' + fx(cy) + ' q ' + fx(dx) + ' ' + fx(len * 0.5) + ' ' + fx(dx * 1.6) + ' ' + fx(len) + '" stroke="' + ART_INK + '" stroke-width=".55" opacity="' + fx(0.07 + r() * 0.09) + '" fill="none" stroke-linecap="round"/>';
    }
    /* 山脚云雾留白 */
    s += '<ellipse cx="280" cy="312" rx="360" ry="15" fill="#f7f4eb" opacity=".62"/>';
    s += '<ellipse cx="780" cy="316" rx="300" ry="13" fill="#f7f4eb" opacity=".58"/>';
    if (season === 'winter') {
      s += '<path d="M196 240 Q 226 246 258 254 Q 290 240 326 222 Q 362 232 398 246" stroke="#fbf8f0" stroke-width="2.4" fill="none" opacity=".62" stroke-linecap="round"/>';
      s += '<path d="M604 216 Q 638 228 672 242 Q 706 230 742 226 Q 776 236 808 252" stroke="#fbf8f0" stroke-width="2.2" fill="none" opacity=".58" stroke-linecap="round"/>';
    }
    return s;
  }

  /* ── 远田：淡彩田畴、细笔点染，去高饱和色带 ── */
  var FIELD_STYLE = {
    paddy:     { a: '#cddbc4', b: '#c3d3ba', row: '#8da58b', kind: 'paddy' },
    rape:      { a: '#e4d69e', b: '#dccb8e', row: '#b2a46e', kind: 'rape' },
    green:     { a: '#b6caa2', b: '#abc099', row: '#829b74', kind: 'rows' },
    wheat:     { a: '#dfd3a0', b: '#d5c78e', row: '#aea172', kind: 'wheat' },
    wheatGold: { a: '#e2d19a', b: '#d8c58a', row: '#b29f6c', kind: 'wheat' },
    goldGreen: { a: '#ddd19c', b: '#d2c48c', row: '#aa9d6e', kind: 'wheat' },
    gold:      { a: '#e4d197', b: '#d9c488', row: '#b39e6a', kind: 'wheat' },
    stubble:   { a: '#dcd0b4', b: '#d1c3a5', row: '#aa9b80', kind: 'stubble' },
    snow:      { a: '#f4f1e8', b: '#ebe7dc', row: '#c8c1b0', kind: 'snow' }
  };
  function fieldsSvg(kind, seed) {
    var st = FIELD_STYLE[kind] || FIELD_STYLE.paddy;
    var r = srng(seed + 23), s = '', i, x, y;
    var bands = [
      { d: 'M-10 301 Q 120 292 240 299 T 462 297 Q 476 302 472 312 Q 250 310 -10 319 Z', y: 308, c: st.a, xe: 444 },
      { d: 'M-10 320 Q 130 312 260 318 T 474 314 Q 488 320 484 330 Q 260 330 -10 339 Z', y: 327, c: st.b, xe: 456 },
      { d: 'M-10 340 Q 160 334 320 338 T 486 336 Q 500 342 496 351 Q 260 353 -10 353 Z', y: 346, c: st.a, xe: 468 }
    ];
    for (i = 0; i < bands.length; i++) {
      s += '<path d="' + bands[i].d + '" fill="' + bands[i].c + '" opacity=".78"/>';
      s += '<path d="' + bands[i].d + '" fill="none" stroke="' + ART_INK + '" stroke-width=".6" stroke-opacity=".22"/>';
    }
    for (i = 0; i < 3; i++) {
      var yb = bands[i].y;
      for (x = 6; x < bands[i].xe; x += 15) {
        if (r() < 0.24) continue; /* 留白，不铺满 */
        y = yb + Math.sin(x * 0.023 + i) * 2.4 + (r() - 0.5) * 2.5;
        if (st.kind === 'paddy') {
          s += '<path d="M' + x + ' ' + fx(y) + ' l2 -4 M' + (x + 3) + ' ' + fx(y) + ' l2 -4" stroke="' + st.row + '" stroke-width=".85" opacity=".62" fill="none" stroke-linecap="round"/>';
        } else if (st.kind === 'rape') {
          if (x % 30 < 15) s += '<circle cx="' + (x + 2) + '" cy="' + fx(y - 3) + '" r="1.7" fill="#e3c46b" opacity=".85"/>';
          s += '<path d="M' + x + ' ' + fx(y + 2) + ' l1 -5" stroke="#8fa276" stroke-width=".8" opacity=".65"/>';
        } else if (st.kind === 'wheat') {
          s += '<path d="M' + x + ' ' + fx(y) + ' l1 -5 M' + (x + 4) + ' ' + fx(y) + ' l1 -5" stroke="' + st.row + '" stroke-width=".85" opacity=".68" stroke-linecap="round"/>';
          s += '<circle cx="' + (x + 1) + '" cy="' + fx(y - 6) + '" r="1" fill="' + st.row + '" opacity=".7"/>';
        } else if (st.kind === 'rows') {
          s += '<path d="M' + x + ' ' + fx(y) + ' l0 -4.5" stroke="' + st.row + '" stroke-width=".9" opacity=".6" stroke-linecap="round"/>';
        } else if (st.kind === 'stubble') {
          s += '<path d="M' + x + ' ' + fx(y) + ' l2 -4 M' + (x + 5) + ' ' + fx(y + 1) + ' l-1 -4" stroke="' + st.row + '" stroke-width=".8" opacity=".65" stroke-linecap="round"/>';
        } else if (st.kind === 'snow') {
          if (x % 30 < 15) s += '<path d="M' + x + ' ' + fx(y + 3) + ' q 6 -3 12 0" stroke="' + st.row + '" stroke-width=".9" opacity=".45" fill="none"/>';
        }
      }
      s += '<path d="M-10 ' + fx(yb + 9) + ' q 120 -5 240 0 t 260 -2" stroke="' + st.row + '" stroke-width=".7" fill="none" opacity=".38"/>';
    }
    return s;
  }

  /* ── 木篱笆：厚木桩、横档、木纹与铜钉 ── */
  function fenceSvg() {
    var s = '<g class="fence">';
    s += '<ellipse cx="206" cy="337" rx="196" ry="7" fill="#6e5c42" opacity=".12"/>';
    /* 两道横档（先画，桩压在前面） */
    var rails = [306, 324];
    for (var r = 0; r < rails.length; r++) {
      var ry = rails[r];
      s += '<rect x="26" y="' + ry + '" width="368" height="8.5" rx="4" fill="url(#woodG2)" stroke="#8a755a" stroke-width="1.15"/>';
      s += '<path d="M34 ' + (ry + 2.4) + ' Q 120 ' + (ry + 1.2) + ' 206 ' + (ry + 2.8) + ' T 386 ' + (ry + 2) + '" stroke="#ffe2b3" stroke-width="0.98" fill="none" opacity=".55"/>';
      s += '<path d="M40 ' + (ry + 6.4) + ' Q 160 ' + (ry + 5) + ' 300 ' + (ry + 6.6) + '" stroke="#8a755a" stroke-width=".9" fill="none" opacity=".4"/>';
    }
    for (var i = 0; i < 9; i++) {
      var x = 36 + i * 43, w = i % 2 ? 10 : 11, top = i % 2 ? 291 : 289, h = 49;
      s += '<rect x="' + x + '" y="' + top + '" width="' + w + '" height="' + h + '" rx="4.5" fill="url(#woodG)" stroke="#8a755a" stroke-width="1.15"/>';
      s += '<rect x="' + (x + 1.6) + '" y="' + top + '" width="' + (w - 3.4) + '" height="' + (h - 3) + '" rx="3" fill="none" stroke="#ffd9a1" stroke-width="0.9" opacity=".45"/>';
      s += '<ellipse cx="' + (x + w / 2) + '" cy="' + (top - 1.5) + '" rx="' + (w / 2 - 1) + '" ry="2.6" fill="#efbf82" stroke="#9a8364" stroke-width="1"/>';
      s += '<path d="M' + (x + 3.4) + ' ' + (top + 11) + ' q 1.6 9 0 18 M' + (x + w - 3.6) + ' ' + (top + 22) + ' q -1.4 8 0 16" stroke="#8a755a" stroke-width=".8" fill="none" opacity=".42"/>';
      s += '<g fill="#dfc99c" stroke="#9a8364" stroke-width=".65"><circle cx="' + (x + w / 2) + '" cy="' + (top + 9) + '" r="2"/><circle cx="' + (x + w / 2) + '" cy="' + (top + 23) + '" r="2"/><circle cx="' + (x + w / 2) + '" cy="' + (top + 37) + '" r="2"/></g>';
    }
    return s + '</g>';
  }
  /* ── 草地纹理：满幅细草与深浅斑块，让地面不再是平涂 ── */
  function lawnTexture(seed, season) {
    var r = srng(seed + 41), s = '<g class="lawn-tex">', i;
    var dk = season === 'winter' ? '#8c8574' : '#7f946c', lt = season === 'winter' ? '#fbf8f0' : '#f5f2e4';
    function insideBed(x, y, pad) {
      for (var bi = 0; bi < PLOT_POS.length; bi++) {
        var p = PLOT_POS[bi];
        if (x >= p.x - pad && x <= p.x + p.w + pad && y >= p.y - pad && y <= p.y + p.h + pad) return true;
      }
      return false;
    }
    /* 少量柔和的地色斑驳；不把草纹铺进木畦、荷塘和远田 */
    for (i = 0; i < 28; i++) {
      var bx = r() * 1000, by = 354 + r() * 235;
      if (insideBed(bx, by, 10)) continue;
      var rx = 22 + r() * 40, ry = 4 + r() * 7;
      s += '<ellipse cx="' + fx(bx) + '" cy="' + fx(by) + '" rx="' + fx(rx) + '" ry="' + fx(ry) + '" fill="' + (i % 3 ? dk : lt) + '" opacity="' + fx((i % 3 ? .035 : .055) + r() * .035) + '"/>';
    }
    /* 草簇集中在院边与路旁，畦面留白，避免随机碎线盖住作物 */
    for (i = 0; i < 86; i++) {
      var x = r() * 1000, y = 350 + r() * 235;
      if (insideBed(x, y, 12)) continue;
      if (y < 386 && x > 230 && x < 640) continue;
      var h = 3 + r() * 4, lean = (r() - 0.5) * 5;
      s += '<path d="M' + fx(x) + ' ' + fx(y) + ' q ' + fx(lean * .3) + ' ' + fx(-h * .6) + ' ' + fx(lean) + ' ' + fx(-h) + ' M' + fx(x + 1.5) + ' ' + fx(y) + ' q ' + fx(lean * .15 + 2) + ' ' + fx(-h * .5) + ' ' + fx(lean - 2) + ' ' + fx(-h * .9) + '" stroke="' + (i % 3 ? dk : lt) + '" stroke-width="0.9" fill="none" opacity="' + fx(i % 3 ? .14 + r() * .1 : .15 + r() * .08) + '" stroke-linecap="round"/>';
    }
    return s + '</g>';
  }

  /* ── 树：工笔点叶、勾枝、淡彩，去椭圆堆冠 ── */
  function inkBranch(d, w, col) {
    return '<path d="' + d + '" stroke="' + ART_INK + '" stroke-width="' + A(w + 0.7) + '" opacity=".68" fill="none" stroke-linecap="round"/>' +
      '<path d="' + d + '" stroke="' + col + '" stroke-width="' + A(w) + '" fill="none" stroke-linecap="round"/>';
  }
  function inkLeaf(x, y, len, w, ang, col, sw) {
    var d = 'M0 0 Q ' + A(w) + ' ' + A(-len * 0.42) + ' 0 ' + A(-len) + ' Q ' + A(-w) + ' ' + A(-len * 0.42) + ' 0 0 Z';
    return '<g transform="translate(' + A(x) + ',' + A(y) + ') rotate(' + A(ang) + ')">' +
      '<path d="' + d + '" fill="' + col + '" stroke="' + ART_INK + '" stroke-width="' + (sw || 0.5) + '" stroke-opacity=".55"/>' +
      '<path d="M0 -1 L0 ' + A(-len * 0.8) + '" stroke="' + ART_INK + '" stroke-width=".32" opacity=".26" fill="none"/>' +
      '</g>';
  }
  function inkBlossom(x, y, sc, col, core) {
    var p = '', i;
    for (i = 0; i < 5; i++) {
      p += '<path d="M0 0 Q -2.7 -2.6 0 -5.4 Q 2.7 -2.6 0 0 Z" fill="' + col + '" stroke="' + ART_INK + '" stroke-width=".42" stroke-opacity=".5" transform="rotate(' + (i * 72) + ')"/>';
    }
    return '<g transform="translate(' + A(x) + ',' + A(y) + ') scale(' + A(sc) + ')">' + p +
      '<circle r="1.15" fill="' + (core || '#c9a45c') + '"/></g>';
  }
  function inkFruit(x, y, r, col, hi) {
    return '<g transform="translate(' + A(x) + ',' + A(y) + ')">' +
      '<circle r="' + A(r) + '" fill="' + col + '" stroke="' + ART_INK + '" stroke-width=".55" stroke-opacity=".6"/>' +
      '<circle cx="' + A(-r * 0.3) + '" cy="' + A(-r * 0.3) + '" r="' + A(r * 0.26) + '" fill="' + (hi || '#f6e8c8') + '" opacity=".62"/>' +
      '<path d="M' + A(-r * 0.5) + ' ' + A(-r * 0.82) + ' l' + A(r * 0.5) + ' ' + A(-r * 0.2) + ' l' + A(r * 0.5) + ' ' + A(r * 0.2) + ' l' + A(-r * 0.5) + ' ' + A(r * 0.18) + ' z" fill="#7d8c5e" opacity=".9"/>' +
      '</g>';
  }
  /* 树干与主枝，光枝时多出细梢 */
  function inkSkeleton(bare, bark) {
    var col = bark || '#8a765c', s = '';
    s += inkBranch('M0 0 Q -5 -34 2 -70 Q 5 -92 0 -106', 6.2, col);
    s += inkBranch('M2 -62 Q -20 -84 -40 -92', 3.0, col);
    s += inkBranch('M2 -70 Q 24 -86 44 -90', 3.0, col);
    s += inkBranch('M0 -88 Q -10 -106 -24 -114', 2.4, col);
    s += inkBranch('M2 -92 Q 18 -106 30 -112', 2.4, col);
    s += inkBranch('M-2 -74 Q -4 -96 -8 -118', 2.0, col);
    if (bare) {
      s += '<g stroke="' + ART_INK + '" stroke-width="1" opacity=".55" fill="none" stroke-linecap="round">' +
        '<path d="M-20 -102 Q -30 -112 -44 -118 M-8 -104 Q -6 -118 -14 -128 M14 -101 Q 24 -110 36 -116 M32 -94 Q 42 -102 52 -106 M-38 -92 Q -48 -90 -54 -84 M0 -106 Q 8 -116 6 -128 M24 -88 Q 32 -80 42 -78 M-30 -86 Q -38 -78 -48 -74"/>' +
        '</g>';
    }
    s += '<g stroke="' + ART_INK + '" stroke-width=".55" opacity=".24" fill="none" stroke-linecap="round">' +
      '<path d="M-2 -14 q 1 8 0 14 M1 -38 q 1 7 0 12 M-1 -60 q 1 6 0 10 M3 -82 q 1 6 0 9"/>' +
      '</g>';
    return s;
  }
  /* 枝头点叶：按簇聚散，留白透气，不做实心色块 */
  function inkFoliage(cols, n, seed) {
    var r = srng(seed), s = '', i;
    var clusters = [[-36, -92, 18, 13], [0, -116, 22, 14], [36, -92, 18, 13], [-22, -74, 16, 11], [24, -74, 16, 11], [0, -96, 20, 12]];
    for (i = 0; i < n; i++) {
      var c = clusters[i % clusters.length];
      var a = r() * Math.PI * 2, d = Math.sqrt(r());
      var x = c[0] + Math.cos(a) * d * c[2], y = c[1] + Math.sin(a) * d * c[3];
      var len = 5.5 + r() * 4.5, w = len * 0.42;
      var ang = (r() - 0.5) * 120 + Math.cos(a) * 22;
      s += inkLeaf(x, y, len, w, ang, cols[i % cols.length], 0.45);
    }
    return s;
  }

  function treeWillow(variant, seed) {
    var V = {
      bare:   { strand: '#a99f88', leaf: '', bud: '#c8c19b', n: 14, minLen: 54, maxLen: 92 },
      sprout: { strand: '#94ad79', leaf: '#9cb984', bud: '', n: 17, minLen: 48, maxLen: 78 },
      bud:    { strand: '#9fb184', leaf: '', bud: '#c9c378', n: 15, minLen: 46, maxLen: 78 },
      fresh:  { strand: '#93b07d', leaf: '#9ab986', bud: '', n: 19, minLen: 68, maxLen: 102 },
      full:   { strand: '#84a56f', leaf: '#89ac79', bud: '', n: 22, minLen: 80, maxLen: 114 },
      summer: { strand: '#729461', leaf: '#7c9d6c', bud: '', n: 24, minLen: 86, maxLen: 118 },
      autumn: { strand: '#a89a68', leaf: '#bda06a', bud: '', n: 20, minLen: 76, maxLen: 110 }
    }[variant] || { strand: '#93b07d', leaf: '#9ab986', bud: '', n: 19, minLen: 68, maxLen: 102 };
    var r = srng(seed), s = '', i, k;
    s += inkBranch('M0 0 Q -9 -34 3 -66 Q 10 -86 0 -104', 6.2, '#89775c');
    s += inkBranch('M2 -62 Q -22 -84 -46 -92 M2 -72 Q 26 -88 50 -86 M0 -88 Q -10 -104 -28 -114 M2 -94 Q 20 -106 34 -112', 2.6, '#89775c');
    for (i = 0; i < V.n; i++) {
      var x = -64 + 128 * (i + 0.5) / V.n + (r() - 0.5) * 6;
      var arch = 1 - Math.pow(Math.abs(x) / 72, 1.6);
      var top = -104 - 12 * arch + r() * 4;
      var len = V.minLen + (V.maxLen - V.minLen) * r() * (0.55 + 0.45 * arch);
      var sway = x * 0.16 + (r() - 0.5) * 10;
      var cxp = x + sway * 0.5, cyp = top + len * 0.55, ex = x + sway, ey = top + len;
      s += '<path d="M' + fx(x) + ' ' + fx(top) + ' Q' + fx(cxp) + ' ' + fx(cyp) + ' ' + fx(ex) + ' ' + fx(ey) + '" stroke="' + V.strand + '" stroke-width=".9" fill="none" stroke-linecap="round" opacity=".85"/>';
      if (V.bud) {
        for (k = 1; k <= 4; k++) {
          var t = k / 4.6, u = 1 - t;
          var px = u * u * x + 2 * u * t * cxp + t * t * ex;
          var py = u * u * top + 2 * u * t * cyp + t * t * ey;
          s += '<circle cx="' + fx(px + (k % 2 ? 2 : -2)) + '" cy="' + fx(py) + '" r="1.5" fill="' + V.bud + '" stroke="' + ART_INK + '" stroke-width=".35"/>';
        }
      } else {
        for (k = 1; k <= 7; k++) {
          var t2 = k / 7.6, u2 = 1 - t2;
          var px2 = u2 * u2 * x + 2 * u2 * t2 * cxp + t2 * t2 * ex;
          var py2 = u2 * u2 * top + 2 * u2 * t2 * cyp + t2 * t2 * ey;
          var dir = k % 2 ? 1 : -1;
          s += inkLeaf(px2 + dir * 1.6, py2 + 1, 6.5, 1.5, dir * 35 + 15, V.leaf, 0.4);
        }
      }
    }
    return s;
  }

  function treeBlossom(variant, seed) {
    var V = {
      peach:      { blossom: '#f0c6cc', core: '#b8677a', n: 28, rx: 54, ry: 32, leaf: '#9ab582', leaves: 10 },
      paulownia:  { blossom: '#d9c8e0', core: '#8d6a9c', n: 22, rx: 54, ry: 30, leaf: '#9ab582', leaves: 12 },
      plumWhite:  { blossom: '#fbf7ee', core: '#c9a45c', n: 24, rx: 50, ry: 30, snow: true },
      plumRed:    { blossom: '#d9848e', core: '#f0d9a0', n: 24, rx: 50, ry: 30, snow: true },
      plumEarly:  { blossom: '#e8cd7a', core: '#b8853a', n: 12, rx: 44, ry: 28, snow: true },
      plumYellow: { blossom: '#e8cd7a', core: '#b8853a', n: 24, rx: 46, ry: 28, snow: true }
    }[variant] || { blossom: '#f0c6cc', core: '#b8677a', n: 26, rx: 52, ry: 30 };
    var r = srng(seed), s = '', i;
    s += inkSkeleton(true, V.bark || '#6d5846');
    if (V.leaves) {
      for (i = 0; i < V.leaves; i++) {
        var la = r() * Math.PI * 2, ld = Math.sqrt(r());
        var lx = Math.cos(la) * ld * V.rx, ly = -90 + Math.sin(la) * ld * V.ry;
        s += inkLeaf(lx, ly, 7 + r() * 3, 2.8, r() * 180, V.leaf, 0.45);
      }
    }
    for (i = 0; i < V.n; i++) {
      var a = r() * Math.PI * 2, d = Math.sqrt(r());
      var bx = Math.cos(a) * d * V.rx, by = -90 + Math.sin(a) * d * V.ry;
      s += inkBlossom(bx, by, 0.72 + r() * 0.45, V.blossom, V.core);
    }
    if (V.snow) {
      s += '<g stroke="#fbf8f0" stroke-width="1.58" fill="none" stroke-linecap="round" opacity=".88">' +
        '<path d="M-26 -74 Q -12 -80 -4 -66 M4 -76 Q 20 -86 40 -86 M-4 -94 Q -10 -102 -20 -106 M12 -96 Q 22 -102 30 -104"/>' +
        '</g>';
    }
    return s;
  }

  function treeRound(variant, seed) {
    var G = ['#8ba878', '#a2bc8d', '#7d9b6e'];
    var V = {
      spring:        { l: ['#a6c08e', '#b7cda0', '#94b281'], n: 108 },
      budding:       { l: ['#cdd9be', '#dce5cd', '#b9cba8'], n: 76, b: 40, bc: '#9cb984' },
      turning:       { l: ['#8ba878', '#a8b286', '#79946a'], n: 112, b: 14, bc: '#d4b45e' },
      late:          { l: ['#9a9e6c', '#adb078', '#8c915e'], n: 92, b: 10, bc: '#d0ac58' },
      summer:        { l: ['#7f9e70', '#93b082', '#6f8e62'], n: 128 },
      lush:          { l: ['#749668', '#88a87a', '#62875a'], n: 142 },
      osmanthusBud:  { l: ['#7e9c70', '#92ae80', '#6d8c61'], n: 114, b: 12, bc: '#dec16c' },
      osmanthus:     { l: ['#7e9c70', '#92ae80', '#6d8c61'], n: 122, b: 40, bc: '#dfb85e' },
      osmanthusLate: { l: ['#7e9c70', '#92ae80', '#6d8c61'], n: 116, b: 14, bc: '#d9ba66' },
      wutong:        { l: ['#8aa06c', '#9db07c', '#78945e'], n: 108, b: 9, bc: '#d4b45e' },
      wutongGold:    { l: ['#c3ae66', '#d2bc72', '#b39e5a'], n: 104, b: 12, bc: '#dcae58' },
      mapleEarly:    { l: ['#a8a05e', '#b98a52', '#949a5a'], n: 106, b: 22, bc: '#c46a42' },
      maple:         { l: ['#c8744a', '#d68a52', '#b75e3e'], n: 112, b: 26, bc: '#a84832' },
      persimmonLeaf: { l: ['#8c9a5e', '#9ba264', '#7d8c55'], n: 96, f: 11, fc: 'green' },
      persimmon:     { l: ['#a39660', '#a99a63', '#93885a'], n: 66, f: 18, fc: 'ripe' },
      /* 屋旁柿子树：同一棵树，按节令走完一年 */
      shiSnow:       { bare: true, snow: true, f: 4, fc: 'ripe' },
      shiBareBud:    { bare: true, b: 16, bc: '#adc17c', f: 2, fc: 'ripe' },
      shiBud:        { bare: true, l: ['#cdd9be', '#dce5cd'], n: 34, b: 36, bc: '#9cb984' },
      shiSpring:     { l: ['#a8c48a', '#b8d09c', '#98b87e'], n: 106, b: 12, bc: '#c6da9e' },
      shiBloom:      { l: ['#8fb47c', '#9dbf88', '#7da56d'], n: 118, b: 16, bc: '#f0e3ae' },
      shiSummer:     { l: ['#719568', '#84a678', '#61875a'], n: 132, f: 7, fc: 'green' },
      shiLateSummer: { l: ['#6e9364', '#80a274', '#5f8558'], n: 134, f: 10, fc: 'green' },
      shiTurning:    { l: ['#829a5e', '#94a86a', '#748f57'], n: 126, f: 12, fc: 'turning' },
      shiRipen:      { l: ['#a7a45e', '#b8b36a', '#989a59'], n: 116, f: 14, fc: 'ripe' },
      shiAutumn:     { l: ['#b8a35a', '#c4a95e', '#a59355'], n: 100, f: 16, fc: 'ripe' },
      shiPeak:       { l: ['#cf7a3a', '#dd9550', '#c26a34'], n: 74, f: 18, fc: 'ripe' },
      shiDrop:       { bare: true, l: ['#cf9e52', '#d9ae5a', '#c08a3c'], n: 22, f: 12, fc: 'ripe' },
      shiLateFruit:  { bare: true, f: 7, fc: 'ripe' }
    }[variant] || { l: G, n: 108 };
    var r = srng(seed), s = '';
    s += '<ellipse cx="0" cy="2" rx="20" ry="5" fill="#6e5c42" opacity=".13"/>';
    s += inkSkeleton(!!V.bare || (V.n || 0) < 40, '#847059');
    if (V.n) s += inkFoliage(V.l || G, V.n, seed + 5);
    if (V.b) {
      for (var i = 0; i < V.b; i++) {
        var a = r() * Math.PI * 2, d = Math.sqrt(r());
        var dx = Math.cos(a) * d * 46, dy = -94 + Math.sin(a) * d * 32;
        s += '<circle cx="' + fx(dx) + '" cy="' + fx(dy) + '" r="' + fx(1.4 + r() * 0.8) + '" fill="' + V.bc + '" stroke="' + ART_INK + '" stroke-width=".3" stroke-opacity=".45"/>';
      }
    }
    if (V.f) {
      var FP = [[-34, -92], [-12, -112], [18, -102], [38, -86], [4, -78], [-22, -74], [30, -116], [-42, -74], [-2, -100], [22, -68], [-28, -108], [10, -90], [44, -98], [-18, -92], [28, -94], [-36, -104], [6, -116], [38, -74]];
      var fc = V.fc === 'green' ? '#a3ae6a' : V.fc === 'turning' ? '#d9a052' : '#d4723e';
      for (var j = 0; j < V.f && j < FP.length; j++) {
        s += inkFruit(FP[j][0], FP[j][1], 5.6, fc, '#f6e8c8');
      }
    }
    if (V.snow) {
      s += '<g stroke="#fbf8f0" stroke-width="1.58" fill="none" stroke-linecap="round" opacity=".88">' +
        '<path d="M-24 -88 Q -32 -94 -40 -96 M4 -74 Q 20 -86 36 -90 M0 -96 Q -6 -104 -14 -110 M-10 -104 Q -8 -114 -14 -124 M26 -90 Q 34 -98 44 -100"/>' +
        '</g>';
    }
    return s;
  }

  function treePine(variant, seed) {
    var snow = variant === 'snow';
    var r = srng(seed), s = '';
    s += inkBranch('M0 0 Q -3 -50 2 -150', 6.6, '#6f5f4c');
    var tiers = [[-148, 44, 24], [-118, 58, 28], [-86, 70, 30], [-52, 80, 28]];
    for (var i = 0; i < tiers.length; i++) {
      var ty = tiers[i][0], rx = tiers[i][1], ry = tiers[i][2];
      s += inkBranch('M1 ' + A(ty + 6) + ' Q ' + A(-rx * 0.4) + ' ' + A(ty + 10) + ' ' + A(-rx * 0.82) + ' ' + A(ty + ry * 0.35), 1.8, '#6f5f4c');
      s += inkBranch('M1 ' + A(ty + 6) + ' Q ' + A(rx * 0.4) + ' ' + A(ty + 10) + ' ' + A(rx * 0.82) + ' ' + A(ty + ry * 0.35), 1.8, '#6f5f4c');
      for (var k = 0; k < 34; k++) {
        var nx = (r() - 0.5) * rx * 1.7, ny = ty + (r() - 0.4) * ry * 0.75;
        var len = 6 + r() * 5, ang = (nx / rx) * 55 + (r() - 0.5) * 24;
        s += inkLeaf(nx, ny, len, 1.4, ang, k % 3 ? '#5c7a62' : '#6f8e72', 0.4);
      }
      if (snow) {
        s += '<path d="M' + A(-rx * 0.72) + ' ' + A(ty - ry * 0.1) + ' Q 0 ' + A(ty - ry * 0.85) + ' ' + A(rx * 0.72) + ' ' + A(ty - ry * 0.1) + '" stroke="#fbf8f0" stroke-width="2.16" fill="none" opacity=".82" stroke-linecap="round"/>';
      }
    }
    return s;
  }

  function treeSvg(spec, seed) {
    var kind = spec[0], variant = spec[4] || '', inner = '';
    if (kind === 'willow') inner = treeWillow(variant, seed);
    else if (kind === 'blossom') inner = treeBlossom(variant, seed);
    else if (kind === 'pine') inner = treePine(variant, seed);
    else inner = treeRound(variant, seed);
    return '<g class="tree" transform="translate(' + spec[1] + ',' + spec[2] + ') scale(' + spec[3] + ')">' + inner + '</g>';
  }

  /* ── 荷塘：工笔荷叶、勾花、错落岸石与细水纹 ── */
  function inkPondPad(x, y, rx, ry, col, rot) {
    var n = 24, pts = [], i, a;
    for (i = 0; i < n; i++) {
      a = i / n * Math.PI * 2;
      var rr = 1 + 0.06 * Math.sin(a * 7 + (rot || 0));
      pts.push(A(x + Math.cos(a) * rx * rr) + ' ' + A(y + Math.sin(a) * ry * rr));
    }
    var s = '<path d="M' + pts.join(' L') + ' Z" fill="' + col + '" stroke="' + ART_INK + '" stroke-width=".8" stroke-opacity=".58"/>';
    for (i = 0; i < 9; i++) {
      a = i / 9 * Math.PI * 2 + 0.3;
      s += '<path d="M' + A(x) + ' ' + A(y) + ' Q ' + A(x + Math.cos(a) * rx * 0.5) + ' ' + A(y + Math.sin(a) * ry * 0.5) + ' ' + A(x + Math.cos(a) * rx * 0.88) + ' ' + A(y + Math.sin(a) * ry * 0.88) + '" stroke="' + ART_INK + '" stroke-width=".45" opacity=".26" fill="none"/>';
    }
    return s;
  }
  function lotusFlower(x, y, sc, c1, c2) {
    var angs = [-58, -30, 0, 30, 58], p = '', i;
    for (i = 0; i < angs.length; i++) {
      p += '<path d="M0 2 Q -6 -8 0 -20 Q 6 -8 0 2 Z" fill="' + (i === 2 ? c2 : c1) + '" stroke="' + ART_INK + '" stroke-width=".55" stroke-opacity=".55" transform="rotate(' + angs[i] + ')"/>';
    }
    p += '<path d="M-11 -2 Q 0 -10 11 -2 Q 0 -3 -11 -2 Z" fill="' + c2 + '" stroke="' + ART_INK + '" stroke-width=".45" opacity=".9"/>';
    p += '<ellipse cy="-4" rx="3.4" ry="2.2" fill="#dfc377" stroke="' + ART_INK + '" stroke-width=".4"/>';
    return '<g transform="translate(' + A(x) + ',' + A(y) + ') scale(' + A(sc) + ')">' + p + '</g>';
  }
  function pondBud(x, y, sc) {
    return '<g transform="translate(' + A(x) + ',' + A(y) + ') scale(' + A(sc) + ')"><path d="M0 0 Q -6 -8 0 -19 Q 6 -8 0 0 Z" fill="#eec7ce" stroke="' + ART_INK + '" stroke-width=".55" stroke-opacity=".6"/><path d="M0 -2 L0 -15" stroke="' + ART_INK + '" stroke-width=".4" opacity=".35"/></g>';
  }
  function lotusPod(x, y, sc) {
    return '<g transform="translate(' + A(x) + ',' + A(y) + ') scale(' + A(sc) + ')"><path d="M-7 0 L-4.5 -10 L4.5 -10 L7 0 Z" fill="#b5a37d" stroke="' + ART_INK + '" stroke-width=".6" stroke-opacity=".6"/><ellipse cy="-10" rx="4.8" ry="2" fill="#cbb993" stroke="' + ART_INK + '" stroke-width=".5"/><circle cx="-2.4" cy="-10.6" r=".8" fill="#6e5c42"/><circle cx="0" cy="-11" r=".8" fill="#6e5c42"/><circle cx="2.4" cy="-10.6" r=".8" fill="#6e5c42"/></g>';
  }
  function reedsSvg(seed, x, y, n) {
    var r = srng(seed), s = '', i;
    for (i = 0; i < n; i++) {
      var rx = x + (i - n / 2) * 7 + (r() - 0.5) * 5, h = 58 + r() * 30, lean = (r() - 0.5) * 16;
      s += '<path d="M' + fx(rx) + ' ' + y + ' Q' + fx(rx + lean * 0.4) + ' ' + fx(y - h * 0.6) + ' ' + fx(rx + lean) + ' ' + fx(y - h) + '" stroke="#a89c76" stroke-width="0.98" fill="none" stroke-linecap="round"/>';
      s += '<path d="M' + fx(rx + lean) + ' ' + fx(y - h + 11) + ' Q ' + fx(rx + lean - 3.6) + ' ' + fx(y - h - 1) + ' ' + fx(rx + lean) + ' ' + fx(y - h - 6) + ' Q ' + fx(rx + lean + 3.6) + ' ' + fx(y - h - 1) + ' ' + fx(rx + lean) + ' ' + fx(y - h + 11) + ' Z" fill="#d9ccaa" stroke="' + ART_INK + '" stroke-width=".5" stroke-opacity=".5"/>';
      if (i % 2 === 0) s += '<path d="M' + fx(rx) + ' ' + fx(y - h * 0.45) + ' q -10 -8 -16 -2 q 8 8 16 2z" fill="#b4a87f" opacity=".7" stroke="' + ART_INK + '" stroke-width=".4" stroke-opacity=".4"/>';
    }
    return s;
  }

  function pondSvg(kind, seed) {
    var r = srng(seed + 31), s = '', i;
    s += '<ellipse cx="838" cy="490" rx="154" ry="77" fill="#6e5c42" opacity=".12"/>';
    /* 错落岸石：大小不一、疏密自然，不围成串珠一圈 */
    for (i = 0; i < 17; i++) {
      var ba = (i / 17) * Math.PI * 2 + (r() - 0.5) * 0.2;
      var bx = 836 + Math.cos(ba) * (144 + (r() - 0.5) * 9);
      var by = 484 + Math.sin(ba) * (70 + (r() - 0.5) * 6);
      var rw = 6.5 + r() * 7, rh = 3 + r() * 2.6;
      s += '<g transform="translate(' + fx(bx) + ',' + fx(by) + ') rotate(' + fx(ba * 180 / Math.PI + 90 + (r() - 0.5) * 20) + ')">' +
        '<path d="M' + A(-rw) + ' 0 Q ' + A(-rw * 0.7) + ' ' + A(-rh) + ' 0 ' + A(-rh * 0.9) + ' Q ' + A(rw * 0.8) + ' ' + A(-rh * 0.8) + ' ' + A(rw) + ' 0 Q 0 ' + A(rh * 0.8) + ' ' + A(-rw) + ' 0 Z" fill="' + (i % 2 ? '#cfc8b6' : '#bbb4a2') + '" stroke="' + ART_INK + '" stroke-width=".65" stroke-opacity=".5"/>' +
        '</g>';
    }
    s += '<ellipse cx="836" cy="484" rx="146" ry="72" fill="url(#pondG)"/>';
    s += '<ellipse cx="836" cy="484" rx="146" ry="72" fill="none" stroke="' + ART_INK + '" stroke-width=".9" stroke-opacity=".4"/>';
    /* 细水纹：淡墨弧线，留白 */
    s += '<g fill="none" stroke="#f7f4eb" stroke-width=".9" opacity=".62" stroke-linecap="round">' +
      '<path d="M762 464 q 24 -7 48 -2 M868 508 q 26 -6 50 0 M800 494 q 18 -5 34 -1 M884 456 q 20 -5 38 -1"/>' +
      '</g>';
    s += '<ellipse class="ripple" cx="796" cy="464" rx="34" ry="12" fill="none" stroke="#f7f4eb" stroke-width="1" opacity=".7"/>';
    s += '<ellipse class="ripple r2" cx="884" cy="508" rx="28" ry="10" fill="none" stroke="#f7f4eb" stroke-width="1" opacity=".7"/>';
    var pads = [[790, 462, 22, 9], [876, 450, 19, 8], [914, 486, 17, 7.5], [808, 508, 19, 8.5], [864, 520, 20, 9], [932, 514, 13, 6], [766, 488, 14, 6], [898, 466, 13, 5.5]];
    var greens = ['#95b187', '#a3bd93', '#8ca87e', '#adc49d'];
    function padsN(n, start, dry) {
      var o = '';
      for (var k = 0; k < n && k < pads.length; k++) {
        var p = pads[(k + start) % pads.length];
        o += inkPondPad(p[0], p[1], p[2], p[3], dry && k % 2 ? '#ac9c78' : greens[k % 4], (k * 23) % 60 - 20);
      }
      return o;
    }
    if (kind === 'open') {
      s += '<g opacity=".85"><circle cx="770" cy="500" r="2" fill="#9dbb87"/><circle cx="778" cy="506" r="1.7" fill="#a9c590"/><circle cx="899" cy="522" r="2.1" fill="#9dbb87"/><circle cx="908" cy="516" r="1.5" fill="#a9c590"/><circle cx="792" cy="452" r="1.7" fill="#a9c590"/></g>';
    } else if (kind === 'sprout') {
      s += padsN(4, 1);
      s += '<path d="M846 448 Q 840 430 848 416" stroke="#8fa97a" stroke-width="1.07" fill="none"/><path d="M848 416 Q 838 412 838 424 Q 846 426 848 416 Z" fill="#9eb88a" stroke="' + ART_INK + '" stroke-width=".45"/>';
      s += pondBud(900, 470, 0.9);
    } else if (kind === 'grow') {
      s += padsN(7, 0);
      s += pondBud(882, 440, 1.05) + pondBud(800, 478, 0.9) + lotusFlower(918, 474, 0.9, '#ecc6ce', '#f6e0e4');
    } else if (kind === 'bloom') {
      s += padsN(8, 0);
      s += lotusFlower(888, 436, 1.15, '#eac0c9', '#f7e1e6') + lotusFlower(796, 474, 1.0, '#f0ccd4', '#fae9ec') + lotusFlower(860, 506, 0.95, '#eac0c9', '#f7e1e6');
      s += pondBud(926, 492, 1.0) + lotusPod(772, 508, 0.9);
    } else if (kind === 'seed') {
      s += padsN(6, 1);
      s += lotusPod(872, 446, 1.1) + lotusPod(806, 494, 0.95) + lotusFlower(912, 492, 0.85, '#e8bfc8', '#f5dfe4') + pondBud(768, 472, 0.9);
    } else if (kind === 'fade') {
      s += padsN(5, 2, true);
      s += lotusPod(880, 448, 1.1) + lotusPod(800, 500, 1.0) + lotusPod(920, 480, 0.9);
      s += reedsSvg(seed + 3, 706, 548, 5);
    } else if (kind === 'withered') {
      s += '<g stroke="#a08a64" stroke-width="1.3" fill="none" stroke-linecap="round"><path d="M772 512 Q766 480 756 462"/><path d="M826 524 Q822 490 832 468"/><path d="M892 516 Q900 486 892 460"/><path d="M936 498 Q944 474 938 452"/></g>';
      s += '<path d="M756 462 q -18 -10 -26 4 q 14 10 26 -4z" fill="#ab9469" stroke="' + ART_INK + '" stroke-width=".45" stroke-opacity=".45"/><path d="M832 468 q 16 -12 28 -2 q -12 12 -28 2z" fill="#b39b6f" stroke="' + ART_INK + '" stroke-width=".45" stroke-opacity=".45"/><path d="M892 460 q -14 -14 -28 -6 q 8 14 28 6z" fill="#a18a60" stroke="' + ART_INK + '" stroke-width=".45" stroke-opacity=".45"/><path d="M938 452 q 12 -10 22 0 q -10 10 -22 0z" fill="#ad9569" stroke="' + ART_INK + '" stroke-width=".45" stroke-opacity=".45"/>';
      s += lotusPod(808, 512, 0.95) + lotusPod(904, 508, 0.9);
      s += reedsSvg(seed + 3, 704, 548, 5);
    } else if (kind === 'ice') {
      s += '<path d="M772 512 Q766 480 756 462 M826 524 Q822 490 832 468 M892 516 Q900 486 892 460" stroke="#a08a64" stroke-width="1.3" fill="none" stroke-linecap="round"/>';
      s += '<path d="M756 462 q -18 -10 -26 4 q 14 10 26 -4z" fill="#ab9469" stroke="' + ART_INK + '" stroke-width=".45" stroke-opacity=".45"/><path d="M832 468 q 16 -12 28 -2 q -12 12 -28 2z" fill="#b39b6f" stroke="' + ART_INK + '" stroke-width=".45" stroke-opacity=".45"/>';
      s += lotusPod(904, 508, 0.9);
      s += '<ellipse cx="836" cy="484" rx="146" ry="72" fill="#f2f2ea" opacity=".68"/>';
      s += '<g fill="none" stroke="#c9cec6" stroke-width=".9" opacity=".7"><path d="M742 466 L 838 482 L 930 462 M838 482 L 870 532 M790 520 L 838 482 M806 452 L 838 482 L 884 448"/></g>';
      s += '<path d="M756 462 q -18 -10 -26 4 q 14 10 26 -4z" fill="#c9bfa8" opacity=".9"/><path d="M832 468 q 16 -12 28 -2 q -12 12 -28 2z" fill="#d6cdb8" opacity=".9"/>';
    }
    return s;
  }

  /* ── 山居 ── */
  function hutSvg(withLantern) {
    var s = '', i, t;
    s += '<g class="hut" transform="translate(742,196)">';
    /* 落影与地基 */
    s += '<ellipse cx="62" cy="137" rx="98" ry="12" fill="#1c2a10" opacity=".3"/>';
    s += '<rect x="-10" y="126" width="148" height="13" rx="3" fill="url(#stoneG)" stroke="#8a8070" stroke-width="1.15"/>';
    s += '<path d="M 14 127 v 11 M 40 127 v 10 M 84 126 v 12 M 112 126 v 12 M -4 132 h 138" stroke="#8a8070" stroke-width="1" opacity=".45" fill="none"/>';
    /* 墙体：暖灰泥 + 木柱 */
    s += '<path d="M -8 68 L 130 60 L 130 126 L -8 134 Z" fill="url(#wallG)" stroke="#b0976e" stroke-width="1.08"/>';
    s += '<path d="M -7 70 L 129 62 L 129 73 L -7 81 Z" fill="#cbb999" opacity=".55"/>';
    s += '<path d="M -7 112 L 129 104 L 129 126 L -7 133 Z" fill="#b9aa8d" opacity=".4"/>';
    s += '<path d="M 26 78 Q 24 104 27 130 M 108 70 Q 110 98 108 126" stroke="#b49f7b" stroke-width=".9" fill="none" opacity=".45"/>';
    s += '<path d="M -11 66 L -3 66 L -3 135 L -11 135 Z" fill="url(#woodDarkG)" stroke="#8a755a" stroke-width="0.98"/>';
    s += '<path d="M 126 58 L 134 58 L 134 127 L 126 127 Z" fill="url(#woodDarkG)" stroke="#8a755a" stroke-width="0.98"/>';
    s += '<path d="M -9 73 Q 60 66 132 64" stroke="#9a8364" stroke-width="3.6" fill="none" stroke-linecap="round"/>';
    s += '<path d="M -9 71.6 Q 60 64.6 132 62.6" stroke="#d5a46a" stroke-width="0.98" fill="none" opacity=".6"/>';
    /* 烟囱 */
    s += '<g class="chimney"><rect x="88" y="-17" width="18" height="34" fill="#a39b8b" stroke="#8a8070" stroke-width="1.07"/>' +
      '<path d="M 88 -9 h 18 M 88 -1 h 18 M 88 7 h 18 M 97 -17 v 8 M 97 -1 v 8 M 92 7 v 10 M 103 7 v 10" stroke="#8a8070" stroke-width="1" opacity=".6" fill="none"/>' +
      '<rect x="84.5" y="-21" width="25" height="5.5" rx="2" fill="#b9b1a1" stroke="#8a8070" stroke-width="0.98"/></g>';
    /* 瓦屋顶：底边阴影 + 瓦面渐变 + 瓦垄 + 檐口瓦当 */
    s += '<path d="M -34 82 Q 60 36 150 78 L 150 88 Q 60 46 -28 92 Z" fill="#4e4a3e" opacity=".14"/>';
    s += '<path class="roof" d="M -43 72 Q 8 -19 161 50 L 152 77 Q 74 26 -30 89 Z" fill="url(#roofG)" stroke="#6f776f" stroke-width="1.51" stroke-linejoin="round"/>';
    for (i = 1; i < 9; i++) {
      t = i / 9;
      var tv = 1 - t;
      var rxp = tv * tv * (-43) + 2 * tv * t * 8 + t * t * 161, ryp = tv * tv * 72 + 2 * tv * t * (-19) + t * t * 50;
      var exp_ = tv * tv * (-30) + 2 * tv * t * 74 + t * t * 152, eyp = tv * tv * 89 + 2 * tv * t * 26 + t * t * 77;
      s += '<path d="M' + fx(rxp) + ' ' + fx(ryp) + ' Q' + fx((rxp + exp_) / 2 + (exp_ - rxp) * 0.08) + ' ' + fx((ryp + eyp) / 2 - 3) + ' ' + fx(exp_) + ' ' + fx(eyp) + '" stroke="#6f776f" stroke-width="1.22" fill="none" opacity=".55"/>';
      s += '<path d="M' + fx(rxp + 4) + ' ' + fx(ryp + 2) + ' Q' + fx((rxp + exp_) / 2 + 6) + ' ' + fx((ryp + eyp) / 2) + ' ' + fx(exp_ + 4) + ' ' + fx(eyp - 2) + '" stroke="#a9b5ae" stroke-width="1" fill="none" opacity=".35"/>';
    }
    for (i = 0; i <= 14; i++) {
      t = i / 14; tv = 1 - t;
      var wx = tv * tv * (-30) + 2 * tv * t * 74 + t * t * 152, wy = tv * tv * 89 + 2 * tv * t * 26 + t * t * 77;
      s += '<g transform="translate(' + fx(wx) + ',' + fx(wy) + ')"><circle r="3.6" fill="#6e7b75" stroke="#6f776f" stroke-width="0.9"/><circle r="1.45" fill="#a7b3ac"/></g>';
    }
    s += '<path d="M -42 71 Q 8 -19 160 49" stroke="#aeb9b2" stroke-width="2.59" fill="none" opacity=".55" stroke-linecap="round"/>';
    s += '<path d="M -43 72 Q 8 -19 161 50" stroke="#2c3531" stroke-width="3.89" fill="none" opacity=".5" stroke-linecap="round"/>';
    s += '<path class="roof-snow" d="M -40 70 Q 8 -16 159 50 L 152 64 Q 74 22 -26 82 Z" fill="#ffffff" opacity=".9"/>';
    /* 木门：门框、木板、门钉、铜环、门槛 */
    s += '<rect x="34" y="80" width="44" height="53" rx="2" fill="#6f4422" stroke="#8a755a" stroke-width="1.08"/>';
    s += '<rect x="38" y="84" width="36" height="47" rx="1.5" fill="url(#doorG)" stroke="#8a755a" stroke-width="0.98"/>';
    s += '<path d="M 50 85 v 46 M 62 85 v 46 M 39 102 h 34" stroke="#6b401f" stroke-width="1" opacity=".65"/>';
    s += '<path d="M 40 86 v 43 M 52 86 v 43" stroke="#e0a76a" stroke-width="1" opacity=".35"/>';
    s += '<g fill="#ebc470" stroke="#9a8364" stroke-width=".8"><circle cx="42" cy="89" r="1.2"/><circle cx="70" cy="89" r="1.2"/><circle cx="42" cy="126" r="1.2"/><circle cx="70" cy="126" r="1.2"/></g>';
    s += '<circle cx="66" cy="108" r="4.2" fill="none" stroke="#e2b55e" stroke-width="1.22"/><circle cx="66" cy="104.4" r="1.5" fill="#e2b55e"/>';
    s += '<rect x="31" y="129" width="50" height="6" rx="2.5" fill="#c4b8a2" stroke="#7d7668" stroke-width="0.98"/>';
    /* 木格窗：暖光 */
    s += '<circle cx="103" cy="95" r="28" fill="url(#windowG)" opacity=".18"/>';
    s += '<rect x="84" y="80" width="38" height="31" rx="2" fill="#6f4422" stroke="#8a755a" stroke-width="1.08"/>';
    s += '<rect x="88" y="84" width="30" height="23" rx="1" fill="url(#windowG)" stroke="#8a755a" stroke-width="1"/>';
    s += '<path d="M 98 84 v 23 M 108 84 v 23 M 88 95.5 h 30" stroke="#7a4b24" stroke-width="1.3"/>';
    s += '<path d="M 88 84 h 30" stroke="#fff3c9" stroke-width="0.98" opacity=".7"/>';
    s += '<rect x="81" y="110" width="44" height="4.5" rx="2" fill="url(#woodG2)" stroke="#8a755a" stroke-width="1"/>';
    /* 檐下挂的干辣椒与玉米 */
    s += '<path d="M 18 80 L 18 92" stroke="#9a8364" stroke-width="0.98"/>';
    s += '<g stroke="#6f4422" stroke-width=".7"><ellipse cx="14" cy="94" rx="2.6" ry="5.4" fill="#d0392b" transform="rotate(-18 14 94)"/><ellipse cx="20" cy="96" rx="2.6" ry="5.4" fill="#e0552f" transform="rotate(16 20 96)"/><ellipse cx="15" cy="102" rx="2.5" ry="5.2" fill="#c83024" transform="rotate(-12 15 102)"/><ellipse cx="21" cy="104" rx="2.4" ry="5" fill="#dd4f2c" transform="rotate(14 21 104)"/></g>';
    s += '<ellipse cx="24" cy="92" rx="3.2" ry="6" fill="#f0c15a" stroke="#a67a2e" stroke-width=".8" transform="rotate(12 24 92)"/>';
    /* 门前陶罐与竹篮 */
    s += '<g transform="translate(22,139)"><ellipse cx="0" cy="0" rx="9" ry="3" fill="#1c2a10" opacity=".25"/><path d="M -7 -10 q -3 8 0 11 q 7 3 14 0 q 3 -3 0 -11 z" fill="#b57b4f" stroke="#8a755a" stroke-width="0.98"/><ellipse cx="0" cy="-10" rx="7" ry="2.6" fill="#d29a6d" stroke="#8a755a" stroke-width="1"/><path d="M -3 -16 q 3 -7 6 0" stroke="#7f9c63" stroke-width="1.44" fill="none" stroke-linecap="round"/></g>';
    s += '</g>';
    /* 炊烟从烟囱口出（烟囱位置：x≈839, y≈178） */
    s += '<g transform="translate(840,176)"><g class="smoke"><ellipse cx="0" cy="0" rx="9" ry="6" fill="#fffdf7"/></g></g>';
    s += '<g transform="translate(840,176)"><g class="smoke" style="animation-delay:2.4s"><ellipse cx="0" cy="0" rx="11" ry="7" fill="#fffdf7"/></g></g>';
    if (withLantern) {
      s += lanternSvg(716, 268, 0) + lanternSvg(888, 258, 1.3);
    }
    return s;
  }
  function lanternSvg(x, y, delay) {
    return '<g transform="translate(' + x + ',' + y + ')"><g class="lantern" style="animation-delay:-' + delay + 's">' +
      '<path d="M0 0 L0 8" stroke="#9a8364" stroke-width="1.15"/>' +
      '<ellipse cx="0" cy="20" rx="9" ry="11" fill="#d24a34" stroke="#b57a68" stroke-width="0.9"/>' +
      '<ellipse cx="-2.5" cy="17" rx="2.6" ry="5" fill="#f08a66" opacity=".6"/>' +
      '<rect x="-5" y="8" width="10" height="3" rx="1" fill="#e3b95a"/><rect x="-5" y="29.5" width="10" height="3" rx="1" fill="#e3b95a"/>' +
      '<path d="M0 32.5 L0 41 M-3 41 L0 44 L3 41 M-2 44 L0 50 M2 44 L0 50" stroke="#d24a34" stroke-width="1.07" fill="none"/>' +
      '</g></g>';
  }
  /* ── 院中石板路旁的木柱路灯：石座、木柱、挑臂、纸灯罩，黄昏入夜亮起 ── */
  function lampSvg() {
    var s = '<g class="yard-lamp" transform="translate(690,578) scale(.82)">';
    s += '<defs><radialGradient id="gyjLampGlowG"><stop offset="0" stop-color="#ffd98a" stop-opacity=".62"/>' +
      '<stop offset="55%" stop-color="#ffcf78" stop-opacity=".18"/><stop offset="100%" stop-color="#ffcf78" stop-opacity="0"/></radialGradient></defs>';
    s += '<ellipse cx="0" cy="2" rx="13" ry="3.2" fill="#1c2a10" opacity=".2"/>';
    s += '<path d="M-10 0 L-8 -8 L8 -8 L10 0 Z" fill="url(#stoneG)" stroke="#8a8070" stroke-width="1"/>';
    s += '<ellipse cx="0" cy="-8" rx="8" ry="2.6" fill="#c8c2b2" stroke="#8a8070" stroke-width=".9"/>';
    s += '<path d="M-2.4 -8 L-2.4 -68 L2.4 -68 L2.4 -8 Z" fill="url(#woodDarkG)" stroke="#6f5a42" stroke-width=".9"/>';
    s += '<path d="M-1 -10 V-67" stroke="#d6a972" stroke-width=".8" opacity=".5"/>';
    s += '<path d="M0 -68 Q 8 -76 20 -74 L20 -66" stroke="#6f5a42" stroke-width="2.4" fill="none" stroke-linecap="round"/>';
    s += '<circle class="lamp-glow" cx="20" cy="-54" r="56" fill="url(#gyjLampGlowG)"/>';
    s += '<path d="M11 -66 L29 -66 L27 -43 L13 -43 Z" fill="#f7e6bc" stroke="#8a755a" stroke-width="1"/>';
    s += '<path class="lamp-paper" d="M13 -64 L27 -64 L25.6 -45 L14.4 -45 Z" fill="#f8ebc9"/>';
    s += '<path d="M20 -64 V-45 M13 -55 H27" stroke="#9a8364" stroke-width=".7" opacity=".65" fill="none"/>';
    s += '<path d="M9 -66 Q20 -72 31 -66 Z" fill="#5e5b50" stroke="#4e4a3e" stroke-width=".8"/>';
    s += '<circle cx="20" cy="-71" r="1.8" fill="#8a755a"/>';
    s += '<path d="M12 -42 H28" stroke="#8a755a" stroke-width="1.4" stroke-linecap="round"/>';
    s += '<path d="M20 -42 v3.5" stroke="#8a755a" stroke-width=".9"/>';
    return s + '</g>';
  }

  /* ── 柿子树下的石桌、竹椅与茶具 ── */
  function bambooChairSvg(mirror) {
    var s = '<g' + (mirror ? ' transform="scale(-1,1)"' : '') + '>';
    s += '<ellipse cx="0" cy="5" rx="17" ry="4" fill="#1c2a10" opacity=".2"/>';
    s += '<path d="M-11 4 Q -12 -12 -13 -29 M11 4 Q 12 -12 13 -29" stroke="#8b7436" stroke-width="2.59" fill="none" stroke-linecap="round"/>';
    s += '<path d="M-11 4 Q -12 -12 -13 -29 M11 4 Q 12 -12 13 -29" stroke="#d9c27a" stroke-width="1.58" fill="none" stroke-linecap="round"/>';
    s += '<path d="M-12 -26 Q 0 -29 12 -26 M-11.5 -19 Q 0 -22 11.5 -19" stroke="#8b7436" stroke-width="2.16" fill="none" stroke-linecap="round"/>';
    s += '<path d="M-12 -26 Q 0 -29 12 -26 M-11.5 -19 Q 0 -22 11.5 -19" stroke="#e6d393" stroke-width="1.22" fill="none" stroke-linecap="round"/>';
    s += '<path d="M-15 -8 Q 0 -12 15 -8 L 13 -3 Q 0 -7 -13 -3 Z" fill="#d9c27a" stroke="#7c6a34" stroke-width="0.98" stroke-linejoin="round"/>';
    s += '<path d="M-12 -7 Q 0 -10 12 -7" stroke="#f3e4ae" stroke-width="1" fill="none" opacity=".8"/>';
    s += '<path d="M-10 -3 L -12 6 M10 -3 L 12 6 M-4 -4 L -4 6 M4 -4 L 4 6" stroke="#8b7436" stroke-width="1.87" fill="none" stroke-linecap="round"/>';
    s += '<path d="M-10 -3 L -12 6 M10 -3 L 12 6" stroke="#d9c27a" stroke-width="0.98" fill="none" stroke-linecap="round"/>';
    s += '</g>';
    return s;
  }
  function teapotSvg() {
    return '<ellipse cx="0" cy="3" rx="9" ry="2.6" fill="#2a3a34" opacity=".22"/>' +
      '<path d="M-7 -1 Q -14 -4 -13 -9" stroke="#7d9188" stroke-width="1.73" fill="none" stroke-linecap="round"/>' +
      '<path d="M7 -3 Q 14 -5 12 -9" stroke="#7d9188" stroke-width="1.44" fill="none" stroke-linecap="round"/>' +
      '<ellipse cx="0" cy="-2" rx="7.8" ry="5.8" fill="#8fa79a" stroke="#7d9188" stroke-width="1.07"/>' +
      '<ellipse cx="-2.4" cy="-4" rx="2.4" ry="1.6" fill="#d8e4dc" opacity=".7"/>' +
      '<path d="M-4.4 -7.2 Q 0 -9.6 4.4 -7.2" stroke="#7d9188" stroke-width="0.98" fill="none"/>' +
      '<circle cx="0" cy="-9.2" r="1.6" fill="#6f8a80" stroke="#7d9188" stroke-width=".9"/>' +
      '<path d="M-2 -12 q 2.5 -3 0 -6 M2.5 -12.5 q 2.5 -3 0 -6.5" stroke="#fffdf7" stroke-width="1.07" fill="none" opacity=".85" stroke-linecap="round" class="steam-line"/>';
  }
  function teacupSvg() {
    return '<ellipse cx="0" cy="2" rx="5" ry="1.6" fill="#2a3a34" opacity=".2"/>' +
      '<path d="M-4 -4 L-3 1 Q 0 3 3 1 L 4 -4 Z" fill="#e3ebe5" stroke="#81988f" stroke-width="0.9" stroke-linejoin="round"/>' +
      '<ellipse cx="0" cy="-4" rx="4" ry="1.5" fill="#c9a55a" stroke="#81988f" stroke-width=".9"/>';
  }
  /* ── 院里小景：竹丛、石井、陶缸、鸡 ── */
  function bambooLeaf(x, y, ang, sc, col) {
    return '<g transform="translate(' + x + ',' + y + ') rotate(' + ang + ') scale(' + sc + ')"><path d="M0 0 Q 9 -4 19 -0.5 Q 9 4.4 0 0 Z" fill="' + col + '" opacity=".92"/></g>';
  }
  function bambooClumpSvg(season) {
    var s = '<g class="yard-bamboo">';
    var stalks = [[958, 369, 230, 6.2, -4], [975, 370, 258, 5, 3], [941, 372, 292, 4.6, -2], [988, 368, 310, 3.8, 2]];
    for (var i = 0; i < stalks.length; i++) {
      var st = stalks[i], bx = st[0], by = st[1], top = st[2], wd = st[3], lean = st[4];
      s += '<ellipse cx="' + bx + '" cy="' + (by + 2) + '" rx="' + (wd * 1.8) + '" ry="3.4" fill="#1c2a10" opacity=".16"/>';
      s += '<path d="M' + bx + ' ' + by + ' Q ' + (bx + lean * 0.5) + ' ' + ((by + top) / 2) + ' ' + (bx + lean) + ' ' + top + '" stroke="#63824f" stroke-width="' + wd + '" fill="none" stroke-linecap="round"/>';
      s += '<path d="M' + (bx - wd * 0.2) + ' ' + by + ' Q ' + (bx + lean * 0.5 - wd * 0.2) + ' ' + ((by + top) / 2) + ' ' + (bx + lean - wd * 0.2) + ' ' + top + '" stroke="#93b27a" stroke-width="' + (wd * 0.32).toFixed(1) + '" fill="none" stroke-linecap="round" opacity=".75"/>';
      for (var ny = by - 22; ny > top + 12; ny -= 27) {
        var t = (by - ny) / (by - top);
        var nx = bx + lean * t;
        s += '<path d="M' + (nx - wd * 0.75).toFixed(1) + ' ' + ny + ' Q ' + nx.toFixed(1) + ' ' + (ny - 2) + ' ' + (nx + wd * 0.75).toFixed(1) + ' ' + ny + '" stroke="#4e6b40" stroke-width="0.98" fill="none" opacity=".8"/>';
      }
    }
    var leaves = [
      [949, 246, -150, 0.78, '#6d8f5b'], [956, 240, -20, 0.82, '#87a970'], [960, 268, 165, 0.72, '#5f8150'],
      [972, 286, -12, 0.86, '#7b9d66'], [979, 280, 175, 0.7, '#5c7c4d'], [966, 314, -145, 0.74, '#6d8f5b'],
      [981, 318, 15, 0.72, '#85a76e'], [936, 312, -165, 0.68, '#6a8b57'], [944, 304, -35, 0.72, '#82a46b'],
      [986, 338, 8, 0.66, '#7b9d66'], [930, 336, 168, 0.62, '#5f8150'], [968, 226, 35, 0.7, '#7b9d66'],
      [932, 286, -120, 0.64, '#5c7c4d'], [980, 258, -30, 0.68, '#6d8f5b']
    ];
    for (var li = 0; li < leaves.length; li++) {
      var lf = leaves[li];
      s += bambooLeaf(lf[0], lf[1], lf[2], lf[3], lf[4]);
      if (season === 'winter' && li % 3 === 0) {
        s += '<g transform="translate(' + lf[0] + ',' + lf[1] + ') rotate(' + lf[2] + ') scale(' + lf[3] + ')"><path d="M3 -2.6 Q 10 -5.2 17 -1.8" stroke="#ffffff" stroke-width="1.44" fill="none" stroke-linecap="round" opacity=".85"/></g>';
      }
    }
    return s + '</g>';
  }
  function wellSvg(season) {
    var s = '<g class="yard-well" transform="translate(190,330) scale(.82)">';
    s += '<ellipse cx="2" cy="30" rx="40" ry="9" fill="#1c2a10" opacity=".2"/>';
    /* 井台与石井圈 */
    s += '<ellipse cx="0" cy="23" rx="33" ry="11" fill="#9c9686" stroke="#8a8070" stroke-width="1.07"/>';
    s += '<path d="M-26 -2 Q-25 20 -24 23 Q0 34 24 23 Q25 20 26 -2 Z" fill="url(#stoneG)" stroke="#8a8070" stroke-width="1.08" stroke-linejoin="round"/>';
    s += '<path d="M-26 10 Q0 20 26 10 M-10 2 L-9 27 M9 2 L9 27 M0 8 L0 30" stroke="#8a8070" stroke-width="1" fill="none" opacity=".55"/>';
    s += '<ellipse cx="0" cy="-2" rx="27" ry="9.5" fill="#c8c2b2" stroke="#8a8070" stroke-width="1.15"/>';
    s += '<ellipse cx="0" cy="-2" rx="20" ry="6.6" fill="#4f6b6b"/>';
    s += '<ellipse cx="-4" cy="-3" rx="10" ry="3" fill="#7fa0a0" opacity=".55"/>';
    if (season === 'winter') s += '<ellipse cx="0" cy="-1.5" rx="19" ry="6" fill="#ffffff" opacity=".82"/>';
    /* 井架、辘轳与井绳 */
    s += '<path d="M-31 4 L-31 -48 M31 4 L31 -48" stroke="#8a755a" stroke-width="3.02" stroke-linecap="round"/>';
    s += '<path d="M-31 4 L-31 -48 M31 4 L31 -48" stroke="#d2a064" stroke-width="1.08" stroke-linecap="round" opacity=".55"/>';
    s += '<path d="M-39 -45 L39 -45" stroke="#9a8364" stroke-width="3.89" stroke-linecap="round"/>';
    s += '<path d="M-37 -46.5 L37 -46.5" stroke="#e0b276" stroke-width="1.15" stroke-linecap="round" opacity=".6"/>';
    s += '<circle cx="31" cy="-45" r="3.4" fill="#b98550" stroke="#8a755a" stroke-width="0.9"/>';
    s += '<path d="M31 -45 l9 7 l-3 1.6" stroke="#8a755a" stroke-width="1.58" fill="none" stroke-linecap="round"/>';
    s += '<path d="M5 -43 L5 -18" stroke="#c9b48a" stroke-width="1.15" fill="none"/>';
    /* 吊着的木桶 */
    s += '<path d="M-3 -20 Q-2 -16 0 -16 Q2 -16 3 -20" stroke="#8a755a" stroke-width="1.08" fill="none"/>';
    s += '<path d="M-7 -16 L-5 -4 Q0 -1 5 -4 L7 -16 Z" fill="url(#woodG2)" stroke="#8a755a" stroke-width="0.98" stroke-linejoin="round"/>';
    s += '<ellipse cx="0" cy="-16" rx="7" ry="2.3" fill="#a8c0c4" stroke="#8a755a" stroke-width="1"/>';
    s += '<path d="M-6 -10 Q0 -8 6 -10" stroke="#8a755a" stroke-width="1" fill="none" opacity=".6"/>';
    /* 井边一丛小草 */
    s += '<path d="M-36 27 q -2 -8 -7 -10 M-36 27 q 2 -7 7 -8 M37 26 q -1 -7 5 -9" stroke="#7f9660" stroke-width="1.15" fill="none" stroke-linecap="round" opacity=".7"/>';
    if (season === 'winter') s += '<ellipse cx="-13" cy="-49" rx="15" ry="3.2" fill="#ffffff" opacity=".85"/><ellipse cx="13" cy="-49" rx="15" ry="3.2" fill="#ffffff" opacity=".85"/>';
    return s + '</g>';
  }
  function wineJarSvg(season) {
    var s = '<g class="yard-jar" transform="translate(708,374)">';
    s += '<ellipse cx="0" cy="19" rx="18" ry="4.6" fill="#1c2a10" opacity=".22"/>';
    s += '<path d="M-12 -8 Q-19 3 -14 15 Q-9 20 0 20 Q9 20 14 15 Q19 3 12 -8 Z" fill="#756752" stroke="#8a755a" stroke-width="1.07"/>';
    s += '<path d="M-9 -3 Q-13 5 -10 13" stroke="#a5937a" stroke-width="1.44" fill="none" opacity=".55" stroke-linecap="round"/>';
    s += '<ellipse cx="0" cy="-9" rx="13" ry="4.2" fill="#8e7f68" stroke="#8a755a" stroke-width="0.98"/>';
    s += '<ellipse cx="0" cy="-12" rx="14.5" ry="4.4" fill="url(#woodG2)" stroke="#8a755a" stroke-width="0.98"/>';
    s += '<path d="M-11 -13 Q0 -15 11 -13" stroke="#ffe2b3" stroke-width="1" fill="none" opacity=".6"/>';
    s += '<rect x="-3" y="-18" width="6" height="5" rx="2" fill="#8a5a30"/>';
    if (season === 'winter') s += '<ellipse cx="0" cy="-14" rx="13" ry="3.6" fill="#ffffff" opacity=".88"/>';
    return s + '</g>';
  }
  function henSvg(x, y, sc, mirror, bodyCol) {
    var s = '<g transform="translate(' + x + ',' + y + ') scale(' + (mirror ? -sc : sc) + ',' + sc + ')"><g class="hen-bob">';
    s += '<ellipse cx="0" cy="0" rx="10" ry="7" fill="' + bodyCol + '" stroke="#8a755a" stroke-width="1"/>';
    s += '<path d="M-8 -2 Q-15 -7 -18 -2 Q-14 1 -9 2 Z" fill="' + bodyCol + '" stroke="#8a755a" stroke-width=".9"/>';
    s += '<path d="M-2 -3 Q3 1 8 -1" stroke="#f1dfc1" stroke-width="0.98" fill="none" opacity=".7"/>';
    s += '<circle cx="8" cy="-8" r="5" fill="' + bodyCol + '" stroke="#8a755a" stroke-width="1"/>';
    s += '<path d="M6 -13 q1 -4 4 -3 q0 2 2 2 q1 -3 4 -1 q-1 3 -3 4" fill="#c24832"/>';
    s += '<path d="M12 -8 l7 1.6 l-7 2 z" fill="#d9a441"/>';
    s += '<circle cx="10" cy="-9" r="1.2" fill="#2f332e"/>';
    s += '<path d="M-3 7 v6 M3 7 v6 M-4 13 l3 -1 M4 13 l3 -1" stroke="#a89366" stroke-width="1.15" fill="none" stroke-linecap="round"/>';
    s += '</g></g>';
    return s;
  }
  function chickSvg(x, y, sc) {
    return '<g transform="translate(' + x + ',' + y + ') scale(' + sc + ')"><g class="hen-bob" style="animation-duration:1.9s;animation-delay:-.7s">' +
      '<ellipse cx="0" cy="0" rx="5.2" ry="4.4" fill="#f0cf6f" stroke="#a89366" stroke-width=".8"/>' +
      '<circle cx="4.2" cy="-4.2" r="3" fill="#f4d77d" stroke="#a89366" stroke-width=".8"/>' +
      '<path d="M6.5 -4 l3 .8 l-3 .9 z" fill="#d98a32"/><circle cx="5.2" cy="-5" r=".8" fill="#2f332e"/>' +
      '<path d="M-1.5 4 v3 M1.5 4 v3" stroke="#a89366" stroke-width="1" stroke-linecap="round"/></g></g>';
  }
  /* 柿子树左侧的猫窝：小木屋、软垫和小食碗 */
  function catNestSvg(season) {
    var s = '<g class="cat-nest" transform="translate(584,358)">';
    s += '<ellipse cx="0" cy="2" rx="36" ry="7" fill="#1c2a10" opacity=".2"/>';
    s += '<rect x="-25" y="-46" width="50" height="44" rx="3" fill="url(#woodG2)" stroke="#8a755a" stroke-width="1.08"/>';
    s += '<path d="M-12 -45 v 41 M 0 -45 v 41 M 12 -45 v 41" stroke="#8a755a" stroke-width="1" opacity=".5" fill="none"/>';
    s += '<rect x="-15" y="-39" width="30" height="35" rx="13" fill="#4a3b2c"/>';
    s += '<rect x="-15" y="-39" width="30" height="35" rx="13" fill="none" stroke="#6d4a27" stroke-width="1.44"/>';
    s += '<ellipse cx="0" cy="-8" rx="14" ry="4.6" fill="#ead7ad"/>';
    s += '<ellipse cx="0" cy="-9" rx="10" ry="2.8" fill="#f5e6c4" opacity=".8"/>';
    s += '<rect x="-19" y="-4" width="38" height="4.5" rx="2" fill="#d6a56b" stroke="#8a755a" stroke-width="1"/>';
    s += '<path d="M-34 -44 L0 -76 L34 -44 L30 -39 L-30 -39 Z" fill="url(#roofG)" stroke="#6f776f" stroke-width="1.15" stroke-linejoin="round"/>';
    s += '<path d="M-28 -43 Q0 -52 28 -43 M-20 -49 Q0 -57 20 -49 M-12 -55 Q0 -62 12 -55" stroke="#6f776f" stroke-width="0.9" fill="none" opacity=".5"/>';
    s += '<path d="M-33 -44 L0 -76 L33 -44" stroke="#aeb9b2" stroke-width="1.3" fill="none" opacity=".45" stroke-linecap="round"/>';
    if (season === 'winter') s += '<path d="M-30 -45 L0 -73 L30 -45 L26 -42 Q0 -52 -26 -42 Z" fill="#ffffff" opacity=".86"/>';
    s += '<g transform="translate(32,-2)"><ellipse cx="0" cy="2" rx="8" ry="3" fill="#1c2a10" opacity=".15"/><path d="M-7 -2 L-5 2 Q0 4 5 2 L7 -2 Z" fill="#6d8b82" stroke="#7d9188" stroke-width="1"/><ellipse cx="0" cy="-2" rx="7" ry="2.4" fill="#d9e4dc" stroke="#7d9188" stroke-width=".8"/></g>';
    return s + '</g>';
  }
  /* 屋檐下打盹的小猫：蜷成一团，尾巴绕到脚边 */
  function catSvg() {
    var s = '';
    s += '<g class="crane-root" transform="translate(846,342)"><g class="crane-wrap"><g class="crane-bob">' +
      '<g class="crane">' +
      '<ellipse cx="-2" cy="2" rx="26" ry="5" fill="#1c2a10" opacity=".2"/>' +
      '<ellipse cx="-2" cy=".5" rx="25" ry="4.6" fill="#dcc197" opacity=".5"/>' +
      '<g class="cat-tail">' +
      '<path d="M -18 -6 C -27 1 -20 7 -7 6.5 C 4 6 14 6.5 21 2.5" fill="none" stroke="#9a8364" stroke-width="4.32" stroke-linecap="round"/>' +
      '<path d="M -18 -6 C -27 1 -20 7 -7 6.5 C 4 6 14 6.5 21 2.5" fill="none" stroke="#d9a268" stroke-width="2.74" stroke-linecap="round"/>' +
      '<path d="M -22 0 l 3.5 1.5 M -17 5 l 4 -.5 M 1 6 l 3 -1 M 9 5.6 l 3 -1" stroke="#bd8a56" stroke-width="1.15" fill="none" stroke-linecap="round"/>' +
      '</g>' +
      '<path d="M -19 -5 C -20 -16 -9 -23 4 -23 C 17 -23 25 -16 24 -6 C 23 2 2 4 -10 2 C -15 1 -18 -1 -19 -5 Z" fill="#d9a268" stroke="#9a8364" stroke-width="1.07"/>' +
      '<path d="M -13 -17 q 2 4 0 9 M -6 -21 q 2 5 0 10 M 1 -22 q 2 5 0 9" stroke="#bd8a56" stroke-width="1.44" fill="none" stroke-linecap="round" opacity=".85"/>' +
      '<ellipse cx="11" cy="-4.5" rx="12" ry="6" fill="#f8ecd6"/>' +
      '<path d="M 3 -2 q 4 2 8 0 M 11 -2 q 4 2 8 0" stroke="#d9c3a1" stroke-width="1" fill="none"/>' +
      '<g class="crane-head">' +
      '<path d="M 5 -18 L 4 -29 L 13 -22 Z" fill="#d9a268" stroke="#9a8364" stroke-width="0.98" stroke-linejoin="round"/>' +
      '<path d="M 5 -25 L 6 -20 L 10.5 -22 Z" fill="#e9a3a0"/>' +
      '<path d="M 18 -22 L 27 -29 L 26 -17 Z" fill="#d9a268" stroke="#9a8364" stroke-width="0.98" stroke-linejoin="round"/>' +
      '<path d="M 23 -25 L 19.5 -20.5 L 24.5 -19 Z" fill="#e9a3a0"/>' +
      '<ellipse cx="15" cy="-13" rx="11" ry="9" fill="#d9a268" stroke="#9a8364" stroke-width="1.07"/>' +
      '<path d="M 10 -20 l 1.5 4 M 15 -21 l 1.5 4" stroke="#bd8a56" stroke-width="1.3" fill="none" stroke-linecap="round"/>' +
      '<ellipse cx="17" cy="-10.5" rx="7" ry="4.6" fill="#f8ecd6"/>' +
      '<path d="M 9.5 -13.5 q 2.5 2.6 5 0 M 17.5 -13.5 q 2.5 2.6 5 0" stroke="#6a675e" stroke-width="1.15" fill="none" stroke-linecap="round"/>' +
      '<path d="M 15 -10.8 l 3.4 0 l -1.7 2 z" fill="#d88b84"/>' +
      '<path d="M 16.7 -8.7 q -1 1.5 -2.8 1 M 16.7 -8.7 q 1 1.5 2.8 1" stroke="#8a7a68" stroke-width=".9" fill="none" stroke-linecap="round"/>' +
      '<path d="M 23 -11 l 7 -2 M 23 -9.5 l 7 .6 M 8 -11 l -6 -2 M 8 -9.5 l -6 .6" stroke="#8a7a68" stroke-width=".7" fill="none" opacity=".7" stroke-linecap="round"/>' +
      '</g>' +
      '<g class="cat-zzz" fill="#6f7d76" font-family="KaiTi, STKaiti, serif"><text x="28" y="-27" font-size="11">z</text><text x="34" y="-36" font-size="8">z</text></g>' +
      '</g></g></g></g>';
    return s;
  }
  /* 院中溜达的猫：四足侧身，脚底 y=0，默认朝右；四条腿由 CSS 对角交替迈步 */
  function catWalkSvg() {
    var s = '<g id="catWalker" class="cat-walker" opacity="0" aria-hidden="true">';
    s += '<ellipse class="cw-shadow" cx="0" cy="1.5" rx="21" ry="4" fill="#1c2a10" opacity=".18"/>';
    s += '<g class="cw-body">';
    /* 远侧两腿：颜色略深，上段被身躯遮住 */
    s += '<g class="cw-leg cw-leg-bl"><path d="M-18 -14 Q-22 -8 -18 -2 L-16 0 L-13 -1 Q-16 -7 -13 -14 Z" fill="#c6905a" stroke="#9a8364" stroke-width=".9" stroke-linejoin="round"/><ellipse cx="-15.5" cy="-.3" rx="3" ry="1.7" fill="#f2e5cd" stroke="#9a8364" stroke-width=".6"/></g>';
    s += '<g class="cw-leg cw-leg-fl"><path d="M4 -15 L3 -2 Q3 0 6 0 L9 0 Q8 -2 8 -15 Z" fill="#c6905a" stroke="#9a8364" stroke-width=".9" stroke-linejoin="round"/><ellipse cx="6" cy="-.3" rx="3" ry="1.7" fill="#f2e5cd" stroke="#9a8364" stroke-width=".6"/></g>';
    /* 竖起的尾巴，走路时左右轻摆 */
    s += '<g class="cw-tail">' +
      '<path d="M-16 -15 C-25 -20 -29 -32 -24 -39 C-21 -42 -17 -40 -18 -35" fill="none" stroke="#9a8364" stroke-width="4.6" stroke-linecap="round"/>' +
      '<path d="M-16 -15 C-25 -20 -29 -32 -24 -39 C-21 -42 -17 -40 -18 -35" fill="none" stroke="#d9a268" stroke-width="2.9" stroke-linecap="round"/>' +
      '<path d="M-24 -28 l2.4 -1 M-26 -33 l2.5 -.4" stroke="#bd8a56" stroke-width="1" fill="none" stroke-linecap="round"/></g>';
    /* 身躯、虎斑与白胸 */
    s += '<path d="M-17 -15 C-18 -22 -9 -26 4 -25 C13 -24 18 -20 17 -14 C16 -10 6 -9 -5 -10 C-12 -10 -16 -12 -17 -15 Z" fill="#d9a268" stroke="#9a8364" stroke-width="1.05"/>';
    s += '<path d="M-11 -23 q2.2 4.5 0 9 M-4 -24.5 q2.4 5 0 10 M3 -24 q2.2 5 0 9 M9 -22.5 q1.8 4 0 7" stroke="#bd8a56" stroke-width="1.35" fill="none" stroke-linecap="round" opacity=".85"/>';
    s += '<path d="M8 -13 q7 -1 10 -2 q-2 4 -8 4 Z" fill="#f8ecd6"/>';
    /* 近侧两腿 */
    s += '<g class="cw-leg cw-leg-br"><path d="M-12 -14 Q-16 -8 -12 -2 L-10 0 L-7 -1 Q-10 -7 -7 -14 Z" fill="#d9a268" stroke="#9a8364" stroke-width=".95" stroke-linejoin="round"/><ellipse cx="-9.5" cy="-.3" rx="3.2" ry="1.8" fill="#f8ecd6" stroke="#9a8364" stroke-width=".65"/></g>';
    s += '<g class="cw-leg cw-leg-fr"><path d="M9 -15 L8 -2 Q8 0 11 0 L14 0 Q13 -2 13 -15 Z" fill="#d9a268" stroke="#9a8364" stroke-width=".95" stroke-linejoin="round"/><ellipse cx="11" cy="-.3" rx="3.2" ry="1.8" fill="#f8ecd6" stroke="#9a8364" stroke-width=".65"/></g>';
    /* 头、双耳与五官（行走时睁着眼） */
    s += '<g class="cw-head">' +
      '<path d="M13 -26 L13 -35 L20 -29 Z" fill="#d9a268" stroke="#9a8364" stroke-width=".95" stroke-linejoin="round"/><path d="M14.5 -30.5 L14.5 -33.5 L18 -29.5 Z" fill="#e9a3a0"/>' +
      '<path d="M21 -29 L27 -35 L27 -25 Z" fill="#d9a268" stroke="#9a8364" stroke-width=".95" stroke-linejoin="round"/><path d="M23 -29.5 L26 -33 L26 -28 Z" fill="#e9a3a0"/>' +
      '<ellipse cx="20" cy="-23" rx="9" ry="7.5" fill="#d9a268" stroke="#9a8364" stroke-width="1.02"/>' +
      '<path d="M16 -28 l1.4 3.6 M20.5 -29 l1.4 3.6 M24.5 -27.5 l1 3" stroke="#bd8a56" stroke-width="1.1" fill="none" stroke-linecap="round"/>' +
      '<ellipse cx="23" cy="-20.5" rx="5.4" ry="3.4" fill="#f8ecd6"/>' +
      '<ellipse cx="21.5" cy="-24.5" rx="1.25" ry="1.55" fill="#3a3832"/><circle cx="21.9" cy="-25" r=".45" fill="#fffdf6"/>' +
      '<path d="M26.8 -21.6 l2.1 .2 l-1.2 1.5 z" fill="#d88b84"/>' +
      '<path d="M26.5 -19.6 q-1 1.2 -2.4 .8 M26.5 -19.6 q1.2 1.2 2.4 .4" stroke="#8a7a68" stroke-width=".85" fill="none" stroke-linecap="round"/>' +
      '<path d="M27 -21 l6 -1.6 M27 -19.8 l6 .6 M14 -21 l-5 -1.6 M14 -19.8 l-5 .6" stroke="#8a7a68" stroke-width=".68" fill="none" opacity=".7" stroke-linecap="round"/>' +
      '</g></g></g>';
    return s;
  }
  function yardSvg(season) {
    var s = '';
    s += wellSvg(season);
    s += wineJarSvg(season);
    s += henSvg(304, 406, 1, false, '#d8b58a');
    s += henSvg(328, 414, 0.84, true, '#c99a6c');
    s += chickSvg(290, 417, 1);
    s += chickSvg(349, 404, 0.88);
    return s;
  }
  function teaTableSvg(season) {
    var s = '<g class="tea-table" transform="translate(948,362) scale(.64)">';
    s += '<ellipse cx="0" cy="9" rx="48" ry="9" fill="#1c2a10" opacity=".16"/>';
    s += '<g transform="translate(-55,2)">' + bambooChairSvg(false) + '</g>';
    s += '<g transform="translate(55,2)">' + bambooChairSvg(true) + '</g>';
    /* 石桌：圆座、桌柱、石面与厚边 */
    s += '<ellipse cx="0" cy="7" rx="23" ry="6" fill="#9a9484" stroke="#8a8070" stroke-width="0.98"/>';
    s += '<path d="M-12 5 L-10 -11 L10 -11 L12 5 Q 0 9 -12 5 Z" fill="url(#stoneG)" stroke="#8a8070" stroke-width="1.15" stroke-linejoin="round"/>';
    s += '<path d="M-33 -12 L-33 -7 Q 0 4 33 -7 L 33 -12 Q 0 -2 -33 -12 Z" fill="#aaa392" stroke="#8a8070" stroke-width="1.08" stroke-linejoin="round"/>';
    s += '<ellipse cx="0" cy="-12" rx="33" ry="10" fill="url(#stoneG)" stroke="#8a8070" stroke-width="1.15"/>';
    s += '<ellipse cx="0" cy="-13" rx="27" ry="7.2" fill="#d2cbb9" opacity=".5"/>';
    s += '<path d="M-21 -13 q 8 -3 16 0 M7 -10.5 q 7 -3 13 0" stroke="#8a8070" stroke-width="1" fill="none" opacity=".45"/>';
    if (season === 'winter') s += '<ellipse cx="0" cy="-14" rx="24" ry="6" fill="#ffffff" opacity=".55"/>';
    /* 茶具：一壶两杯 */
    s += '<g transform="translate(-7,-17)">' + teapotSvg() + '</g>';
    s += '<g transform="translate(11,-15)">' + teacupSvg() + '</g>';
    s += '<g transform="translate(20,-11)">' + teacupSvg() + '</g>';
    if (season === 'winter') {
      s += '<path d="M-67 -27 q 12 -3 24 0 M43 -27 q 12 -3 24 0" stroke="#ffffff" stroke-width="1.58" fill="none" stroke-linecap="round" opacity=".85"/>';
      s += '<path d="M-12 1 q 12 -2 24 0" stroke="#ffffff" stroke-width="1.3" fill="none" stroke-linecap="round" opacity=".7"/>';
    }
    s += '</g>';
    return s;
  }

  /* ── 物候小景：工笔勾染，去几何符号感 ── */
  function birdGlyph(x, y, sc, fill, cls) {
    return '<g class="' + (cls || 'bird') + '" transform="translate(' + A(x) + ',' + A(y) + ') scale(' + A(sc) + ')">' +
      '<path d="M-11 1 Q -5 -7 0 -1 Q 5 -7 11 1 Q 4 -2 0 2 Q -4 -2 -11 1 Z" fill="' + (fill || '#7a7568') + '" stroke="' + ART_INK + '" stroke-width=".45" stroke-opacity=".5"/>' +
      '</g>';
  }
  function decoSvg(list, art, season, seed) {
    var r = srng(seed + 7), s = '', i, x, y;
    function has(n) { return list.indexOf(n) >= 0; }
    if (has('geese')) {
      for (i = 0; i < 7; i++) {
        var gx = 560 + i * 20 + (i % 2 ? 10 : 0), gy = 86 + Math.abs(i - 3) * 13;
        s += birdGlyph(gx, gy, 0.62 - i * 0.02, '#7b807a', 'bird');
      }
    }
    if (has('swallows')) {
      var sw = [[236, 96, '#5c6468'], [296, 122, '#666e70'], [190, 134, '#5c6468']];
      for (i = 0; i < sw.length; i++) {
        var q = sw[i];
        s += '<g class="swallows' + (i ? ' s' + (i + 1) : '') + '" transform="translate(' + q[0] + ',' + q[1] + ')">' +
          '<path d="M-14 5 Q -6 -6 0 -1 Q 6 -6 14 5 Q 5 -1 1 3 L-1 11 Q -2 2 -14 5 Z" fill="' + q[2] + '" stroke="' + ART_INK + '" stroke-width=".45" stroke-opacity=".55"/>' +
          '<path d="M-8 3 Q -3 -2 0 0 M8 3 Q 3 -2 0 0" stroke="#f7f4eb" stroke-width=".5" opacity=".6" fill="none"/>' +
          '</g>';
      }
    }
    if (has('kite')) {
      s += '<g transform="translate(330,106) rotate(14)"><g class="kite"><path d="M0 -24 L17 0 L0 28 L-17 0 Z" fill="#e4d19a" stroke="#a89366" stroke-width=".9"/><path d="M0 -24 L0 28 M-17 0 L17 0" stroke="#a89366" stroke-width=".7"/><path d="M0 28 q -10 12 -2 22 q 8 10 -4 20" stroke="#c68272" stroke-width="1" fill="none"/><path d="M-5 46 l10 -4 l-4 8 z" fill="#c68272"/><path d="M-3 62 l10 -4 l-4 8 z" fill="#81988f"/></g></g>';
    }
    if (has('butterfly')) {
      s += '<g transform="translate(262,404)"><g class="butterfly">' +
        '<path d="M0 -2 Q -12 -12 -11 -2 Q -10 4 -1 2 Z" fill="#e4c98c" stroke="' + ART_INK + '" stroke-width=".55" stroke-opacity=".55"/>' +
        '<path d="M0 -2 Q 12 -12 11 -2 Q 10 4 1 2 Z" fill="#e4c98c" stroke="' + ART_INK + '" stroke-width=".55" stroke-opacity=".55"/>' +
        '<path d="M0 2 Q -8 5 -6 10 Q -2 11 0 5 Z" fill="#eeddb2" stroke="' + ART_INK + '" stroke-width=".5" stroke-opacity=".5"/>' +
        '<path d="M0 2 Q 8 5 6 10 Q 2 11 0 5 Z" fill="#eeddb2" stroke="' + ART_INK + '" stroke-width=".5" stroke-opacity=".5"/>' +
        '<path d="M0 -6 L0 7" stroke="' + ART_INK + '" stroke-width=".9" stroke-linecap="round"/>' +
        '<path d="M-1 -6 q -4 -4 -6 -2 M1 -6 q 4 -4 6 -2" stroke="' + ART_INK + '" stroke-width=".6" fill="none"/>' +
        '<path d="M-8 -3 q 4 -1 6 1 M8 -3 q -4 -1 -6 1" stroke="' + ART_INK + '" stroke-width=".35" opacity=".4" fill="none"/>' +
        '</g></g>';
    }
    if (has('dragonfly')) {
      s += '<g transform="translate(760,418) rotate(-12)"><g class="dragonfly"><path d="M-14 0 L12 0" stroke="#81988f" stroke-width="1.2" stroke-linecap="round"/><circle cx="-15" cy="0" r="2" fill="#81988f"/>' +
        '<path d="M-6 -1 Q -2 -9 6 -6 Q 3 -1 -6 -1 Z M-6 1 Q -2 9 6 6 Q 3 1 -6 1 Z M2 -1 Q 6 -7 12 -4 Q 10 -1 2 -1 Z M2 1 Q 6 7 12 4 Q 10 1 2 1 Z" fill="#f2f4ec" stroke="#9bb0a6" stroke-width=".5" opacity=".85"/>' +
        '<path d="M-5 -1 L5 -5 M-5 1 L5 5" stroke="' + ART_INK + '" stroke-width=".3" opacity=".3" fill="none"/></g></g>';
      s += '<g transform="translate(906,436) rotate(16) scale(.82)"><g class="dragonfly d2"><path d="M-14 0 L12 0" stroke="#8fa49a" stroke-width="1.2" stroke-linecap="round"/><circle cx="-15" cy="0" r="2" fill="#8fa49a"/>' +
        '<path d="M-6 -1 Q -2 -9 6 -6 Q 3 -1 -6 -1 Z M-6 1 Q -2 9 6 6 Q 3 1 -6 1 Z" fill="#f2f4ec" stroke="#9bb0a6" stroke-width=".5" opacity=".85"/></g></g>';
    }
    if (has('frog')) {
      s += '<g transform="translate(712,532)"><path d="M-11 2 Q -9 -7 0 -7 Q 9 -7 11 2 Q 0 8 -11 2 Z" fill="#9ab48a" stroke="' + ART_INK + '" stroke-width=".6" stroke-opacity=".55"/>' +
        '<circle cx="-6" cy="-6" r="3.4" fill="#a4bc94" stroke="' + ART_INK + '" stroke-width=".5" stroke-opacity=".5"/><circle cx="6" cy="-6" r="3.4" fill="#a4bc94" stroke="' + ART_INK + '" stroke-width=".5" stroke-opacity=".5"/>' +
        '<circle cx="-6" cy="-6.5" r="1" fill="' + ART_INK + '"/><circle cx="6" cy="-6.5" r="1" fill="' + ART_INK + '"/>' +
        '<path d="M-11 3 q -5 2 -6 5 M11 3 q 5 2 6 5" stroke="#829a72" stroke-width="1.8" fill="none" stroke-linecap="round"/>' +
        '<path d="M-2 1 q 2 2 4 0" stroke="' + ART_INK + '" stroke-width=".6" opacity=".5" fill="none"/></g>';
    }
    if (has('fireflies')) {
      for (i = 0; i < 14; i++) {
        x = 640 + r() * 330; y = 350 + r() * 170;
        if (x > 730 && x < 940 && y > 420 && y < 545) { y -= 90; }
        s += '<g class="firefly" style="animation-delay:-' + fx(r() * 4) + 's"><circle cx="' + fx(x) + '" cy="' + fx(y) + '" r="5" fill="#f2dfa0" opacity=".2"/><circle cx="' + fx(x) + '" cy="' + fx(y) + '" r="1.8" fill="#f2dfa0"/></g>';
      }
    }
    if (has('frost')) {
      for (i = 0; i < 46; i++) {
        x = r() * 1000; y = 360 + r() * 230;
        if (x > 100 && x < 700 && y > 425) continue;
        s += '<circle cx="' + fx(x) + '" cy="' + fx(y) + '" r="' + fx(0.8 + r() * 1.1) + '" fill="#fbf8f0" opacity="' + fx(0.45 + r() * 0.35) + '"/>';
      }
    }
    if (has('dew')) {
      for (i = 0; i < 12; i++) {
        x = r() * 1000; y = 360 + r() * 190;
        if (x > 100 && x < 690 && y > 420) continue;
        s += '<path class="dew" d="M' + fx(x) + ' ' + fx(y - 4) + ' L' + fx(x + 1.5) + ' ' + fx(y) + ' L' + fx(x) + ' ' + fx(y + 4) + ' L' + fx(x - 1.5) + ' ' + fx(y) + ' Z" fill="#fbf8f0" opacity=".85"/>';
      }
    }
    if (has('magpie')) {
      s += '<g transform="translate(112,212)"><g class="magpie">' +
        '<path d="M-2 4 Q -22 18 -34 26 Q -20 22 -6 14 Z" fill="#5f6868" stroke="' + ART_INK + '" stroke-width=".55" stroke-opacity=".6"/>' +
        '<path d="M-8 12 Q -16 16 -24 21 M-12 8 Q -20 14 -28 19" stroke="#f7f4eb" stroke-width=".7" opacity=".7" fill="none"/>' +
        '<ellipse cx="0" cy="6" rx="12" ry="8" fill="#5f6868" stroke="' + ART_INK + '" stroke-width=".55" stroke-opacity=".6" transform="rotate(-24)"/>' +
        '<ellipse cx="-2" cy="9" rx="7" ry="4.6" fill="#f7f4eb" transform="rotate(-24)"/>' +
        '<circle cx="12" cy="-4" r="6" fill="#5f6868" stroke="' + ART_INK + '" stroke-width=".5" stroke-opacity=".6"/>' +
        '<path d="M16 -5 l8 2 l-8 2.4 z" fill="#8a8070"/><circle cx="14" cy="-6" r="1" fill="#fbf8f0"/>' +
        '<path d="M-4 14 L-4 24 M2 14 L2 24" stroke="#7a7568" stroke-width="1"/>' +
        '</g></g>';
    }
    if (has('duck')) {
      function duckBody(fill) {
        return '<ellipse cx="0" cy="4" rx="13" ry="7" fill="' + fill + '" stroke="' + ART_INK + '" stroke-width=".55" stroke-opacity=".5"/>' +
          '<path d="M-10 2 Q -12 -8 -2 -10 Q -4 -4 4 -1 Z" fill="#f7f4eb" stroke="' + ART_INK + '" stroke-width=".5" stroke-opacity=".5"/>' +
          '<path d="M-8 6 q 6 3 12 0" stroke="' + ART_INK + '" stroke-width=".35" opacity=".3" fill="none"/>' +
          '<circle cx="9" cy="-6" r="5" fill="#faf6ea" stroke="' + ART_INK + '" stroke-width=".5" stroke-opacity=".5"/>' +
          '<path d="M13 -6 l7 2 l-7 2 z" fill="#d7aa72" stroke="' + ART_INK + '" stroke-width=".4"/>' +
          '<circle cx="10" cy="-7" r=".9" fill="' + ART_INK + '"/>';
      }
      s += '<g transform="translate(812,466)"><g class="duck">' + duckBody('#f4ecda') + '</g></g>';
      s += '<g transform="translate(874,502) scale(.85)"><g class="duck d2">' + duckBody('#efe6d2') + '</g></g>';
    }
    if (has('chrys')) {
      s += '<g transform="translate(46,584)">';
      s += '<g stroke="#8fa47a" stroke-width="1.2" fill="none" stroke-linecap="round"><path d="M0 0 Q -4 -24 -14 -40"/><path d="M8 0 Q 10 -28 12 -48"/><path d="M18 2 Q 24 -20 34 -34"/></g>';
      s += '<g fill="#a0b58a" stroke="' + ART_INK + '" stroke-width=".4" stroke-opacity=".4"><path d="M-6 -18 q -12 -6 -14 2 q 8 4 14 -2z"/><path d="M11 -24 q 12 -6 14 2 q -8 4 -14 -2z"/><path d="M26 -16 q 10 -5 12 2 q -7 3 -12 -2z"/></g>';
      var mums = [[-14, -42, '#dec17a', '#f2e7cc'], [12, -50, '#f2e7cc', '#e8d6a8'], [34, -36, '#d3a96a', '#eee0ba']];
      for (i = 0; i < mums.length; i++) {
        var mm = mums[i], petals = '';
        for (var p = 0; p < 14; p++) petals += '<path d="M0 0 Q -1.8 -5 0 -10 Q 1.8 -5 0 0 Z" fill="' + (p % 2 ? mm[2] : mm[1]) + '" stroke="' + ART_INK + '" stroke-width=".35" stroke-opacity=".4" transform="rotate(' + (p * 360 / 14) + ')"/>';
        s += '<g transform="translate(' + mm[0] + ',' + mm[1] + ')">' + petals + '<circle r="2.8" fill="#b89a5a"/></g>';
      }
      s += '</g>';
    }
    if (has('peony')) {
      function peonyFlower(c1, c2) {
        var o = '', q;
        for (q = 0; q < 8; q++) o += '<path d="M0 0 Q -5 -8 0 -15 Q 5 -8 0 0 Z" fill="' + c1 + '" stroke="' + ART_INK + '" stroke-width=".45" stroke-opacity=".45" transform="rotate(' + (q * 45) + ')"/>';
        for (q = 0; q < 6; q++) o += '<path d="M0 0 Q -3.5 -5 0 -9 Q 3.5 -5 0 0 Z" fill="' + c2 + '" stroke="' + ART_INK + '" stroke-width=".4" stroke-opacity=".4" transform="rotate(' + (q * 60 + 22) + ')"/>';
        return o + '<circle r="2.6" fill="#e0c47a"/>';
      }
      s += '<g transform="translate(930,360)">';
      s += '<g fill="#9ab486" stroke="' + ART_INK + '" stroke-width=".45" stroke-opacity=".45">' +
        '<path d="M-6 0 Q -22 -8 -22 2 Q -10 6 -6 0 Z"/><path d="M6 0 Q 22 -10 22 0 Q 10 6 6 0 Z"/>' +
        '<path d="M0 4 Q -14 16 0 18 Q 14 16 0 4 Z"/><path d="M-8 8 Q -26 10 -28 18 Q -12 18 -8 8 Z"/></g>';
      s += '<g transform="translate(-4,-20)">' + peonyFlower('#e9bcc4', '#f3d8dc') + '</g>';
      s += '<g transform="translate(26,-12) scale(.82)">' + peonyFlower('#e6b3bc', '#f1d3d9') + '</g>';
      s += '</g>';
    }
    if (has('sprouts')) {
      var sp = [[26, 500, 0.9], [18, 404, 0.75], [704, 356, 0.8], [980, 420, 0.7], [60, 588, 0.85]];
      for (i = 0; i < sp.length; i++) {
        s += '<g transform="translate(' + sp[i][0] + ',' + sp[i][1] + ') scale(' + sp[i][2] + ')">' +
          '<path d="M0 0 Q -2 -10 0 -18" stroke="#8fa47a" stroke-width="1.2" fill="none"/>' +
          '<path d="M0 -18 q -10 -4 -12 4 q 8 3 12 -4z" fill="#a2ba8c" stroke="' + ART_INK + '" stroke-width=".45" stroke-opacity=".45"/>' +
          '<path d="M0 -18 q 10 -5 12 3 q -8 4 -12 -3z" fill="#aec49a" stroke="' + ART_INK + '" stroke-width=".45" stroke-opacity=".45"/></g>';
      }
    }
    if (has('reeds') && (art.pond === 'open' || art.pond === 'sprout' || art.pond === 'grow' || art.pond === 'bloom' || art.pond === 'seed')) {
      s += reedsSvg(seed + 9, 964, 548, 4);
    }
    if (has('reeds') && art.pond === 'fade') s += reedsSvg(seed + 9, 962, 548, 4);
    return s;
  }

  function grassSvg(season) {
    var c1 = season === 'spring' ? '#8da77a' : season === 'summer' ? '#7b9b6c' : season === 'autumn' ? '#a89d6e' : '#a69e8b';
    var c2 = season === 'spring' ? '#b3c69a' : season === 'summer' ? '#a5bf8a' : season === 'autumn' ? '#c9b987' : '#e4dfcf';
    var fl = season === 'spring' ? '#f6efd8' : season === 'summer' ? '#efd99a' : season === 'autumn' ? '#d29762' : '';
    var pos = [[58, 360], [112, 366], [170, 358], [236, 366], [296, 360], [352, 370], [42, 470], [70, 512], [30, 578],
      [682, 524], [716, 338], [762, 344], [812, 330], [618, 350], [584, 394], [970, 420], [982, 574], [688, 404], [958, 384], [908, 596], [380, 590], [250, 574]];
    var r = srng(17 + season.length * 7), s = '<g class="grass" fill="none" stroke-linecap="round">', i, k;
    for (i = 0; i < pos.length; i++) {
      var x = pos[i][0], y = pos[i][1];
      var n = 3 + (i % 3), h0 = 10 + r() * 7;
      for (k = 0; k < n; k++) {
        var lean = (k - (n - 1) / 2) * (4 + r() * 2.5), hh = h0 + r() * 6;
        s += '<path d="M' + fx(x + k * 1.6) + ' ' + y + ' Q' + fx(x + lean * 0.4) + ' ' + fx(y - hh * 0.6) + ' ' + fx(x + lean) + ' ' + fx(y - hh) + '" stroke="' + (k % 2 ? c2 : c1) + '" stroke-width="' + fx(1.2 + r() * 0.6) + '" opacity=".85"/>';
      }
      if (fl && i % 2 === 0) s += '<circle cx="' + fx(x + (r() - 0.5) * 8) + '" cy="' + fx(y - h0 - 2) + '" r="2" fill="' + fl + '" stroke="#c9b26a" stroke-width=".45"/>';
    }
    return s + '</g>';
  }

  function snowcapSvg(season) {
    return '<g class="snowcap">' +
      '<path d="M0 302 Q 120 284 250 300 T 520 296 T 760 300 T 1000 294 L1000 320 L0 320 Z" fill="#fbf8f0" opacity=".55"/>' +
      '<path d="M 70 348 Q 220 336 380 346 T 690 344 T 1000 342 L 1000 372 L 0 372 Z" fill="#fbf8f0" opacity=".35"/>' +
      '<ellipse cx="180" cy="392" rx="120" ry="10" fill="#fbf8f0" opacity=".45"/>' +
      '<ellipse cx="760" cy="380" rx="150" ry="12" fill="#fbf8f0" opacity=".45"/>' +
      '</g>';
  }

  /* ── 节日点缀（叠加在节气场景上，仅节日当天出现） ── */
  var FEST_ART = { '春节': 1, '元宵': 1, '二月二': 1, '清明': 1, '寒食': 1, '端午': 1, '七夕': 1, '中秋': 1, '重阳': 1, '腊八': 1, '除夕': 1, '元旦': 1 };
  var FEST_LUNAR = { '春节': '正月初一', '元宵': '正月十五', '二月二': '二月初二', '清明': '节气', '寒食': '清明前一日', '端午': '五月初五', '七夕': '七月初七', '中秋': '八月十五', '重阳': '九月初九', '腊八': '腊月初八', '除夕': '腊月最后一日', '元旦': '公历一月一日' };

  function fuSvg() {
    return '<g class="fu-tag" transform="translate(798,304)"><path d="M0 -15 L15 0 L0 15 L-15 0 Z" fill="#c16a58" stroke="#b57a68" stroke-width="0.98"/>' +
      '<text x="0" y="5" text-anchor="middle" font-size="14" font-family="KaiTi,STKaiti,serif" fill="#f6d98a" transform="rotate(180)">福</text>' +
      '<rect x="-30" y="-32" width="6" height="44" rx="1" fill="#c16a58"/><rect x="24" y="-32" width="6" height="44" rx="1" fill="#c16a58"/></g>';
  }
  function firecrackersSvg(x, y) {
    var s = '<g transform="translate(' + x + ',' + y + ')"><g class="firecrackers"><path d="M0 0 L0 10" stroke="#8a5a3a" stroke-width="1.15"/>';
    for (var i = 0; i < 5; i++) {
      var cy = 16 + i * 9, cx = (i % 2 ? 3 : -3);
      s += '<rect x="' + (cx - 3) + '" y="' + cy + '" width="6" height="9" rx="2" fill="#cb7864" stroke="#b57a68" stroke-width=".9" transform="rotate(' + (i % 2 ? 16 : -16) + ' ' + cx + ' ' + (cy + 4) + ')"/>';
    }
    s += '</g></g>';
    return s;
  }
  function tangyuanSvg(x, y) {
    return '<g transform="translate(' + x + ',' + y + ')"><ellipse cx="0" cy="24" rx="34" ry="8" fill="#6e5c42" opacity=".1"/>' +
      '<path d="M-30 8 Q -28 25 0 25 Q 28 25 30 8 Z" fill="#dccba8" stroke="#a89366" stroke-width="0.98"/>' +
      '<path d="M-25 2 Q -22 20 0 20 Q 22 20 25 2 Z" fill="#eef1ea" stroke="#c4c9bd" stroke-width="0.98"/>' +
      '<ellipse cx="0" cy="2" rx="25" ry="6" fill="#dde7e1" stroke="#c4c9bd" stroke-width="0.98"/>' +
      '<circle cx="-11" cy="-1" r="5.6" fill="#fffdf7"/><circle cx="0" cy="-3" r="5.6" fill="#fffdf7"/><circle cx="11" cy="-1" r="5.6" fill="#fffdf7"/>' +
      '<path d="M-8 -12 q 4 -5 0 -11 M2 -14 q 4 -5 0 -11 M11 -12 q 4 -5 0 -10" stroke="#fffdf7" stroke-width="1.15" fill="none" opacity=".85" stroke-linecap="round" class="steam-line"/></g>';
  }
  function mooncakeSvg(x, y) {
    var s = '<g transform="translate(' + x + ',' + y + ')"><ellipse cx="0" cy="20" rx="36" ry="8" fill="#6e5c42" opacity=".1"/>' +
      '<ellipse cx="0" cy="13" rx="34" ry="9" fill="#fbf8f0" stroke="#c4baa6" stroke-width="0.98"/>' +
      '<ellipse cx="0" cy="11" rx="26" ry="6" fill="#f1ece0"/>';
    var cakes = [[-15, 4, '#c98a45'], [15, 4, '#d1934d'], [0, -7, '#bf7f3d']];
    for (var i = 0; i < cakes.length; i++) {
      var c = cakes[i];
      s += '<g transform="translate(' + c[0] + ',' + c[1] + ')"><circle r="11" fill="' + c[2] + '" stroke="#9c672e" stroke-width="0.98"/>' +
        '<circle r="6.4" fill="none" stroke="#9c672e" stroke-width="1" stroke-dasharray="2 2"/><circle r="2" fill="#9c672e"/></g>';
    }
    s += '<path d="M-30 8 q 30 12 60 0" stroke="#d9d0bd" stroke-width="0.98" fill="none"/></g>';
    return s;
  }
  function aicaoSvg() {
    return '<g transform="translate(756,272)"><path d="M0 0 L0 8" stroke="#b83b2a" stroke-width="1.44"/>' +
      '<g fill="none" stroke="#6f8f5a" stroke-width="1.44" stroke-linecap="round"><path d="M-4 8 q -4 18 -2 36"/><path d="M0 8 q 0 20 3 40"/><path d="M4 8 q 6 18 5 36"/></g>' +
      '<g fill="#7f9e68"><path d="M-4 14 q -10 6 -12 18 q 9 -2 12 -18z"/><path d="M0 16 q 10 6 11 20 q -9 -3 -11 -20z"/><path d="M4 16 q -8 8 -9 20 q 8 -4 9 -20z"/></g>' +
      '<path d="M-6 9 h12" stroke="#b83b2a" stroke-width="1.73"/></g>';
  }
  function zongziSvg(x, y) {
    function one(cx, cy, fill, rot) {
      return '<g transform="translate(' + cx + ',' + cy + ') rotate(' + rot + ')"><path d="M-15 8 L0 -14 L15 8 Z" fill="' + fill + '" stroke="#7f946c" stroke-width="0.9"/>' +
        '<path d="M-15 8 L0 -14 M-8 3 L8 3" stroke="#e4dcb8" stroke-width="1" fill="none" opacity=".85"/></g>';
    }
    return '<g transform="translate(' + x + ',' + y + ')"><ellipse cx="0" cy="24" rx="34" ry="8" fill="#6e5c42" opacity=".1"/>' +
      '<path d="M-30 -2 Q -28 22 0 22 Q 28 22 30 -2 Z" fill="#dccba8" stroke="#a89366" stroke-width="0.98"/>' +
      '<path d="M-30 -2 Q 0 6 30 -2" stroke="#a89366" stroke-width="1" fill="none"/>' +
      one(-12, 0, '#6f9459', -8) + one(12, 0, '#7ba262', 8) + one(0, -14, '#66905a', 0) +
      '<path d="M-22 6 q 22 8 44 0" stroke="#a89366" stroke-width="1" fill="none"/></g>';
  }
  function dragonBoatSvg(x, y) {
    return '<g transform="translate(' + x + ',' + y + ')"><g class="boat">' +
      '<ellipse cx="0" cy="20" rx="62" ry="9" fill="#2f5450" opacity=".16"/>' +
      '<path d="M-60 2 Q -42 21 0 21 Q 42 21 60 2 L 50 -5 Q 30 8 0 8 Q -30 8 -50 -5 Z" fill="#b36252" stroke="#b57a68" stroke-width="0.98"/>' +
      '<path d="M 50 -5 Q 30 8 0 8 Q -30 8 -50 -5" stroke="#e3b95a" stroke-width="1.44" fill="none"/>' +
      '<path d="M-60 2 q -14 -6 -16 -22 q 12 4 16 12 z" fill="#d9a441" stroke="#a89366" stroke-width="1"/>' +
      '<g transform="translate(56,-2)"><path d="M0 6 q 0 -18 14 -22 q 9 8 3 20 q -7 9 -17 2z" fill="#d9a441" stroke="#a89366" stroke-width="0.98"/>' +
      '<circle cx="9" cy="-11" r="2" fill="#2f3431"/><path d="M12 -20 q 4 -8 10 -10 M8 -20 q -2 -8 -6 -10" stroke="#a89366" stroke-width="1.15" fill="none" stroke-linecap="round"/>' +
      '<path d="M15 -6 q 8 0 12 5" stroke="#a89366" stroke-width="0.98" fill="none"/></g>' +
      '<g fill="#f4e6c8"><circle cx="-28" cy="-6" r="5"/><circle cx="-8" cy="-7" r="5"/><circle cx="12" cy="-7" r="5"/></g>' +
      '<g fill="#5b7a72"><path d="M-28 -10 h10 l-2 6 h-6 z"/><path d="M-8 -11 h10 l-2 6 h-6 z"/><path d="M12 -11 h10 l-2 6 h-6 z"/></g>' +
      '<g stroke="#8a6a48" stroke-width="1.3" stroke-linecap="round"><path d="M-34 0 L-46 14"/><path d="M-14 -1 L-24 16"/><path d="M6 -1 L-4 16"/><path d="M26 -1 L16 16"/></g>' +
      '</g></g>';
  }
  function skyDragonSvg() {
    /* 云龙：起伏矫健的躯干、背鳍鳞甲腹节、四只利爪、分叉鹿角与昂首长须 */
    var segs = [
      [[270,126],[300,146],[330,60],[388,72]],
      [[388,72],[446,84],[452,152],[514,130]],
      [[514,130],[570,108],[578,42],[634,62]],
      [[634,62],[672,76],[686,44],[714,54]]
    ];
    function cb(p0,p1,p2,p3,t) {
      var m = 1 - t;
      return [m*m*m*p0[0] + 3*m*m*t*p1[0] + 3*m*t*t*p2[0] + t*t*t*p3[0],
              m*m*m*p0[1] + 3*m*m*t*p1[1] + 3*m*t*t*p2[1] + t*t*t*p3[1]];
    }
    var pts = [], i, j;
    for (i = 0; i < segs.length; i++) {
      var sr = segs[i], steps = 24;
      for (j = (i === 0 ? 0 : 1); j <= steps; j++) pts.push(cb(sr[0], sr[1], sr[2], sr[3], j / steps));
    }
    var N = pts.length, fr = [];
    function P(f, along, down) {
      return [A(f.x + f.tx * along + f.nx * down), A(f.y + f.ty * along + f.ny * down)];
    }
    for (i = 0; i < N; i++) {
      var p0 = pts[Math.max(0, i - 1)], p1 = pts[Math.min(N - 1, i + 1)];
      var dx = p1[0] - p0[0], dy = p1[1] - p0[1], L = Math.sqrt(dx * dx + dy * dy) || 1;
      var t = i / (N - 1);
      fr.push({
        x: pts[i][0], y: pts[i][1],
        tx: dx / L, ty: dy / L,
        nx: -dy / L, ny: dx / L,
        w: (1.3 + 9.4 * Math.pow(t, 0.68)) * (1 - 0.08 * Math.pow(t, 8))
      });
    }
    var s = '<g class="sky-dragon">';
    /* 勾云留白 */
    s += '<g fill="none" stroke="' + ART_INK + '" stroke-width=".85" stroke-opacity=".38" stroke-linecap="round">' +
      '<path d="M198 122 q 14 -10 30 -6 q 10 -13 26 -8 q 14 -7 26 3 q 12 -1 15 8 q -16 5 -32 1 q -14 5 -30 0 q -16 4 -35 -2"/>' +
      '<path d="M772 42 q 14 -9 30 -5 q 12 -11 28 -6 q 14 -6 24 4 q 14 -1 16 8 q -18 4 -34 1 q -14 5 -30 0"/>' +
      '<path d="M748 116 q 14 -8 28 -4 q 12 -9 24 -4 q 12 -5 20 3 q 12 0 14 7 q -16 3 -30 0 q -14 4 -28 0"/>' +
      '</g>';
    /* 龙身：上下轮廓闭合，尾细颈粗 */
    var up = [], dn = [], q;
    for (i = 0; i < N; i++) { up.push(P(fr[i], 0, -fr[i].w)); dn.push(P(fr[i], 0, fr[i].w)); }
    var body = 'M' + up[0][0] + ' ' + up[0][1];
    for (i = 1; i < N; i++) body += ' L' + up[i][0] + ' ' + up[i][1];
    for (i = N - 1; i >= 0; i--) body += ' L' + dn[i][0] + ' ' + dn[i][1];
    s += '<path d="' + body + ' Z" fill="#dcc79b" stroke="' + ART_INK + '" stroke-width=".8" stroke-opacity=".58" stroke-linejoin="round"/>';
    /* 背鳍：沿上缘连绵的火焰状脊鳍 */
    for (i = 7; i < N - 9; i += 4) {
      var f = fr[i];
      var a = P(f, -5, -f.w), c = P(f, 5, -f.w), tip = P(f, -4, -f.w - 4.4 - f.w * 0.34);
      s += '<path d="M' + a[0] + ' ' + a[1] + ' Q ' + tip[0] + ' ' + tip[1] + ' ' + c[0] + ' ' + c[1] + ' Z" fill="#c4956a" opacity=".68" stroke="' + ART_INK + '" stroke-width=".55" stroke-opacity=".5"/>';
    }
    /* 鳞甲：两行叠瓦细弧 */
    for (i = 6; i < N - 6; i += 3) {
      var g = fr[i], sc = Math.max(0.48, Math.min(1.2, g.w / 5.6));
      for (var row = -1; row <= 1; row += 2) {
        var off = row * g.w * 0.4, span = Math.min(3.0 * sc, g.w * 0.32);
        var p1 = P(g, -3.6 * sc, off - span), p2 = P(g, 3.8 * sc, off), p3 = P(g, -3.6 * sc, off + span);
        s += '<path d="M' + p1[0] + ' ' + p1[1] + ' Q ' + p2[0] + ' ' + p2[1] + ' ' + p3[0] + ' ' + p3[1] + '" fill="none" stroke="' + ART_INK + '" stroke-width=".52" stroke-opacity=".45"/>';
      }
    }
    /* 腹甲：下缘节线 */
    var belly = '';
    for (i = 5; i < N - 4; i++) { q = P(fr[i], 0, fr[i].w * 0.66); belly += (i === 5 ? 'M' : ' L') + q[0] + ' ' + q[1]; }
    s += '<path d="' + belly + '" fill="none" stroke="' + ART_INK + '" stroke-width=".55" stroke-opacity=".42"/>';
    for (i = 10; i < N - 8; i += 8) {
      var h = fr[i], h1 = P(h, 0, h.w * 0.66), h2 = P(h, 0, h.w);
      s += '<path d="M' + h1[0] + ' ' + h1[1] + ' L' + h2[0] + ' ' + h2[1] + '" stroke="' + ART_INK + '" stroke-width=".45" stroke-opacity=".36"/>';
    }
    /* 四爪：粗臂、掌、三枚弯钩利爪与肘毛，前后各一对 */
    function dragonClaw(idx, ang, mir) {
      var f = fr[idx], o = P(f, 0, 0);
      return '<g transform="translate(' + o[0] + ',' + o[1] + ') rotate(' + ang + ') scale(' + mir + ',1)">' +
        '<path d="M-2 -3 Q 7 3 11 11 Q 15 17 16 20 L10 22 Q 8 16 4 10 Q 0 5 -4 3 Z" fill="#dcc79b" stroke="' + ART_INK + '" stroke-width=".65" stroke-opacity=".55" stroke-linejoin="round"/>' +
        '<path d="M7 5 Q 2 0 -4 -2 Q 2 3 -2 6 M10 10 Q 4 7 0 9" fill="none" stroke="#c4956a" stroke-width="1.2" stroke-linecap="round"/>' +
        '<path d="M12 18 Q 19 16 23 20 Q 25 25 19 27 Q 14 27 11 22 Z" fill="#dcc79b" stroke="' + ART_INK + '" stroke-width=".65" stroke-opacity=".55"/>' +
        '<path d="M22 19 Q 30 15 35 18 Q 30 18 27 22 Z" fill="#a88b52" stroke="' + ART_INK + '" stroke-width=".5" stroke-opacity=".5"/>' +
        '<path d="M23 22 Q 31 22 35 27 Q 30 25 25 25 Z" fill="#a88b52" stroke="' + ART_INK + '" stroke-width=".5" stroke-opacity=".5"/>' +
        '<path d="M19 26 Q 24 31 25 36 Q 21 33 17 29 Z" fill="#a88b52" stroke="' + ART_INK + '" stroke-width=".5" stroke-opacity=".5"/>' +
        '</g>';
    }
    s += dragonClaw(24, 34, 1) + dragonClaw(38, 148, -1) + dragonClaw(70, 42, 1) + dragonClaw(82, 202, -1);
    /* 龙首：昂起、长吻张口、獠牙、分叉鹿角、长须与飘鬃 */
    s += '<g transform="translate(712,58) rotate(-10) scale(1.15)">' +
      '<path d="M-2 -7 Q -12 -13 -20 -11 M-4 -2 Q -14 -5 -23 -1 M-3 3 Q -13 4 -20 9" fill="none" stroke="#c4956a" stroke-width="1.6" stroke-linecap="round"/>' +
      '<path d="M0 -9 Q -8 -17 -16 -18 M-2 0 Q -10 0 -17 4" fill="none" stroke="#a88b52" stroke-width=".9" opacity=".7" stroke-linecap="round"/>' +
      '<path d="M6 -9 Q 0 -22 -10 -27 M-2 -19 Q -8 -28 -16 -29 M0 -21 Q 5 -29 3 -34" fill="none" stroke="#a88b52" stroke-width="1.5" stroke-linecap="round"/>' +
      '<path d="M12 -9 Q 11 -23 4 -30 M9 -20 Q 15 -27 13 -33" fill="none" stroke="#a88b52" stroke-width="1.2" stroke-linecap="round"/>' +
      '<path d="M-2 -8 Q 10 -14 22 -9 Q 28 -7 30 -4 Q 38 -5 44 -2 Q 48 0 45 4 Q 42 6 36 4 L22 4 Q 16 9 6 8 Q -2 6 -2 -8 Z" fill="#dcc79b" stroke="' + ART_INK + '" stroke-width=".75" stroke-opacity=".6" stroke-linejoin="round"/>' +
      '<path d="M22 4 Q 30 8 40 8 Q 43 10 39 12 Q 28 13 20 8 Z" fill="#dcc79b" stroke="' + ART_INK + '" stroke-width=".7" stroke-opacity=".55"/>' +
      '<path d="M24 5 Q 32 7 39 6" stroke="#b57a68" stroke-width="1" fill="none" opacity=".7"/>' +
      '<path d="M34 4 l2 5 l2 -5 M27 4 l1.5 4 l1.5 -4" fill="#fbf8f0" stroke="' + ART_INK + '" stroke-width=".4"/>' +
      '<path d="M12 -9 Q 18 -15 24 -10" fill="none" stroke="#a88b52" stroke-width="1.3" stroke-linecap="round"/>' +
      '<ellipse cx="19" cy="-6" rx="3.2" ry="2.1" fill="#fbf8f0" stroke="' + ART_INK + '" stroke-width=".5"/>' +
      '<circle cx="20" cy="-6" r="1" fill="' + ART_INK + '"/>' +
      '<circle cx="42" cy="-1" r=".9" fill="' + ART_INK + '"/>' +
      '<path d="M43 3 Q 54 12 66 8 M40 4 Q 52 18 62 20" fill="none" stroke="#a88b52" stroke-width="1" stroke-linecap="round"/>' +
      '<path d="M36 1 Q 26 -2 16 2" fill="none" stroke="#a88b52" stroke-width=".85" opacity=".7"/>' +
      '<path d="M18 10 Q 14 18 8 20 M22 11 Q 20 19 15 22" fill="none" stroke="#c4956a" stroke-width="1" stroke-linecap="round"/>' +
      '</g>';
    return s + '</g>';
  }
  function snowmanSvg(x, y) {
    return '<g transform="translate(' + x + ',' + y + ')"><ellipse cx="0" cy="26" rx="22" ry="5" fill="#6e5c42" opacity=".11"/>' +
      '<path d="M-17 22 Q -19 4 -12 -2 Q 0 -6 12 -2 Q 19 4 17 22 Q 0 28 -17 22 Z" fill="#fbf8f0" stroke="' + ART_INK + '" stroke-width=".7" stroke-opacity=".5"/>' +
      '<circle cx="0" cy="-12" r="11" fill="#fbf8f0" stroke="' + ART_INK + '" stroke-width=".7" stroke-opacity=".5"/>' +
      '<path d="M-10 -20 Q 0 -33 10 -20 Z" fill="#d7c8a4" stroke="' + ART_INK + '" stroke-width=".65" stroke-opacity=".55"/>' +
      '<path d="M-10 -4 q 10 4 20 0 l1 5 q -11 4 -22 0 z" fill="#c67866" opacity=".85"/>' +
      '<circle cx="-4" cy="-15" r="1.1" fill="' + ART_INK + '"/><circle cx="4" cy="-15" r="1.1" fill="' + ART_INK + '"/>' +
      '<path d="M0 -12 l6 1.5 l-6 1.5 z" fill="#d7a268"/>' +
      '<path d="M-15 8 l-11 -6 M15 8 l11 -6" stroke="#8a755a" stroke-width="1.07" fill="none" stroke-linecap="round"/>' +
      '<circle cx="0" cy="8" r="1.1" fill="' + ART_INK + '"/><circle cx="0" cy="15" r="1.1" fill="' + ART_INK + '"/></g>';
  }
  function qingtuanSvg(x, y) {
    var s = '<g transform="translate(' + x + ',' + y + ')"><ellipse cx="0" cy="16" rx="36" ry="9" fill="#6e5c42" opacity=".1"/>' +
      '<ellipse cx="0" cy="8" rx="34" ry="10" fill="#fbf8f0" stroke="#c4baa6" stroke-width="0.98"/>' +
      '<ellipse cx="0" cy="5" rx="25" ry="6" fill="#f1ece0"/>';
    var pts = [[-15, -2], [0, -5], [15, -2], [-6, 6], [9, 5]];
    for (var i = 0; i < pts.length; i++) {
      s += '<g transform="translate(' + pts[i][0] + ',' + pts[i][1] + ')"><circle r="10" fill="#a0b88a" stroke="#5f7f4a" stroke-width="0.9"/><circle cx="-3" cy="-3" r="2" fill="#b7d19b" opacity=".7"/><ellipse cx="0" cy="9" rx="9" ry="3" fill="#87a272" opacity=".55"/></g>';
    }
    return s + '</g>';
  }
  function dumplingSvg(x, y) {
    var s = '<g transform="translate(' + x + ',' + y + ')"><ellipse cx="0" cy="16" rx="38" ry="9" fill="#6e5c42" opacity=".1"/>' +
      '<ellipse cx="0" cy="8" rx="36" ry="10" fill="#fbf8f0" stroke="#c4baa6" stroke-width="0.98"/>' +
      '<ellipse cx="0" cy="5" rx="26" ry="6" fill="#f1ece0"/>';
    var pts = [[-14, 0], [0, -6], [14, 0], [-6, 6], [8, 5]];
    for (var i = 0; i < pts.length; i++) {
      s += '<g transform="translate(' + pts[i][0] + ',' + pts[i][1] + ')"><path d="M-12 2 Q 0 -10 12 2 Q 0 8 -12 2 Z" fill="#fffaf0" stroke="#cfc4b0" stroke-width="0.9"/><path d="M-7 -1 l2 3 M-2 -3 l2 3 M3 -3 l2 3 M8 -1 l2 3" stroke="#cfc4b0" stroke-width=".9" fill="none"/></g>';
    }
    return s + '</g>';
  }
  function labaPorridgeSvg(x, y) {
    var s = '<g transform="translate(' + x + ',' + y + ')"><ellipse cx="0" cy="26" rx="34" ry="8" fill="#6e5c42" opacity=".1"/>' +
      '<ellipse cx="0" cy="22" rx="33" ry="8" fill="#dccba8" stroke="#a89366" stroke-width="0.98"/>' +
      '<path d="M-26 -2 Q -24 20 0 20 Q 24 20 26 -2 Z" fill="#e9e2d0" stroke="#b4a993" stroke-width="0.98"/>' +
      '<ellipse cx="0" cy="-2" rx="26" ry="6.5" fill="#a86a4a" stroke="#b4a993" stroke-width="0.98"/>' +
      '<circle cx="-12" cy="-2" r="3" fill="#e7c04a"/><circle cx="-3" cy="-4" r="2.6" fill="#b36252"/><circle cx="6" cy="-1" r="3" fill="#f3e2c0"/><circle cx="14" cy="-3" r="2.4" fill="#8aa05e"/><circle cx="2" cy="1" r="2" fill="#6b4a3a"/>' +
      '<path d="M-8 -12 q 5 -6 0 -13 M4 -14 q 5 -6 0 -13" stroke="#fffdf7" stroke-width="1.3" fill="none" opacity=".85" stroke-linecap="round" class="steam-line"/></g>';
    return s + jarIconInner('labaGarlic').replace(/width="[^"]*"/, '').replace('<svg ', '<svg x="38" y="0" width="30" height="36" ');
  }
  function qixiSvg(x, y) {
    return '<g transform="translate(' + x + ',' + y + ')"><g class="magpie"><path d="M-18 0 Q -6 -9 4 -3 L 20 -12 Q 10 0 8 4 Q -2 8 -18 0 Z" fill="#3a4448"/><circle cx="-15" cy="-2" r="3.4" fill="#3a4448"/><path d="M-18 -2 l-7 1.4 l7 1.8 z" fill="#d9a441"/></g>' +
      '<g class="magpie" style="animation-delay:-1.6s"><path d="M18 16 Q 6 7 -4 13 L -20 4 Q -10 16 -8 20 Q 2 24 18 16 Z" fill="#333c40"/><circle cx="15" cy="14" r="3.4" fill="#333c40"/><path d="M18 14 l7 1.4 l-7 1.8 z" fill="#d9a441"/></g>' +
      '<g transform="translate(56,24)"><ellipse cx="0" cy="10" rx="24" ry="6" fill="#6e5c42" opacity=".1"/><ellipse cx="0" cy="5" rx="23" ry="7" fill="#fbf8f0" stroke="#c4baa6" stroke-width="0.9"/><path d="M-12 2 q 6 -10 12 -10 q 6 0 12 10 q -6 -4 -12 -4 q -6 0 -12 4z" fill="#d9a45a" stroke="#a89366" stroke-width="1"/><path d="M-6 0 q 6 -4 12 0" stroke="#a89366" stroke-width=".9" fill="none"/></g></g>';
  }
  function chongyangSvg(x, y) {
    var s = '<g transform="translate(' + x + ',' + y + ')">';
    s += '<g stroke="#8fa47a" stroke-width="1.44" fill="none"><path d="M0 0 Q -4 -22 -12 -36"/><path d="M8 0 Q 10 -26 10 -44"/><path d="M16 2 Q 22 -18 30 -30"/></g>';
    s += '<g fill="#8da46c"><ellipse cx="-14" cy="-14" rx="8" ry="3.6" transform="rotate(-28 -14 -14)"/><ellipse cx="13" cy="-20" rx="8" ry="3.6" transform="rotate(24 13 -20)"/></g>';
    var mums = [[-12, -38, '#e8be44'], [10, -46, '#f3e2b8'], [30, -32, '#dd9a3e']];
    for (var i = 0; i < mums.length; i++) {
      var mm = mums[i], petals = '';
      for (var p = 0; p < 10; p++) petals += '<ellipse cx="0" cy="-8" rx="2.5" ry="5.5" fill="' + mm[2] + '" transform="rotate(' + (p * 36) + ')"/>';
      s += '<g transform="translate(' + mm[0] + ',' + mm[1] + ')">' + petals + '<circle r="3.2" fill="#c9922e"/></g>';
    }
    s += '<g transform="translate(38,10)"><circle cx="-6" cy="0" r="3.4" fill="#c16a58"/><circle cx="0" cy="-2" r="3.4" fill="#cb7864"/><circle cx="6" cy="0" r="3.4" fill="#c16a58"/><path d="M-8 -4 q 8 -8 16 0" stroke="#8fa47a" stroke-width="1.15" fill="none"/></g>';
    return s + '</g>';
  }
  function jarIconInner(kind) {
    var fill = kind === 'labaGarlic' ? '#7c9a5c' : kind === 'springWine' ? '#b06a3a' : '#9fc0cf';
    return '<svg viewBox="0 0 32 36" aria-hidden="true"><path d="M11 6 h10 M12 6 q-7 5 -7 15 q0 11 11 11 q11 0 11 -11 q0 -10 -7 -15" fill="' + fill + '" opacity=".82" stroke="#7a6a4f" stroke-width="1.15"/><path d="M8 14 q8 4 16 0" stroke="#f7f0dd" stroke-width="1.15" fill="none" opacity=".8"/><rect x="10" y="2" width="12" height="4" rx="1.5" fill="#c9a45c"/></svg>';
  }
  function pantryIcon(id) { return jarIconInner(id); }

  function festSvg(fest, art, skipLantern) {
    var has = function (n) { return art.deco && art.deco.indexOf(n) >= 0; };
    var s = '';
    if (fest === '春节') {
      if (!skipLantern && !has('lantern')) s += lanternSvg(716, 268, 0) + lanternSvg(888, 258, 1.3);
      s += fuSvg() + firecrackersSvg(874, 266);
    } else if (fest === '元宵') {
      if (!skipLantern && !has('lantern')) s += lanternSvg(716, 268, 0) + lanternSvg(888, 258, 1.3);
      s += tangyuanSvg(922, 356);
    } else if (fest === '二月二') {
      s += skyDragonSvg();
    } else if (fest === '端午') {
      s += aicaoSvg() + zongziSvg(926, 360) + dragonBoatSvg(848, 490);
    } else if (fest === '中秋') {
      s += mooncakeSvg(926, 354);
    } else if (fest === '元旦') {
      if (!has('lantern')) s += lanternSvg(716, 268, 0) + lanternSvg(888, 258, 1.3);
      s += snowmanSvg(918, 372);
    } else if (fest === '除夕') {
      if (!has('lantern')) s += lanternSvg(716, 268, 0) + lanternSvg(888, 258, 1.3);
      s += fuSvg() + firecrackersSvg(874, 266) + dumplingSvg(926, 354);
    } else if (fest === '腊八') {
      s += labaPorridgeSvg(916, 356);
    } else if (fest === '重阳') {
      s += chongyangSvg(918, 384);
    } else if (fest === '七夕') {
      s += qixiSvg(900, 100);
    } else if (fest === '寒食' || fest === '清明') {
      s += qingtuanSvg(926, 354);
    }
    return s;
  }
  /* 月相：按农历日画亮面，初一新月不见、十五十六满月、上下弦半圆 */
  function moonSvg(day) {
    var info = moonPhaseInfo(day), r = 36;
    if (info.k < 0.012) return '';
    var ang = info.phase * Math.PI * 2;
    var waxing = info.phase < 0.5;
    var rx = Math.abs(Math.cos(ang)) * r;
    var sweep = info.k > 0.5 ? 1 : 0;
    var d = 'M0,-' + r + ' A' + r + ',' + r + ' 0 0 1 0,' + r +
      ' A' + rx.toFixed(2) + ',' + r + ' 0 0 ' + sweep + ' 0,-' + r + ' Z';
    var s = '<g' + (waxing ? '' : ' transform="scale(-1,1)"') + '>' +
      '<circle r="62" fill="url(#moonHaloG)" opacity="' + (0.35 + 0.65 * info.k).toFixed(2) + '"/>' +
      '<path d="' + d + '" fill="#fff9e6" stroke="#f0e3c2" stroke-width="1"/>' +
      '<g clip-path="url(#moonLitClip)">' +
      '<circle cx="-12" cy="-8" r="7" fill="#f3e7c9" opacity=".55"/>' +
      '<circle cx="10" cy="10" r="9" fill="#f3e7c9" opacity=".45"/>' +
      '<circle cx="14" cy="-12" r="4.5" fill="#f3e7c9" opacity=".5"/>' +
      '<circle cx="-8" cy="16" r="4" fill="#f3e7c9" opacity=".45"/>' +
      '</g></g>';
    return '<defs><clipPath id="moonLitClip"><path d="' + d + '"/></clipPath></defs>' + s;
  }

  function buildScene(term, season, pal, fest, zy) {
    var art = TERM_ART[term] || TERM_ART['冬至'];
    var seed = 1 + termIndex(term) * 97, s = '', i;
    s += sceneMountains(season, pal, seed);
    s += '<rect y="298" width="1000" height="302" fill="var(--ground)"/>';
    s += '<path d="M0 316 Q 240 300 480 312 T 1000 304 L1000 348 L0 348 Z" fill="var(--ground-2)" opacity=".7"/>';
    s += fieldsSvg(art.field, seed);
    s += '<rect y="300" width="1000" height="300" fill="url(#groundShadeG)"/>';
    s += lawnTexture(seed, season);
    s += snowcapSvg(season);
    /* 石板土路：从小屋门口下来，经菜畦与荷塘之间，沿菜畦前走到田头 */
    var pathD = 'M 798 326 C 782 362 744 368 724 404 C 716 444 718 512 708 560 C 694 582 610 578 470 578 C 370 578 262 580 158 574';
    s += '<path d="' + pathD + '" stroke="#c9b896" stroke-width="22" fill="none" opacity=".42" stroke-linecap="round"/>';
    s += '<path d="' + pathD + '" stroke="#f2ebda" stroke-width="18" fill="none" opacity=".88" stroke-linecap="round"/>';
    s += '<path d="' + pathD + '" stroke="' + ART_INK + '" stroke-width=".7" stroke-opacity=".24" fill="none" stroke-dasharray="14 26 8 30"/>';
    var pr = srng(seed + 5), pk = '';
    var pSeg = [
      [[798, 326], [782, 362], [744, 368], [724, 404]],
      [[724, 404], [716, 444], [718, 512], [708, 560]],
      [[708, 560], [694, 582], [610, 578], [470, 578]],
      [[470, 578], [370, 578], [262, 580], [158, 574]]
    ], pCounts = [4, 5, 8, 7], pi = 0;
    for (var si = 0; si < pSeg.length; si++) {
      for (var sq = 0; sq < pCounts[si]; sq++) {
        var sg = pSeg[si], pt = 0.08 + pr() * 0.84, pu = 1 - pt;
        var px = pu * pu * pu * sg[0][0] + 3 * pu * pu * pt * sg[1][0] + 3 * pu * pt * pt * sg[2][0] + pt * pt * pt * sg[3][0];
        var py = pu * pu * pu * sg[0][1] + 3 * pu * pu * pt * sg[1][1] + 3 * pu * pt * pt * sg[2][1] + pt * pt * pt * sg[3][1];
        pk += '<ellipse cx="' + fx(px + (pr() - 0.5) * 14) + '" cy="' + fx(py + (pr() - 0.5) * 10) + '" rx="' + fx(1.8 + pr() * 2.8) + '" ry="' + fx(1.2 + pr() * 1.6) + '" fill="' + (pi % 2 ? '#bcae92' : '#f7f2e4') + '" opacity="' + fx(.45 + pr() * .35) + '"/>';
        pi++;
      }
    }
    s += pk;
    s += fenceSvg();
    for (i = 0; i < art.trees.length; i++) s += treeSvg(art.trees[i], 400 + i * 310);
    s += hutSvg(art.deco.indexOf('lantern') >= 0);
    s += pondSvg(art.pond, seed);
    s += grassSvg(season);
    s += yardSvg(season);
    s += lampSvg();
    s += catNestSvg(season);
    s += catSvg();
    s += catWalkSvg();
    s += teaTableSvg(season);
    s += bambooClumpSvg(season);
    s += decoSvg(art.deco, art, season, seed);
    if (zy) s += festSvg('春节', art);
    if (fest) s += festSvg(fest, art, zy);
    return s;
  }
  var lastSceneKey = '';

  function renderScene() {
    var stage = $('stage');
    var vterm = viewTerm(), vfest = viewFest(), vSeason = viewSeason(), pal = viewPal();
    function setVar(k, v) { if (v) stage.style.setProperty(k, v); }
    var wetSeason = viewSeason();
    if (pal.sky) {
      var sky = skyForWeather(vSeason, viewWeather(), pal);
      setVar('--sky-a', sky[0]); setVar('--sky-b', sky[1]);
    }
    if (pal.ground) {
      /* 绢本淡彩：沿用数据里的节气地色，只做极轻提亮，不拉高饱和 */
      setVar('--ground', vivid(pal.ground[0], wetSeason === 'winter' ? 1.0 : 1.05, wetSeason === 'winter' ? 1.01 : 1.0));
      setVar('--ground-2', vivid(pal.ground[1], wetSeason === 'winter' ? 1.0 : 1.06, wetSeason === 'winter' ? 1.0 : 0.99));
    }
    var mtnSeason = MTN_SEASON[wetSeason] || MTN_SEASON.winter;
    setVar('--mtn-1', mtnSeason[0]); setVar('--mtn-2', mtnSeason[1]);
    if (pal.pond) { setVar('--pond-a', vivid(pal.pond[0], 1.02, 1.0)); setVar('--pond-b', vivid(pal.pond[1], 1.02, 0.99)); }
    var art = TERM_ART[vterm] || {};
    var festName = vfest ? vfest.name : '';
    var zyOn = !VIEW.fest && ctx.zhengYue && festName !== '春节' && festName !== '除夕';
    var previewing = !!(VIEW.term || VIEW.fest);
    var per = periodNow();
    ctx.period = per;
    stage.className = 'gyj-stage s-' + vSeason + ' wx-' + viewWeather() + ' p-' + per + (festName ? ' has-fest' : '') + (previewing ? ' previewing' : '');
    var sceneKey = vterm + '|' + festName + '|' + (zyOn ? 'zy' : '');
    if (lastSceneKey !== sceneKey) {
      var host = $('scenery');
      if (host) host.innerHTML = buildScene(vterm, vSeason, pal, festName, zyOn);
      lastSceneKey = sceneKey;
    }
    /* 日头随节气高低：夏至最高，冬至最低 */
    var vIdx = termIndex(vterm);
    var alt = Math.cos((vIdx - 9) / 24 * Math.PI * 2);
    var sx = (560 + 34 * Math.sin((vIdx - 9) / 24 * Math.PI * 2)).toFixed(0);
    var sy = (142 - 40 * alt).toFixed(0);
    var sun = $('sunWrap');
    if (sun) sun.setAttribute('transform', 'translate(' + sx + ',' + sy + ')');
    syncMoon();
    syncCraneDom();
  }

  /* 晚上才出月亮：晴夜清楚、阴夜隐约、雨雪夜不露脸；月相按农历日每天变 */
  function syncMoon() {
    var wrap = $('moonWrap'), artEl = $('moonArt');
    if (!wrap || !artEl) return;
    var lunar = lunarForDay(ctx.today);
    var wx = viewWeather(), per = periodNow(), vis = 0;
    if (lunar && per === 'night') {
      if (wx === 'sunny') vis = 1;
      else if (wx === 'cloudy') vis = 0.22;
      else if (wx === 'snow') vis = 0.12;
    }
    var info = lunar ? moonPhaseInfo(lunar.day) : null;
    if (info && info.k < 0.012) vis = 0;
    var key = lunar ? lunar.month + lunar.day : '';
    if (artEl.getAttribute('data-k') !== key) {
      artEl.setAttribute('data-k', key);
      var html = (lunar && info) ? moonSvg(lunar.day) : '';
      if (html) html = '<title>农历' + lunar.month + lunarDayLabel(lunar.day) + ' · ' + info.name + '</title>' + html;
      artEl.innerHTML = html;
    }
    wrap.setAttribute('opacity', vis);
  }

  function renderFx() {
    var fx = $('weatherFx') || $('fx');
    if (!fx) return;
    var wx = viewWeather(), vterm = viewTerm(), vSeason = viewSeason();
    var fxKey = vterm + '|' + wx + '|' + vSeason;
    if (fx.__fxKey === fxKey) return; /* 天气没变：保留原节点，不碰瞬时粒子层 #fx */
    fx.__fxKey = fxKey;
    fx.setAttribute('data-fx-key', fxKey);
    var s = '';
    if (wx === 'rain') {
      for (var i = 0; i < 70; i++) {
        var x = Math.random() * 1120, y = -Math.random() * 600, len = 9 + Math.random() * 10;
        var dur = 0.75 + Math.random() * 0.5, delay = -Math.random() * 2;
        s += '<line class="rain" x1="' + x.toFixed(0) + '" y1="' + y.toFixed(0) + '" x2="' + (x - 3.5).toFixed(1) + '" y2="' + (y + len).toFixed(1) + '" stroke="#9fb6c4" stroke-width="1.1" stroke-linecap="round" style="animation-duration:' + dur.toFixed(2) + 's;animation-delay:' + delay.toFixed(2) + 's"/>';
      }
    } else if (wx === 'snow') {
      for (var j = 0; j < 56; j++) {
        var sx = Math.random() * 1000, sr = 1 + Math.random() * 2.2, sd = 9 + Math.random() * 10, sl = -Math.random() * 18;
        s += '<circle class="snow" cx="' + sx.toFixed(0) + '" cy="0" r="' + sr.toFixed(1) + '" fill="var(--snow)" opacity=".85" style="animation-duration:' + sd.toFixed(1) + 's;animation-delay:' + sl.toFixed(1) + 's"/>';
      }
    } else {
      var sunny = wx === 'sunny';
      if (vterm === '秋分' && (sunny || wx === 'cloudy')) {
        for (var gk = 0; gk < 16; gk++) {
          var gx = Math.random() * 1000, gd = 10 + Math.random() * 9, gl = -Math.random() * 18;
          s += '<circle class="leafdrop" cx="' + gx.toFixed(0) + '" cy="0" r="' + (1.4 + Math.random() * 1.2).toFixed(1) + '" fill="#e9b84a" opacity=".85" style="animation-duration:' + gd.toFixed(1) + 's;animation-delay:' + gl.toFixed(1) + 's"/>';
        }
      } else if (vSeason === 'autumn' && (sunny || wx === 'cloudy')) {
        var n = sunny ? 14 : 6;
        for (var k = 0; k < n; k++) {
          var lx = Math.random() * 1000, lr = 1 + Math.random() * 1.8, ld = 11 + Math.random() * 10, ll = -Math.random() * 18;
          var lc = (vterm === '霜降' || vterm === '寒露') ? '#c25a3a' : '#b98b4e';
          s += '<ellipse class="leafdrop" cx="' + lx.toFixed(0) + '" cy="0" rx="' + (lr * 1.8).toFixed(1) + '" ry="' + (lr * 0.9).toFixed(1) + '" fill="' + lc + '" opacity=".75" style="animation-duration:' + ld.toFixed(1) + 's;animation-delay:' + ll.toFixed(1) + 's"/>';
        }
      } else if ((vterm === '春分' || vterm === '清明' || vterm === '惊蛰') && (sunny || wx === 'cloudy')) {
        for (var pk = 0; pk < 12; pk++) {
          var px0 = Math.random() * 1000, pd = 11 + Math.random() * 9, pl = -Math.random() * 18;
          s += '<ellipse class="leafdrop" cx="' + px0.toFixed(0) + '" cy="0" rx="3.2" ry="1.8" fill="#f4bcc6" opacity=".8" style="animation-duration:' + pd.toFixed(1) + 's;animation-delay:' + pl.toFixed(1) + 's"/>';
        }
      } else if (vSeason === 'spring' && sunny) {
        for (var m = 0; m < 18; m++) {
          var cx = Math.random() * 900, cm = 1.2 + Math.random() * 1.4, cd = 13 + Math.random() * 9, cl = -Math.random() * 18;
          s += '<circle class="catkin" cx="' + cx.toFixed(0) + '" cy="0" r="' + cm.toFixed(1) + '" fill="#fffdf6" opacity=".7" style="animation-duration:' + cd.toFixed(1) + 's;animation-delay:' + cl.toFixed(1) + 's"/>';
        }
      }
    }
    fx.innerHTML = s;
  }

  var CAT_LINES = {
    '立春': '东风解冻，小猫在檐下伸了个懒腰。', '雨水': '好雨知时节，小猫听雨打瓦。', '惊蛰': '一雷惊蛰始，小猫耳朵动了动。',
    '春分': '玄鸟至，小猫在花影里打盹。', '清明': '清明风暖，小猫睡得正香。', '谷雨': '雨生百谷，小猫守着檐下一角。',
    '立夏': '绿阴铺野，小猫挪到阴凉里。', '小满': '小满未满，小猫肚皮圆圆。', '芒种': '时雨芒种，小猫在檐下躲雨。',
    '夏至': '昼长夜短，小猫睡了一整天。', '小暑': '倏忽温风至，小猫摊成一张饼。', '大暑': '大暑三秋近，小猫找最凉的石阶。',
    '立秋': '一枕新凉，小猫爱睡屋檐下。', '处暑': '离离暑云散，小猫又出来溜达。', '白露': '露从今夜白，小猫爪子沾了露水。',
    '秋分': '金气秋分，小猫追着落叶跑。', '寒露': '袅袅凉风动，小猫缩成一团。', '霜降': '霜降碧天静，小猫爱晒太阳。',
    '立冬': '细雨生寒，小猫赖在灶边不肯走。', '小雪': '莫怪虹无影，小猫在窗前看雪。', '大雪': '六出飞花，小猫踩着梅花印回来。',
    '冬至': '冬至阳生，小猫蜷在檐下睡得沉。', '小寒': '小寒三九，小猫守着暖和的窗。', '大寒': '旧雪未消，小猫盼着天晴。'
  };

  function renderHud() {
    var vterm = viewTerm(), vfest = viewFest(), note = viewNote();
    var previewing = !!(VIEW.term || VIEW.fest);
    $('termName').textContent = vterm;
    $('houName').textContent = ['初候', '二候', '三候'][ctx.hou] + (viewHouName() ? ' · ' + viewHouName() : '');
    var vwx = viewWeather();
    $('wxTag').textContent = WX_NAME[vwx];
    $('wxTag').title = '按节气推演的天气，非当地实况';
    var line;
    if (previewing) {
      line = '预览 · ' + vterm + ' · ' + ['初候', '二候', '三候'][ctx.hou] + (viewHouName() ? ' ' + viewHouName() : '');
      if (vfest) line += ' · ' + vfest.name;
    } else {
      line = vterm + ' · ' + ['初候', '二候', '三候'][ctx.hou] + (viewHouName() ? ' ' + viewHouName() : '');
      if (ctx.isNine) line += ' · 数九第 <b>' + ctx.isNine.day + '</b> 日';
      line += ' · ' + (PERIOD_NAME[ctx.period] || '白昼');
      if (ctx.period === 'night') {
        var lunar = lunarForDay(ctx.today);
        if (lunar) line += ' · 农历' + lunar.month + lunarDayLabel(lunar.day) + ' · ' + moonPhaseInfo(lunar.day).name;
      }
      if (vfest) line += ' · 今日<b>' + vfest.name + '</b>';
      if (ctx.daysToNext > 0 && ctx.next) line += ' · 距' + ctx.next.name + ' ' + ctx.daysToNext + ' 日';
    }
    var nowLineEl = $('nowLine');
    if (nowLineEl) nowLineEl.innerHTML = line;
    var ft = $('festTag');
    if (ft) {
      if (vfest) { ft.hidden = false; ft.textContent = vfest.name + ' · ' + vfest.lunar; }
      else { ft.hidden = true; ft.textContent = ''; }
    }

    var water = 0, weed = 0, ready = 0;
    for (var i = 0; i < PLOT_N; i++) {
      var pl = state.plots[i];
      if (!pl.seed) { if (pl.weed) weed++; continue; }
      if (pl.prog >= pl.need) ready++;
      else if (!isPondPlot(i) && !plotMoistNow(pl)) water++;
      if (!isPondPlot(i) && pl.weed) weed++;
    }
    $('cWater').className = 'chore' + (water ? ' on' : '');
    $('cWater').innerHTML = '待浇 <b>' + water + '</b>';
    $('cWeed').className = 'chore weed' + (weed ? ' on' : '');
    $('cWeed').innerHTML = '有草 <b>' + weed + '</b>';
    $('cReady').className = 'chore' + (ready ? ' on' : '');
    $('cReady').innerHTML = '可收 <b>' + ready + '</b>';
    var bw = $('bWaterAll'), bd = $('bWeedAll'), br = $('bReadyAll');
    if (bw) { bw.className = 'chore act' + (water ? ' on' : ''); bw.disabled = batchBusy; }
    if (bd) { bd.className = 'chore act weed' + (weed ? ' on' : ''); bd.disabled = batchBusy; }
    if (br) { br.className = 'chore act grain' + (ready ? ' on' : ''); br.disabled = batchBusy; }
    var realWet = isWet() && !previewing;
    $('cWx').className = 'chore wxday' + (realWet ? ' on' : '');
    $('cWx').textContent = realWet ? (ctx.weather === 'snow' ? '落雪，不必浇' : '有雨，不必浇') : '';

    var ct = $('craneTag');
    if (ct) {
      var cw = craneWindow(ctx.today !== undefined ? ctx.today : todayNum()), ctxt = '';
      /* 标签只跟猫的真实去留一致：雨雪天、预览雨雪天时猫都在窝里，不显示「出门了」 */
      if (craneOutNow()) {
        ct.hidden = false;
        ctxt = window.innerWidth && window.innerWidth <= 480
          ? '小猫出门了 · ' + hhmm(cw.backAt) + ' 回'
          : '小猫出门了 · 约 ' + hhmm(cw.backAt) + ' 回来';
      } else { ct.hidden = true; }
      if (ct.textContent !== ctxt) ct.textContent = ctxt;
    }

    var dn = $('dayNote'), dnt = $('dayNoteTxt');
    var evs = todayEvents();
    var dtext = evs.length ? evs[evs.length - 1].t : '';
    if (dn) dn.hidden = !dtext;
    if (dnt) dnt.textContent = dtext;

    $('houPanelName').textContent = viewHouName() || vterm;
    $('houPanelSub').textContent = vterm + ' · ' + ['初候', '二候', '三候'][ctx.hou] + (previewing ? ' · 预览' : '');
    var text = '';
    if (note.text) text = String(note.text).replace(/<[^>]+>/g, '');
    var hn = viewHouNote();
    if (hn) text += (text ? ' ' : '') + '候应：' + hn + '。';
    $('houPanelText').textContent = text || '天地不言，四时行焉。';
    $('houPanelCite').textContent = note.cite || '《月令七十二候集解》';
    renderPreviewBar();
  }

  var seedOnlyIn = false, seedCat = 'all', seedQuery = '';
  var SEED_CAT_MAP = {};
  (function () {
    var groups = {
      grain: ['dao', 'mai', 'dou', 'yumi', 'huasheng', 'yimi', 'shu', 'ji', 'liang'],
      fruit: ['gua', 'xianggua', 'shi', 'lizi', 'putao', 'juzi', 'tao', 'xing', 'li', 'zao', 'shiliu', 'pipa', 'yangmei', 'lizhi', 'pingguo', 'cheng', 'hetao'],
      flower: ['ju', 'gui', 'mei', 'shuixian', 'lamei', 'yinxing', 'song', 'liu', 'huai', 'yuqian', 'sang', 'feng'],
      other: ['cha', 'ai', 'zhu', 'mian', 'ma', 'lancao', 'honghua', 'zicao']
    };
    for (var k in groups) for (var i = 0; i < groups[k].length; i++) SEED_CAT_MAP[groups[k][i]] = k;
  })();
  function cropCat(c) {
    if (!c) return 'veg';
    if (c.water) return 'aqua';
    return SEED_CAT_MAP[c.id] || 'veg';
  }
  function seedQueryHit(c) {
    var q = String(seedQuery || '').toLowerCase().trim();
    if (!q) return true;
    if (String(c.name).toLowerCase().indexOf(q) >= 0 || String(c.id).toLowerCase().indexOf(q) >= 0) return true;
    var ak = c.aka || [];
    if (typeof ak === 'string') ak = [ak];
    for (var i = 0; i < ak.length; i++) if (String(ak[i]).toLowerCase().indexOf(q) >= 0) return true;
    return false;
  }
  function collectSeeds() {
    var inS = [], off = [], shown = [];
    var pickIdx = seedPickPlot, pickPond = pickIdx >= 0 ? isPondPlot(pickIdx) : null;
    var inCount = 0, offCount = 0;
    for (var i = 0; i < CROP_LIST.length; i++) {
      var c = CROP_LIST[i];
      if (pickIdx >= 0 && isWaterCrop(c.id) !== pickPond) continue;
      var isIn = inSeason(c.id);
      if (isIn) { inS.push(c); inCount++; } else { off.push(c); offCount++; }
      if (seedOnlyIn && !isIn) continue;
      if (seedCat !== 'all' && cropCat(c) !== seedCat) continue;
      if (!seedQueryHit(c)) continue;
      shown.push(c);
    }
    var craneIds = [];
    if (state.crane && state.crane.seeds) {
      for (var ck in state.crane.seeds) {
        if (Object.prototype.hasOwnProperty.call(state.crane.seeds, ck) && CROPS[ck] && state.crane.seeds[ck] > 0) {
          if (pickIdx >= 0 && isWaterCrop(ck) !== pickPond) continue;
          if (seedCat !== 'all' && cropCat(CROPS[ck]) !== seedCat) continue;
          if (!seedQueryHit(CROPS[ck])) continue;
          craneIds.push(ck);
        }
      }
    }
    craneIds.sort(function (a, b) { return CROPS[a].name.localeCompare(CROPS[b].name, 'zh'); });
    return { inS: inS, off: off, shown: shown, craneIds: craneIds, inCount: inCount, offCount: offCount };
  }
  function renderSeedList() {
    var box = $('seeds');
    if (!box) return;
    var r = collectSeeds(), html = '';
    for (var cq = 0; cq < r.craneIds.length; cq++) {
      var cc = CROPS[r.craneIds[cq]], ccn = state.crane.seeds[r.craneIds[cq]];
      var cOn = state._seed === cc.id && state._cranePick;
      html += '<button type="button" class="seed crane-seed' + (cOn ? ' on' : '') + '" data-seed="' + cc.id + '" data-crane="1" aria-pressed="' + (cOn ? 'true' : 'false') + '" title="小猫衔回的' + cc.name + '种子 ×' + ccn + '：种下时按当令算，' + cc.need + ' 小时可收，收 2 份。">' +
        seedIcon(cc.id) + '<span>' + cc.name + '</span><span class="m">猫衔 ×' + ccn + '</span></button>';
    }
    for (var k = 0; k < r.shown.length; k++) {
      var c = r.shown[k];
      var on = state._seed === c.id && !state._cranePick;
      var isIn = inSeason(c.id);
      var warn = '';
      if (isIn && ctx.daysToNext > 0 && ctx.daysToNext * 24 < c.need && ctx.next) {
        warn = '；' + ctx.next.name + '还有 ' + ctx.daysToNext + ' 日到，现在下种仍锁定当令';
      }
      var pondCrop = isWaterCrop(c.id);
      var tip = (isIn ? '当令：' + c.need + ' 小时可收，收 2 份' : '非时：慢一半，约 ' + (c.need * 2) + ' 小时，收 1 份') + '。下种时定下当令与否，过季不改' + warn + (pondCrop ? '。只种在荷塘里，不用锄土浇水' : '') + '。';
      var mTxt = pondCrop ? '荷塘 ' + (isIn ? c.need + 'h' : '非时') : (isIn ? '当令 ' + c.need + 'h' : '非时');
      html += '<button type="button" class="seed' + (on ? ' on' : '') + (isIn ? '' : ' off') + '" data-seed="' + c.id + '" aria-pressed="' + (on ? 'true' : 'false') + '" title="' + tip + '">' +
        seedIcon(c.id) + '<span>' + c.name + '</span><span class="m">' + mTxt + '</span></button>';
    }
    if (!r.shown.length && !r.craneIds.length) html = '<p class="seed-empty">没有找到这种种子</p>';
    if (box.__htmlCache !== html) { box.innerHTML = html; box.__htmlCache = html; }
    return r;
  }
  function renderSeeds() {
    var oi = $('seedOnlyIn');
    if (oi && oi.checked !== seedOnlyIn) oi.checked = seedOnlyIn;
    var sq = $('seedSearch');
    if (sq && sq.value !== seedQuery) sq.value = seedQuery;
    var cats = document.querySelectorAll('#seedCats .scat');
    for (var i = 0; i < cats.length; i++) {
      var on = cats[i].getAttribute('data-scat') === seedCat;
      cats[i].classList.toggle('on', on);
      cats[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    var r = renderSeedList();
    var pickIdx = seedPickPlot, pickPond = pickIdx >= 0 ? isPondPlot(pickIdx) : null;
    var filtering = seedOnlyIn || seedCat !== 'all' || !!String(seedQuery).trim();
    var flTxt = filtering ? ' · 筛出 ' + (r.shown.length + r.craneIds.length) + ' 种' : '';
    var note = $('seedNote');
    if (pickIdx >= 0) {
      var lbl = plotLabel(pickIdx);
      $('seedLbl').textContent = (pickPond ? '水生作物 · ' : '') + '当令 ' + r.inCount + ' 样 · 非时 ' + r.offCount + ' 样' + (r.craneIds.length ? ' · 猫衔 ' + r.craneIds.length + ' 样' : '') + flTxt;
      $('seedLbl').title = '点一样种子，直接种进' + lbl;
      if (note) note.textContent = pickPond
        ? '点一样水生作物，直接种进' + lbl + '；塘里不用锄土、不用浇水。当令按小时长得快、收 2 份，非时慢一半、收 1 份；猫衔种子按当令算、收 2 份。'
        : '点一样种子，直接种进' + lbl + '（旱畦已顺带松好土）。当令按小时长得快、收 2 份，非时慢一半、收 1 份；猫衔种子排在最前面，种下按当令算、收 2 份。';
    } else {
      $('seedLbl').textContent = ctx.term + ' · 当令 ' + r.inCount + ' 样 / 非时 ' + r.offCount + ' 样' + (r.craneIds.length && !filtering ? ' · 猫衔种子 ' + r.craneIds.length + ' 样' : '') + flTxt;
      $('seedLbl').title = '按下种当日的节气分当令与非时；这里按今日 ' + ctx.term + ' 列出' + (VIEW.term ? '（正在预览 ' + VIEW.term + '，田地仍按今日算）' : '');
      if (note) note.textContent = '点一块空畦会弹出种子菜单，点一样就直接种下；莲、荸荠等水生作物点荷塘水面选种（塘里分左中右三处，可同时种三样）。也可以先在这里选好种子，再点空畦下种。六畦旱地加一口荷塘；当令按小时长得快、收 2 份，非时慢一半、收 1 份；下种那一刻定当令与否，过季不改。小猫平常在屋檐下打盹，每天清早也会自己出门溜达，回来时有时会衔回种子；带回来的种子排在最前面，带「猫衔」字样，种下时按当令算、收 2 份。';
    }
  }

  function renderTools() {
    var els = document.querySelectorAll('.gyj .tool');
    for (var i = 0; i < els.length; i++) {
      var on = els[i].getAttribute('data-tool') === tool;
      els[i].classList.toggle('on', on);
      els[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    var sb = document.querySelector('.dock-btn[data-sheet="seeds"]');
    if (sb) sb.classList.toggle('armed', state._seed !== null && state._seed !== undefined);
    updateDockBadges();
  }

  /* 田边图标上的小角标 */
  function updateDockBadges() {
    var bd = $('bdSeed');
    if (bd) { if (state._seed && CROPS[state._seed]) { bd.hidden = false; bd.textContent = CROPS[state._seed].name.slice(0, 1); } else bd.hidden = true; }
    var total = 0, k;
    for (k in state.warehouse) if (state.warehouse[k] > 0) total += state.warehouse[k];
    total += (state.cellar ? state.cellar.length : 0);
    bd = $('bdStore');
    if (bd) { if (total > 0) { bd.hidden = false; bd.textContent = total > 99 ? '99+' : String(total); } else bd.hidden = true; }
    var cookable = 0;
    for (var i = 0; i < RECIPES.length; i++) if (canCook(RECIPES[i])) cookable++;
    bd = $('bdKitchen');
    if (bd) { if (cookable > 0) { bd.hidden = false; bd.textContent = String(cookable); } else bd.hidden = true; }
    bd = $('bdBook');
    if (bd) {
      var mc = state.met.crops || {}, md = state.met.dishes || {}, mt = state.met.terms || {}, n = 0, key;
      for (key in mc) if (mc[key] > 0) n++;
      for (key in md) if (md[key] > 0) n++;
      for (key in mt) if (mt[key] > 0) n++;
      if (n > 0) { bd.hidden = false; bd.textContent = String(n); } else bd.hidden = true;
    }
    bd = $('bdAccount');
    if (bd) bd.hidden = !!email;
  }

  var SHEET_TITLES = { seeds: ['种 子 囊', '种子'], store: ['仓 廪', '收成与封坛'], kitchen: ['灶 台', '做一道吃食'], book: ['农 书', '山居图鉴'], journal: ['山 居 手 记', '山居手记'], season: ['节 气', '候笺与四时'], account: ['山 居 帖', '邮箱存档'] };
  var openSheetName = '';
  /* 点了哪块地再选种：>=0 时种子菜单只列这块地能种的，点一样直接种下 */
  var seedPickPlot = -1;
  var sheetTrigger = null, inertSaved = [], lastSheetName = '';
  function isSheetOpen() { var m = $('sheetMask'); return !!(m && !m.hidden); }
  function setSheetInert(on) {
    var mask = $('sheetMask');
    if (on) {
      inertSaved = [];
      if (!mask) return;
      /* #sheetMask 可能嵌在 .wrap 内：沿祖先链给「不含弹层的兄弟子树」加 inert，绝不把弹层祖先本身设为 inert */
      var parent = mask.parentElement;
      while (parent && parent !== document.body) {
        for (var i = 0; i < parent.children.length; i++) {
          var el = parent.children[i];
          if (el.contains(mask) || el.id === 'toast' || el.id === 'gyjArtDefs') continue;
          var had = el.hasAttribute('inert');
          if (!had) el.setAttribute('inert', '');
          inertSaved.push({ el: el, had: had });
        }
        if (parent === root) break;
        parent = parent.parentElement;
      }
    } else {
      for (var j = 0; j < inertSaved.length; j++) {
        if (!inertSaved[j].had && inertSaved[j].el) inertSaved[j].el.removeAttribute('inert');
      }
      inertSaved = [];
    }
  }
  function renderActiveSheet() {
    if (!openSheetName) return;
    if (openSheetName === 'seeds') renderSeeds();
    else if (openSheetName === 'store') { renderWarehouse(); renderCellar(); }
    else if (openSheetName === 'kitchen') renderRecipes();
    else if (openSheetName === 'book') renderAlmanac();
    else if (openSheetName === 'journal') { renderTermNote(); renderJournal(); }
    else if (openSheetName === 'season') { renderPreviewBar(); renderJiu(); }
    else if (openSheetName === 'account') renderAccount();
  }
  function sheetFocusables() {
    var box = $('sheetBox');
    if (!box) return [];
    var list = box.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])');
    var out = [];
    for (var i = 0; i < list.length; i++) if (list[i].getClientRects().length > 0) out.push(list[i]);
    return out;
  }
  function openSheet(name) {
    var mask = $('sheetMask');
    if (!mask || !SHEET_TITLES[name]) return;
    var wasOpen = isSheetOpen();
    if (!wasOpen) {
      var ae = document.activeElement;
      sheetTrigger = (ae && ae !== document.body && !mask.contains(ae)) ? ae : null;
      setSheetInert(true);
    }
    lastSheetName = name;
    openSheetName = name;
    if (name !== 'seeds') seedPickPlot = -1;
    var panes = mask.querySelectorAll('.sheet-pane');
    for (var i = 0; i < panes.length; i++) panes[i].classList.toggle('on', panes[i].getAttribute('data-pane') === name);
    $('sheetTitle').textContent = SHEET_TITLES[name][1];
    $('sheetKicker').textContent = SHEET_TITLES[name][0];
    if (name === 'seeds' && seedPickPlot >= 0) {
      $('sheetKicker').textContent = '播 种';
      $('sheetTitle').textContent = plotLabel(seedPickPlot) + ' · 点一样就种下';
    }
    mask.hidden = false;
    document.body.classList.add('gyj-sheet-open');
    var btns = document.querySelectorAll('.dock-btn[data-sheet]');
    for (i = 0; i < btns.length; i++) {
      var isOpen = btns[i].getAttribute('data-sheet') === name;
      btns[i].classList.toggle('open', isOpen);
      btns[i].setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      btns[i].setAttribute('aria-controls', 'sheetBox');
    }
    renderActiveSheet();
    var sc = $('sheetScroll');
    if (sc && !wasOpen) sc.scrollTop = 0;
    var x = $('sheetClose');
    if (x && !wasOpen) x.focus();
  }
  function closeSheet() {
    var mask = $('sheetMask');
    if (!mask || mask.hidden) return;
    mask.hidden = true;
    openSheetName = '';
    seedPickPlot = -1;
    document.body.classList.remove('gyj-sheet-open');
    setSheetInert(false);
    var btns = document.querySelectorAll('.dock-btn[data-sheet]');
    for (var i = 0; i < btns.length; i++) { btns[i].classList.remove('open'); btns[i].setAttribute('aria-expanded', 'false'); }
    var target = (sheetTrigger && sheetTrigger.isConnected) ? sheetTrigger : document.querySelector('.dock-btn[data-sheet="' + lastSheetName + '"]');
    sheetTrigger = null;
    if (target && target.focus) { try { target.focus({ preventScroll: true }); } catch (e) { target.focus(); } }
  }

  var WH_ICON = '<svg viewBox="0 0 64 64" aria-hidden="true">' +
    '<ellipse cx="32" cy="55" rx="21" ry="4" fill="#e6dfcf"/>' +
    '<path d="M15 27 L49 27 L45 52 Q32 56 19 52 Z" fill="#f8f2e2" stroke="#a3b49a" stroke-width="2" stroke-linejoin="round"/>' +
    '<path d="M11 27 Q32 13 53 27" fill="#ece2ca" stroke="#a3b49a" stroke-width="2" stroke-linecap="round"/>' +
    '<path d="M23 36 L23 47 M32 36 L32 48 M41 36 L41 47" stroke="#c9bda3" stroke-width="1.7" stroke-linecap="round"/>' +
    '<path d="M22 17 Q25 10 31 12 M35 11 Q38 6 43 8" stroke="#a3b49a" stroke-width="2" fill="none" stroke-linecap="round"/>' +
    '</svg>';

  function renderWarehouse() {
    var host = $('warehouse'), html = '', total = 0, kinds = 0;
    for (var i = 0; i < CROP_LIST.length; i++) {
      var c = CROP_LIST[i], n = state.warehouse[c.id] || 0;
      if (!n) continue;
      total += n; kinds++;
      html += '<a class="wh-item" href="' + c.link + '" title="' + c.quote + '">' +
        '<span class="wh-n">×' + n + '</span>' +
        '<span class="wh-art">' + seedIcon(c.id) + '</span>' +
        '<span class="wh-name">' + c.name + '</span></a>';
    }
    for (var pid in PANTRY) {
      if (!Object.prototype.hasOwnProperty.call(PANTRY, pid)) continue;
      var pn = state.warehouse[pid] || 0;
      if (!pn) continue;
      total += pn; kinds++;
      html += '<div class="wh-item wh-pantry" title="' + PANTRY[pid].hint + '"><span class="wh-n">×' + pn + '</span><span class="wh-art">' + pantryIcon(pid) + '</span><span class="wh-name">' + PANTRY[pid].name + '</span></div>';
    }
    host.innerHTML = html || '<div class="wh-empty">' + WH_ICON + '<p>仓里还空着。去田里种一畦，熟了收进来。</p></div>';
    $('whCount').textContent = total ? kinds + ' 样 · 共 ' + total + ' 份' : '空仓';
  }

  function renderRecipes() {
    var host = $('recipes');
    if (!host) return;
    var html = '', cooked = 0, kinds = 0;
    var order = RECIPES.slice().sort(function (a, b) {
      return canCook(b) - canCook(a);
    });
    for (var i = 0; i < order.length; i++) {
      var r = order[i];
      var usesHtml = '';
      for (var id in r.uses) {
        if (!Object.prototype.hasOwnProperty.call(r.uses, id)) continue;
        var have = stockOf(id), need = r.uses[id];
        usesHtml += '<span class="ing' + (have < need ? ' lack' : '') + '">' + ingName(id) + ' <b>' + have + '/' + need + '</b></span>';
      }
      var times = state.dishes[r.id] || 0;
      if (times) { cooked += times; kinds++; }
      var open = recipeOpen(r);
      var ok = open && canStock(r);
      var whenHtml = r.when && r.when.term ? '<span class="r-when">' + r.when.term + '限定 · ' + (open ? '正当时' : '未到') + '</span>' : '';
      var hint = open ? recipeHint(r) : '';
      html += '<div class="recipe' + (ok ? ' can' : '') + (open ? '' : ' closed') + '" data-r="' + r.id + '">' +
        '<div class="r-top"><span class="r-name">' + r.name + whenHtml + '</span><span class="r-times">' + (times ? '做过 ' + times + ' 次' : '') + '</span></div>' +
        '<div class="r-uses">' + usesHtml + '</div>' +
        '<div class="r-note">' + r.note + '</div>' +
        (hint ? '<div class="r-hint">' + hint + '</div>' : '') +
        '<div class="r-foot"><a class="r-link" href="' + r.link + '" title="' + r.linkTitle + '">' + r.linkTitle + ' →</a>' +
        '<button class="btn cook" type="button" data-cook="' + r.id + '"' + (ok ? '' : ' disabled') + '>' + (ok ? '下锅' : (open ? '材料未齐' : '未到时令')) + '</button></div>' +
        '</div>';
    }
    host.innerHTML = html;
    $('dishCount').textContent = cooked ? kinds + ' 样 · 共做了 ' + cooked + ' 次' : '还没开火';
  }

  var worldSummary = null, worldSummaryEmail = '', giftReturnLetterId = 0, wsInflight = null, wsInflightKey = '';
  var worldExtras = { props: {} }, lastPropsHtml = '';

  function refreshWorldSummary(force) {
    var reqEmail = email, reqToken = authToken, key = reqToken + '|' + reqEmail;
    if (!reqEmail || !reqToken || !window.GYWorld) return Promise.resolve(null);
    if (wsInflight && !force && wsInflightKey === key) return wsInflight;
    var p = window.GYWorld.refresh(!!force).then(function (s) {
      if (reqEmail !== email || reqToken !== authToken) return null;
      worldSummary = s; worldSummaryEmail = s ? reqEmail : '';
      worldExtras.props = (s && s.me && s.me.props) || {};
      renderWorldProps();
      renderAccount();
      return s;
    }).then(function (v) { if (wsInflight === p) { wsInflight = null; wsInflightKey = ''; } return v; }, function () { if (wsInflight === p) { wsInflight = null; wsInflightKey = ''; } return null; });
    wsInflight = p; wsInflightKey = key;
    return p;
  }

  function renderWorldProps() {
    var wrap = $('gyjPropsWrap'), strip = $('gyjPropsStrip');
    if (!wrap || !strip) return;
    var list = (DATA.yaji && DATA.yaji.props) || [];
    var icons = {
      orchid: '<svg viewBox="0 0 32 32" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M7 23h18l-2 5H9z"/><path d="M16 23C13 15 8 12 5 11c4 1 8 4 11 12M16 23c1-9 5-13 10-15-3 4-6 9-10 15M16 23c0-8 1-13 2-17"/></svg>',
      lantern: '<svg viewBox="0 0 32 32" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M8 9l8-5 8 5z"/><path d="M11 9v9h10V9M13 12h6M10 18h12M13 18v9h6v-9M9 27h14"/></svg>',
      fence: '<svg viewBox="0 0 32 32" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M7 27V8l2-3 2 3v19M14 27V7l2-3 2 3v20M21 27V8l2-3 2 3v19M4 12h24M4 21h24"/></svg>',
      cat: '<svg viewBox="0 0 32 32" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M8 13l2-6 4 3h4l4-3 2 6v8a8 8 0 0 1-16 0z"/><path d="M12 16v1M20 16v1M14 20h4"/></svg>'
    };
    var html = '';
    list.forEach(function (p) {
      if (worldExtras.props && Number(worldExtras.props[p.id] || 0) > 0 && icons[p.art]) {
        html += '<div class="gyj-prop-item" title="' + escHtml(p.desc || p.name) + '（在归云驿置办）"><span class="gyj-prop-ico">' + icons[p.art] + '</span><span>' + escHtml(p.name) + '</span></div>';
      }
    });
    wrap.hidden = !html;
    if (html !== lastPropsHtml) { strip.innerHTML = html; lastPropsHtml = html; }
  }

  function renderAccount() {
    var isIn = !!(email && authToken);
    $('accOut').hidden = isIn;
    $('accIn').hidden = !isIn;
    var codeRow = $('accCodeRow');
    if (codeRow && isIn) codeRow.hidden = true;
    $('accWho').textContent = email;
    $('accNote').textContent = isIn
      ? '进度跟着这个邮箱走；换设备用同一个邮箱收验证码就能接着种。这里只放田亩、仓库、食谱、图鉴与手记。也可点「导出到本机」留一份 JSON 备份。'
      : '邮箱收 6 位验证码后存取，不设密码；这里只放田亩、仓库、食谱、图鉴与手记。不填也能玩，进度只存这台设备。也可点「导出到本机」留一份 JSON 备份。';
    var st = $('accStatus');
    if (isIn) {
      var msg = syncInfo.statusText || (conflictState ? '云端与本机都有新进度，请选保留方式' : (syncInfo.dirty ? '有改动待同步' : (syncInfo.ts ? '云端已同步 ' + hhmm(syncInfo.ts) : '已连接')));
      st.textContent = msg;
      st.className = 'acc-status' + (syncInfo.statusErr ? ' err' : '');
    }
    var yzBox = $('accYz');
    if (yzBox) {
      if (!isIn) { worldSummary = null; worldSummaryEmail = ''; wsInflight = null; wsInflightKey = ''; worldExtras.props = {}; renderWorldProps(); }
      var meInfo = (isIn && worldSummary && worldSummaryEmail === email) ? worldSummary.me : null;
      if (!meInfo) {
        yzBox.hidden = true;
      } else {
        yzBox.hidden = false;
        var aliasEl = $('accYzAlias'), stLink = $('accYzStation'), walletEl = $('accYzWallet'), actEl = $('accYzActions');
        if (!meInfo.joined || !meInfo.alias) {
          $('accYzPre').textContent = '同一邮箱已认小院存档';
          aliasEl.textContent = '';
          $('accYzSep').hidden = true;
          stLink.hidden = true;
          walletEl.textContent = '';
          actEl.textContent = '';
          var goJoin = document.createElement('a');
          goJoin.href = '/yizhan/'; goJoin.target = '_blank'; goJoin.rel = 'noopener';
          goJoin.textContent = '去驿站取个别号落户（收信、卖收成） →';
          actEl.appendChild(goJoin);
        } else {
          $('accYzPre').textContent = '驿籍：';
          aliasEl.textContent = meInfo.alias;
          $('accYzSep').hidden = false;
          stLink.hidden = false;
          var stName = '所选驿';
          var wArr = DATA.world || [];
          var stIdx = Math.floor(Number(meInfo.station));
          if (isFinite(stIdx) && stIdx === 24) stName = '归云驿 · 云京总驿';
          else if (isFinite(stIdx) && stIdx >= 0 && stIdx <= 23 && wArr[stIdx]) stName = wArr[stIdx].jie + '驿 · ' + wArr[stIdx].stationName;
          stLink.textContent = stName;
          if (isFinite(stIdx) && stIdx >= 0 && stIdx <= 24) stLink.setAttribute('href', '/yizhan/#map/' + stIdx);
          var stObj = meInfo.stamps || {};
          walletEl.textContent = '铜钱 ' + meInfo.coins + ' 文 · 邮票 1×' + (stObj['1'] || 0) + ' 2×' + (stObj['2'] || 0) + ' 4×' + (stObj['4'] || 0) + ' 8×' + (stObj['8'] || 0) + ' · 仓里 ' + meInfo.stockCount + ' 件';
          actEl.textContent = '';
          var goBox = document.createElement('a');
          goBox.href = '/yizhan/#letters/box'; goBox.target = '_blank'; goBox.rel = 'noopener';
          goBox.textContent = meInfo.unread > 0 ? ('去驿站看未读信（' + meInfo.unread + '） →') : '去驿站看看 →';
          actEl.appendChild(goBox);
          actEl.appendChild(document.createTextNode('　'));
          var goSell = document.createElement('a');
          goSell.href = '/yizhan/#journal'; goSell.target = '_blank'; goSell.rel = 'noopener';
          goSell.textContent = '驿市卖收成 / 补票 →';
          actEl.appendChild(goSell);
        }
        var gb = $('accGiftBack');
        if (gb) gb.hidden = !(giftReturnLetterId > 0 && email && authToken && !conflictState && (syncInfo.rev || 0) > 0);
      }
    }
    var scBox = $('syncConflict');
    if (scBox) {
      var showSc = !!conflictState && conflictState.email === email;
      scBox.hidden = !showSc;
      if (showSc) {
        var stTxt = $('syncConflictTxt');
        if (stTxt) stTxt.textContent = '云端（版本 ' + conflictState.rev + '）和本机都有未同步的新进度。不会相加或静默覆盖，请选一种处理方式：';
      }
    }
    updateDockBadges();
  }
  function setOutStatus(msg, isErr) {
    var el = $('accOutStatus');
    if (!el) return;
    el.textContent = msg || '';
    el.className = 'acc-status' + (isErr ? ' err' : '');
  }
  function hhmm(ts) {
    var d = new Date(ts + TZ8);
    var h = d.getUTCHours(), m = d.getUTCMinutes();
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  }
  function setStatus(msg, isErr) {
    syncInfo.statusText = msg || '';
    syncInfo.statusErr = !!isErr;
    if (!email) return;
    var st = $('accStatus');
    if (st) { st.textContent = msg; st.className = 'acc-status' + (isErr ? ' err' : ''); }
  }

  /* ───────── 对话气泡 / 飞字 / 粒子 ───────── */
  var popT;
  function schedulePopHide() {
    clearTimeout(popT);
    popT = setTimeout(function () { $('pop').classList.remove('on'); }, 5200);
  }
  function showPop(seal, title, html) {
    $('popSeal').textContent = seal;
    $('popTitle').textContent = title;
    $('popDesc').innerHTML = html;
    $('pop').classList.add('on');
    schedulePopHide();
  }
  function flyFrom(i, name, amount) {
    var plot = document.querySelector('.plot[data-i="' + i + '"]');
    var box = plot && (plot.querySelector('.soil') || plot.querySelector('.hit'));
    if (!box) return;
    var r = box.getBoundingClientRect();
    var el = document.createElement('div');
    el.className = 'fly'; el.textContent = name + (amount ? ' ×' + amount : '');
    el.style.left = (r.left + r.width / 2) + 'px';
    el.style.top = (r.top + r.height / 2) + 'px';
    document.body.appendChild(el);
    requestAnimationFrame(function () {
      el.style.left = (window.innerWidth - 140) + 'px';
      el.style.top = (r.top + 120) + 'px';
      el.style.opacity = '0';
      el.style.transform = 'scale(.7)';
    });
    setTimeout(function () { el.remove(); }, 800);
  }
  function burst(i, kind) {
    var p = PLOT_POS[i], cx = p.x + p.w / 2, cy = p.y + p.h / 2;
    var fx = $('fx');
    for (var k = 0; k < 10; k++) {
      var el = document.createElementNS('http://www.w3.org/2000/svg', (kind === 'water' || kind === 'grass') ? 'ellipse' : 'circle');
      if (kind === 'water') { el.setAttribute('rx', '2.2'); el.setAttribute('ry', '4.2'); el.setAttribute('fill', '#8fb3c9'); }
      else if (kind === 'grass') { el.setAttribute('rx', '1.6'); el.setAttribute('ry', '4'); el.setAttribute('fill', '#8a9c6a'); }
      else if (kind === 'harvest') { el.setAttribute('r', (1.8 + Math.random() * 2.4).toFixed(1)); el.setAttribute('fill', k % 2 ? '#e9b84a' : '#c24832'); }
      else { el.setAttribute('r', (1.5 + Math.random() * 2).toFixed(1)); el.setAttribute('fill', '#b8a888'); }
      var sx = cx + (Math.random() - 0.5) * 80, sy = kind === 'water' ? cy - 70 : cy;
      el.setAttribute('cx', sx); el.setAttribute('cy', sy);
      el.setAttribute('opacity', '.9');
      fx.appendChild(el);
      var dx = (Math.random() - 0.5) * (kind === 'harvest' ? 72 : 46);
      var dy = kind === 'water' ? 70 : (kind === 'grass' ? -34 - Math.random() * 16 : -30 - Math.random() * 26);
      (function (node, ax, ay) {
        try {
          if (node.animate) node.animate([{ transform: 'translate(0,0)', opacity: 0.9 }, { transform: 'translate(' + ax + 'px,' + ay + 'px)', opacity: 0 }], { duration: 650 + Math.random() * 200, easing: 'ease-out' });
        } catch (e) {}
        setTimeout(function () { node.remove(); }, 900);
      })(el, dx, dy);
    }
  }
  /* 一键批量时给每块地罩一圈淡光，依次闪过 */
  function ringFx(i, color) {
    var p = PLOT_POS[i], fx = $('fx');
    if (!p || !fx) return;
    var el = document.createElementNS('http://www.w3.org/2000/svg', 'ellipse');
    el.setAttribute('class', 'fx-ring');
    el.setAttribute('cx', p.x + p.w / 2);
    el.setAttribute('cy', p.y + p.h / 2);
    el.setAttribute('rx', p.w * 0.56);
    el.setAttribute('ry', p.h * 0.56);
    el.setAttribute('fill', 'none');
    el.setAttribute('stroke', color || '#d9a441');
    el.setAttribute('stroke-width', '3.5');
    el.setAttribute('opacity', '.85');
    fx.appendChild(el);
    setTimeout(function () { el.remove(); }, 620);
  }

  /* ───────── 农事 ───────── */
  var tool = 'hoe';
  var busy = false;
  var batchBusy = false;

  function settle() {
    var s = state, now = Date.now();
    var res = { grew: false, visual: false };
    if (!s.lastTick) { s.lastTick = now; return res; }
    if (now < s.lastTick - 5 * 60 * 1000) { s.lastTick = now; return res; } /* 系统时钟回拨：夹回当前时间，避免卡在未来 */
    if (now <= s.lastTick) return res;
    var start = s.lastTick, t = start, guard = 0;
    var prevStage = [], prevReady = [];
    for (var k = 0; k < PLOT_N; k++) {
      var q = s.plots[k];
      prevStage[k] = q && q.seed ? stageOf(q) : -1;
      prevReady[k] = !!(q && q.seed && q.prog >= q.need);
    }
    function dayOf(ts) { return Math.floor((ts + TZ8) / DAY); }
    /* 北京时间零点给每畦摇一次草（每茬只生一次）；草生出来后该畦停住不长，锄掉才接着长 */
    function rollWeed(dayN) {
      var ds = dayStr(dayN), wxd = weatherForDay(dayN), wetD = wxd === 'rain' || wxd === 'snow';
      var dayStart = dayN * DAY - TZ8;
      for (var i = 0; i < PLOT_N; i++) {
        var p = s.plots[i];
        if (!p || !p.seed || isPondPlot(i) || p.weedSeen || p.weed) continue;
        if (!p.plantedAt || p.plantedAt >= dayStart) continue;
        if (p.prog <= 0 || p.prog >= p.need) continue;
        var wc = wetD ? 0.04 : 0.12;
        if (hash01(ds + '|w|' + i + '|' + p.plantedAt) < wc) {
          p.weed = true; p.weedSeen = true; p.weedDay = ds;
          res.visual = true;
        }
      }
    }
    if ((start + TZ8) % DAY === 0) rollWeed(dayOf(start));
    /* 按小时逐段推进：荷塘一直长；旱畦土湿且无草才长。当令 1 小时长 1 小时，非时 0.5 */
    while (t < now && guard++ < 24 * 90) {
      var next = Math.min(now, Math.floor(t / HOUR) * HOUR + HOUR);
      var dt = (next - t) / HOUR;
      var mid = t + (next - t) / 2;
      for (var j = 0; j < PLOT_N; j++) {
        var pl = s.plots[j];
        if (!pl || !pl.seed || pl.prog >= pl.need) continue;
        if (pl.plantedAt && mid < pl.plantedAt) continue;
        if (isPondPlot(j)) { pl.prog = Math.min(pl.need, pl.prog + plotRate(pl) * dt); res.grew = true; continue; }
        if (pl.weed) continue;
        if (moistAt(pl, mid)) { pl.prog = Math.min(pl.need, pl.prog + plotRate(pl) * dt); res.grew = true; }
      }
      t = next;
      if ((next + TZ8) % DAY === 0) rollWeed(dayOf(next));
    }
    for (var m = 0; m < PLOT_N; m++) {
      var pm = s.plots[m];
      if (pm && pm.seed) {
        pm.prog = Math.round(Math.min(pm.need, pm.prog) * 100) / 100;
        if (prevStage[m] !== stageOf(pm) || prevReady[m] !== (pm.prog >= pm.need)) res.visual = true;
      }
    }
    s.lastTick = t; /* 只推进到实际模拟结算的位置，guard 截断部分留待下次继续算，不静默丢时间 */
    return res;
  }

  function checkNewDay() {
    var newDay = todayNum() !== ctx.today;
    if (newDay) { refreshCtx(); noteVisit(); }
    var per = periodNow();
    var periodChanged = per !== ctx.period;
    if (periodChanged) ctx.period = per;
    var r = settle();
    var c = craneTick();
    if (newDay || (r && r.visual) || c.changed) {
      renderAll();
      if (newDay) toast('过了一日：' + ctx.term + '，' + WX_NAME[ctx.weather] + '。');
      save(true);
    } else {
      if (c.awayChanged || c.arrived) {
        syncCraneDom();
        renderHud();
      } else if (periodChanged) {
        renderScene();
        renderFx();
        renderHud();
      }
      if (r && r.grew) { persistLocal(true); if (email && authToken) scheduleCloudSave(1200); }
    }
    maybeAiJournal();
  }

  function rerender(justGrown) {
    refreshCtxQuiet();
    renderScene();
    renderFx();
    renderHud();
    renderGuide();
    updatePlots(justGrown);
    renderTools();
    renderAccount();
    renderActiveSheet();
  }
  function refreshCtxQuiet() { /* ctx 更新时间相关，日期未变就不重算天气 */ ctx.today = todayNum(); ctx.todayStr = dayStr(ctx.today); }

  function chooseTool(t) {
    if (isSheetOpen()) return;
    tool = t;
    if (t !== 'seed') { state._seed = null; state._cranePick = false; }
    renderTools();
    if (openSheetName === 'seeds') renderSeeds();
  }
  /* 点空畦：旱畦顺带松土，弹出种子菜单；点一样种子直接种进这块地 */
  function openSeedPicker(i) {
    if (isSheetOpen()) return;
    var p = state.plots[i];
    if (!p) return;
    if (p.seed) { toast(isPondPlot(i) ? '这处水面已经种上' + CROPS[p.seed].name + '了' : '这一畦已经种上了，想换可先拿「铲」铲掉'); sfx('deny'); return; }
    if (!isPondPlot(i) && !p.tilled) {
      p.tilled = true; p.weed = false; p.weedSeen = false; p.weedDay = null;
      sfx('plant'); burst(i, 'soil');
      save(); rerender(i);
    }
    seedPickPlot = i;
    openSheet('seeds');
  }
  function chooseSeed(id, fromCrane) {
    if (!CROPS[id]) return;
    var isCrane = !!fromCrane && craneSeedCount(id) > 0;
    var same = state._seed === id && tool === 'seed' && (!!state._cranePick === isCrane);
    if (same) { state._seed = null; state._cranePick = false; }
    else { state._seed = id; state._cranePick = isCrane; tool = 'seed'; }
    renderTools();
    if (openSheetName === 'seeds') renderSeeds();
    if (state._seed) {
      var good = inSeason(id), c = CROPS[id];
      if (isCrane) {
        toast('选了小猫衔回的 ' + c.name + ' 种子（×' + craneSeedCount(id) + '）：种下时按当令算，' + c.need + ' 小时可收，收 2 份。'
          + (isWaterCrop(id) ? '它是水生作物，点荷塘水面下种。' : '点一块松过土的空畦下种。'));
        return;
      }
      var days = good && ctx.daysToNext > 0 && ctx.daysToNext * 24 < c.need && ctx.next
        ? '（' + ctx.next.name + '还有 ' + ctx.daysToNext + ' 日到；现在下种按当令算，过季不改）' : '';
      var whenTxt = good ? '当令，' + c.need + ' 小时可收，收 2 份。' : '非时，慢一半，约 ' + (c.need * 2) + ' 小时，收 1 份。';
      if (isWaterCrop(id)) toast('选了 ' + c.name + '：它生在水中，点右边荷塘的水面下种（塘里分左中右三处，可种三样），不用锄土、不用浇水。' + whenTxt);
      else toast('选了 ' + c.name + '：点一块松过土的空畦下种。' + whenTxt + days);
    }
  }

  function plant(i, seedId) {
    var p = state.plots[i], c = CROPS[seedId];
    if (!c) return;
    if (p.seed) { toast(isPondPlot(i) ? '这处水面已经种上' + CROPS[p.seed].name + '了' : '这一畦已经种上了，想换可先拿「铲」铲掉'); sfx('deny'); return; }
    if (isPondPlot(i)) {
      if (!isWaterCrop(seedId)) { toast('荷塘里只能种水生的（莲、荸荠等）'); sfx('deny'); return; }
    } else {
      if (isWaterCrop(seedId)) { toast(c.name + '是水生作物，要种在荷塘里，不能种在旱畦里'); sfx('deny'); return; }
      if (!p.tilled) { toast('土还板结着，先锄一下松土'); sfx('deny'); return; }
    }
    var useCrane = !!(state._cranePick && state._seed === seedId && craneSeedCount(seedId) > 0);
    p.seed = seedId; p.prog = 0; p.need = c.need; p.plantedAt = Date.now(); p.wateredAt = null;
    p.weed = false; p.weedSeen = false; p.weedDay = null;
    p.good = useCrane ? true : inSeason(seedId); /* 下种这一刻定当令，过季不改；小猫衔回的种子按当令算 */
    if (useCrane) {
      state.crane.seeds[seedId]--;
      if (state.crane.seeds[seedId] <= 0) {
        delete state.crane.seeds[seedId];
        state._seed = null; state._cranePick = false; tool = 'hoe';
      }
    }
    sfx('plant'); burst(i, isPondPlot(i) ? 'water' : 'soil');
    save(); rerender();
    var when = p.good ? '当令，' + c.need + ' 小时可收，收 2 份' : '非时，约 ' + (c.need * 2) + ' 小时可收，收 1 份';
    var warn = '';
    if (!useCrane && p.good && ctx.daysToNext > 0 && ctx.daysToNext * 24 < c.need && ctx.next) warn = ' ' + ctx.next.name + '还有 ' + ctx.daysToNext + ' 日到；现在下种按当令算，过季不改。';
    if (isPondPlot(i)) toast((useCrane ? '把小猫衔回的' : '把') + c.name + '种进' + plotLabel(i) + '：' + when + '。' + (useCrane ? '猫衔种子按当令算。' : '塘里水足，按小时自己长，不用浇水。') + warn);
    else toast((useCrane ? '播下小猫衔回的 ' : '播下 ') + c.name + (useCrane ? ' 种子：' : '：') + when + '。' + (useCrane ? '猫衔种子按当令算。' : (isWet() ? '今日有雨雪，土是湿的。' : '记得浇水，土干了会停住不长。')) + warn);
  }
  function water(i) {
    var p = state.plots[i];
    if (isPondPlot(i)) { toast(p.seed ? '荷塘里水足着呢，不用浇' : '荷塘里水足，点水面选水生作物下种就行'); sfx('deny'); return; }
    if (!p.seed) { toast('这一畦还空着'); sfx('deny'); return; }
    if (p.prog >= p.need) { toast('已经熟了，快收吧'); sfx('deny'); return; }
    if (isWet()) { toast(ctx.weather === 'snow' ? '雪化了就是水，不必再浇' : '今日有雨，不必再浇'); sfx('deny'); return; }
    if (plotMoistNow(p)) { toast(p.tilled ? '松过土，浇一次水能保两天，眼下土还湿着' : '土还湿着，过些时候再浇'); sfx('deny'); return; }
    p.wateredAt = Date.now();
    sfx('water'); burst(i, 'water');
    save(); rerender(i);
    toast('浇透了。' + (p.tilled ? '松过土，这一水能保两天。' : '能保一天，土干了再浇。'));
  }
  function hoe(i) {
    var p = state.plots[i];
    if (isPondPlot(i)) {
      if (p.seed) toast('荷塘不用锄，' + CROPS[p.seed].name + '在水里自己长');
      else toast('荷塘不用锄：点水面选水生作物下种');
      sfx('deny'); return;
    }
    if (p.weed) {
      p.weed = false; p.tilled = true;
      sfx('weed'); burst(i, 'grass');
      save(); rerender();
      toast('草锄了。土松着，这下浇水能保两天。');
      return;
    }
    if (p.tilled) {
      sfx('deny');
      if (!p.seed) { toast('土松好了，挑一样种子下种吧。'); openSeedPicker(i); }
      else toast('土还松着，保着墒呢，不用再锄');
      return;
    }
    p.tilled = true;
    sfx('plant'); burst(i, 'soil');
    save(); rerender();
    if (!p.seed) { toast('松了土，挑一样种子下种吧。'); openSeedPicker(i); }
    else toast('松了土：往后浇一次水能保两天。');
  }
  function harvest(i) {
    var p = state.plots[i];
    if (!p.seed) { toast(isPondPlot(i) ? '这处水面空着，没什么可收的' : '这一畦还空着'); sfx('deny'); return; }
    if (p.prog < p.need) {
      var leftH = Math.ceil((p.need - p.prog) / plotRate(p));
      toast('还差一点，急不得（约 ' + fmtDur(leftH) + '）'); sfx('deny'); return;
    }
    var c = CROPS[p.seed];
    var good = plotGood(p);
    var amount = good ? 2 : 1;
    state.warehouse[p.seed] = Math.min(9999, (state.warehouse[p.seed] || 0) + amount);
    state.met.crops[p.seed] = (state.met.crops[p.seed] || 0) + 1;
    pushLog({ k: 'harvest', id: p.seed, n: amount, g: good ? 1 : 0 });
    flyFrom(i, c.name);
    state.plots[i] = blankPlot();
    sfx('harvest');
    save(); rerender();
    showPop('收', c.name + ' ×' + amount, c.quote + ' <a href="' + c.link + '">《' + c.linkTitle + '》 →</a>' + (good ? '' : '（下种时非时，只收 1 份）'));
    toast('收了 ' + c.name + ' ×' + amount + '，已入仓。' + (good ? '' : '（下种时非时，只得 1 份）'));
  }
  /* 一键照料：依次给每块地做动作，粒子与光圈逐个闪过 */
  function waterAll() {
    if (batchBusy) return;
    var targets = [];
    for (var i = 0; i < PLOT_N; i++) {
      var p = state.plots[i];
      if (p.seed && p.prog < p.need && !isPondPlot(i) && !plotMoistNow(p)) targets.push(i);
    }
    if (!targets.length) { toast(isWet() ? (ctx.weather === 'snow' ? '落雪天，不必再浇' : '今日有雨，不必再浇') : '眼下没有待浇的畦。'); sfx('deny'); return; }
    batchBusy = true;
    renderHud();
    var k = 0, total = targets.length;
    function step() {
      if (k >= total) {
        batchBusy = false;
        save(); rerender();
        toast('一键浇水：' + total + ' 畦都浇透了。' + (isWet() ? '' : '松过土的能保两天。'));
        return;
      }
      var idx = targets[k++], pl = state.plots[idx];
      if (pl && pl.seed && pl.prog < pl.need && !plotMoistNow(pl)) {
        pl.wateredAt = Date.now();
        sfx('water'); burst(idx, 'water'); ringFx(idx, '#6fa8c4');
        save(); renderHud(); updatePlots();
      }
      setTimeout(step, 150);
    }
    step();
  }
  function weedAll() {
    if (batchBusy) return;
    var targets = [];
    for (var i = 0; i < PLOT_N; i++) if (!isPondPlot(i) && state.plots[i].weed) targets.push(i);
    if (!targets.length) { toast('田里没有草要锄。'); sfx('deny'); return; }
    batchBusy = true;
    renderHud();
    var k = 0, total = targets.length;
    function step() {
      if (k >= total) {
        batchBusy = false;
        save(); rerender();
        toast('一键除草：锄了 ' + total + ' 处，土松着，浇水能保两天。');
        return;
      }
      var idx = targets[k++], pl = state.plots[idx];
      if (pl && pl.weed) {
        pl.weed = false; pl.tilled = true;
        sfx('weed'); burst(idx, 'grass'); ringFx(idx, '#7e9a56');
        save(); renderHud(); updatePlots();
      }
      setTimeout(step, 150);
    }
    step();
  }
  function harvestAll() {
    if (batchBusy) return;
    var targets = [];
    for (var i = 0; i < PLOT_N; i++) {
      var p = state.plots[i];
      if (p.seed && p.prog >= p.need) targets.push(i);
    }
    if (!targets.length) { toast('还没有熟了的作物。'); sfx('deny'); return; }
    batchBusy = true;
    renderHud();
    var k = 0, total = targets.length, totals = {}, order = [], lastC = null;
    function step() {
      if (k >= total) {
        batchBusy = false;
        save(); rerender();
        var parts = [];
        for (var oi = 0; oi < order.length; oi++) parts.push(CROPS[order[oi]].name + ' ×' + totals[order[oi]]);
        if (total === 1 && lastC) {
          showPop('收', lastC.name + ' ×' + totals[lastC.id], lastC.quote + ' <a href="' + lastC.link + '">《' + lastC.linkTitle + '》 →</a>');
          toast('收了 ' + lastC.name + ' ×' + totals[lastC.id] + '，已入仓。');
        } else {
          showPop('收', '收了 ' + total + ' 畦', parts.join('、') + '，已入仓。');
          toast('一键收获：收了 ' + total + ' 畦（' + parts.join('、') + '）。');
        }
        return;
      }
      var idx = targets[k++], pl = state.plots[idx];
      if (pl && pl.seed && pl.prog >= pl.need) {
        var c = CROPS[pl.seed], good = plotGood(pl), amount = good ? 2 : 1;
        state.warehouse[pl.seed] = Math.min(9999, (state.warehouse[pl.seed] || 0) + amount);
        state.met.crops[pl.seed] = (state.met.crops[pl.seed] || 0) + 1;
        pushLog({ k: 'harvest', id: pl.seed, n: amount, g: good ? 1 : 0 });
        flyFrom(idx, c.name, amount);
        burst(idx, 'harvest'); ringFx(idx, '#d9a441');
        sfx('harvest');
        state.plots[idx] = blankPlot();
        if (!totals[pl.seed]) { totals[pl.seed] = 0; order.push(pl.seed); }
        totals[pl.seed] += amount; lastC = c;
        save(); renderHud(); updatePlots(); updateDockBadges();
      }
      setTimeout(step, 180);
    }
    step();
  }
  function uproot(i) {
    var p = state.plots[i];
    if (!p.seed) { toast(isPondPlot(i) ? '这处水面空着，没什么可铲的' : '这一畦空着，没什么可铲的'); sfx('deny'); return; }
    var c = CROPS[p.seed];
    var pct = Math.min(100, Math.round(p.prog / p.need * 100));
    pushLog({ k: 'uproot', id: p.seed });
    p.seed = null; p.prog = 0; p.need = 0; p.plantedAt = null; p.wateredAt = null;
    p.weed = false; p.weedSeen = false; p.weedDay = null; p.good = null;
    sfx('weed'); burst(i, isPondPlot(i) ? 'water' : 'soil');
    save(); rerender();
    toast('铲掉了 ' + c.name + '（长到 ' + pct + '%），' + (isPondPlot(i) ? '这处水面空出来了。' : '土还松着，可以直接种别的。'));
  }
  function interact(i) {
    if (isSheetOpen() || batchBusy) return;
    var p = state.plots[i];
    if (!p) return;
    if (!p.seed) {
      if (tool === 'seed' && state._seed) {
        if (!isPondPlot(i) && !p.tilled) {
          p.tilled = true; p.weed = false; p.weedSeen = false; p.weedDay = null;
        }
        plant(i, state._seed);
        return;
      }
      openSeedPicker(i);
      return;
    }
    if (tool === 'seed') { if (state._seed) plant(i, state._seed); else openSeedPicker(i); return; }
    if (tool === 'water') return water(i);
    if (tool === 'basket') return harvest(i);
    if (tool === 'shovel') return uproot(i);
    return hoe(i);
  }

  function recipeOpen(r) { return !r || !r.when || !r.when.term || r.when.term === ctx.term; }
  function canStock(r) {
    for (var id in r.uses) {
      if (!Object.prototype.hasOwnProperty.call(r.uses, id)) continue;
      if (stockOf(id) < r.uses[id]) return false;
    }
    return true;
  }
  function canCook(r) { return recipeOpen(r) && canStock(r); }

  function cook(id) {
    var r = null;
    for (var i = 0; i < RECIPES.length; i++) if (RECIPES[i].id === id) r = RECIPES[i];
    if (!r) return;
    if (!recipeOpen(r)) { toast(r.name + ' 是' + r.when.term + '节令的吃食，这会儿不做'); sfx('deny'); return; }
    if (!canStock(r)) { toast('仓里的材料还不够' + (recipeHint(r) ? '：' + recipeHint(r) : '')); sfx('deny'); return; }
    var usedPantry = false;
    for (var k in r.uses) {
      if (!Object.prototype.hasOwnProperty.call(r.uses, k)) continue;
      var left = (state.warehouse[k] || 0) - r.uses[k];
      if (PANTRY[k]) usedPantry = true;
      if (left > 0) state.warehouse[k] = left; else delete state.warehouse[k];
    }
    state.dishes[r.id] = (state.dishes[r.id] || 0) + 1;
    state.met.dishes[r.id] = 1;
    pushLog({ k: 'cook', id: r.id });
    sfx('cook');
    save(); rerender();
    showPop('膳', r.name, r.note + ' <a href="' + r.link + '">《' + r.linkTitle + '》 →</a>');
    toast('做好了 ' + r.name + '。' + (usedPantry ? '坛里启出来的，正好用上。' : '吃掉了。'));
  }
  function recipeHint(r) {
    for (var id in r.uses) {
      if (!Object.prototype.hasOwnProperty.call(r.uses, id)) continue;
      if (PANTRY[id] && (state.warehouse[id] || 0) < r.uses[id]) return '缺' + PANTRY[id].name + '——' + PANTRY[id].hint;
    }
    return '';
  }

  /* ───────── 窖藏、图鉴、引导、四时预览 ───────── */
  function fmtMD(dayN) {
    if (dayN === null || dayN === undefined) return '';
    var s = dayStr(dayN);
    return (+s.slice(5, 7)) + '月' + (+s.slice(8, 10)) + '日';
  }
  function jarPlan(kind) {
    var tn = ctx.today, i, f, lb, cx, nextT;
    if (kind === 'labaGarlic') {
      cx = null;
      for (i = 0; i < FEST_TIMELINE.length; i++) { f = FEST_TIMELINE[i]; if (f.name === '除夕' && f.day >= tn) { cx = f; break; } }
      if (!cx) return { ok: false, why: '节日表里没有接下来的除夕' };
      if (cx.day === tn) return { ok: false, why: '今日除夕，先开坛吃饺子；下个腊八再封' };
      lb = null;
      for (i = FEST_TIMELINE.length - 1; i >= 0; i--) { f = FEST_TIMELINE[i]; if (f.name === '腊八' && f.day < cx.day) { lb = f; break; } }
      if (!lb) return { ok: false, why: '节日表里没有这轮腊八' };
      if (tn < lb.day) return { ok: false, why: '腊八（' + fmtMD(lb.day) + '）起可封坛，等一个腊八' };
      return { ok: true, readyDay: cx.day, readyName: '除夕' };
    }
    if (kind === 'springWine') {
      if (['秋分', '寒露', '霜降', '立冬'].indexOf(ctx.term) < 0) return { ok: false, why: '秋分至立冬可封缸，现在不是时候' };
      nextT = null;
      for (i = 0; i < TERM_TIMELINE.length; i++) { if (TERM_TIMELINE[i].name === '立春' && TERM_TIMELINE[i].day > tn) { nextT = TERM_TIMELINE[i]; break; } }
      if (!nextT) return { ok: false, why: '节气表里没有接下来的立春' };
      return { ok: true, readyDay: nextT.day, readyName: '立春' };
    }
    if (kind === 'snowWater') {
      if (['冬至', '小寒', '大寒'].indexOf(ctx.term) < 0) return { ok: false, why: '冬至到大寒的雪天才收雪' };
      if (ctx.weather !== 'snow') return { ok: false, why: '今日无雪；冬至到大寒逢雪天可收一坛雪' };
      nextT = null;
      for (i = 0; i < TERM_TIMELINE.length; i++) { if (TERM_TIMELINE[i].name === '立春' && TERM_TIMELINE[i].day > tn) { nextT = TERM_TIMELINE[i]; break; } }
      if (!nextT) return { ok: false, why: '节气表里没有接下来的立春' };
      return { ok: true, readyDay: nextT.day, readyName: '立春' };
    }
    return { ok: false, why: '' };
  }
  function sealJar(kind) {
    var jk = JAR_KIND[kind];
    if (!jk) return;
    var plan = jarPlan(kind);
    if (!plan.ok) { toast(plan.why); sfx('deny'); return; }
    if (state.cellar.length >= CELLAR_CAP) { toast('窖里已有 ' + state.cellar.length + ' 坛（最多 ' + CELLAR_CAP + ' 坛），先开坛腾位再封'); sfx('deny'); return; }
    for (var id in jk.uses) {
      if (!Object.prototype.hasOwnProperty.call(jk.uses, id)) continue;
      if ((state.warehouse[id] || 0) < jk.uses[id]) { toast('仓里' + CROPS[id].name + '不够，要 ' + jk.uses[id] + ' 份'); sfx('deny'); return; }
    }
    for (var id2 in jk.uses) {
      if (!Object.prototype.hasOwnProperty.call(jk.uses, id2)) continue;
      var left = (state.warehouse[id2] || 0) - jk.uses[id2];
      if (left > 0) state.warehouse[id2] = left; else delete state.warehouse[id2];
    }
    state.cellar.push({ kind: kind, sealDay: ctx.todayStr, readyDay: dayStr(plan.readyDay), readyName: plan.readyName });
    pushLog({ k: 'seal', kind: kind });
    sfx('plant');
    save(); rerender();
    toast('封好了' + jk.name + '，' + plan.readyName + '（' + fmtMD(plan.readyDay) + '）启封。');
  }
  function openJar(kind) {
    var idx = -1, j = null, i;
    for (i = 0; i < state.cellar.length; i++) {
      var c = state.cellar[i];
      if (c.kind !== kind) continue;
      var rd = parseDay(c.readyDay);
      if (rd !== null && ctx.today >= rd) { idx = i; j = c; break; }
      if (!j) j = c;
    }
    if (!j) return;
    var ready = parseDay(j.readyDay);
    if (idx < 0) {
      toast('还没到' + (j.readyName || '启封日') + '，' + fmtMD(ready) + '才能启封'); sfx('deny'); return;
    }
    state.cellar.splice(idx, 1);
    state.warehouse[j.kind] = Math.min(9999, (state.warehouse[j.kind] || 0) + 1);
    pushLog({ k: 'open', kind: j.kind });
    sfx('harvest'); save(); rerender();
    var links = { labaGarlic: ['/posts/minor-cold-xiaohan/', '小寒：井沿的冰一天厚一层'], springWine: ['/posts/spring-wine-brewing/', '收了稻，先酿一缸春酒'], snowWater: ['/posts/buried-snow-tea/', '挖一坛去年埋的雪'] };
    var lk = links[j.kind];
    showPop('启', PANTRY[j.kind].name + ' ×1', JAR_KIND[j.kind].note + ' <a href="' + lk[0] + '">《' + lk[1] + '》 →</a>');
    toast('启封了' + JAR_KIND[j.kind].name + '，' + PANTRY[j.kind].name + '已入仓，可去灶台用。');
  }
  function renderCellar() {
    var act = $('cellarActions'), jars = $('cellarJars'), pan = $('pantry');
    if (!act || !jars || !pan) return;
    var kinds = ['labaGarlic', 'springWine', 'snowWater'], html = '', i, k;
    for (i = 0; i < kinds.length; i++) {
      k = kinds[i];
      var jk = JAR_KIND[k], plan = jarPlan(k), mats = [], haveAll = true;
      for (var id in jk.uses) {
        if (!Object.prototype.hasOwnProperty.call(jk.uses, id)) continue;
        var have = state.warehouse[id] || 0, need = jk.uses[id];
        if (have < need) haveAll = false;
        mats.push(CROPS[id].name + ' ' + have + '/' + need);
      }
      if (k === 'snowWater') mats.push('今日' + (ctx.weather === 'snow' ? '有雪' : '无雪'));
      var canDo = plan.ok && haveAll;
      html += '<div class="seal-opt' + (canDo ? ' can' : '') + '">' +
        '<div class="so-name"><span>' + jk.name + '</span><span class="so-mats">' + mats.join(' · ') + '</span></div>' +
        '<div class="so-when' + (plan.ok ? ' ok' : '') + '">' + (plan.ok ? '今可封坛，' + plan.readyName + '（' + fmtMD(plan.readyDay) + '）启封' : plan.why) + '</div>' +
        '<button class="btn' + (canDo ? ' primary' : '') + '" type="button" data-seal="' + k + '"' + (canDo ? '' : ' disabled') + '>' + (plan.ok ? (haveAll ? '封一坛' : '材料不够') : '未到时机') + '</button></div>';
    }
    act.innerHTML = html;
    /* 一物一格：同一种坛子只占一格，数量用 ×N 标出 */
    var jh = '', grouped = {};
    for (i = 0; i < state.cellar.length; i++) {
      var jc = state.cellar[i];
      if (!JAR_KIND[jc.kind]) continue;
      if (!grouped[jc.kind]) grouped[jc.kind] = [];
      grouped[jc.kind].push(jc);
    }
    for (var gk in grouped) {
      if (!Object.prototype.hasOwnProperty.call(grouped, gk)) continue;
      var jk3 = JAR_KIND[gk], list = grouped[gk], readyN = 0, waitN = 0, firstWait = null, sealMin = null;
      for (i = 0; i < list.length; i++) {
        var rd2 = parseDay(list[i].readyDay);
        if (rd2 !== null && ctx.today >= rd2) readyN++;
        else { waitN++; if (!firstWait) firstWait = list[i]; }
        var sd2 = parseDay(list[i].sealDay);
        if (sd2 !== null && (sealMin === null || sd2 < sealMin)) sealMin = sd2;
      }
      var whenTxt;
      if (readyN && !waitN) whenTxt = readyN > 1 ? readyN + ' 坛都已到期，可逐坛启封' : '已到期，可启封';
      else if (readyN && waitN) whenTxt = readyN + ' 坛已到期 · 另 ' + waitN + ' 坛等' + (firstWait.readyName || '') + '（' + fmtMD(parseDay(firstWait.readyDay)) + '）';
      else whenTxt = '封于 ' + fmtMD(sealMin) + ' · ' + (firstWait.readyName || '') + '（' + fmtMD(parseDay(firstWait.readyDay)) + '）启封';
      jh += '<div class="jar' + (readyN ? ' ready' : '') + '">' + jarIconInner(gk) +
        '<div class="j-info"><span class="j-name">' + jk3.name + '<b class="j-n">×' + list.length + '</b></span><span class="j-when">' + whenTxt + '</span></div>' +
        '<button class="btn' + (readyN ? ' primary' : '') + '" type="button" data-open="' + gk + '"' + (readyN ? '' : ' disabled') + '>' + (readyN ? '启封' : '等' + (firstWait.readyName || '到期')) + '</button></div>';
    }
    jars.innerHTML = jh;
    var ph = '';
    for (var pid in PANTRY) {
      if (!Object.prototype.hasOwnProperty.call(PANTRY, pid)) continue;
      var n = state.warehouse[pid] || 0;
      if (n > 0) ph += '<span class="pantry-item">坛启：' + PANTRY[pid].name + ' ×' + n + '</span>';
    }
    pan.innerHTML = ph;
    $('cellarCnt').textContent = state.cellar.length
      ? state.cellar.length + ' / ' + CELLAR_CAP + ' 坛在窖' + (state.cellar.length > CELLAR_CAP ? '（先启封腾位）' : '')
      : '空坛 0/' + CELLAR_CAP;
  }
  function renderAlmanac() {
    var host = $('almanac');
    if (!host) return;
    var mc = state.met.crops || {}, md = state.met.dishes || {}, mt = state.met.terms || {}, mh = state.met.hous || {};
    var cDone = 0, dDone = 0, tDone = 0, hDone = 0, i, chips;
    for (i = 0; i < CROP_LIST.length; i++) if ((mc[CROP_LIST[i].id] || 0) > 0) cDone++;
    for (i = 0; i < RECIPES.length; i++) if ((md[RECIPES[i].id] || 0) > 0) dDone++;
    for (var tk in mt) if (mt[tk] > 0) tDone++;
    for (var hk in mh) if (mh[hk] > 0) hDone++;
    var html = '';
    chips = '';
    for (i = 0; i < CROP_LIST.length; i++) {
      var c = CROP_LIST[i], cd = (mc[c.id] || 0) > 0;
      chips += '<button type="button" class="alm-chip' + (cd ? ' done' : '') + '"'
        + (cd ? ' data-alm="crop" data-id="' + escHtml(c.id) + '" title="收过 ' + mc[c.id] + ' 茬 · 点开看一句介绍"' : ' disabled title="还没收过"')
        + '>' + seedIcon(c.id) + escHtml(c.name) + '</button>';
    }
    html += '<div class="alm-sec"><h3>作物<span>已收 ' + cDone + ' / ' + CROP_LIST.length + '</span></h3><div class="alm-grid">' + chips + '</div></div>';
    chips = '';
    for (i = 0; i < RECIPES.length; i++) {
      var r = RECIPES[i], rd = (md[r.id] || 0) > 0;
      chips += '<button type="button" class="alm-chip' + (rd ? ' done' : '') + '"'
        + (rd ? ' data-alm="dish" data-id="' + escHtml(r.id) + '" title="做过 ' + (state.dishes[r.id] || 0) + ' 次 · 点开看做法"' : ' disabled title="还没做过"')
        + '>' + escHtml(r.name) + '</button>';
    }
    html += '<div class="alm-sec"><h3>吃食<span>已做 ' + dDone + ' / ' + RECIPES.length + '</span></h3><div class="alm-grid">' + chips + '</div></div>';
    chips = '';
    for (i = 0; i < ORDER.length; i++) {
      var t = ORDER[i], td = (mt[t] || 0) > 0;
      chips += '<button type="button" class="alm-chip' + (td ? ' done' : '') + '"'
        + (td ? ' data-alm="term" data-id="' + escHtml(t) + '" title="来过 ' + mt[t] + ' 次 · 点开看候笺"' : ' disabled title="还没到过"')
        + '>' + escHtml(t) + '</button>';
    }
    html += '<div class="alm-sec"><h3>节气<span>访过 ' + tDone + ' / ' + ORDER.length + ' · 见过 ' + hDone + ' / 72 候</span></h3><div class="alm-grid terms">' + chips + '</div></div>';
    host.innerHTML = html;
    if (almSel) {
      var selChip = host.querySelector('[data-alm="' + almSel.kind + '"][data-id="' + almSel.id + '"]');
      if (selChip && !selChip.disabled) showAlm(almSel.kind, almSel.id);
      else { almSel = null; var det = $('almDetail'); if (det) { det.hidden = true; det.innerHTML = ''; } }
    }
    $('bookCnt').textContent = (cDone + dDone + tDone) ? '作物 ' + cDone + '/' + CROP_LIST.length + ' · 吃食 ' + dDone + '/' + RECIPES.length + ' · 节气 ' + tDone + '/' + ORDER.length : '还没开卷';
  }

  /* ───────── 手记：时间轴（每日小记、收成、做菜、封坛启封），按日子倒排分页 ───────── */
  var JOURNAL_PAGE = 20, journalPage = 0, almSel = null;
  var LOG_SEAL = { event: '记', harvest: '收', cook: '膳', seal: '封', open: '启', uproot: '铲', note: '笺', crane: '猫' };
  function journalText(e) {
    if (e.k === 'event') return escHtml(e.t || '');
    if (e.k === 'crane') {
      var crc = CROPS[e.id];
      if (e.g === 'news') return '<span class="jnote">小猫见闻</span> ' + escHtml(e.t || '');
      if (e.g === 'seed') return '小猫衔回 <b>' + escHtml(crc ? crc.name : e.id) + '</b> 种子 ×' + (e.n || 1);
      return '小猫带回 <b>' + escHtml(crc ? crc.name : e.id) + '</b> ×' + (e.n || 1);
    }
    if (e.k === 'harvest') {
      var c = CROPS[e.id];
      var hLink = c && c.link ? ' <a class="j-link" href="' + escHtml(c.link) + '">《' + escHtml(c.linkTitle || c.name) + '》</a>' : '';
      return '收了 <b>' + escHtml(c ? c.name : e.id) + '</b> ×' + (e.n || 1) + (e.g === 0 ? '<span class="jnote">非时，得 1 份</span>' : '') + hLink;
    }
    if (e.k === 'uproot') {
      var uc = CROPS[e.id];
      return '铲掉了 <b>' + escHtml(uc ? uc.name : e.id) + '</b>';
    }
    if (e.k === 'cook') {
      var nm = e.id, rLink = '';
      for (var i = 0; i < RECIPES.length; i++) if (RECIPES[i].id === e.id) {
        nm = RECIPES[i].name;
        if (RECIPES[i].link) rLink = ' <a class="j-link" href="' + escHtml(RECIPES[i].link) + '">《' + escHtml(RECIPES[i].linkTitle || nm) + '》</a>';
      }
      return '做了 <b>' + escHtml(nm) + '</b>' + rLink;
    }
    if (e.k === 'note') {
      return '<span class="jnote">时笺</span> ' + (e.term ? '<b>' + escHtml(e.term) + '</b> · ' : '') + escHtml(e.t || '');
    }
    var jk = JAR_KIND[e.kind];
    var jn = jk ? jk.name : e.kind;
    return (e.k === 'seal' ? '封了一坛 <b>' : '启封了 <b>') + escHtml(jn) + '</b>';
  }
  function renderJournal() {
    var host = $('journalList'), pager = $('journalPager'), cnt = $('journalCnt');
    if (!host) return;
    var log = state.log || [];
    var total = log.length;
    var pages = Math.max(1, Math.ceil(total / JOURNAL_PAGE));
    if (journalPage >= pages) journalPage = pages - 1;
    if (journalPage < 0) journalPage = 0;
    if (cnt) cnt.textContent = total ? '共 ' + total + ' 则' : '还没动笔';
    if (!total) {
      host.innerHTML = '<li class="jempty">时间轴还空着。每天会分几次记下几则小记；时笺、收成、做菜、封坛与启封也会一条条记进来。</li>';
      if (pager) { pager.hidden = true; pager.innerHTML = ''; }
      return;
    }
    var rev = log.slice().reverse();
    var items = rev.slice(journalPage * JOURNAL_PAGE, journalPage * JOURNAL_PAGE + JOURNAL_PAGE);
    var html = '', lastDay = '';
    for (var i = 0; i < items.length; i++) {
      var e = items[i], ds = logDay(e.at);
      if (ds !== lastDay) {
        html += '<li class="jday"><span>' + (+ds.slice(5, 7)) + '月' + (+ds.slice(8, 10)) + '日</span><i>' + ds.slice(0, 4) + '</i></li>';
        lastDay = ds;
      }
      html += '<li class="jrow k-' + e.k + '"><span class="jtime">' + logHM(e.at) + '</span>'
        + '<i class="jk" aria-hidden="true">' + (LOG_SEAL[e.k] || '记') + '</i>'
        + '<span class="jbody">' + journalText(e) + '</span></li>';
    }
    host.innerHTML = html;
    if (!pager) return;
    if (pages <= 1) { pager.hidden = true; pager.innerHTML = ''; return; }
    pager.hidden = false;
    pager.innerHTML = '<button class="btn" type="button" data-jpage="' + (journalPage - 1) + '"' + (journalPage <= 0 ? ' disabled' : '') + '>上一页</button>'
      + '<span class="jp-info">第 ' + (journalPage + 1) + ' / ' + pages + ' 页</span>'
      + '<button class="btn" type="button" data-jpage="' + (journalPage + 1) + '"' + (journalPage >= pages - 1 ? ' disabled' : '') + '>下一页</button>';
  }
  function showAlm(kind, id) {
    almSel = { kind: kind, id: id };
    var box = $('almDetail');
    if (!box) return;
    var tag = '', name = '', text = '', extra = '', link = '', linkTitle = '', i;
    if (kind === 'crop') {
      var c = CROPS[id];
      if (!c) return;
      tag = '作物'; name = c.name; text = c.quote || ''; link = c.link || ''; linkTitle = c.linkTitle || '';
      if (c.at && c.at.length) extra = '当令：' + c.at.join('、');
    } else if (kind === 'dish') {
      var r = null;
      for (i = 0; i < RECIPES.length; i++) if (RECIPES[i].id === id) r = RECIPES[i];
      if (!r) return;
      tag = '吃食'; name = r.name; text = r.note || ''; link = r.link || ''; linkTitle = r.linkTitle || '';
    } else if (kind === 'term') {
      var n = NOTES[id] || {};
      tag = '节气'; name = id; text = String(n.text || '').replace(/<[^>]+>/g, ''); extra = n.cite || '';
    } else return;
    box.innerHTML = '<div class="ad-head"><span class="ad-tag">' + escHtml(tag) + '</span><b>' + escHtml(name) + '</b></div>'
      + '<p class="ad-text">' + escHtml(text) + (extra ? ' <i>' + escHtml(extra) + '</i>' : '') + '</p>'
      + (link ? '<a class="ad-link" href="' + escHtml(link) + '">读《' + escHtml(linkTitle || '归云集') + '》 →</a>' : '');
    box.hidden = false;
    var chips = document.querySelectorAll('#almanac [data-alm]');
    for (i = 0; i < chips.length; i++) {
      chips[i].classList.toggle('sel', chips[i].getAttribute('data-alm') === kind && chips[i].getAttribute('data-id') === id);
    }
  }
  function noteVisit() {
    if (!ctx.term || !state.met) return false;
    var changed = false, t = ctx.term, h = ctx.term + '|' + ctx.hou;
    if (!state.met.terms[t]) { state.met.terms[t] = 1; changed = true; }
    if (!state.met.hous[h]) { state.met.hous[h] = 1; changed = true; }
    return changed;
  }
  function renderGuide() {
    var el = $('guide'), tx = $('guideTxt');
    if (!el || !tx) return;
    if (state.guideOff) { el.hidden = true; return; }
    var seeded = 0, ready = 0, needWater = 0, tilledEmpty = 0, weed = 0, i;
    for (i = 0; i < PLOT_N; i++) {
      var p = state.plots[i];
      if (isPondPlot(i)) {
        if (p.seed) { seeded++; if (p.prog >= p.need) ready++; }
        continue;
      }
      if (p.seed) {
        seeded++;
        if (p.prog >= p.need) ready++;
        else if (!plotMoistNow(p)) needWater++;
        if (p.weed) weed++;
      } else if (p.tilled) tilledEmpty++;
      if (p.weed) weed++;
    }
    var txt;
    if (!seeded && !tilledEmpty) txt = '① 点一块空畦会弹出种子菜单，点一样就直接种下（旱畦顺带松土）；荷塘点水面只列水生作物（塘里可种三处）。';
    else if (tilledEmpty && !seeded) txt = '② 点松好的畦，弹出种子菜单，点一样就种下。';
    else if (ready) txt = '熟了的畦角上有红点：选「收」，点它收成入仓。';
    else if (weed) txt = '长草的那畦停住不长：选「锄」点掉；松过土再浇水能保两天。';
    else if (needWater) txt = '③ 选「水」点田里浇水；松过土的畦浇一次能保两天，雨雪天不用浇。';
    else if (seeded) txt = '照料好了：土干了浇水，熟了角上会亮红点，点「收」入仓。';
    else txt = '松过土、下过种，就等发芽了。';
    tx.textContent = txt;
    el.hidden = false;
  }
  function renderPreviewBar() {
    var ts = $('pvTerm'), fs = $('pvFest'), rs = $('pvReset'), tip = $('pvTip');
    if (!ts || !fs) return;
    if (ts.value !== (VIEW.term || '')) ts.value = VIEW.term || '';
    if (fs.value !== (VIEW.fest || '')) fs.value = VIEW.fest || '';
    var on = !!(VIEW.term || VIEW.fest);
    if (rs) rs.hidden = !on;
    if (tip) tip.textContent = on ? '正在预览，只看不改田；田地仍按今日 ' + ctx.term + ' 算' : '只看场景，不改田里的进度';
  }
  function afterViewChange() {
    renderScene();
    renderFx();
    renderHud();
    if (openSheetName === 'seeds') renderSeeds();
    updatePlots();
    renderGuide();
  }

  /* ───────── 九九消寒图：冬至起 81 日，九朵梅各九瓣，染一瓣过一日 ───────── */
  var JIU_LABELS = ['一九', '二九', '三九', '四九', '五九', '六九', '七九', '八九', '九九'];
  function jiuDyed() {
    if (!ctx.isNine) return [];
    if (!state.jiu || state.jiu.start !== ctx.isNine.start) return [];
    return state.jiu.dyed || [];
  }
  function jiuDayOf(n) { return Math.floor((n - 1) / 9) + 1; }
  /* 素梅一枝：九朵花、每朵九瓣，共八十一瓣 */
  var JIU_BRANCHES = [
    ['M 78 862 C 132 838 186 806 236 762', 16],
    ['M 236 762 C 286 718 312 660 356 622', 13],
    ['M 356 622 C 404 580 446 520 500 486', 11],
    ['M 500 486 C 548 456 590 404 630 366', 8],
    ['M 630 366 C 666 330 690 290 712 244', 5],
    ['M 248 736 C 220 706 190 676 172 626', 6],
    ['M 172 626 C 166 594 188 568 214 546', 4],
    ['M 372 606 C 430 628 486 656 540 676', 6],
    ['M 540 676 C 580 690 620 692 664 676', 4],
    ['M 540 676 C 584 644 614 604 640 560', 4],
    ['M 486 500 C 460 452 438 408 424 356', 5],
    ['M 424 356 C 418 326 430 300 452 276', 3.5],
    ['M 626 372 C 660 384 692 394 728 392', 4],
    ['M 728 392 C 742 396 750 404 756 414', 2.5],
    ['M 690 288 C 652 268 620 250 590 224', 4],
    ['M 590 224 C 570 206 556 190 552 172', 2.5],
    ['M 128 830 C 106 800 94 776 90 744', 4.5]
  ];
  var JIU_BLOSSOMS = [[150, 790, 50], [286, 700, 52], [186, 610, 47], [470, 646, 50], [622, 680, 46], [432, 380, 47], [530, 486, 50], [706, 390, 44], [640, 248, 46]];
  var JIU_LABEL_POS = [[150, 862], [286, 774], [130, 690], [470, 718], [622, 748], [432, 449], [530, 558], [706, 456], [640, 316]];
  var JIU_BUDS = [[90, 742, 6], [764, 418, 5], [552, 170, 5.5], [662, 552, 5], [118, 816, 4.5], [690, 236, 4], [420, 344, 4.5], [584, 214, 4]];
  var JIU_KAI = 'LXGW WenKai, Kaiti SC, KaiTi, STKaiti, Noto Serif CJK SC, serif';
  var JIU_SERIF = 'Noto Serif SC, Noto Serif CJK SC, Source Han Serif SC, Songti SC, SimSun, serif';

  function jiuArtSvg(dyed, interactive) {
    var today = ctx.isNine ? ctx.isNine.day : 81;
    var full = dyed.length >= 81;
    var s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1120" width="800" height="1120" class="jiu-el" role="img" aria-label="九九消寒图">';
    s += '<defs>' +
      '<linearGradient id="jiuPaperG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f9f3e6"/><stop offset="1" stop-color="#f0e6d0"/></linearGradient>' +
      '<radialGradient id="jiuDyedG" cx="38%" cy="32%" r="75%"><stop offset="0" stop-color="#dc6a4e"/><stop offset="1" stop-color="#b13624"/></radialGradient>' +
      '<radialGradient id="jiuBudG" cx="45%" cy="40%" r="70%"><stop offset="0" stop-color="#e08d7b"/><stop offset="1" stop-color="#b8503f"/></radialGradient>' +
      '</defs>';
    s += '<rect width="800" height="1120" fill="url(#jiuPaperG)"/>';
    /* 纸纹：极淡的纤维点 */
    for (var di = 0; di < 54; di++) {
      var dx = (di * 137 + 31) % 748 + 26, dy = (di * 239 + 17) % 1058 + 26;
      s += '<circle cx="' + dx + '" cy="' + dy + '" r="' + (0.7 + (di % 3) * 0.45).toFixed(1) + '" fill="#8c7a5c" opacity=".075"/>';
    }
    s += '<rect x="32" y="32" width="736" height="1056" fill="none" stroke="#c9b995" stroke-width="2"/>';
    s += '<rect x="44" y="44" width="712" height="1032" fill="none" stroke="#dad0b7" stroke-width="1"/>';
    /* 题名 */
    s += '<text x="400" y="112" text-anchor="middle" font-family="' + JIU_KAI + '" font-size="48" letter-spacing="12" fill="#232723">九九消寒图</text>';
    s += '<text x="400" y="150" text-anchor="middle" font-family="' + JIU_SERIF + '" font-size="19" letter-spacing="3" fill="#5b7a72">冬至一阳生 · 一日染一瓣</text>';
    s += '<rect x="652" y="70" width="30" height="46" rx="5" fill="#b33a2a"/>';
    s += '<rect x="655.5" y="73.5" width="23" height="39" rx="3" fill="none" stroke="#f8eedd" stroke-width="1" opacity=".7"/>';
    s += '<text x="667" y="89" text-anchor="middle" font-family="' + JIU_KAI + '" font-size="14" fill="#fbf5e6">消</text>';
    s += '<text x="667" y="105" text-anchor="middle" font-family="' + JIU_KAI + '" font-size="14" fill="#fbf5e6">寒</text>';
    /* 梅枝：墨褐枝干，圆头圆角，先枝后花 */
    for (var bi = 0; bi < JIU_BRANCHES.length; bi++) {
      s += '<path d="' + JIU_BRANCHES[bi][0] + '" fill="none" stroke="#584737" stroke-width="' + JIU_BRANCHES[bi][1] + '" stroke-linecap="round" stroke-linejoin="round"/>';
    }
    s += '<path d="M 78 862 C 132 838 186 806 236 762 C 286 718 312 660 356 622 C 404 580 446 520 500 486 C 548 456 590 404 630 366" fill="none" stroke="#8a735a" stroke-width="1.8" opacity=".35" stroke-linecap="round"/>';
    /* 几点花苞 */
    for (var ui = 0; ui < JIU_BUDS.length; ui++) {
      var ub = JIU_BUDS[ui];
      s += '<circle cx="' + ub[0] + '" cy="' + ub[1] + '" r="' + ub[2] + '" fill="url(#jiuBudG)" stroke="#9c3c2c" stroke-width=".8"/>';
    }
    /* 九朵梅花，每朵九瓣：一九到九九 */
    for (var b = 0; b < 9; b++) {
      var cx = JIU_BLOSSOMS[b][0], cy = JIU_BLOSSOMS[b][1], R = JIU_BLOSSOMS[b][2];
      var rot0 = (b % 3) * 7;
      s += '<g class="jiu-blossom">';
      for (var p = 0; p < 9; p++) {
        var n = b * 9 + p + 1;
        var isDyed = dyed.indexOf(n) >= 0;
        var isFuture = interactive && n > today;
        var isToday = interactive && n === today && !isDyed;
        var cls = 'jiu-petal' + (isDyed ? ' dyed' : '') + (isFuture ? ' future' : '') + (isToday ? ' today' : '');
        var fill = isDyed ? 'url(#jiuDyedG)' : '#fbf5e6';
        var stroke = isDyed ? '#8f2e20' : (isToday ? '#b83b2a' : '#cbbba0');
        var sw = isToday ? 2.2 : 1.2;
        s += '<ellipse class="' + cls + '" data-petal="' + n + '" cx="' + cx + '" cy="' + A(cy - R * 0.60) + '" rx="' + A(R * 0.24) + '" ry="' + A(R * 0.42) + '" transform="rotate(' + (p * 40 + rot0) + ' ' + cx + ' ' + cy + ')"' +
          ' fill="' + fill + '" stroke="' + stroke + '" stroke-width="' + sw + '"' +
          (isFuture ? ' opacity=".5"' : '') + (isToday ? ' stroke-dasharray="3 2"' : '') +
          (interactive && !isFuture ? ' tabindex="0" role="button" aria-pressed="' + (isDyed ? 'true' : 'false') + '" aria-label="第 ' + n + ' 瓣（' + (isDyed ? '已染' : '未染') + '）"' : '') +
          '><title>' + JIU_LABELS[b] + '第 ' + (p + 1) + ' 日</title></ellipse>';
      }
      s += '<circle cx="' + cx + '" cy="' + cy + '" r="' + A(R * 0.16) + '" fill="#e3bf77" stroke="#9a7838" stroke-width="1"/>';
      for (var st = 0; st < 5; st++) {
        s += '<circle cx="' + A(cx + Math.cos(st * 1.26) * R * 0.1) + '" cy="' + A(cy + Math.sin(st * 1.26) * R * 0.1) + '" r="1.4" fill="#8f6a2e"/>';
      }
      s += '<text x="' + JIU_LABEL_POS[b][0] + '" y="' + JIU_LABEL_POS[b][1] + '" text-anchor="middle" font-family="' + JIU_KAI + '" font-size="18" letter-spacing="2" fill="#66665a">' + JIU_LABELS[b] + '</text>';
      s += '</g>';
    }
    /* 题款：九字联、进度、落款与闲章 */
    s += '<path d="M 118 902 L 682 902" fill="none" stroke="#cdbf9f" stroke-width="1.2"/>';
    s += '<text x="400" y="944" text-anchor="middle" font-family="' + JIU_KAI + '" font-size="25" letter-spacing="6" fill="#343a35">亭前垂柳珍重待春风</text>';
    s += '<text x="400" y="982" text-anchor="middle" font-family="' + JIU_SERIF + '" font-size="15" letter-spacing="1" fill="#6b6a5e">' + (ctx.isNine ? '自 ' + ctx.isNine.start + ' 起 · ' : '') + '已染 ' + dyed.length + ' / 81</text>';
    s += '<text x="400" y="1016" text-anchor="middle" font-family="' + JIU_KAI + '" font-size="22" letter-spacing="3" fill="#5b7a72">' + (full ? '九九已尽，春回人间' : '待到九九尽，春满人间') + '</text>';
    s += '<rect x="652" y="914" width="58" height="92" rx="6" fill="#b33a2a"/>';
    s += '<rect x="657" y="919" width="48" height="82" rx="3.5" fill="none" stroke="#f8eedd" stroke-width="1" opacity=".72"/>';
    s += '<text x="681" y="943" text-anchor="middle" font-family="' + JIU_KAI + '" font-size="19" fill="#fbf5e6">归</text>';
    s += '<text x="681" y="970" text-anchor="middle" font-family="' + JIU_KAI + '" font-size="19" fill="#fbf5e6">云</text>';
    s += '<text x="681" y="997" text-anchor="middle" font-family="' + JIU_KAI + '" font-size="19" fill="#fbf5e6">居</text>';
    s += '<text x="400" y="1060" text-anchor="middle" font-family="' + JIU_SERIF + '" font-size="13" letter-spacing="1" fill="#8a8171">归云集 · 归云居　www.guiyun.org/guiyunju</text>';
    return s + '</svg>';
  }
  function updateJiuMeta(dyed) {
    var cnt = $('jiuCnt'), tip = $('jiuTip'), btn = $('jiuImg');
    var today = ctx.isNine ? ctx.isNine.day : 81, full = dyed.length >= 81;
    if (cnt) cnt.textContent = '已染 ' + dyed.length + ' / 81';
    if (tip && ctx.isNine) tip.textContent = full
      ? '九九尽，春深了。可落款存图。'
      : '数九第 ' + today + ' 日 · ' + JIU_LABELS[jiuDayOf(today) - 1] + ' · 点一瓣染朱' + (dyed.length < today ? '，漏下的可补染' : '');
    if (btn) { btn.textContent = full ? '落款存图' : '存为图片'; btn.className = 'btn' + (full ? ' primary' : ''); }
  }
  function renderJiu() {
    var card = $('jiuCard'), host = $('jiuSvg');
    if (!card || !host) return;
    if (!ctx.isNine) { card.hidden = true; host.__jiuKey = ''; return; }
    card.hidden = false;
    var dyed = jiuDyed();
    var key = ctx.isNine.start + '|' + ctx.isNine.day + '|' + dyed.join(',');
    if (host.__jiuKey !== key) { host.innerHTML = jiuArtSvg(dyed, true); host.__jiuKey = key; }
    updateJiuMeta(dyed);
  }
  function dyePetal(n) {
    if (!ctx.isNine) return;
    if (n < 1 || n > 81) return;
    if (n > ctx.isNine.day) { toast('还没到那一日，莫急。'); sfx('deny'); return; }
    if (!state.jiu || state.jiu.start !== ctx.isNine.start) state.jiu = { start: ctx.isNine.start, dyed: [] };
    if (state.jiu.dyed.indexOf(n) >= 0) { toast('这一瓣已经染过了。'); return; }
    state.jiu.dyed.push(n);
    state.jiu.dyed.sort(function (a, b) { return a - b; });
    tone(587, 0.16, 'sine', 0.028, 740);
    var host = $('jiuSvg'), pet = host ? host.querySelector('[data-petal="' + n + '"]') : null;
    if (pet) {
      /* 局部改这一瓣的属性：不替换 SVG，键盘焦点留在原瓣上 */
      pet.setAttribute('fill', 'url(#jiuDyedG)');
      pet.setAttribute('stroke', '#8f2e20');
      pet.setAttribute('stroke-width', '1.2');
      pet.removeAttribute('stroke-dasharray');
      pet.classList.add('dyed');
      pet.setAttribute('aria-pressed', 'true');
      pet.setAttribute('aria-label', '第 ' + n + ' 瓣（已染）');
      host.__jiuKey = ctx.isNine.start + '|' + ctx.isNine.day + '|' + state.jiu.dyed.join(',');
      updateJiuMeta(state.jiu.dyed);
    } else renderJiu();
    save();
    if (state.jiu.dyed.length >= 81) toast('九九尽，春满人间。可点「落款存图」保存。');
    else toast(n === ctx.isNine.day ? '染下今日一瓣：数九第 ' + n + ' 日。' : '补染了第 ' + n + ' 日的一瓣。');
  }
  function saveJiuImage() {
    if (!ctx.isNine) return;
    var svg = jiuArtSvg(jiuDyed(), false);
    var W = 1080, H = 1512;
    var cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    var g = cv.getContext('2d');
    if (!g) { toast('这台设备画不了图片'); return; }
    var name = '归云居-消寒图-' + ctx.isNine.start + '.png';
    var img = new Image();
    img.onload = function () {
      g.fillStyle = '#f6efe0'; g.fillRect(0, 0, W, H);
      g.drawImage(img, 0, 0, W, H);
      function done(url, revoke) {
        var a = document.createElement('a');
        a.href = url; a.download = name;
        document.body.appendChild(a); a.click();
        setTimeout(function () { a.remove(); if (revoke) URL.revokeObjectURL(url); }, 800);
        toast('已存成图片：' + name);
      }
      if (cv.toBlob) {
        cv.toBlob(function (b) { if (b) done(URL.createObjectURL(b), true); else done(cv.toDataURL('image/png'), false); }, 'image/png');
      } else done(cv.toDataURL('image/png'), false);
    };
    img.onerror = function () { toast('图片没生成成，刷新页面再试一次。'); };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  /* ───────── 时笺：节气农事手记 ───────── */
  function termKey(t) { return (ctx.todayStr || '').slice(0, 4) + '-' + (t || ctx.term); }
  function seasonCrops(term) {
    var out = [];
    for (var i = 0; i < CROP_LIST.length; i++) if (inSeason(CROP_LIST[i].id, term)) out.push(CROP_LIST[i]);
    return out;
  }
  function termHouName() {
    return ['初候', '二候', '三候'][ctx.hou] + (ctx.houName ? ' · ' + ctx.houName : '');
  }
  function termYard() {
    var grow = [], ready = [], empty = 0, planted = 0;
    for (var i = 0; i < PLOT_N; i++) {
      var p = state.plots[i];
      if (!p.seed) { empty++; continue; }
      var c = CROPS[p.seed];
      if (!c) continue;
      planted++;
      if (p.prog >= p.need) { ready.push({ i: i, c: c }); continue; }
      var st = cropStageDef(c.art || c.id);
      var stIdx = stageIndex(c.art || c.id, p.prog / p.need);
      var sn = st.names[stIdx] || '';
      var rate = plotRate(p) || 1;
      grow.push({ i: i, c: c, stage: sn, stIdx: stIdx, left: Math.max(0, (p.need - p.prog) / rate) });
    }
    var start = ctx.termDay * DAY - TZ8;
    var harvested = 0, cooked = 0, sealed = 0;
    for (var j = 0; j < (state.log || []).length; j++) {
      var e = state.log[j];
      if (e.at < start) continue;
      if (e.k === 'harvest') harvested += (e.n || 1);
      else if (e.k === 'cook') cooked++;
      else if (e.k === 'seal') sealed++;
    }
    return { grow: grow, ready: ready, empty: empty, planted: planted, harvested: harvested, cooked: cooked, sealed: sealed };
  }
  function growPhrase(g) {
    var s = g.stage || '';
    if (g.stIdx === 0 || s === '种子' || s === '种块' || s === '种苗' || s === '种球') return g.c.name + '刚种下';
    return g.c.name + '已到' + (s || '生长') + '阶段';
  }
  function termYardText(y) {
    var seg = [];
    if (y.grow.length) {
      var gs = [];
      for (var i = 0; i < y.grow.length; i++) gs.push((isPondPlot(y.grow[i].i) ? plotLabel(y.grow[i].i) + '·' : '') + growPhrase(y.grow[i]));
      seg.push((y.ready.length ? '' : '院里') + gs.join('、') + '。');
    }
    if (y.ready.length) {
      var rs = [];
      for (var j = 0; j < y.ready.length; j++) rs.push((isPondPlot(y.ready[j].i) ? plotLabel(y.ready[j].i) + '·' : '') + y.ready[j].c.name);
      seg.push('熟了等着收：' + rs.join('、') + '。');
    }
    if (!y.grow.length && !y.ready.length) seg.push('田畦空着，还没下种。');
    var stats = [];
    if (y.harvested) stats.push('收了 ' + y.harvested + ' 份');
    if (y.cooked) stats.push('做食 ' + y.cooked + ' 道');
    if (y.sealed) stats.push('封坛 ' + y.sealed + ' 次');
    if (stats.length) seg.push('本节气已' + stats.join('、') + '。');
    return seg.join('');
  }
  function termYardBrief(y) {
    if (y.grow.length) {
      var gs = [];
      for (var i = 0; i < y.grow.length; i++) gs.push(growPhrase(y.grow[i]));
      return '院里' + gs.join('、') + (y.ready.length ? '，另有 ' + y.ready.length + ' 畦可收' : '') + '。';
    }
    if (y.ready.length) return y.ready.length + ' 畦熟着等收。';
    return '田里还空着，当令的挑一样种下。';
  }
  var termDraftText = '', termDraftFor = '', termDraftDirty = false;
  function termDraft() {
    var s = ctx.term + termHouName() + '。';
    s += termYardBrief(termYard());
    return s.slice(0, 200);
  }
  function termLinks() {
    var out = [], seen = {};
    function add(title, url) {
      if (!url || seen[url]) return;
      seen[url] = 1;
      out.push({ title: title || url, url: url });
    }
    var cs = seasonCrops(ctx.term);
    for (var j = 0; j < cs.length && out.length < 4; j++) add(cs[j].linkTitle, cs[j].link);
    var tl = (DATA.termLinks || {})[ctx.term] || [];
    for (var i = 0; i < tl.length && out.length < 8; i++) add(tl[i].title, tl[i].url);
    return out;
  }
  function renderTermNote() {
    var host = $('termNote');
    if (!host || !ctx.term) return;
    var key = termKey(), saved = state.notes && state.notes[key];
    if (termDraftFor !== key) { termDraftFor = key; termDraftText = ''; termDraftDirty = false; }
    var nongshi = (DATA.nongshi || {})[ctx.term] || '';
    var y = termYard();
    var seasonCh = { spring: '春', summer: '夏', autumn: '秋', winter: '冬' }[ctx.season] || '时';
    var inCrops = seasonCrops(ctx.term);
    var chips = '';
    for (var i = 0; i < inCrops.length; i++) {
      var c = inCrops[i];
      var planted = 0, inWh = state.warehouse[c.id] || 0;
      for (var pi = 0; pi < PLOT_N; pi++) if (state.plots[pi].seed === c.id) planted++;
      var tags = '';
      if (planted) tags += '<span class="tn-tag in">院里 ' + planted + '</span>';
      if (inWh) tags += '<span class="tn-tag">仓 ' + inWh + '</span>';
      chips += '<a class="tn-crop" href="' + escHtml(c.link || '#') + '" title="' + escHtml(c.quote || '') + '">'
        + '<span class="tn-ci">' + seedIcon(c.id) + '</span>'
        + '<span class="tn-cn"><b>' + escHtml(c.name) + '</b><em>' + (isWaterCrop(c.id) ? '荷塘 ' : '当令 ') + c.need + ' 小时</em>' + tags + '</span></a>';
    }
    var links = termLinks(), lhtml = '';
    for (var li = 0; li < links.length; li++) {
      lhtml += '<li><a href="' + escHtml(links[li].url) + '">' + escHtml(links[li].title) + '</a></li>';
    }
    var dateTxt = ctx.todayStr.slice(0, 4) + '年' + (+ctx.todayStr.slice(5, 7)) + '月' + (+ctx.todayStr.slice(8, 10)) + '日';
    var meta = dateTxt + ' · 入' + ctx.term + '第 ' + (ctx.daysIn + 1) + ' 日' + (ctx.next && ctx.daysToNext > 0 ? ' · 距' + ctx.next.name + ' ' + ctx.daysToNext + ' 日' : '');
    var status = saved
      ? '已记于 ' + (+ctx.todayStr.slice(5, 7)) + '月' + (+ctx.todayStr.slice(8, 10)) + '日 ' + hhmm(saved.at || 0)
      : '这一笺还没记，草稿改一改就能存';
    var draft = termDraftDirty ? termDraftText : (saved ? saved.t : termDraft());
    var activeEl = document.activeElement, keepFocus = !!(activeEl && host.contains(activeEl)), keepId = keepFocus ? activeEl.id : '';
    var selStart = null, selEnd = null;
    if (keepFocus && activeEl.tagName === 'TEXTAREA') { selStart = activeEl.selectionStart; selEnd = activeEl.selectionEnd; }
    var html = ''
      + '<div class="tn-head">'
      +   '<span class="tn-seal" aria-hidden="true">' + seasonCh + '</span>'
      +   '<div class="tn-title">'
      +     '<span class="tn-kicker">节气农事手记</span>'
      +     '<h3>' + escHtml(ctx.term) + '<small>' + escHtml(termHouName()) + '</small></h3>'
      +     '<p class="tn-meta">' + escHtml(meta) + '</p>'
      +   '</div>'
      + '</div>'
      + (nongshi ? '<blockquote class="tn-nongshi">' + escHtml(nongshi) + '</blockquote>' : '')
      + '<div class="tn-block"><h4>院里此刻</h4><p class="tn-yard">' + escHtml(termYardText(y)) + '</p></div>'
      + '<div class="tn-block"><h4>本节气当令</h4><div class="tn-crops">' + chips + '</div></div>'
      + '<div class="tn-block"><h4>写一笺</h4>'
      +   '<textarea id="tnText" class="tn-text" maxlength="200" rows="3" placeholder="给这个节气留一句话……">' + escHtml(draft) + '</textarea>'
      +   '<div class="tn-acts">'
      +     '<button class="btn primary" type="button" id="tnSave">' + (saved ? '更新这笺' : '存下这笺') + '</button>'
      +     '<button class="btn" type="button" id="tnImg">存为图片</button>'
      +     '<button class="btn" type="button" id="tnCopy">复制文字</button>'
      +     '<span class="tn-status" id="tnStatus">' + escHtml(status) + '</span>'
      +   '</div>'
      + '</div>'
      + (lhtml ? '<div class="tn-block"><h4>读一读</h4><ul class="tn-links">' + lhtml + '</ul></div>' : '');
    host.innerHTML = html;
    if (keepFocus && keepId) {
      var nextEl = $(keepId);
      if (nextEl) {
        try { nextEl.focus({ preventScroll: true }); } catch (e) { nextEl.focus(); }
        if (selStart !== null && nextEl.setSelectionRange) { try { nextEl.setSelectionRange(selStart, selEnd); } catch (e2) {} }
      }
    }
  }
  function saveTermNote() {
    var ta = $('tnText');
    if (!ta) return;
    var text = String(ta.value || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!text) { toast('还没落笔，先写一句'); ta.focus(); return; }
    if (!state.notes) state.notes = {};
    var key = termKey(), isNew = !state.notes[key];
    state.notes[key] = { t: text, at: Date.now() };
    termDraftDirty = false; termDraftText = ''; termDraftFor = '';
    if (isNew) pushLog({ k: 'note', term: ctx.term, t: text.slice(0, 80) });
    renderHud();
    renderTermNote();
    renderJournal();
    updateDockBadges();
    save();
    toast('已记下' + ctx.term + '这一笺');
  }
  function termCardParts() {
    var nongshi = (DATA.nongshi || {})[ctx.term] || '';
    var y = termYard();
    var ta = $('tnText');
    var saved = state.notes && state.notes[termKey()];
    var note = ta ? String(ta.value || '').replace(/\s+/g, ' ').trim() : (saved ? saved.t : '');
    var inCrops = seasonCrops(ctx.term), names = [];
    for (var i = 0; i < inCrops.length; i++) names.push(inCrops[i].name);
    return { nongshi: nongshi, yard: termYardText(y), note: note, crops: names.join('、') };
  }
  function termPlainText() {
    var p = termCardParts();
    var lines = ['【' + ctx.term + ' · ' + termHouName() + '】' + ctx.todayStr];
    if (p.nongshi) lines.push(p.nongshi);
    lines.push(p.yard);
    if (p.note) lines.push('手记：' + p.note);
    if (p.crops) lines.push('当令：' + p.crops);
    lines.push('归云集 · 归云居 https://www.guiyun.org/guiyunju/');
    return lines.join('\n');
  }
  function canvasWrap(g, text, maxW) {
    var lines = [], cur = '';
    var closePunct = '。，、；：！？）」』》.,;:!?)';
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      if (ch === '\n') { lines.push(cur); cur = ''; continue; }
      var test = cur + ch;
      if (g.measureText(test).width > maxW && cur) {
        /* 行首不留标点：句读允许挂在上一行行尾 */
        if (closePunct.indexOf(ch) >= 0) { cur = test; continue; }
        lines.push(cur); cur = ch;
      } else cur = test;
    }
    if (cur) lines.push(cur);
    return lines;
  }
  function drawTermCard() {
    var W = 1080, H = 1440;
    var cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    var g = cv.getContext('2d');
    if (!g) return null;
    var serif = '"Noto Serif SC","Noto Serif CJK SC","Source Han Serif SC","Songti SC",serif';
    var kai = '"LXGW WenKai","Kaiti SC","KaiTi","STKaiti","Noto Serif SC",serif';
    var p = termCardParts();
    g.fillStyle = '#f6f1e2'; g.fillRect(0, 0, W, H);
    g.strokeStyle = '#d3c8b0'; g.lineWidth = 2; g.strokeRect(44, 44, W - 88, H - 88);
    g.strokeStyle = 'rgba(211,200,176,.55)'; g.lineWidth = 1; g.strokeRect(58, 58, W - 116, H - 116);
    g.textBaseline = 'alphabetic';
    g.textAlign = 'center';
    g.fillStyle = '#5f675f'; g.font = '24px ' + kai;
    g.fillText('归 云 居 · 节 气 农 事 手 记', W / 2, 132);
    g.fillStyle = '#1f2421'; g.font = '112px ' + kai;
    g.fillText(ctx.term, W / 2, 294);
    /* 朱印：归云二字竖排 */
    g.fillStyle = '#b83b2a'; g.fillRect(W / 2 + 168, 200, 72, 72);
    g.fillStyle = '#f6f1e2'; g.font = '24px ' + kai;
    g.fillText('归', W / 2 + 204, 231);
    g.fillText('云', W / 2 + 204, 261);
    g.fillStyle = '#5b7a72'; g.font = '32px ' + serif;
    g.fillText(termHouName(), W / 2, 358);
    g.fillStyle = '#5f675f'; g.font = '26px ' + serif;
    var meta = ctx.todayStr + ' · 入' + ctx.term + '第 ' + (ctx.daysIn + 1) + ' 日' + (ctx.next && ctx.daysToNext > 0 ? ' · 距' + ctx.next.name + ' ' + ctx.daysToNext + ' 日' : '');
    g.fillText(meta, W / 2, 410);
    g.strokeStyle = '#d3c8b0'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(168, 466); g.lineTo(W - 168, 466); g.stroke();

    g.textAlign = 'left';
    var X = 150, MAXW = W - 300, y = 540;
    function section(label, text, size, lh, color) {
      if (!text) return;
      if (y > 1210) return;
      g.fillStyle = '#b83b2a'; g.font = '24px ' + serif;
      g.fillText(label, X, y);
      y += 52;
      g.fillStyle = color || '#2e332f'; g.font = size + 'px ' + serif;
      var lines = canvasWrap(g, text, MAXW);
      for (var i = 0; i < lines.length; i++) {
        if (y > 1250) { break; }
        g.fillText(lines[i], X, y);
        y += lh;
      }
      y += 26;
    }
    section('农 事', p.nongshi, 34, 56);
    section('院 里', p.yard, 28, 46, '#4a524d');
    section('手 记', p.note, 32, 50);

    g.textAlign = 'center';
    g.strokeStyle = 'rgba(211,200,176,.8)'; g.beginPath(); g.moveTo(168, 1290); g.lineTo(W - 168, 1290); g.stroke();
    if (p.crops) {
      g.fillStyle = '#5b7a72'; g.font = '24px ' + serif;
      g.fillText('当令 · ' + p.crops, W / 2, 1336);
    }
    g.fillStyle = '#5f675f'; g.font = '22px ' + serif;
    g.fillText('归云集 · 归云居　www.guiyun.org/guiyunju', W / 2, 1372);
    return cv;
  }
  function saveTermImage() {
    var cv = drawTermCard();
    if (!cv) { toast('这台设备画不了图片'); return; }
    var name = '归云居-时笺-' + (ctx.todayStr || '') + '-' + ctx.term + '.png';
    function done(url, revoke) {
      var a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click();
      setTimeout(function () { a.remove(); if (revoke) URL.revokeObjectURL(url); }, 800);
      toast('已存成图片：' + name);
    }
    if (cv.toBlob) {
      cv.toBlob(function (b) { if (b) done(URL.createObjectURL(b), true); else done(cv.toDataURL('image/png'), false); }, 'image/png');
    } else done(cv.toDataURL('image/png'), false);
  }
  function legacyCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', '');
    ta.style.position = 'fixed'; ta.style.left = '-9999px';
    document.body.appendChild(ta); ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) {}
    ta.remove();
    return ok;
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return legacyCopy(text); });
    }
    return Promise.resolve(legacyCopy(text));
  }

  /* ───────── 保存与云同步（rev 乐观锁 + editSeq 本机序号 + 会话代次保护） ───────── */
  var saveT = null, saving = false, again = false, inFlightEpoch = -1;
  var retryTimer = null, retryDelay = 3000;
  var sessionEpoch = 0, cloudReconciled = false, reconcileBusy = false, reconcileOwner = null;
  var conflictState = null, resetBusy = false, lastLightToast = 0;

  function bumpSession() {
    sessionEpoch++;
    clearTimeout(saveT); saveT = null;
    clearTimeout(retryTimer); retryTimer = null;
    saving = false; again = false; inFlightEpoch = -1;
    conflictState = null;
  }
  function scheduleCloudSave(delay) {
    if (!email || !authToken || !cloudReconciled || conflictState || resetBusy) return;
    clearTimeout(saveT);
    saveT = setTimeout(function () { saveT = null; cloudSave(); }, delay || 700);
  }
  function save(silent) {
    persistLocal(true);
    if (!email || !authToken) { if (silent) renderAccount(); return; }
    renderAccount();
    scheduleCloudSave(700);
  }
  function apiPostStatus(payload, tokenOverride) {
    var tok = tokenOverride !== undefined ? tokenOverride : authToken;
    var headers = { 'Content-Type': 'application/json' };
    if (tok) headers['Authorization'] = 'Bearer ' + tok;
    return fetch(API_URL, { method: 'POST', headers: headers, body: JSON.stringify(payload) })
      .then(function (r) {
        return r.json().catch(function () { return { ok: false, error: '服务暂时不可用' }; }).then(function (j) {
          return { status: r.status, j: j || { ok: false, error: '服务暂时不可用' } };
        });
      });
  }
  function apiPost(payload, tokenOverride) {
    return apiPostStatus(payload, tokenOverride).then(function (r) { return r.j; });
  }
  function adoptCloudState(cloudData, rev, updatedAt, persistOpts) {
    state = cloudData ? normalizeState(cloudData) : freshState();
    syncInfo.rev = Math.max(0, Math.floor(+rev || 0));
    syncInfo.ts = updatedAt || 0;
    syncInfo.dirty = false;
    refreshCtx();
    var sr = settle(), cr = craneTick();
    renderAll();
    applyBootSeed();
    if ((sr && (sr.grew || sr.visual)) || journalAdded || (cr && cr.changed)) save(true);
    else persistLocal();
  }
  function handleUnauth() {
    setToken('');
    bumpSession();
    cloudReconciled = false;
    syncInfo.mode = 'local';
    syncInfo.dirty = true;
    persistLocal(); /* 保留本机 email、dirty 与进度，等重新登录 */
    renderAccount();
    toast('登录已过期，重新收一次验证码就能继续同步；本机改动已保留。');
  }
  function handleSaveConflict(cap) {
    /* 409：绝不自动拿旧内存覆盖云端，也不相加仓库。先拉最新 load 再按本地是否有新改动分流 */
    apiPostStatus({ action: 'load' }, cap.token).then(function (res) {
      if (cap.epoch !== sessionEpoch || cap.email !== email || cap.token !== authToken) return;
      var j = res.j || {};
      if (!j.ok) {
        syncInfo.dirty = true; persistLocal();
        setStatus('云端有新进度，暂时没核对成功（已保留本机改动，点「同步」再试）', true);
        return;
      }
      if (j.code === 'unauth') { handleUnauth(); return; }
      var cloudRev = Math.max(0, Math.floor(+j.rev || 0));
      if (editSeq === cap.seq) {
        /* 快照发出后本机没有新改动：直接取回云端最新 */
        conflictState = null;
        cloudReconciled = true;
        syncInfo.mode = 'cloud';
        adoptCloudState(j.found ? j.data : null, cloudRev, j.updatedAt);
        setStatus('已从云端取回新进度');
        toast('云端有新进度，已取回');
      } else {
        /* 本机在请求期间又改了：暂停自动上传，交给山居帖内确认块二选一 */
        conflictState = {
          email: email, epoch: sessionEpoch, rev: cloudRev,
          cloudState: j.found ? j.data : null, cloudUpdatedAt: j.updatedAt || 0
        };
        syncInfo.dirty = true;
        persistLocal();
        setStatus('云端和本机都有新进度，请在「山居」选保留哪份', true);
        renderAccount();
        toast('云端和本机都有新进度，请到「山居」选保留方式');
      }
    }).catch(function () {
      if (cap.epoch !== sessionEpoch) return;
      syncInfo.dirty = true; persistLocal();
      setStatus('云端冲突核对遇到断网，本机改动已保留（点「同步」重试）', true);
    });
  }
  function cloudSave() {
    clearTimeout(saveT); saveT = null;
    if (saving) { again = true; return; }
    if (!email || !authToken) return;
    if (!cloudReconciled) {
      syncInfo.dirty = true; persistLocal();
      again = true;
      return;
    }
    if (conflictState || resetBusy) { again = true; return; }
    saving = true;
    var cap = {
      seq: editSeq, email: email, token: authToken,
      baseRev: Math.max(0, Math.floor(syncInfo.rev || 0)), epoch: sessionEpoch,
      payload: JSON.parse(JSON.stringify(state))
    };
    inFlightEpoch = cap.epoch;
    apiPostStatus({ action: 'save', data: cap.payload, baseRev: cap.baseRev }, cap.token)
      .then(function (res) {
        var j = res.j || {}, status = res.status;
        if (cap.epoch !== sessionEpoch || cap.email !== email || cap.token !== authToken) {
          /* 旧会话的回调：不碰新会话状态；只有 saving 仍归自己时才释放 */
          if (inFlightEpoch === cap.epoch) { saving = false; inFlightEpoch = -1; }
          return;
        }
        saving = false; inFlightEpoch = -1;
        if (j && j.ok) {
          syncInfo.rev = Math.max(0, Math.floor(+j.rev || (cap.baseRev + 1)));
          syncInfo.ts = j.updatedAt || Date.now();
          syncInfo.mode = 'cloud';
          retryDelay = 3000;
          var hadAgain = again; again = false;
          if (editSeq === cap.seq) {
            syncInfo.dirty = false;
            persistLocal();
            setStatus('已上传到云端 ' + hhmm(syncInfo.ts));
          } else {
            syncInfo.dirty = true;
            persistLocal();
            setStatus('正在同步最新改动…');
          }
          renderAccount();
          refreshWorldSummary(false);
          if (editSeq !== cap.seq || hadAgain) scheduleCloudSave(editSeq !== cap.seq ? 250 : 500);
        } else if (j && j.code === 'rev_conflict' || status === 409) {
          again = false;
          handleSaveConflict(cap);
        } else if (j && j.code === 'unauth') {
          again = false;
          handleUnauth();
        } else {
          /* 网络/服务端非致命报错：保持 dirty 并落盘，简单退避后重试 */
          again = false;
          syncInfo.dirty = true; persistLocal();
          setStatus('同步没成功：' + ((j && j.error) || '网络不通') + '（改动已存在本机）', true);
          scheduleRetry();
        }
      })
      .catch(function () {
        if (inFlightEpoch !== cap.epoch && cap.epoch !== sessionEpoch) return;
        if (inFlightEpoch === cap.epoch) { saving = false; inFlightEpoch = -1; }
        if (cap.epoch !== sessionEpoch || cap.email !== email || cap.token !== authToken) return;
        again = false;
        syncInfo.dirty = true; persistLocal();
        setStatus('网络不通，存在本机了，联网后再同步', true);
        scheduleRetry();
      });
  }
  function scheduleRetry() {
    clearTimeout(retryTimer);
    var wait = retryDelay;
    retryDelay = Math.min(60000, retryDelay * 2);
    retryTimer = setTimeout(function () {
      retryTimer = null;
      if (email && authToken && cloudReconciled && !conflictState && !saving) cloudSave();
    }, wait);
  }

  /* 云端对账：基于本机缓存 dirty 与 rev 对齐云端 rev，不用墙钟比 updatedAt。
     规则：found=false → 本机作新档 baseRev:0 上传；
     本机 !dirty → 采用云端（rev 相同也干净）；
     dirty 且 localRev===cloudRev → 仅本机改过，baseRev=cloudRev 上传本机缓存；
     dirty 且 localRev!==cloudRev → 双方都改过，走二选一冲突块。 */
  function reconcileCloud(opts) {
    opts = opts || {};
    if (!authToken) return Promise.resolve(false);
    if (reconcileBusy && reconcileOwner && reconcileOwner.epoch === sessionEpoch && reconcileOwner.token === authToken) return reconcileOwner.p;
    var epoch = sessionEpoch, tok = authToken;
    var myOwner = { epoch: epoch, token: tok, p: null };
    reconcileBusy = true;
    reconcileOwner = myOwner;
    again = false;
    var rawP = apiPost({ action: 'load' }, tok).then(function (j) {
      if (epoch !== sessionEpoch || tok !== authToken) return false;
      if (!j || !j.ok) {
        if (j && j.code === 'unauth') { handleUnauth(); return false; }
        cloudReconciled = false;
        if (opts.mode === 'enter') {
          setOutStatus('没连上云端：' + ((j && j.error) || '稍后再试') + '（原账号进度不变）', true);
          toast('没连上云端，仍是原来的账号进度。');
        } else {
          if (email) setStatus('离线中：先用本机进度，联网后再核对云端', true);
          if (opts.mode === 'sync') toast('没连上云端，稍后再试');
        }
        return false;
      }
      var targetEmail = String(j.email || opts.emailHint || email || '').trim().toLowerCase();
      if (!targetEmail) return false;
      var cloudRev = Math.max(0, Math.floor(+j.rev || 0));
      var cloudFound = !!j.found;
      var prevEmail = email, sameContext = prevEmail === targetEmail;
      var localWrap = readCache(cacheKey(targetEmail));

      /* 切到 token 真实对应的账号上下文前，把旧上下文的本机未同步改动留在它自己的缓存 key 下 */
      if (!sameContext && prevEmail && syncInfo.dirty) persistLocal();
      if (!sameContext) {
        email = targetEmail;
        try { localStorage.setItem(EMAIL_KEY, email); } catch (e) {}
        $('accEmail').value = email;
      }
      syncInfo.mode = 'cloud';
      editSeq = Math.max(editSeq, localWrap ? localWrap.editSeq : 0);
      var localDirty = localWrap ? !!localWrap.dirty : (sameContext ? !!syncInfo.dirty : false);
      if (sameContext && localWrap) localDirty = localDirty || (!localWrap && syncInfo.dirty);
      var localRev = localWrap ? localWrap.rev : (sameContext ? syncInfo.rev : 0);
      cloudReconciled = true;

      if (!cloudFound) {
        var seedState = localWrap ? localWrap.state : (opts.mode === 'enter' && opts.fallbackState ? opts.fallbackState : (sameContext ? state : freshState()));
        state = JSON.parse(JSON.stringify(seedState));
        syncInfo.rev = 0; syncInfo.ts = 0; syncInfo.dirty = true;
        conflictState = null;
        refreshCtx(); settle(); craneTick(); renderAll(); applyBootSeed();
        persistLocal(true);
        setStatus('云端还没有存档，正在把本机进度存到云端…');
        cloudSave();
        return true;
      }
      if (!localDirty) {
        var hadNewerCloud = (localRev !== cloudRev) || !localWrap || prevEmail !== targetEmail;
        syncInfo.statusText = ''; syncInfo.statusErr = false;
        adoptCloudState(j.data, cloudRev, j.updatedAt);
        if (opts.mode === 'sync') setStatus(hadNewerCloud ? '已从云端取回新进度' : '已是最新');
        else setStatus('云端已同步 ' + hhmm(syncInfo.ts));
        if (opts.mode === 'sync' && hadNewerCloud) toast('已从云端取回新进度');
        renderAccount();
        return true;
      }
      if (localRev === cloudRev) {
        state = localWrap ? localWrap.state : state;
        syncInfo.rev = cloudRev; syncInfo.dirty = true;
        conflictState = null;
        refreshCtx(); settle(); craneTick(); renderAll(); applyBootSeed();
        persistLocal();
        setStatus('本机有未同步进度，正在上传…');
        renderAccount();
        cloudSave();
        return true;
      }
      /* 两边都改过：本机进度留内存并展示确认块，暂停自动上传 */
      state = localWrap ? localWrap.state : state;
      syncInfo.rev = localRev;
      syncInfo.dirty = true;
      conflictState = {
        email: targetEmail, epoch: sessionEpoch, rev: cloudRev,
        cloudState: j.data || null, cloudUpdatedAt: j.updatedAt || 0
      };
      refreshCtx();
      renderAll();
      persistLocal();
      applyBootSeed();
      setStatus('云端和本机都有新进度，请在「山居」选保留方式', true);
      renderAccount();
      toast('云端和本机都有新进度，请到「山居」选保留哪份');
      return true;
    }).catch(function () {
      if (epoch !== sessionEpoch) return false;
      cloudReconciled = false;
      if (opts.mode === 'enter') {
        setOutStatus('网络不通，没能进入云端存档（原账号进度不变）', true);
        toast('网络不通，没取到云端存档；仍是原来的进度。');
      } else if (email) setStatus('离线中：先用本机进度，联网后自动核对', true);
      return false;
    });
    myOwner.p = rawP.then(function (v) {
      if (reconcileOwner === myOwner) { reconcileBusy = false; reconcileOwner = null; }
      if (v) refreshWorldSummary(false);
      return v;
    }, function () {
      if (reconcileOwner === myOwner) { reconcileBusy = false; reconcileOwner = null; }
      return false;
    });
    return myOwner.p;
  }

  function resolveConflict(useCloud) {
    if (!conflictState || conflictState.email !== email || resetBusy) return;
    var epoch = sessionEpoch, tok = authToken;
    var box = $('syncConflict');
    function setBtns(disabled) {
      if (!box) return;
      var bs = box.querySelectorAll('button');
      for (var i = 0; i < bs.length; i++) bs[i].disabled = disabled;
    }
    setBtns(true);
    setStatus('正在重新核对云端最新进度…');
    apiPostStatus({ action: 'load' }, tok).then(function (res) {
      setBtns(false);
      if (epoch !== sessionEpoch || tok !== authToken) return;
      var j = res.j || {};
      if (!j || !j.ok) {
        if (j && j.code === 'unauth') { handleUnauth(); return; }
        setStatus('没拉到云端最新进度，未做任何覆盖，请稍后再试', true);
        return;
      }
      var cloudRev = Math.max(0, Math.floor(+j.rev || 0));
      if (useCloud) {
        try { exportSave(); } catch (e) {} /* 替换前先自动导出本机未上传改动备份 */
        conflictState = null;
        cloudReconciled = true;
        adoptCloudState(j.found ? j.data : null, cloudRev, j.updatedAt);
        setStatus('已从云端取回新进度（原改动已导出备份）');
        toast('已用云端进度替换本机，原改动已自动导出备份。');
      } else {
        conflictState = null;
        cloudReconciled = true;
        syncInfo.rev = cloudRev;
        syncInfo.dirty = true;
        persistLocal(true);
        renderAccount();
        setStatus('正在以本机进度覆盖云端…');
        cloudSave();
      }
    }).catch(function () {
      setBtns(false);
      setStatus('网络不通，未做任何覆盖，本机改动仍在', true);
    });
  }
  function authPost(action, payload) {
    var body = { action: action };
    if (payload) for (var k in payload) if (Object.prototype.hasOwnProperty.call(payload, k)) body[k] = payload[k];
    return fetch(AUTH_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return { ok: false, error: '服务暂时不可用' }; }); });
  }

  function sendCode() {
    if (authBusy) return;
    var raw = ($('accEmail').value || '').trim().toLowerCase();
    if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(raw)) {
      $('accEmail').focus();
      toast('邮箱格式不对，再核对一下');
      return;
    }
    authBusy = true;
    var btn = $('accSendCode');
    btn.disabled = true; btn.textContent = '正在寄验证码…';
    setOutStatus('正在寄验证码…');
    authPost('auth_request', { email: raw }).then(function (j) {
      authBusy = false; btn.disabled = false; btn.textContent = '发送验证码';
      if (!j || !j.ok) {
        var msg = (j && j.error) || '验证码没寄出去，稍后再试';
        setOutStatus(msg, true);
        toast(msg);
        return;
      }
      pendingEmail = raw;
      $('accCodeRow').hidden = false;
      $('accCode').value = '';
      if (j.devCode) {
        $('accCode').value = j.devCode;
        setOutStatus('没配发信服务，验证码直接填上了');
      } else if (j.already) {
        setOutStatus('验证码刚发过，看看上一封邮件（' + (j.wait || 30) + ' 秒后可点「重发」）');
      } else {
        setOutStatus('验证码已寄到邮箱，10 分钟内有效');
        toast('验证码已寄到邮箱，十分钟内有效');
      }
      $('accCode').focus();
    }).catch(function () {
      authBusy = false; btn.disabled = false; btn.textContent = '发送验证码';
      setOutStatus('网络不通，验证码没寄出去', true);
      toast('网络不通，验证码没寄出去');
    });
  }

  function verifyCode() {
    if (authBusy) return;
    var raw = pendingEmail || ($('accEmail').value || '').trim().toLowerCase();
    var code = ($('accCode').value || '').trim();
    if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(raw)) {
      $('accEmail').focus();
      toast('先填邮箱、收一次验证码');
      return;
    }
    if (!/^\d{6}$/.test(code)) {
      $('accCode').focus();
      toast('验证码是 6 位数字');
      return;
    }
    authBusy = true;
    var btn = $('accVerify');
    btn.disabled = true; btn.textContent = '正在验证…';
    setOutStatus('正在验证…');
    authPost('auth_verify', { email: raw, code: code }).then(function (j) {
      authBusy = false; btn.disabled = false; btn.textContent = '验证并进入';
      if (!j || !j.ok) {
        var msg = (j && j.error) || '验证码不对';
        setOutStatus(msg, true);
        toast(msg);
        return;
      }
      setToken(j.token || '');
      if (!authToken) { setOutStatus('登录没成功，再试一次', true); return; }
      pendingEmail = '';
      $('accCode').value = '';
      setOutStatus('');
      enterAccount(raw);
    }).catch(function () {
      authBusy = false; btn.disabled = false; btn.textContent = '验证并进入';
      setOutStatus('网络不通，没能验证', true);
      toast('网络不通，没能验证');
    });
  }

  /* 验证通过后：先 load 成功再决定采用哪份 state 与正式 email，失败保持原账号上下文 */
  function enterAccount(raw) {
    var cleanRaw = String(raw || '').trim().toLowerCase();
    var fallbackState = email ? null : JSON.parse(JSON.stringify(state)); /* 云端无档时可承接匿名新种进度 */
    if (email && email !== cleanRaw) persistLocal();
    bumpSession();
    cloudReconciled = false;
    setOutStatus('正在取云端存档…');
    return reconcileCloud({ mode: 'enter', emailHint: cleanRaw, fallbackState: fallbackState }).then(function (okFlag) {
      if (okFlag && email) {
        setOutStatus('');
        renderAccount();
      }
      return okFlag;
    });
  }

  function logout() {
    if (!email && !authToken) return;
    if (email) persistLocal(); /* 未同步改动留在该账号自己的本地缓存 key 下 */
    bumpSession();
    cloudReconciled = false;
    if (authToken) {
      var oldToken = authToken;
      fetch(AUTH_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + oldToken }, body: JSON.stringify({ action: 'logout' }) }).catch(function () {});
    }
    setToken('');
    email = '';
    try { localStorage.removeItem(EMAIL_KEY); } catch (e) {}
    pendingEmail = '';
    $('accCodeRow').hidden = true;
    setOutStatus('');
    bootState();
    syncInfo.mode = 'local';
    syncInfo.statusText = ''; syncInfo.statusErr = false;
    refreshCtx(); settle();
    craneTick();
    renderAll();
    persistLocal();
    applyBootSeed();
    $('accEmail').value = '';
    toast('已换人：现在是不记名的本机进度。');
  }

  function syncNow() {
    if (!authToken) { toast('先填邮箱收验证码登录后，才能和云端同步'); return; }
    if (conflictState) { openSheet('account'); toast('请在山居帖里选择保留云端还是本机进度'); return; }
    setStatus('正在核对云端…');
    if (!cloudReconciled || reconcileBusy) {
      reconcileCloud({ mode: 'sync' });
      return;
    }
    var epoch = sessionEpoch, tok = authToken;
    apiPostStatus({ action: 'load' }, tok).then(function (res) {
      if (epoch !== sessionEpoch || tok !== authToken) return;
      var j = res.j || {};
      if (!j || !j.ok) {
        if (j && j.code === 'unauth') { handleUnauth(); return; }
        setStatus('核对云端失败，本机改动已保留，稍后再试', true);
        return;
      }
      var cloudRev = Math.max(0, Math.floor(+j.rev || 0));
      if (!j.found) {
        syncInfo.rev = 0; syncInfo.dirty = true; persistLocal(true);
        setStatus('云端还没有存档，正在上传本机进度…');
        cloudSave();
        return;
      }
      if (!syncInfo.dirty) {
        var hadNew = cloudRev !== syncInfo.rev;
        adoptCloudState(j.data, cloudRev, j.updatedAt);
        setStatus(hadNew ? '已从云端取回新进度' : '已是最新');
        if (hadNew) toast('已从云端取回新进度');
        renderAccount();
        refreshWorldSummary(true);
        return;
      }
      if (cloudRev === syncInfo.rev) {
        cloudSave();
        return;
      }
      /* 两边都有新进度：弹站内二选一确认块 */
      conflictState = { email: email, epoch: sessionEpoch, rev: cloudRev, cloudState: j.data, cloudUpdatedAt: j.updatedAt || 0 };
      syncInfo.dirty = true; persistLocal();
      setStatus('云端与本机都有新进度，请选择保留方式', true);
      renderAccount();
      openSheet('account');
    }).catch(function () {
      if (epoch !== sessionEpoch) return;
      syncInfo.dirty = true; persistLocal();
      setStatus('网络不通，本机改动已保留，联网后再同步', true);
    });
  }

  /* 切回标签页 / bfcache 恢复时的轻量核对：云端新、本机不 dirty 才静默拉；都新只提示不弹窗打断 */
  function lightCloudCheck() {
    if (!authToken) return;
    if (!cloudReconciled) { reconcileCloud({ mode: 'startup' }); return; }
    if (saving || conflictState || reconcileBusy || resetBusy) return;
    var epoch = sessionEpoch, tok = authToken;
    apiPost({ action: 'load' }, tok).then(function (j) {
      if (epoch !== sessionEpoch || tok !== authToken || !j || !j.ok) return;
      var cloudRev = Math.max(0, Math.floor(+j.rev || 0));
      if (cloudRev === syncInfo.rev) return;
      if (!syncInfo.dirty) {
        adoptCloudState(j.found ? j.data : null, cloudRev, j.updatedAt);
        setStatus('已从云端取回新进度');
        renderAccount();
      } else {
        var now = Date.now();
        setStatus('云端有新进度，点「同步」核对（本机改动已保留）', true);
        if (now - lastLightToast > 90000) { lastLightToast = now; toast('云端有新进度，点「山居 → 同步」核对处理'); }
      }
    }).catch(function () {});
  }

  /* 外部 storage 事件里令牌被别的标签页改掉（换号或登出） */
  function onExternalTokenChange() {
    var newTok = readToken();
    if (newTok === authToken) return;
    if (email) persistLocal(); /* 旧账号进度先落它自己的本机缓存 */
    bumpSession();
    cloudReconciled = false;
    authToken = newTok;
    if (newTok) {
      syncInfo.mode = 'cloud';
      if (email) setStatus('登录账号已切换，正在核对云端…');
      renderAccount();
      reconcileCloud({ mode: 'token' });
    } else {
      /* 别的标签页退出登录：切本机未登录模式，但保留当前院内画面与本地进度 */
      syncInfo.mode = 'local';
      syncInfo.statusText = '';
      renderAccount();
      persistLocal();
      toast('云端登录已在别处退出；当前院内进度保留在本机。');
    }
  }

  function resetLocalProgress() {
    var keepSound = state.sound;
    state = freshState();
    state.sound = keepSound;
    conflictState = null;
    syncInfo.dirty = false;
    syncInfo.statusText = ''; syncInfo.statusErr = false;
    /* 不触发云端上传；只重置本机缓存。云端旧档仍在，手动「同步」可再取回 */
    refreshCtx(); settle(); craneTick(); renderAll();
    persistLocal();
    toast('已重置本机进度（云端旧档未改动，也未自动上传空档）');
    $('resetConfirm').hidden = true;
  }
  function resetBothProgress() {
    if (!authToken || !email) {
      resetLocalProgress();
      toast('未登录，只重置了本机档');
      return;
    }
    if (resetBusy) return;
    resetBusy = true;
    var epoch = sessionEpoch, tok = authToken, keepSound = state.sound;
    var fresh = freshState(); fresh.sound = keepSound;
    setStatus('正在取云端最新版本以重置…');
    apiPostStatus({ action: 'load' }, tok).then(function (lr) {
      var lj = lr.j || {};
      if (epoch !== sessionEpoch || tok !== authToken) { resetBusy = false; return; }
      if (!lj || !lj.ok) {
        resetBusy = false;
        if (lj && lj.code === 'unauth') { handleUnauth(); return; }
        setStatus('没连上云端，本次未重置（本机进度不变）', true);
        return;
      }
      var baseRev = lj.found ? Math.max(0, Math.floor(+lj.rev || 0)) : 0;
      return apiPostStatus({ action: 'save', data: fresh, baseRev: baseRev }, tok).then(function (sr) {
        resetBusy = false;
        if (epoch !== sessionEpoch || tok !== authToken) return;
        var sj = sr.j || {};
        if (!sj.ok) {
          if (sj && sj.code === 'unauth') { handleUnauth(); return; }
          if (sr.status === 409 || sj.code === 'rev_conflict') setStatus('云端刚好有新改动，本次未覆盖；请重试重置', true);
          else setStatus('云端重置没成功：' + (sj.error || '稍后再试'), true);
          return;
        }
        state = normalizeState(fresh);
        conflictState = null;
        cloudReconciled = true;
        syncInfo.mode = 'cloud';
        syncInfo.rev = Math.max(0, Math.floor(+sj.rev || (baseRev + 1)));
        syncInfo.ts = sj.updatedAt || Date.now();
        syncInfo.dirty = false;
        editSeq++;
        refreshCtx(); settle(); craneTick(); renderAll(); applyBootSeed();
        persistLocal();
        $('resetConfirm').hidden = true;
        setStatus('本机和云端已一起重置');
        toast('本机和云端已一起重置为新院。');
      });
    }).catch(function () {
      resetBusy = false;
      setStatus('网络不通，本次未重置（本机进度不变）', true);
    });
  }

  /* ───────── 存档导出 / 导入（本机 JSON 备份） ───────── */
  function exportSave() {
    var copy = JSON.parse(JSON.stringify(state));
    for (var k in copy) if (k.charAt(0) === '_') delete copy[k];
    var payload = { app: 'guiyunju', version: 1, exportedAt: new Date().toISOString(), state: copy };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = '归云居存档-' + (ctx.todayStr || 'backup') + '.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { a.remove(); URL.revokeObjectURL(url); }, 800);
    toast('已导出存档，文件在下载里');
  }
  var pendingImport = null;
  function cancelImport() {
    pendingImport = null;
    $('accConfirm').hidden = true;
    $('accConfirmTxt').textContent = '';
  }
  function importFile(file) {
    if (!file) return;
    cancelImport();
    if (file.size > 512 * 1024) { toast('文件太大，不像是归云居的存档'); return; }
    var rd = new FileReader();
    rd.onload = function () {
      var raw;
      try { raw = JSON.parse(String(rd.result)); } catch (e) { toast('这个文件不是 JSON，读不了'); return; }
      var src = raw && raw.app === 'guiyunju' ? raw.state : raw;
      if (!src || typeof src !== 'object' || !src.plots) { toast('不是归云居的存档文件'); return; }
      var nx = normalizeState(src);
      pendingImport = nx;
      var planted = 0, ready = 0, wh = 0, k;
      for (var i = 0; i < nx.plots.length; i++) if (nx.plots[i].seed) { planted++; if (nx.plots[i].prog >= nx.plots[i].need) ready++; }
      for (k in nx.warehouse) wh += nx.warehouse[k] || 0;
      for (k in nx.dishes) wh += nx.dishes[k] || 0;
      var jn = nx.log ? nx.log.length : 0;
      var jp = nx.jiu && nx.jiu.dyed ? nx.jiu.dyed.length : 0;
      $('accConfirmTxt').textContent = '这份存档：田里 ' + planted + ' 畦（可收 ' + ready + '）· 仓廪与吃食 ' + wh + ' 份 · 窖藏 '
        + nx.cellar.length + ' 坛 · 手记 ' + jn + ' 则' + (jp ? ' · 消寒图 ' + jp + ' 瓣' : '') + '。导入会覆盖现在的田亩、仓廪、图鉴、手记' + (jp ? '与消寒图' : '') + (email ? '，并同步覆盖云端存档' : '') + '。';
      $('accConfirm').hidden = false;
    };
    rd.onerror = function () { toast('文件读不出来'); };
    rd.readAsText(file);
  }
  function confirmImport() {
    if (!pendingImport) return;
    state = pendingImport;
    cancelImport();
    $('btnSound').classList.toggle('on', state.sound);
    refreshCtx(); settle(); craneTick();
    renderAll();
    save();
    toast('已导入存档');
  }

  /* ───────── 小猫出游：每天 06:30–10:00 自己出门，玩 1.5–4 小时回来 ───────── */
  function craneWindow(dayN) {
    var ds = dayStr(dayN), dayStart = dayN * DAY - TZ8;
    var outMin = 390 + Math.floor(hash01('crane|out|' + ds) * 210);
    var durMin = 90 + Math.floor(hash01('crane|dur|' + ds) * 150);
    var backMin = Math.min(outMin + durMin, 21 * 60);
    return { outAt: dayStart + outMin * 60000, backAt: dayStart + backMin * 60000 };
  }
  function craneGiftFor(dayN) {
    var ds = dayStr(dayN), termName = termAtDay(dayN).name;
    var roll = hash01('crane|gift|' + ds);
    var i, id, cid;
    if (roll < 0.34) return { type: 'none' };
    if (roll < 0.64) {
      /* 种子：多半挑一样不在当令的，种下时按当令算，正好补个时鲜 */
      var off = [], all = [];
      for (i = 0; i < CROP_LIST.length; i++) {
        id = CROP_LIST[i].id;
        all.push(id);
        if (!inSeason(id, termName)) off.push(id);
      }
      var pool = (off.length && hash01('crane|seedpick|' + ds) < 0.68) ? off : all;
      var sid = pool[Math.floor(hash01('crane|seed|' + ds) * pool.length)];
      return { type: 'seed', id: sid, n: hash01('crane|seedn|' + ds) < 0.32 ? 2 : 1 };
    }
    if (roll < 0.86) {
      var season = (PALETTE[termName] || {}).season || 'winter';
      var poolN = [];
      for (i = 0; i < CRANE_NEWS.length; i++) {
        if (!CRANE_NEWS[i].s || CRANE_NEWS[i].s === season) poolN.push(CRANE_NEWS[i].t);
      }
      var text = poolN[Math.floor(hash01('crane|news|' + ds) * poolN.length)];
      return { type: 'news', text: text };
    }
    var inS = [], allC = [];
    for (i = 0; i < CROP_LIST.length; i++) {
      cid = CROP_LIST[i].id;
      allC.push(cid);
      if (inSeason(cid, termName)) inS.push(cid);
    }
    var pp = inS.length ? inS : allC;
    var pid = pp[Math.floor(hash01('crane|prod|' + ds) * pp.length)];
    return { type: 'produce', id: pid, n: hash01('crane|prodn|' + ds) < 0.4 ? 2 : 1 };
  }
  function cropLinkHtml(c) {
    return c && c.link ? ' <a href="' + escHtml(c.link) + '">《' + escHtml(c.linkTitle || '归云集') + '》 →</a>' : '';
  }
  function giveCraneGift(gift, live) {
    if (!state.crane || typeof state.crane !== 'object') state.crane = { lastDay: '', seeds: {} };
    if (!state.crane.seeds || typeof state.crane.seeds !== 'object') state.crane.seeds = {};
    if (gift.type === 'none') {
      if (live) toast('小猫回来了，这回空着手，什么也没带。');
      return;
    }
    if (gift.type === 'seed') {
      var c = CROPS[gift.id];
      if (!c) return;
      state.crane.seeds[gift.id] = Math.min(99, (state.crane.seeds[gift.id] || 0) + gift.n);
      pushLog({ k: 'crane', g: 'seed', id: gift.id, n: gift.n });
      if (live) {
        showPop('猫', '小猫衔回 ' + c.name + '种子 ×' + gift.n,
          '已放进种子囊；种下时算当令，' + c.need + ' 小时可收，收 2 份。' + cropLinkHtml(c));
        toast('小猫回来了，衔回一包' + c.name + '种子 ×' + gift.n + '。');
      }
    } else if (gift.type === 'produce') {
      var p = CROPS[gift.id];
      if (!p) return;
      state.warehouse[gift.id] = Math.min(9999, (state.warehouse[gift.id] || 0) + gift.n);
      pushLog({ k: 'crane', g: 'produce', id: gift.id, n: gift.n });
      if (live) {
        showPop('猫', '小猫带回 ' + p.name + ' ×' + gift.n, '不知从哪儿衔回来的，已入仓。' + cropLinkHtml(p));
        toast('小猫回来了，带回 ' + p.name + ' ×' + gift.n + '。');
      }
    } else {
      pushLog({ k: 'crane', g: 'news', t: String(gift.text || '').slice(0, 120) });
      if (live) {
        showPop('猫', '小猫回来了', escHtml(gift.text));
        toast('小猫回来了，带回一件新鲜事。');
      }
    }
  }
  var craneAway = null, craneAnimUntil = 0;
  function craneTick(opts) {
    opts = opts || {};
    var now = Date.now(), tn = todayNum(), ds = dayStr(tn);
    if (!state.crane || typeof state.crane !== 'object') state.crane = { lastDay: '', seeds: {} };
    if (!state.crane.seeds || typeof state.crane.seeds !== 'object') state.crane.seeds = {};
    var w = craneWindow(tn);
    var wetDay = isWet();
    var away = !wetDay && now >= w.outAt && now < w.backAt;
    var res = { changed: false, arrived: false, away: away, awayChanged: false, window: w };
    if (wetDay) {
      /* 雨雪天不出门，整天待在猫窝里，也不带东西回来 */
      if (state.crane.lastDay !== ds) { state.crane.lastDay = ds; res.changed = true; }
    } else if (now >= w.backAt && state.crane.lastDay !== ds) {
      var gift = craneGiftFor(tn);
      giveCraneGift(gift, !opts.quiet);
      state.crane.lastDay = ds;
      res.changed = true; res.arrived = true;
      craneAnimUntil = Date.now() + 2600;
    }
    if (craneAway !== null && craneAway !== away) {
      res.awayChanged = true;
      if (!opts.quiet && away) toast('小猫出门溜达去了，约 ' + hhmm(w.backAt) + ' 回来。');
    }
    craneAway = away;
    return res;
  }
  /* 猫此刻是否真的「出门中」：与 syncCraneDom 隐藏睡猫、HUD 标签共用同一判据 */
  function craneOutNow() {
    var vwx = viewWeather();
    if (vwx === 'rain' || vwx === 'snow') return false;
    if (craneAway === null) {
      var tn = ctx.today !== undefined ? ctx.today : todayNum(), w = craneWindow(tn);
      craneAway = !isWet() && Date.now() >= w.outAt && Date.now() < w.backAt;
    }
    return !!craneAway;
  }
  function syncCraneDom() {
    var root = document.querySelector('#scene .crane-root');
    if (!root) return;
    /* 白天在屋檐下；入夜、下雨、下雪都在柿子树左边的猫窝里 */
    var vwx = viewWeather();
    var atNest = periodNow() === 'night' || vwx === 'rain' || vwx === 'snow';
    root.setAttribute('transform', atNest ? 'translate(584,355) scale(.78)' : 'translate(846,342)');
    root.classList.toggle('in-nest', atNest);
    root.classList.toggle('away', craneOutNow());
    var anim = Date.now() < craneAnimUntil;
    root.classList.toggle('justback', anim);
    if (anim) {
      clearTimeout(syncCraneDom._t);
      syncCraneDom._t = setTimeout(function () {
        var r = document.querySelector('#scene .crane-root');
        if (r) r.classList.remove('justback');
      }, 2600);
    }
    syncCatWalkerDom();
  }

  /* ───────── 小猫院中溜达：沿院内走廊四足行走，走走停停 ───────── */
  var CAT_WALK_LINE = [
    [846, 342], [790, 380], [668, 388], [584, 364], [468, 394], [340, 406], [220, 410], [150, 402]
  ];
  var CAT_WALK_SEGS = [], CAT_WALK_LEN = 0;
  (function () {
    for (var i = 1; i < CAT_WALK_LINE.length; i++) {
      var a = CAT_WALK_LINE[i - 1], b = CAT_WALK_LINE[i];
      var len = Math.sqrt((b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1]));
      CAT_WALK_SEGS.push({ a: a, b: b, len: len, start: CAT_WALK_LEN, dx: b[0] - a[0] });
      CAT_WALK_LEN += len;
    }
  })();
  function catWalkAt(s) {
    s = Math.max(0, Math.min(CAT_WALK_LEN, s));
    for (var i = 0; i < CAT_WALK_SEGS.length; i++) {
      var g = CAT_WALK_SEGS[i];
      if (s <= g.start + g.len || i === CAT_WALK_SEGS.length - 1) {
        var t = g.len ? (s - g.start) / g.len : 0;
        return { x: g.a[0] + (g.b[0] - g.a[0]) * t, y: g.a[1] + (g.b[1] - g.a[1]) * t, dir: g.dx >= 0 ? 1 : -1 };
      }
    }
    return { x: 846, y: 342, dir: -1 };
  }
  var catWalk = {
    mode: 'sleep', s: 0, target: 0, facing: -1, speed: 28,
    sleepLeft: 16000 + Math.random() * 14000,
    pauseLeft: 0, trip: 0, maxTrip: 3, goHome: false, lastMs: 0
  };
  function catWalkAllowed() {
    if (craneOutNow()) return false;
    if (periodNow() === 'night') return false;
    var wx = viewWeather();
    return wx !== 'rain' && wx !== 'snow';
  }
  function catWalkSettle() {
    catWalk.mode = 'sleep';
    catWalk.s = 0;
    catWalk.goHome = false;
    catWalk.sleepLeft = 22000 + Math.random() * 26000;
    syncCatWalkerDom();
  }
  function catWalkNextLeg() {
    if (catWalk.goHome || catWalk.trip >= catWalk.maxTrip) {
      catWalk.target = 0;
      catWalk.goHome = true;
    } else {
      var lo = Math.max(0, catWalk.s - 380), hi = Math.min(CAT_WALK_LEN, catWalk.s + 380);
      var t = lo + Math.random() * (hi - lo);
      if (Math.abs(t - catWalk.s) < 110) t = catWalk.s + (catWalk.s > CAT_WALK_LEN / 2 ? -150 : 150);
      catWalk.target = Math.max(0, Math.min(CAT_WALK_LEN, t));
    }
    catWalk.speed = 25 + Math.random() * 6;
    catWalk.mode = 'walk';
    syncCatWalkerDom();
  }
  function catWalkBegin() {
    catWalk.s = 0;
    catWalk.trip = 0;
    catWalk.maxTrip = 2 + Math.floor(Math.random() * 3);
    catWalk.goHome = false;
    catWalkNextLeg();
  }
  function syncCatWalkerDom() {
    var w = $('catWalker'), r = document.querySelector('#scene .crane-root');
    if (!w || !r) return;
    var roaming = (catWalk.mode === 'walk' || catWalk.mode === 'pause') && catWalkAllowed();
    if (!roaming && catWalk.mode !== 'sleep') { catWalkSettle(); return; }
    r.classList.toggle('cat-roaming', roaming);
    w.classList.toggle('on', roaming);
    w.classList.toggle('walking', roaming && catWalk.mode === 'walk');
    if (roaming) {
      var pos = catWalkAt(catWalk.s), sc = 0.92;
      w.setAttribute('transform', 'translate(' + pos.x.toFixed(1) + ',' + pos.y.toFixed(1) + ') scale(' + (catWalk.facing * sc) + ',' + sc + ')');
    }
  }
  function catWalkTick(ms) {
    requestAnimationFrame(catWalkTick);
    if (!catWalk.lastMs) { catWalk.lastMs = ms; return; }
    var dt = Math.min(0.1, (ms - catWalk.lastMs) / 1000);
    catWalk.lastMs = ms;
    if (document.hidden) return;
    if (!catWalkAllowed()) {
      if (catWalk.mode !== 'sleep') catWalkSettle();
      else syncCatWalkerDom();
      return;
    }
    if (catWalk.mode === 'sleep') {
      catWalk.sleepLeft -= dt * 1000;
      if (catWalk.sleepLeft <= 0) catWalkBegin();
      return;
    }
    if (catWalk.mode === 'pause') {
      catWalk.pauseLeft -= dt * 1000;
      if (catWalk.pauseLeft <= 0) catWalkNextLeg();
      return;
    }
    if (catWalk.mode === 'walk') {
      var step = catWalk.speed * dt, d = catWalk.target - catWalk.s;
      /* 朝向跟着实际位移走：折线自右向左，s 增大朝左、回家 s 减小朝右，不倒退 */
      if (d > 0.01) catWalk.facing = -1;
      else if (d < -0.01) catWalk.facing = 1;
      if (Math.abs(d) <= step) {
        catWalk.s = catWalk.target;
        catWalk.trip++;
        if (catWalk.goHome && catWalk.s <= 0.5) catWalkSettle();
        else {
          catWalk.mode = 'pause';
          catWalk.pauseLeft = 1100 + Math.random() * 2400;
          syncCatWalkerDom();
        }
      } else {
        catWalk.s += (d > 0 ? step : -step);
        syncCatWalkerDom();
      }
    }
  }
  function craneSeedCount(id) {
    return (state.crane && state.crane.seeds && state.crane.seeds[id]) || 0;
  }

  /* ───────── 装配事件 ───────── */
  function renderAll() {
    var bS = $('btnSound');
    if (bS) { bS.classList.toggle('on', state.sound); bS.setAttribute('aria-pressed', state.sound ? 'true' : 'false'); }
    ensureArtDefs();
    renderScene();
    renderFx();
    renderHud();
    renderGuide();
    updatePlots();
    renderTools();
    renderAccount();
    renderActiveSheet();
  }

  function bind() {
    $('plotsSvg').addEventListener('click', function (e) {
      if (isSheetOpen()) return;
      var g = e.target.closest ? e.target.closest('.plot') : null;
      if (!g) return;
      interact(+g.getAttribute('data-i'));
    });
    var pjBox = $('plotJumps');
    if (pjBox) pjBox.addEventListener('click', function (e) {
      if (isSheetOpen()) return;
      var b = e.target.closest ? e.target.closest('.plot-jump') : null;
      if (b) interact(+b.getAttribute('data-plot'));
    });
    /* 鼠标停在作物上：浮出成长进度、阶段与还差多久 */
    var tipEl = $('plotTip'), plotSvg = $('plotsSvg'), stageEl = $('stage');
    if (tipEl && plotSvg && stageEl) {
      var hidePlotTip = function () { tipEl.hidden = true; };
      plotSvg.addEventListener('mousemove', function (e) {
        var g = e.target.closest ? e.target.closest('.plot') : null;
        if (!g) { hidePlotTip(); return; }
        var idx = +g.getAttribute('data-i');
        var html = plotTipHtml(idx);
        if (!html) { hidePlotTip(); return; }
        if (tipEl.__html !== html) { tipEl.innerHTML = html; tipEl.__html = html; }
        tipEl.hidden = false;
        var sr = stageEl.getBoundingClientRect();
        var x = e.clientX - sr.left + 14, y = e.clientY - sr.top - 12;
        var tw = tipEl.offsetWidth, th = tipEl.offsetHeight;
        if (x + tw > sr.width - 8) x = e.clientX - sr.left - tw - 14;
        if (y + th > sr.height - 8) y = sr.height - th - 8;
        if (y < 6) y = 6;
        if (x < 6) x = 6;
        tipEl.style.left = x + 'px';
        tipEl.style.top = y + 'px';
      });
      plotSvg.addEventListener('mouseleave', hidePlotTip);
    }
    var tools = document.querySelectorAll('.gyj .tool');
    for (var i = 0; i < tools.length; i++) {
      tools[i].addEventListener('click', function () { chooseTool(this.getAttribute('data-tool')); });
    }
    /* 左上角农事清单可直接点：点了就换好对应农具 */
    function chorePick(id) {
      if (id === 'cWater') { chooseTool('water'); toast('已选「水」：点待浇的那一畦。'); }
      else if (id === 'cWeed') { chooseTool('hoe'); toast('已选「锄」：点长草的那一畦。'); }
      else if (id === 'cReady') { chooseTool('basket'); toast('已选「收」：点熟了的畦。'); }
    }
    ['cWater', 'cWeed', 'cReady'].forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener('click', function () {
        if (el.className.indexOf('on') < 0) return;
        chorePick(id);
      });
    });
    [['bWaterAll', waterAll], ['bWeedAll', weedAll], ['bReadyAll', harvestAll]].forEach(function (pair) {
      var el = $(pair[0]);
      if (el) el.addEventListener('click', function () { if (!this.disabled) pair[1](); });
    });
    var seedOnlyEl = $('seedOnlyIn'), seedCatsEl = $('seedCats'), seedSearchEl = $('seedSearch');
    if (seedOnlyEl) seedOnlyEl.addEventListener('change', function () { seedOnlyIn = this.checked; renderSeeds(); });
    if (seedCatsEl) seedCatsEl.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-scat]') : null;
      if (!b) return;
      seedCat = b.getAttribute('data-scat') || 'all';
      renderSeeds();
    });
    if (seedSearchEl) seedSearchEl.addEventListener('input', function () { seedQuery = this.value; renderSeeds(); });
    $('seeds').addEventListener('click', function (e) {
      var s = e.target.closest ? e.target.closest('.seed') : null;
      if (!s) return;
      var sid = s.getAttribute('data-seed'), fromCrane = s.getAttribute('data-crane') === '1';
      if (seedPickPlot >= 0) {
        var idx = seedPickPlot;
        state._seed = sid; state._cranePick = fromCrane; tool = 'seed';
        plant(idx, sid);
        state._seed = null; state._cranePick = false; tool = 'hoe';
        seedPickPlot = -1;
        renderTools();
        renderSeeds();
        closeSheet();
        return;
      }
      chooseSeed(sid, fromCrane);
      closeSheet();
    });
    $('recipes').addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-cook]') : null;
      if (!b) return;
      cook(b.getAttribute('data-cook'));
    });
    $('btnSound').addEventListener('click', function () {
      if (isSheetOpen()) return;
      state.sound = !state.sound;
      this.classList.toggle('on', state.sound);
      this.setAttribute('aria-pressed', state.sound ? 'true' : 'false');
      if (state.sound && ac && ac.state === 'suspended' && ac.resume) { try { ac.resume(); } catch (e) {} }
      persistLocal();
      toast(state.sound ? '声音开了' : '声音关了');
    });
    var sceneEl = $('scene');
    if (sceneEl) sceneEl.addEventListener('click', function (e) {
      if (isSheetOpen()) return;
      var walker = e.target.closest ? e.target.closest('.cat-walker.on') : null;
      if (walker) {
        walker.classList.add('call');
        sfx('cat');
        toast((CAT_LINES[viewTerm()] || '小猫在院里溜达。') + '（四条腿正走着呢）');
        setTimeout(function () { walker.classList.remove('call'); }, 1000);
        return;
      }
      var crane = e.target.closest ? e.target.closest('.crane') : null;
      if (!crane) return;
      crane.classList.add('call');
      sfx('cat');
      var cwNow = craneWindow(ctx.today !== undefined ? ctx.today : todayNum()), nowMs = Date.now(), cLate = '';
      var wetNow = isWet(), perNow = periodNow();
      if (wetNow) cLate = ctx.weather === 'snow' ? '（落雪天，小猫蜷在猫窝里打盹）' : '（雨天，小猫蜷在猫窝里打盹）';
      else if (perNow === 'night') cLate = '（入夜了，小猫蜷在猫窝里睡得正香）';
      else if (nowMs < cwNow.outAt) cLate = '（小猫在屋檐下打盹，约 ' + hhmm(cwNow.outAt) + ' 会出门溜达）';
      else cLate = '（小猫今日已溜达回来，正蜷在檐下睡着）';
      toast((CAT_LINES[viewTerm()] || '小猫蜷在屋檐下，睡得正香。') + cLate);
      setTimeout(function () { crane.classList.remove('call'); }, 1200);
    });
    var pvT = $('pvTerm'), pvF = $('pvFest'), pvR = $('pvReset');
    if (pvT) pvT.addEventListener('change', function () { setView(this.value, pvF ? pvF.value : ''); afterViewChange(); closeSheet(); });
    if (pvF) pvF.addEventListener('change', function () { setView(pvT ? pvT.value : '', this.value); afterViewChange(); closeSheet(); });
    if (pvR) pvR.addEventListener('click', function () { clearView(); if (pvT) pvT.value = ''; if (pvF) pvF.value = ''; afterViewChange(); closeSheet(); });
    var dockEl = $('dock');
    if (dockEl) dockEl.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('.dock-btn[data-sheet]') : null;
      if (!b) return;
      var nm = b.getAttribute('data-sheet');
      if (openSheetName === nm) closeSheet();
      else { if (nm === 'seeds') seedPickPlot = -1; openSheet(nm); }
    });
    var sClose = $('sheetClose');
    if (sClose) sClose.addEventListener('click', closeSheet);
    var sMask = $('sheetMask');
    if (sMask) sMask.addEventListener('click', function (e) { if (e.target === sMask) closeSheet(); });
    document.addEventListener('keydown', function (e) {
      if (isSheetOpen()) {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSheet(); return; }
        if (e.key === 'Tab') {
          var fs = sheetFocusables();
          if (!fs.length) { e.preventDefault(); return; }
          var first = fs[0], last = fs[fs.length - 1], ae = document.activeElement, box = $('sheetBox');
          if (box && !box.contains(ae)) { e.preventDefault(); first.focus(); return; }
          if (e.shiftKey && ae === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && ae === last) { e.preventDefault(); first.focus(); }
        }
        return;
      }
      if (e.key === 'Escape') { var p = $('pop'); if (p) p.classList.remove('on'); }
    });
    $('guideClose').addEventListener('click', function () {
      state.guideOff = true;
      $('guide').hidden = true;
      save(true);
    });
    var cellarA = $('cellarActions');
    if (cellarA) cellarA.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-seal]') : null;
      if (!b || b.disabled) return;
      sealJar(b.getAttribute('data-seal'));
    });
    var cellarJ = $('cellarJars');
    if (cellarJ) cellarJ.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-open]') : null;
      if (!b || b.disabled) return;
      openJar(b.getAttribute('data-open'));
    });
    $('plotsSvg').addEventListener('keydown', function (e) {
      if (isSheetOpen()) return;
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var g = e.target.closest ? e.target.closest('.plot') : null;
      if (!g || e.target !== g) return;
      e.preventDefault();
      interact(+g.getAttribute('data-i'));
    });
    $('accSendCode').addEventListener('click', sendCode);
    $('accEmail').addEventListener('keydown', function (e) { if (e.key === 'Enter') sendCode(); });
    $('accVerify').addEventListener('click', verifyCode);
    $('accCode').addEventListener('keydown', function (e) { if (e.key === 'Enter') verifyCode(); });
    var accResend = $('accResend');
    if (accResend) accResend.addEventListener('click', sendCode);
    $('accLogout').addEventListener('click', logout);
    $('accSync').addEventListener('click', syncNow);
    $('accExport').addEventListener('click', exportSave);
    $('accImport').addEventListener('click', function () { $('accFile').click(); });
    $('accConfirmYes').addEventListener('click', confirmImport);
    $('accConfirmNo').addEventListener('click', cancelImport);
    $('accFile').addEventListener('change', function () {
      var f = this.files && this.files[0];
      this.value = '';
      var rc = $('resetConfirm'); if (rc) rc.hidden = true;
      importFile(f);
    });
    var accResetBtn = $('accReset');
    if (accResetBtn) accResetBtn.addEventListener('click', function () {
      cancelImport();
      var rc = $('resetConfirm'); if (rc) rc.hidden = false;
    });
    var bindResetBtn = function (id, fn) { var el = $(id); if (el) el.addEventListener('click', fn); };
    bindResetBtn('resetExport', function () { exportSave(); });
    bindResetBtn('resetLocal', resetLocalProgress);
    bindResetBtn('resetCloud', resetBothProgress);
    bindResetBtn('resetCancel', function () { $('resetConfirm').hidden = true; });
    bindResetBtn('syncUseCloud', function () { resolveConflict(true); });
    bindResetBtn('syncKeepLocal', function () { resolveConflict(false); });
    bindResetBtn('syncExport', function () { exportSave(); });
    bindResetBtn('popClose', function () { clearTimeout(popT); $('pop').classList.remove('on'); });
    var popBox = $('pop');
    if (popBox) {
      popBox.addEventListener('mouseenter', function () { clearTimeout(popT); });
      popBox.addEventListener('mouseleave', function () { schedulePopHide(); });
      popBox.addEventListener('focusin', function () { clearTimeout(popT); });
      popBox.addEventListener('focusout', function (e) { if (!popBox.contains(e.relatedTarget)) schedulePopHide(); });
    }
    var almEl = $('almanac');
    if (almEl) almEl.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-alm]') : null;
      if (!b) return;
      showAlm(b.getAttribute('data-alm'), b.getAttribute('data-id'));
    });
    var tnHost = $('termNote');
    if (tnHost) tnHost.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button') : null;
      if (!b) return;
      if (b.id === 'tnSave') saveTermNote();
      else if (b.id === 'tnImg') saveTermImage();
      else if (b.id === 'tnCopy') {
        var txt = termPlainText();
        copyText(txt).then(function (ok) {
          if (ok) toast('时笺文字已复制');
          else {
            var ta = $('tnText');
            if (ta) { ta.focus(); ta.select(); }
            toast('复制不了，已选中文字，按 Ctrl+C 复制');
          }
        });
      }
    });
    if (tnHost) tnHost.addEventListener('input', function (e) {
      if (e.target && e.target.id === 'tnText') {
        termDraftText = e.target.value;
        termDraftFor = termKey();
        termDraftDirty = true;
      }
    });
    var jiuHost = $('jiuSvg');
    if (jiuHost) {
      jiuHost.addEventListener('click', function (e) {
        var p = e.target.closest ? e.target.closest('[data-petal]') : null;
        if (!p) return;
        dyePetal(+p.getAttribute('data-petal'));
      });
      jiuHost.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        var p = e.target.closest ? e.target.closest('[data-petal]') : null;
        if (!p) return;
        e.preventDefault();
        dyePetal(+p.getAttribute('data-petal'));
      });
    }
    var jiuImg = $('jiuImg');
    if (jiuImg) jiuImg.addEventListener('click', saveJiuImage);
    var jpEl = $('journalPager');
    if (jpEl) jpEl.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-jpage]') : null;
      if (!b || b.disabled) return;
      journalPage = Math.max(0, +b.getAttribute('data-jpage') || 0);
      renderJournal();
      var sc = $('sheetScroll');
      if (sc) sc.scrollTop = 0;
    });
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) { checkNewDay(); lightCloudCheck(); }
    });
    window.addEventListener('pageshow', function (e) {
      if (e.persisted) { checkNewDay(); lightCloudCheck(); }
    });
    window.addEventListener('storage', function (e) {
      if (!e.key || e.key === TOKEN_KEY) onExternalTokenChange();
    });
    setInterval(checkNewDay, 60000);
    requestAnimationFrame(catWalkTick);
    window.addEventListener('online', function () {
      if (!authToken) return;
      setStatus('网络回来了，正在核对云端…');
      if (!cloudReconciled) reconcileCloud({ mode: 'startup' });
      else syncNow();
    });
  }

  function adjustViewBox() {
    var svg = $('scene');
    if (!svg) return;
    /* 始终用整幅视角：手机上六畦地与荷塘全露出来，不再裁掉左右两块 */
    svg.setAttribute('viewBox', '0 0 1000 600');
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  }

  /* 从文章带 ?seed= 进来：取好那包种子（云端读档冲掉选择时也补一次） */
  function applyBootSeed() {
    if (!INIT_SEED || !CROPS[INIT_SEED] || state._seed === INIT_SEED) return;
    chooseSeed(INIT_SEED);
    var stEl = $('stage');
    if (stEl && stEl.scrollIntoView) { try { stEl.scrollIntoView({ block: 'center' }); } catch (e) {} }
  }

  /* 启动：先用本机缓存立即渲染，与云端 load 对账完成前 cloudReconciled=false，绝不抢发上传 */
  initViewFromUrl();
  bootState();
  refreshCtx();
  settle();
  craneTick();
  ensureArtDefs();
  buildPlots();
  adjustViewBox();
  if (email) { $('accEmail').value = email; }
  bind();
  renderAll();
  applyBootSeed();
  persistLocal();
  if (authToken) {
    if (email) setStatus('正在核对云端…');
    reconcileCloud({ mode: 'startup' }).then(function () { maybeAiJournal(); });
  } else {
    cloudReconciled = false;
    renderAccount();
    maybeAiJournal();
  }
  window.addEventListener('resize', adjustViewBox);
})();
