<h1 align="center">
  <a href="https://yurken.github.io/vell/"><img src="src-tauri/icons/128x128.png" width="64" height="64" alt="Vell 官网"></a><br>
  Vell
</h1>

<p align="center">
  <strong>让研究有据可查。</strong><br>
  本地科研工作区　·　macOS / Windows
</p>

<p align="center">
  <a href="https://yurken.github.io/vell/prototype/vell.html"><strong>在线体验 ↗</strong></a>　·　
  <a href="https://github.com/Yurken/vell/releases/latest"><strong>下载桌面版</strong></a>　·　
  <a href="https://yurken.github.io/vell/">官网</a>
</p>

<a href="https://yurken.github.io/vell/prototype/vell.html">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="prototype/dark.png">
    <img src="prototype/light.png" width="100%" alt="打开 Vell 交互原型。论文第 7 页的图 3 标出了 74.2% 的峰值，右侧回答附有原文出处。">
  </picture>
</a>

## 74.2% 是我们跑的吗？

[打开交互原型](https://yurken.github.io/vell/prototype/vell.html)，用一篇示例论文和三次复现实验，把这个数字查清楚。

1. **看原图**　翻到第 7 页，图 3 的蓝线在检索 8 个段落时达到峰值，准确率为 **74.2%**。
2. **写进文稿**　在 Vell 的回答下点「用于文稿」，预览后选「插入段落与引用」。
3. **核对出处**　点段落下的「Lin & Chen, 2025 · 第 7 页」回到原图。看完点「返回文稿」，继续写。
4. **查自己的记录**　打开「实验」，找到同样检索 8 个段落的 `R-02`。这次跑出的是 **72.9%**，比论文低 **1.3 个百分点**。

<sub>原型使用虚构论文、示例数据和预设回答，无需配置模型，编辑记录保存在当前浏览器。窄屏下点右上角「打开 Vell」查看回答，点左上角「项目导航」进入实验。</sub>

## 下载桌面版

**[Vell v0.40.0](https://github.com/Yurken/vell/releases/tag/v0.40.0)**　·　[最新版本](https://github.com/Yurken/vell/releases/latest)　·　[SHA256 校验文件](https://github.com/Yurken/vell/releases/download/v0.40.0/SHA256SUMS.txt)

| 平台 | 安装包 | 怎么选 |
| --- | --- | --- |
| macOS · Apple 芯片 | [下载 ZIP](https://github.com/Yurken/vell/releases/download/v0.40.0/Vell-v0.40.0-macOS-arm64.zip) | 解压后将 Vell.app 拖进「应用程序」 |
| Windows x64 | [精简版 EXE](https://github.com/Yurken/vell/releases/download/v0.40.0/Vell-v0.40.0-Windows-x64-compact-setup.exe) | 已有 WebView2，或安装时可以联网 |
| Windows x64 | [离线版 EXE](https://github.com/Yurken/vell/releases/download/v0.40.0/Vell-v0.40.0-Windows-x64-offline-setup.exe) | 内含 WebView2，适合离线安装 |

当前开发版安装包未签名，macOS 版未公证。

## 读完这篇，接着画出来

在桌面版打开自己的 PDF，选一个支持工具调用的模型。试着在同一段对话里连续发三条消息。

> **你**　这篇论文解决了什么问题？找出最关键的一张图，标出页码。
>
> **你**　用绘图画出这篇论文的核心方法，在连线上标明每一步传递的数据。
>
> **你**　把刚才的分析整理成思维导图，单独留一支写实验局限。

展开 **工具记录** 可以看 Vell 查了哪些资料。核对预览后再确认，画布和导图会在项目里打开，你可以继续改。

换模型也能接着聊。点输入框下方的模型名，当前对话、草稿和已选资料都会保留。想换个话题时，点 **新对话**，旧对话仍在 **对话记录** 里。

## 从第一篇文献到第二轮返修

| 你在做什么 | 在 Vell 里怎么做 |
| --- | --- |
| **读文献** | 导入 PDF、BibTeX 或 Zotero CSL JSON。跨页勾选论文，右键选「对比文献」，把测试集、实验条件和指标放在一起看。 |
| **拆方法** | 框选 PDF 里的架构图，沿数据流核对原图、公式和张量形状。在本机试算，再把模块解读放进笔记。 |
| **理思路** | 把原句摘到 Markdown 笔记或思维导图。给研究计划挂上支持证据、反例和实验，点回原文核对。 |
| **跑实验** | 记录配置、指标和代码快照。选中几次运行，直接用记录里的数值绘制对比图。 |
| **写论文** | 分屏对照原文，插入引用、公式和三线表。用外部编辑器修改导出的 TeX 后，逐段确认正文变更。 |
| **回审稿意见** | 投稿时冻结送审稿。返修时对照当时的段落和实验条件，把复测结果写进回复。 |

## 项目放在本机

项目以文件为准。PDF 在 `Papers/`，Markdown 笔记在 `Notes/`，文稿在 `Drafts/`。在「项目概览」右上角点文件夹图标，就能打开当前项目。

> [!IMPORTANT]
> **项目文件和备份未加密。** 使用远程模型或联网检索时，相应请求和授权查阅的内容会发给所选服务。只想讨论某几页时，把 PDF 拖进对话，选好页码再发送。

<details>
<summary><strong>查看目录结构、外部编辑与备份规则</strong></summary>

```text
Projects/
├── Workspace.json         项目顺序、目录映射与工作区设置
├── Pending/               已导入、尚未归入项目的文件
└── Project-<id>/
    ├── Project.json       项目清单、对话与状态
    ├── Papers/            PDF 原件与 Library.json
    ├── Notes/             Markdown 笔记与 Index.json
    ├── Drafts/            Markdown 正文与同名 JSON
    ├── Plans/             研究计划
    ├── Figures/           绘图
    ├── MindMaps/          思维导图
    ├── Experiments/       实验记录
    ├── Code/              代码快照
    ├── Submissions/       投稿与返修
    └── Attachments/       附件
```

- **目录命名**　项目目录使用英文名和固定编号，纯中文项目名使用 `Project` 加编号。改项目名不会改变目录。同一论文加入不同项目时，各项目保留一份原件。
- **外部编辑**　可在外部修改已有 Markdown 正文，重新加载工作区后生效。保留文稿的段落标记、标题前缀和图片引用。新增、移动、重命名和删除请在 Vell 内完成。直接放进目录的文件不会自动导入。
- **索引与授权**　`Index.sqlite3` 只记录项目和原件的位置，可从文件重建。请保留 `vell.sqlite3`，其中有本机加密密钥和目录授权。也可以通过助手或 MCP 调用 `vell_open_project_folder`，在本机确认后打开当前项目。
- **备份与迁移**　跨设备请用「备份与恢复」保留可编辑的项目和素材。API 密钥按接口、服务地址和模型分别加密保存在本机，项目备份不含密钥。

</details>

## 使用指南

<details>
<summary><strong>Vell 助手 · 资料范围、对话历史与技能</strong></summary>

- **当前项目**　启用模型工具后，在输入框上方点「当前项目」调整工作范围。可以直接问「找出与这篇论文结论相反的实验，核对日志并给出出处」。修改项目、联网、选择文件或导出前，助手会请你确认。
- **指定原文**　打开论文后问「这一页的结论有什么依据？」。指定页码、选区或研读范围时，首条请求只提供位置，模型通过工具按需读取原文。
- **本次资料**　一次最多拖入 12 个文件。PDF 可选单页、范围或全文，截图在桌面端使用本机文字识别。发送前可预览和移除。手动添加的资料限定本轮查阅范围，普通文本随问题发送。附件不会自动进入文献库。
- **对话历史**　Vell 根据模型可用的上下文空间，优先带上当前对话中仍获授权的近期问答，较早内容可能汇成摘要。仅限本轮的资料和相关问答不会带入后续对话。
- **关联文件夹**　在「工作范围」里关联、更换或解除本机目录。Vell 只读浏览子目录、搜索文件名和文本，可分段读取 UTF-8 文本（单文件最多 8 MiB）和按页读取带文字的 PDF（最多 64 MiB）。隐藏文件、链接和识别出的敏感文件会跳过。
- **远程查阅**　默认允许助手查阅当前项目和关联文件夹。若希望每次新建对话或切换模型后，远程模型首次读取项目资料前都先征得同意，在「设置 → 通用」关闭「默认允许 Vell 助手读取项目文件」。
- **技能**　点「技能」或在空输入框键入 `/`，查找论文检索、学术翻译、生成 PPT、备份与恢复等操作。在「管理技能」里编辑自己的提示模板。

</details>

<details>
<summary><strong>模型选择 · 本地模型、API 与 Codex CLI</strong></summary>

点击当前模型名，在「常用」和「最近使用」之间选择，或点「管理模型…」。支持 Chat Completions、Responses、Anthropic Messages 和 Codex CLI。

- **切换时机**　回答过程中可以预选下一轮的模型，也可以撤销。本轮回答和工具调用继续使用原模型。下轮模型会收到当前对话中符合授权范围的上下文。混用多个模型时，每条回复旁会显示模型名。
- **本地模型**　使用兼容接口时，可开启「仅连接本机模型」。切到远程服务前需确认关闭该限制。助手或 MCP 请求切换时，仍由你选择和确认目标模型。
- **Codex CLI**　在本机安装支持隔离工具会话的 Codex CLI，执行 `codex login`。在「模型设置 → 接口」选择「Codex CLI」，关闭「仅连接本机模型」，选好模型并保存。

Codex 使用自己的登录凭据和额度。问题、获准使用的近期问答、指定材料和按需查阅的内容会发送给远程模型。Vell 只向它开放本轮授权的工具，不授予终端或直接文件系统访问权限。外部 MCP 调用仍需逐次确认。

</details>

<details>
<summary><strong>双向 MCP · 让其他客户端访问 Vell，或给 Vell 接入工具</strong></summary>

**共享 Vell**　在「设置 → MCP → 共享 Vell」选择项目与权限。开启后，把连接配置复制给本机客户端，或填写 Streamable HTTP 地址和 `Authorization: Bearer <访问令牌>` 请求头。

- 默认关闭共享。开启后默认只读当前项目，包含 PDF 正文、历史版本和已移除资料。助手对话、实验日志和代码快照需另行勾选。隔离对话始终排除。
- 授予「读写」后，持有令牌的客户端可直接修改项目，包括绘图和思维导图。联网、临时阅读、导出、备份和打开技能面板等桌面操作仍需逐次确认。
- 服务仅监听本机。停止共享、锁定或退出后旧令牌失效，重新开启时请更新客户端配置。

**接入外部服务**　在「设置 → MCP → 外部服务」粘贴 `mcpServers` JSON，或手动填写地址和可选的 Bearer 令牌。勾选需要的工具并试调。助手每次调用前都会展示参数，由你选择「允许一次」或「拒绝」。工具结果会返回当前模型。

支持远端 HTTPS、本机 HTTP 和本机 stdio。远端工具需要关闭「仅连接本机模型」。stdio 程序以当前用户身份运行，请先核对程序、参数和环境变量。连接和授权仅在本次解锁期间有效，暂不支持 OAuth 或旧式独立 SSE 服务。

</details>

<details>
<summary><strong>阅读与笔记 · 资料导入、架构图解与历史版本</strong></summary>

- **导入资料**　可按引用键或题名在指定文件夹中查找全文，核对后关联。小妍旧库可按顶层主题拆成多个项目。
- **架构图解**　从「研读文献」进入，也可导入 PaperScope 图解。使用视觉模型时只发送预览中的图像和关注点，可另选附带本页正文。
- **Markdown 笔记**　标题、列表、表格和公式随输入排版。用工具栏的 `</>` 切换源码。清空标题可恢复自动命名。右键笔记可置顶、复制、重命名、导出 Markdown、查看版本或加入思维导图。
- **研究历程**　在项目概览按时间回看文献、计划修订、笔记、导图、绘图、实验、文稿和送审稿。点历史图标检索完整时间线。

</details>

<details>
<summary><strong>思维导图 · 从原文建分支，再带去组会演示</strong></summary>

- **建图**　从空白导图或论文精读模板开始。在 PDF 的「更多选区操作」或笔记底栏选「加入思维导图」，选中节点可以回到出处。
- **编辑**　双击编辑，按 <kbd>Tab</kbd> 加子节点，按 <kbd>Enter</kbd> 加同级节点。拖动分支调整位置。「节点内容」可加入备注、标签、待办、链接、公式和插画。「分支与关联」可分组、写概要、添加跨节点关联线。
- **排版**　「风格与布局」提供 16 套风格和双向、向右、向左、向下布局。「节点样式」调整形状、底色、描边和文字。「画布设置」管理字体、纸面、配色和自由拖动。保存的风格可在当前项目复用。
- **演示**　选择主题、画面比例、讲解顺序和列表布局。方向键切换，<kbd>Esc</kbd> 退出。折叠分支也参与演示，退出后恢复原折叠状态。
- **素材**　PNG、JPEG 最长边缩至 480 像素以内。文本附件支持 UTF-8 编码的 TXT、MD、BIB、JSON，单个最多 128 KiB。音频最长 30 秒、最大 6 MiB。浏览器版可授权录音。每个项目的导图素材合计限 12 MiB。
- **导出**　PNG 保留当前展开内容。Markdown 大纲包含折叠分支并以文字标记素材。要保留可编辑内容和素材，请使用项目备份。

</details>

<details>
<summary><strong>科研绘图 · 从实验指标到投稿插图</strong></summary>

用「从模板新建」打开可编辑示例，或添加模块、特征图、矩阵、文字和图片。双击改文字，从圆点拖出连线。按住 <kbd>Shift</kbd> 多选，或从空白处框选后对齐、分布和复制。移动分组框可带动框内元素。

「导入绘图数据」支持粘贴带表头的表格、读取 UTF-8 CSV 或 TSV，以及选择项目中已记录的实验指标。图中保存的是当时的数据副本。模板点群只作示意。使用助手分析时，发送前可以查看图中文字、连线或已选数据列。

按单栏 **85 mm** 或双栏 **180 mm** 导出 SVG 或 300 / 600 dpi PNG。插入文稿时保存 300 dpi PNG 快照，后续修改原图不会覆盖已插入的图片。

</details>

<details>
<summary><strong>本地开发 · 从源码运行 Vell</strong></summary>

准备 Node.js 22.19 或更高版本、pnpm 9、稳定版 Rust 和 Tauri 2 所需的系统依赖。

```sh
git clone https://github.com/Yurken/vell.git
cd vell
pnpm install --frozen-lockfile
pnpm desktop
```

只预览前端可用 `pnpm dev`。运行 `pnpm test` 执行前端单元测试，运行 `pnpm build` 做类型检查并构建前端。

</details>

---

[问题反馈](https://github.com/Yurken/vell/issues)
