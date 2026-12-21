# Proposal: 给笔记和文本正文右侧添加可拖动的滚动条

**Change ID:** `add-draggable-editor-scrollbars`
**Created:** 2026-12-21
**Status:** Archived
**Approved:** 2026-12-21
**Completed:** 2026-12-21

[实施任务](tasks.md) · [验证记录](../../../docs/verification/editor-scrollbars.md) · [笔记增量 EDIT-07](specs/markdown-editor_delta.md) · [文本增量 TEXT-10](specs/text-editor_delta.md)

## 问题与目标

阅读长笔记、查看日志或编辑源码时，用户需要看出自己读到了哪里，也希望能用鼠标快速翻到中部或末尾。变更前，笔记显示区和文本编辑区使用浅色细滚动条，笔记编辑区沿用 CodeMirror 的滚动样式。三处滑块的宽度和对比度不一致，细滑块也不容易用鼠标抓住。

## 交互与范围

- 笔记显示、笔记编辑和文本编辑的正文超出可视高度时，在各自正文区右侧显示一条竖向滚动条。静止时也能看清滑块，无需先滚动或悬停。整篇都能放下时不显示竖向滚动条。
- 按住滑块上下拖动，正文实时跟随。拖到两端可看到开头和结尾，松手即停止。滚轮、键盘、标题跳转和查找定位引起的滚动也会更新滑块。
- 并排打开两篇文档时，左窗格的滚动条位于分隔线左侧，右窗格的滚动条位于右侧边缘。各自按内容决定是否显示，拖动只影响所在窗格。
- 保留标题、工具栏、状态栏和原有横向滚动。左侧笔记树、文本标签栏、剪贴板及代码块内部的滚动方式不变。

## 实施方案与影响

优先在 [style.css](../../../src/style.css) 和 [text-style.css](../../../src/text-style.css) 中统一正文区的原生滚动条样式。采用常规宽度，拉开滑块与轨道的明暗差。保留现有滚动容器，让浏览器按实际内容高度计算滑块长度和位置。

| 组件 | 变更 | 处理方式 |
|---|---|---|
| 笔记显示 | 有 | 由 `.note-content.article` 滚动渲染正文。图片加载或窗口缩放后按实际高度更新。 |
| 笔记编辑与文本编辑 | 有 | 分别作用于 `.editor-host .cm-scroller` 和 `.text-editor-host .cm-scroller`。避免笔记外层 `.note-content.editor-host` 再显示一条滚动条。 |
| 视图状态 | 沿用 | 由预览容器和 CodeMirror 的 `view.scrollDOM` 记录 `doc.scroll`。在 [editor.ts](../../../src/editor.ts) 中为重建的笔记编辑区复用滚动快照，保留行内偏移。正文或滚动值已改变时使用当前会话的位置。 |
| 文件、数据库与宿主 API | 无 | 沿用笔记自动保存、文本显式保存和草稿恢复。滚动本身不修改正文或原文件，不新增持久化字段。 |

沿用 [EDIT-01](../../specs/markdown-editor.md)、[TEXT-02 与 TEXT-08](../../specs/text-editor.md) 及 [SHELL-03](../../specs/desktop-shell.md) 的窗格和会话规则。保留 CodeMirror 按视口渲染长文的方式。

## 成功标准

- [x] 在 Windows WebView2 的三种正文区中，长文静止时均可直接抓取右侧滑块，短文没有多余的竖向滚动条。
- [x] 用鼠标从开头拖到中部、末尾再返回开头，松手前正文已跟随移动，松手后继续移动鼠标不会再滚动。
- [x] 两侧分别拖动时，另一侧位置保持不变。调整窗口、切换模式或标签后，没有重复或失效的滑块。
- [x] 拖动不改变正文、编辑选区或未保存标记。现有定位、横向滚动和视图恢复仍可用。

## 风险与应对

| 风险 | 概率 | 影响 | 应对 |
|---|---|---|---|
| 系统自动隐藏滚动条，浏览器测试只能证明正文可滚动 | 中 | 高 | 在 Windows WebView2 中检查静止可见性并实拖滑块。若原生样式无法满足，限定在正文区补充与原容器同步的滑块，避免双条。 |
| 窄窗格中外层也发生滚动，拖动带走工具栏或挡住行尾 | 中 | 中 | 只让实际正文容器负责竖向滚动，回归双窗格、工具栏换行和关闭自动换行的长行。 |

---

## Archive Information

**Archived:** 2026-12-21T10:13:46+08:00
**Duration:** 0 天（创建和归档在同一日）
**Outcome:** 已实现并归档。11 项任务与 4 项阶段验收完成。长笔记和长文本可通过右侧滑块滚动，左右窗格各自保留位置。已按用户要求生成 Windows x64 1.0.0 安装包并移除本次交付目录中的 0.1.0 版。详见[验证与交付记录](../../../docs/verification/editor-scrollbars.md)。

### Files Modified

实现与回归测试见 `aa48e04`，版本更新与交付记录见 `d440122`。

- `src/style.css` 和 `src/text-style.css` 统一正文滚动条样式，`src/editor.ts` 用 CodeMirror 快照恢复原有滚动位置。
- [Edge 回归](../../../tests/e2e/editor-scrollbars.spec.ts) 检查鼠标拖动、视图独立性、选区、定位和长短文切换。
- `package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml` 和 `src-tauri/Cargo.lock` 同步应用版本。
- [项目说明](../../../README.md)、[使用手册](../../../docs/usage.md)、[验证索引](../../../docs/verification/README.md)、[验证记录](../../../docs/verification/editor-scrollbars.md) 和[项目上下文](../../project.md) 记录本次操作、交付和验收范围。

### Specs Updated

- [Markdown 编辑与显示](../../specs/markdown-editor.md) 新增 EDIT-07 及 3 个场景，覆盖显示、编辑和双窗格定位。
- [文本编辑](../../specs/text-editor.md) 新增 TEXT-10 及 3 个场景，覆盖拖动、标签切换、横向浏览和自动换行。
