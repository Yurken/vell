# Vell

面向 Windows 和 macOS 的科研工作区。文献、笔记、实验、文稿和投稿记录按项目组织，研究者可以从正文中的引用回到原文，也可以从审稿意见找到对应的实验记录。

**当前阶段为产品设计与交互验证。** 下载原型即可在本地体验阅读、写作和返修流程。

[阅读产品调研](docs/research-plan.md) · [查看 PDF（9 页）](docs/vell-research-plan.pdf) · [查看交互原型](prototype/vell.html)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="prototype/dark.png">
  <img src="prototype/light.png" alt="Vell 阅读工作区，左侧为项目文献，中间为带标注的论文和图表，右侧为 Vell 对话与引用来源">
</picture>

## 体验原型

[下载 HTML 原型](https://github.com/Yurken/vell/raw/refs/heads/main/prototype/vell.html) · [亮色预览](prototype/light.png) · [暗色预览](prototype/dark.png)

下载后在浏览器中打开 `vell.html`。原型使用虚构论文、预设回答和示例实验数据。编辑记录保存在当前浏览器中，无需配置模型或上传文件。

- **从原文到文稿**　在第 7 页选中一句话，点击「用于文稿」。插入后，点击段落下的来源回到原页。
- **对比文献**　在左栏打开「文献对比」，核对各篇论文的实验条件，查看综述草稿。
- **回复审稿意见**　打开「实验」，选择一条运行记录，将结果带入回复并编辑。

原型使用的 Lucide 图标许可保留在 HTML 文件中。
