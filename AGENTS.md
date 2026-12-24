# 归云集（guiyun）

中国传统文化题材的 Hugo 静态站，日更一篇。线上 <https://www.guiyun.org>，由 Cloudflare Pages 从 GitHub 自动构建。

## 事实

- 仓库：`git@github.com:ewader/guiyunji.git`，分支 `main`
- 线上构建用 **Hugo 0.147**，本机是 0.169 —— 模板只能用 0.147 就有的函数，**禁用 `hugo.Data`**（本地能过、线上静默失败，站点停在旧版）
- `public/` 是入库的构建产物，必须跟着提交
- 线上不返回 `Last-Modified`／`ETag`，判断生效看新路径 404→200，再核对正文
- push 的密钥：`GIT_SSH_COMMAND='ssh -F /dev/null -o StrictHostKeyChecking=no -o UserKnownHostsFile=/home/liu/.ssh/known_hosts -i /home/liu/.ssh/id_rsa'`

## 命令

```bash
hugo --cleanDestinationDir     # 构建（cleanDestinationDir 会删一批孤儿文件，diff 里成批删除属正常）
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
- 对照 `assets/guiyunju.js`：每样作物的 `art` 要在 `CROP_STAGES` 里有阶段定义，`PANTRY` 与 `JAR_KIND` 的窖藏物要一一对应。
- 比对文章：列还没进归云居的作物（MISS → ERROR），近 21 天标题/tags 提到现有作物却没标 `guiyunju` 的给提醒。

有 MISS 时按清单补 `data/guiyunju.yaml`（作物条目 + 食谱 + 必要时 `term_notes`）、`assets/guiyunju.js` 的作物画、当令节气与文章链接。
