# 归云集（guiyun）

中国传统文化题材的 Hugo 静态站，日更一篇。线上页面 <https://www.guiyun.org> 由 **EdgeOne Makers** 从 GitHub 构建托管；动态接口（`functions/api/*`）由 Cloudflare Pages 项目 `guiyunji`（<https://guiyunji.pages.dev>）承载并使用 D1（绑定名 `DB`）。

## 事实

- 仓库：`git@github.com:ewader/guiyunji.git`，分支 `main`
- 两端构建都用 **Hugo 0.170.1**（Cloudflare Pages 项目环境变量 `HUGO_VERSION=0.170.1`），本机固定用 `~/bin/hugo` **v0.170.1**（模板兼容范围 0.147–0.170.1）—— **禁用 `hugo.Data`**（本地能过、旧线上环境静默失败），`data/` 统一写 `site.Data`
- **不要用系统 `/usr/bin/hugo`**（v0.172+ 已移除 `.Site.Data`，会直接构建报错）
- `public/` 是入库的构建产物，必须跟着提交；`~/bin/hugo --cleanDestinationDir` 会删孤儿文件，提交前先看 `git status`
- **跨域接口**：`www.guiyun.org` 上的前端请求 `https://guiyunji.pages.dev/api/*`（CORS 白名单与响应头在 `functions/api/_cors.js` 维护；`metrics.js` 为公开源不接它）。EdgeOne 的 `www.guiyun.org/api/*` 没绑 D1，不可把正式域接口改回相对路径
- **响应头**：EdgeOne 读根目录 `edgeone.json` 的 `headers`（不读 `static/_headers`）；`edgeone.json` 里不要写 `buildCommand`，让它继续用控制台的 Hugo 构建。Cloudflare 侧 `_headers` 同步维护
- push 的密钥：`GIT_SSH_COMMAND='ssh -F /dev/null -o StrictHostKeyChecking=no -o UserKnownHostsFile=/home/liu/.ssh/known_hosts -i /home/liu/.ssh/id_rsa'`

## 命令

```bash
~/bin/hugo --cleanDestinationDir     # 构建（必须用 ~/bin/hugo v0.170.1；cleanDestinationDir 会删一批孤儿文件，diff 里成批删除属正常）
cd public && python3 -m http.server 8099   # 本地看效果
```

**不要跑 `hugo server`**：它把 `public/` 全量重建成 `http://localhost:1313` 的 baseURL 并插入 livereload 脚本，一次污染上千个文件。

## 内容约定

- 文章：`content/posts/YYYY-MM-DD-<english-slug>.md`，`date` 固定 `T08:00:00+08:00`
- front matter 必带 `image`（单数，模板读这个）与 `images`（社交分享），都指向 `/images/posts/<slug>/cover.jpg`
- 封面：3:2，1400×934，JPG；站内风格是绢本设色／工笔小品，主体偏一侧、大片留白
- 每篇封面另存一张 `cover-700.jpg`（700px 宽，q82），页面用 `srcset` 按屏幕选小图；没有这张也能上线，只是手机仍下原图
- 出图与裁切脚本在 `~/bin/ai-illustration.py`、`~/bin/cover-crop.py`，用法见技能 `guiyun-daily-article`

## 目录

```
content/posts/     文章
static/images/posts/<slug>/cover.jpg   每篇封面
layouts/           模板（改动要格外小心 0.147 兼容）
functions/api/     Cloudflare Pages Functions（yizhan.js、guiyunju.js、guiyun-event.js、metrics.js）
functions/api/_catalog.js   驿站作物/菜谱与雅物信纸白名单（由 gen-yizhan-catalog.py 生成，勿手改）
functions/api/_world.js     24 驿站与交节窗口后端数据（由 gen-yizhan-catalog.py 生成，勿手改）
data/shijie.yaml            世界设定单一来源：24 节气×驿站名/驿丞/brief×首选作物×当令活动文案（改后重跑生成脚本）
data/shijie_windows.yaml    交节精确时间窗（脚本生成，Hugo 读整数秒，勿手改）
data/yaji.yaml              雅物与信纸目录（铜钱外观价/驿印解锁季，改后重跑生成脚本）
migrations/        D1 基线与增量 SQL
edgeone.json       EdgeOne Makers 响应头配置
public/            构建产物，入库
.tmp/              临时件，已 gitignore
```

## 后端 / D1 维护规矩

- 改 `migrations/` 前先备份线上 D1；迁移脚本默认 dry-run：
  - 预检：`python3 scripts/apply-d1-migrations.py --dry-run`
  - 执行：`python3 scripts/apply-d1-migrations.py --apply`
- **先执行增量数据库迁移，再 push 依赖新表/新列的函数代码**；新增列用 `ALTER TABLE ADD COLUMN` 或新表，别做破坏性重建。
- 云存档 `gyj_saves` 按 `rev` 做 CAS（`baseRev` 条件写，冲突 409），不要写无条件整档覆盖逻辑。
- 改了 `data/guiyunju.yaml` 的作物或食谱、`data/shijie.yaml`、`data/yaji.yaml` 后，重跑 `python3 scripts/gen-yizhan-catalog.py` 更新 `_catalog.js`、`_world.js`、`data/shijie_windows.yaml`（驿市/礼物/雅物只认 `_catalog.js` 白名单，且必须用 `hasCatalogName` 自有属性判断，防 `constructor` 原型键绕过），再跑 `python3 scripts/guiyunju-sync.py`。
- 世界三层：一书（文章与 24 节气小站 `content/jieqi/*.md` → URL `/shiling/<slug>/`，`layouts/jieqi/single.html`）、一院（归云居 `gyj_saves` 存档）、一路（驿站 `yz_*` 表）。服务端只改小院存档的 `warehouse`/`dishes` 计数且必须 `rev+1`（写物品用 `addFarmItem`），雅物/驿印/信纸存关系表 `yz_props`/`yz_seals`/`yz_letters.paper` 绝不塞进小院整档 JSON。随信礼物在 `yz_letters.gift/gift_state`（密封期对收信人不可见）。
- SQLite 编号参数坑：`?N` 是固定槽位号（复用 `?3` 指同一个值，不是第 3 次出现）。多表条件购买用单次 `env.DB.batch` 单事务（`UPDATE` 条件扣款 + `INSERT ... SELECT ... WHERE changes()=1`），不要跨请求手工两段补偿。
- 验证码安全：`devCode` 只在 `YZ_DEV=1` 且请求主机为 localhost 时返回，公网绝不回传；不要把 `RESEND_API_KEY` 去掉试线上登录。
- 驿站举报改为人工审核，用本机脚本操作（凭证读本机 `~/项目/凭证/cf/pingzheng.txt`）：
  `python3 scripts/yizhan-admin.py`（列举报）/ `--hide <kind> <id>` / `--restore <kind> <id>` / `--ban <email> <days>` / `--unban <email>`。

## 归云居作物同步

文章里写到可种的庄稼（菜、瓜、果、粮、水生菜等），在 front matter 加一行 `guiyunju = ['荸荠']`（写常用名，多个就写列表；已有作物可写 id）。发布前跑：

```bash
python3 scripts/guiyunju-sync.py
```

脚本现在同时做三件事（退出码 1 表示有必须修的错）：

- 校验 `data/guiyunju.yaml`：作物/食谱/节气场景/`term_notes`（节气农事手记）的必填字段、节气名、ID 唯一、链接文章存在且标题对得上。
- 对照 `assets/guiyunju.js`：每样作物的 `art` 要在 `CROP_STAGES` 里有阶段定义；要么有专属 `cropSVG` 分支，要么在 `NEW_CROP_ART` 里配了通用画稿（leaf/root/grain/vine/tree/aqua，见 `newCropArt`）；`PANTRY` 与 `JAR_KIND` 的窖藏物要一一对应。
- 比对文章：`guiyunju` 标记必须落在已知作物名/id/aka（aka 会归一成正式作物），且每样作物至少有文章反向入口；作物 `link` 指向的文章会自动带出对应作物（不强制手抄 front matter）；近 21 天标题/tags 提到现有作物却没标的给 WARN。
- **改了 `data/guiyunju.yaml` 的作物或食谱后**，除了跑 `guiyunju-sync.py`，还要跑 `python3 scripts/gen-yizhan-catalog.py` 更新驿站白名单 `functions/api/_catalog.js`，否则新菜在驿市显示不出来。
- 注意：当前脚本不会自动扫描正文找“还没入库的新作物”（`MISS` 清单需人工维护候选词/文章）。新增作物时手工补 `data/guiyunju.yaml`（作物、引用文章链接/标题、aka）、`CROP_STAGES` 阶段表、`NEW_CROP_ART` 或专属画稿。

归云居现收录全站写到的 85 种植物（菜、粮、瓜果、水生、果树花木、纤维药草）；通用画稿分阶段表：`STAGE_LEAF5/HERB6/ROOT5/GRAIN5/GRAIN6/VINE6/TREE6/AQUA5`。
