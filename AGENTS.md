# 归云集（guiyun）

中国传统文化题材的 Hugo 静态站，日更一篇。线上 <https://www.guiyun.org>，由 Cloudflare Pages 从 GitHub 自动构建。

## 事实

- 仓库：`git@github.com:ewader/guiyunji.git`，分支 `main`
- 线上构建用 **Hugo 0.170.1**（Cloudflare Pages 项目环境变量 `HUGO_VERSION=0.170.1`），本机固定用 `~/bin/hugo` **v0.170.1**（兼容范围 0.147–0.170.1）—— 模板只能用 0.147 就有的函数，**禁用 `hugo.Data`**（本地能过、线上静默失败，站点停在旧版）
- **0.147 不认分类 `_index.md` 的 `slug`**，会把分类 URL 生成成中文；线上分类拼音 URL 依赖 `HUGO_VERSION=0.170.1`，不要删这个环境变量
- **不要用系统 `/usr/bin/hugo`**（v0.172+ 已移除 `.Site.Data`，会直接构建报错）；固定版本是为了避免误改坏线上 0.147 兼容
- `public/` 是入库的构建产物，必须跟着提交
- 线上不返回 `Last-Modified`／`ETag`，判断生效看新路径 404→200，再核对正文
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
public/            构建产物，入库
.tmp/              临时件，已 gitignore
```

## 归云居作物同步

文章里写到可种的庄稼（菜、瓜、果、粮、水生菜等），在 front matter 加一行 `guiyunju = ['荸荠']`（写常用名，多个就写列表；已有作物可写 id）。发布前跑：

```bash
python3 scripts/guiyunju-sync.py
```

脚本现在同时做三件事（退出码 1 表示有必须修的错）：

- 校验 `data/guiyunju.yaml`：作物/食谱/节气场景/`term_notes`（节气农事手记）的必填字段、节气名、ID 唯一、链接文章存在且标题对得上。
- 对照 `assets/guiyunju.js`：每样作物的 `art` 要在 `CROP_STAGES` 里有阶段定义；要么有专属 `cropSVG` 分支，要么在 `NEW_CROP_ART` 里配了通用画稿（leaf/root/grain/vine/tree/aqua，见 `newCropArt`）；`PANTRY` 与 `JAR_KIND` 的窖藏物要一一对应。
- 比对文章：`guiyunju` 标记必须落在已知作物名/id/aka；近 21 天标题/tags 提到现有作物却没标 `guiyunju` 的给提醒。
- 注意：当前脚本不会自动扫描正文找“还没入库的新作物”（`MISS` 清单需人工维护候选词/文章）。新增作物时手工补 `data/guiyunju.yaml`（作物、引用文章链接/标题、aka）、`CROP_STAGES` 阶段表、`NEW_CROP_ART` 或专属画稿，并给对应文章加 `guiyunju` 标记。

归云居现收录全站写到的 85 种植物（菜、粮、瓜果、水生、果树花木、纤维药草）；通用画稿分阶段表：`STAGE_LEAF5/HERB6/ROOT5/GRAIN5/GRAIN6/VINE6/TREE6/AQUA5`。
