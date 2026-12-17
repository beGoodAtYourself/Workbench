# Proposal: 直接打开原笔记、按文件类型打开、保留 20 条剪贴板历史及安装时选择自启动

**Change ID:** `improve-file-opening-clipboard-and-autostart`
**Created:** 2026-12-17
**Status:** Archived — 按用户要求提前归档，剩余实机验收由用户后续完成
**Implemented:** 2026-12-17
**Approved:** 2026-12-17 — 用户调用 openspec-apply

## 问题与目标

变更前，「导入 Markdown」会把文件复制到所选目录，同名时再加序号。用户编辑的可能是副本，原文件没有更新。资源管理器交给拾页的文件统一进入文本编辑，Markdown 用户还要手动切换。剪贴板只显示当前内容，隐藏期间复制的文字无法回看。安装包也没有提供已有的开机自启动开关。

## 实施方案与范围

| 入口 | 用户操作与结果 | 增量规格 |
|---|---|---|
| 笔记管理 | 从侧栏、更多操作或右键菜单选择「添加笔记」，直接打开原 `.md`。库内定位原条目，库外在侧栏保留引用，重启可用。文件不存在时弹窗显示路径。 | [本地笔记](specs/local-notes_delta.md) |
| 本地文件链接 | 笔记正文单击或编辑时 Ctrl+单击。按笔记和目标文件分别确认，Markdown 分屏，文本进入文本编辑，图片、PDF 等使用系统默认程序。 | [笔记链接](specs/note-links_delta.md) |
| 资源管理器 | 右键「打开方式 → 拾页」按最后一个扩展名分流。`.md` 不区分大小写，进入笔记管理。其余交给文本编辑检查并打开。 | [桌面入口](specs/desktop-shell_delta.md) · [文本编辑](specs/text-editor_delta.md) |
| 剪贴板 | 自进程启动起记录最近 20 条文本，包括登录自启后尚未打开界面、切换模块和隐藏期间。可查看历史，完全退出即清空。 | [剪贴板](specs/clipboard-view_delta.md) · [运行资源](specs/runtime-resources_delta.md) |
| Windows 安装向导 | 首次交互安装提供默认勾选的「开机自启动」，可取消勾选。安装后与应用内设置使用同一当前用户启动项。 | [安装与启动](specs/desktop-shell_delta.md) |

用户已确认库外笔记需要保留侧栏引用，剪贴板从进程启动开始记录，退出清空。其他行为按以下约定实现。

- 「添加笔记」保存库外引用，单独通过系统右键打开不自动加入侧栏。点击原件窗格的「添加到笔记」即可保留，无需再选文件。移除引用保留原文件。
- 历史按最近一次复制在前排列，最新一次计入 20 条。连续相同文本合并，刷新不增加记录。程序启动前已有的剪贴板内容仍可查看，不补入历史。
- 覆盖升级和同版本重装沿用原自启状态作为初值。静默或被动安装没有交互选择，保留原状态，全新静默安装不新增启动项。

### 范围外

不迁移或删除旧版已导入的副本，不更换用户的笔记库，不接管 Windows 默认打开方式。应用内文本编辑的文件选择和拖放入口保持原用途。不增加图片或文件剪贴板历史、跨进程持久化、云同步或全用户自启动。

## 影响分析

| 组件 | 变更 | 实施方向 |
|---|---|---|
| 数据库与远程服务 | 无 | 正文留在原文件，沿用本地存储 |
| Rust 文件与命令接口 | 有 | 将复制导入改为原文件打开，复用文件身份检查和保存保护。宿主按类型处理系统传入的文件 |
| 会话与配置 | 有 | 区分库内相对路径与宿主授权的单文件引用。兼容旧快照，不把历史文本写入配置、恢复文件或日志 |
| 桌面生命周期 | 有 | 由常驻 Rust 宿主监听剪贴板变化。前端按需显示，隐藏 60 秒后仍能卸载主界面 |
| 界面与安装程序 | 有 | 更新添加入口、侧栏、缺失弹窗和剪贴板视图。NSIS 复用现有启动项检查与安装钩子 |

## 架构与兼容

- 笔记选择器与系统打开共用原文件校验。库外仅授权用户交给拾页的单个文件，原笔记库命令和正文链接不能借此访问其他文件。用户后续确认了各类链接的打开方式。本次采用逐文件确认，按来源和目标的完整路径与文件身份记住许可。保持最多两个笔记窗格及跨模块单一可写会话。
- 登录自启仍在后台运行。剪贴板监听独立于主 WebView，历史只驻留在本次进程内。安装选项和应用内说明明确告知后台记录范围与清空时机。
- 以[正式规格](../../specs/)和已有的[自启动](../../changes/add-launch-at-startup/specs/desktop-shell_delta.md)、[文本编辑](../../changes/add-text-editor-module/proposal.md)增量为共同基线。已复核交叉条款，合并范围见下方归档记录。实施进度见[任务清单](tasks.md)，构建、测试和待验范围见[验证记录](verification.md)。

## 成功标准

- [x] 在同名文件已存在的目录添加外部笔记，库内无新增文件。编辑保存只改变所选原件，重启后能从侧栏再次打开。原件移走后弹窗提示，不自动重建。
- [ ] 拾页未运行、已运行和隐藏卸载后，右键打开 `.md`／`.MD` 均进入笔记管理，日志、源码及无扩展名文本进入文本编辑。已有修改不会丢失。
- [ ] 登录自启后不唤起界面，连续复制 21 条不同文本，首次查看只见第 21 至第 2 条。隐藏卸载期间继续记录，退出重开没有上次历史。
- [ ] 新装保留默认勾选时注册自启，取消勾选时不注册。设置显示实际结果，升级尊重已有选择，卸载只清理本副本。

系统传参、后台启动和安装选择均已自动化验证。上方未勾选的验收仍需独立 Windows 登录环境完成，分别涉及资源管理器菜单、实际登录与系统剪贴板，以及图形安装向导与应用设置联动。详见[验证记录](verification.md)。

## 风险与应对

| 风险 | 概率 | 影响 | 应对 |
|---|---|---|---|
| 同名或失效引用导致误写 | 中 | 高 | 展示原路径，打开、恢复和保存前核验目标，缺失时保留编辑缓冲 |
| 系统打开与已有草稿争用同一文件 | 中 | 高 | 复用原会话，跨模块交接前执行保存和关闭保护，失败不替换 |
| 后台历史包含敏感文本或占用过多内存 | 中 | 高 | 明示记录范围，条数与单条大小双重限制，进程退出释放，隔离测试只用合成文本 |
| 升级或另一副本覆盖自启选择 | 低 | 高 | 安装前记录状态，提交前核对归属，写后读回，不改系统禁用策略 |

---

## Archive Information

**Archived:** 2026-12-17T17:57:54+08:00
**Duration:** 0 天（当日创建、实现并归档）
**Outcome:** 已完成实现、交付和归档复检。用户决定自行完成剩余实机测试，原验收项保持未勾选。见[实机待验收清单](pending-acceptance.md)、[任务状态](tasks.md)和[验证记录](verification.md)。

### Files Modified

- `src-tauri/src/{app,commands,files,main,settings,startup,text_session}.rs` 处理文件打开、会话归属、设置和恢复。
- `src-tauri/src/{note_import,local_links,native,clipboard_history}.rs` 与 `src-tauri/Cargo.toml` 支持原件引用、本地文件授权及进程内历史。
- `src/{main,bridge,types,model,editor,markdown,paths,demo,note-import,external-notes,clipboard,autostart-settings}.ts` 和 `src/style.css` 更新笔记、剪贴板和设置界面。
- `src-tauri/windows/installer.nsi`、`src-tauri/windows/startup-hooks.nsh` 及 `scripts/check-startup-installer.mjs` 增加交互安装选项和回归检查。
- `tests/{clipboard,model,paths}.test.ts` 与 `tests/e2e/{clipboard,note-import,text-launch}.spec.ts` 补充模型、路径和界面验证。
- [使用手册](../../../docs/usage.md)、[Windows 验收记录](../../../docs/verification/README.md)、[项目说明](../../../README.md)和[项目上下文](../../project.md)更新使用说明和验收入口。

### Specs Updated

- [clipboard-view.md](../../specs/clipboard-view.md) 记录进程内最近 20 条文本、后台记录和退出清空。
- [desktop-shell.md](../../specs/desktop-shell.md) 记录按扩展名分流、三模块导航、登录自启与安装选项。
- [local-notes.md](../../specs/local-notes.md) 记录原件读写、库外引用、缺失提示和跨模块会话保护。
- [note-links.md](../../specs/note-links.md) 记录来源笔记与本地目标逐文件授权、打开方式与取消保护。
- [runtime-resources.md](../../specs/runtime-resources.md) 记录隐藏时继续记录、页面卸载和保存保护。
- [text-editor.md](../../specs/text-editor.md) 记录系统传入文件与本地链接的文本授权、恢复和冲突保护。

### 合并顺序复核

本次仅归档 `improve-file-opening-clipboard-and-autostart`。已将 3 个新增要求和 10 个修改要求合入六份规格，涉及既有未归档增量的条款保留兼容场景。旧变更仍保留各自任务、验收结果及状态。

- [文件夹整理](../../changes/add-folder-reordering-and-moves/proposal.md) 先于[单篇笔记整理](../../changes/add-note-reordering-and-moves/proposal.md) 合并。FILE-07～10 和 LINK-01 的整理行为仍由这两项管理。
- [自启动](../../changes/add-launch-at-startup/proposal.md) 和[文本编辑](../../changes/add-text-editor-module/proposal.md) 后续合并时，保留本次 SHELL-03、05、06、FILE-11、LINK-02、TEXT-07 和 PERF-02 的新行为。重复手动启动与登录后台启动的区别已在 SHELL-01 说明，PERF-01 的文档数量按模块区分。
- 保留新装默认勾选、后台记录、逐文件确认以及系统打开分流。后续合并仍须保留本次调整以外的自启动恢复、文本会话、性能验收和历史待测项。TEXT-01～06、08～09 与 PERF-06 继续由原变更跟踪。
