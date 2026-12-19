# Proposal: 单篇 Markdown 笔记排序与移动

**Change ID:** `add-note-reordering-and-moves`
**Created:** 2026-09-14
**Status:** Archived
**Completed:** 2026-09-14

> **归档说明**　原提案和验收记录描述 2026-09-14 版本。已先合并[文件夹整理](../2026-12-19-add-folder-reordering-and-moves/proposal.md)。当前按[统一笔记树](../2026-12-19-unify-note-tree/proposal.md)处理单篇笔记的树中位置。

## 问题与目标

上一变更只支持文件夹排序和跨目录移动，笔记拖动仍只能插入链接，右键菜单也缺少整理入口。用户要求单篇 Markdown 文件同样能够调整位置。

## 实施范围

- 笔记可拖至另一笔记行的上半／下半，在同级笔记之前／之后排序；跨父目录时移动并插入指定位置。
- 笔记拖到文件夹行时整行表示移入，拖到笔记库名称时移回根目录。跨目录继续确认源／目标路径和相对引用影响。
- 笔记右键菜单提供上移、下移、移动到及恢复同级默认排序。文件夹仍在笔记前，两组内部各自排序；恢复默认清除此父目录两组的自定义次序。
- 沿用排序偏好格式和命令，兼容已有仅文件夹顺序；新项目追加到所属组末尾，应用内重命名保持位置。
- 复用保存互斥、路径映射、错误恢复；真实文件移动不覆盖同名目标，不改变 Markdown 字节。保留笔记拖入编辑器插入链接。

不增加跨库移动、多选、自动改写正文引用或文件操作撤销。上一文件夹变更及其验收记录保留，本次为增量补充，参见 [任务](tasks.md) 与 [规格](specs/local-notes_delta.md)。

本变更依赖 `add-folder-reordering-and-moves` 的 FILE-07 至 FILE-09；归档时已先合并文件夹变更，再合并本次 [LINK-01 增量](specs/note-links_delta.md)，将上一版“笔记拖回文件树不移动”的限制替换为新行为。

已完成实现、全套验证和独立目录交付，详见 [验证记录](verification.md)。正式规格于 2026-12-19 合并。

---

## Archive Information

**Archived:** 2026-12-19T10:28:30+08:00
**Duration:** 96 天（按创建日与归档日的本地日期差计算）
**Outcome:** 已完成实施及原版验收，5 项任务全部勾选。单篇笔记跨组整理时保留原文件路径。

[任务记录](tasks.md)和[原版验证](verification.md)保留实施时的证据。2026-12-19 的[归档复检](../../../docs/verification/README.md#四项变更归档复检)覆盖当前代码的自动化测试。

### Files Modified

- `src/folder-tree.ts`、`src/folder-interactions.ts`、`src/model.ts` 和 `src-tauri/src/folder_order.rs` 处理笔记位置、菜单及会话同步。
- `tests/e2e/notes-moves.spec.ts` 与 `scripts/note-moves-native-smoke.mjs` 覆盖笔记整理、取消和原生文件检查。

### Specs Updated

- [local-notes.md](../../specs/local-notes.md) 的 FILE-10 复用 FILE-07～09，保留分组在前、笔记在后的同类排序与双窗格编辑状态。跨组整理沿用 FILE-13。
- [note-links.md](../../specs/note-links.md) 的 LINK-01 允许笔记拖回树内整理，拖入正文时只按原件位置生成相对链接。
