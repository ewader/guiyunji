# 自托管字体

网站不再从 Google Fonts 拉字体，以下文件均由本机子集化后提供：

- `noto-serif-sc-400.woff2` / `noto-serif-sc-600.woff2`：Noto Serif SC，SIL Open Font License 1.1。
- `lxgw-wenkai-400.woff2`：LXGW WenKai（霞鹜文楷），SIL Open Font License 1.1。

Noto Serif 400 子集覆盖当前站内正文、标题与脚本里出现的字符（约 4000 个汉字及标点）；600 只保留各级标题与加粗文字用字（约 1600 字）。LXGW WenKai 只保留楷体实际用到的引文、图注、印章与页脚文字（约 950 字），其余字符回退到 Noto Serif。新增文章若含生僻字，需重新生成子集，否则该字回退到系统字体。

字体文件带 `?v=20261212a` 版本参数并长缓存；替换字体时同步修改 `static/css/main.css`、`layouts/_default/baseof.html` 与文件名后的版本号。

许可证全文见同目录 `OFL-NotoSerifSC.txt`、`OFL-LXGWWenKai.txt`。
