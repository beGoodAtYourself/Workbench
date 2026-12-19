# 统一笔记树验证记录

**Change ID:** `unify-note-tree`

2026-12-18 · Windows x64 · [变更提案](proposal.md) · [实施清单](tasks.md) · [使用手册](../../../docs/usage.md#整理文件夹与笔记)

## 成功标准与结果

| 验收项 | 检查方法与结果 |
| --- | --- |
| 旧版升级、原件去重 | Rust 重复载入 v1 排序并验证持久引用、临时快照和同一文件的两个硬链接。Windows 从空配置启动，添加原件后重启并重复打开，再加载含 v1 排序的笔记库。只有一棵树，每份原件只出现一次。 |
| 同名原件归组 | Windows 上将 C 盘和 D 盘的两份「计划.md」移入同组，刷新并重启。两行都保留，路径片段可区分，悬停显示完整路径。比较原路径和 SHA-256 均一致。编辑其中一份后，另一份仍可按原链接打开。 |
| 单篇改名与回收 | Windows 验证原目录改名、同名冲突、改名后保存、取消回收、确认期间文件被替换，以及两类原件成功进入系统回收流程。重启未重建旧文件。前端模拟回收站拒绝，节点、引用和原文保留。Rust 验证失效票据、伪造路径、临时打开的文件、并发创建同名目标及文本会话保护。 |
| 移除分组与恢复 | Windows 两窗格分别编辑和保存，再移除含子组的「项目」。直属笔记及子组提升一级，子组内笔记和非 Markdown 文件内容不变。隐藏后约 60 秒自动卸载，二次启动唤起同一宿主。切库、切回和完全重启后原分组均未恢复。浏览器还验证折叠分组、新发现的文件及无库新建。 |

## 自动化与构建

| 检查 | 结果 |
| --- | --- |
| `npm run check`、`npm run build` | TypeScript 与 Vite 生产构建通过 |
| `npm test` | 13 个文件，279 项通过，含布局写入重试、来源离线、回收失败和同一原件复用缓冲 |
| `npm run test:e2e -- --reporter=list` | 128 项通过。包含键盘移除、原件添加和恢复、跨组拖动、撤销、双窗格、链接保存重开与跳转 |
| `cargo test --locked --manifest-path src-tauri/Cargo.toml` | 常规 94 项通过。另用本次生成的 UTF-8 单测日志设置 `SHIYE_LOG_REGRESSION`，加 `-- --ignored` 单独运行并通过 1 项只读往返检查 |
| `cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` | 通过 |
| `rustfmt --edition 2021 --check` | 对 `folder_order.rs`、`note_operations.rs`、`commands.rs`、`note_import.rs` 检查通过 |
| `npm run package` | 正式标识的 Windows x64 程序和 NSIS 安装包构建成功，复制后重新计算哈希并与构建目录比对 |

浏览器演示使用示例数据。相对链接测试把库中子目录里的笔记调整到顶层，再拖入另一篇笔记，确认写入的地址仍包含原目录，保存并刷新后点击可打开正确原件。跨盘失败另由 Windows 确认。旧的物理迁移断言已按[笔记树增量](specs/local-notes_delta.md)替换，Rust 测试数量不与旧版逐项对应。

## Windows 实机复核

使用[独立测试脚本](../../../scripts/unified-tree-native.mjs)连接 WebView2，隔离应用标识、WebView 数据和配置。脚本只操作本次创建的 `.qa/` 测试库和系统临时目录内的样本，真实回收仅涉及两篇测试笔记。本次 9 组通过，隐藏至主页面关闭实测 60,077 毫秒，未调用计时加速接口。运行结果和同名行截图保存在本机 `.qa/unified-ppCLU8/` 中。

在两个盘符分别放置仓库和系统临时目录时可以复跑全部场景。在独立 PowerShell 会话中运行以下命令，测试标识仅适用于隔离构建。

```powershell
npm run build
$env:CARGO_TARGET_DIR = Join-Path $env:TEMP 'shiye-unify-note-tree-target'
$env:CARGO_PROFILE_DEV_DEBUG = '0'
$env:CARGO_INCREMENTAL = '0'
$env:TAURI_CONFIG = '{"identifier":"local.shiye.workbench.unifytreeqa"}'
cargo build --features custom-protocol --locked --manifest-path src-tauri/Cargo.toml
node scripts/unified-tree-native.mjs (Join-Path $env:CARGO_TARGET_DIR 'debug\shiye.exe')
```

## 正式产物

使用独立的正式构建会话，不带测试标识。产物位于 `src-tauri/target/unify-note-tree/release/`，版本沿用 0.1.0。

| 相对路径 | 字节数 | SHA-256 |
| --- | ---: | --- |
| `shiye.exe` | 7,488,000 | `3CE173AE9E590CEEA56E14D3D57D2BFA679D7ACF80B596368585B0758B05005C` |
| `bundle/nsis/拾页_0.1.0_x64-setup.exe` | 2,616,282 | `0B3D8DE1482318D03BE59900715AE24F10E64EFD1508A10B5F8315D36B023F09` |

没有执行安装、替换现有程序或操作用户笔记。Windows 实机检查使用独立标识的测试构建。未手动操作系统文件选择器、无库新建保存对话框或安装向导。回收站不可用和目录离线由模拟测试覆盖，未修改系统策略或断开实际磁盘。未重新测量整机内存或启动性能。

## 归档顺序

1. 复核[原文件夹整理](../../changes/add-folder-reordering-and-moves/specs/local-notes_delta.md)中的 FILE-07～09，再复核[单篇笔记整理](../../changes/add-note-reordering-and-moves/specs/local-notes_delta.md)中的 FILE-10 及其 [LINK-01](../../changes/add-note-reordering-and-moves/specs/note-links_delta.md)。
2. 将[本次文件增量](specs/local-notes_delta.md)和[链接增量](specs/note-links_delta.md)应用于上述结果。保留分组排序、键盘及拖动规则，用布局更新替代物理迁移。增加 FILE-13，保留正式规格中 FILE-04、05 及 LINK-02～05 的保存、缺失与授权边界。
3. 后续合并[文本编辑的 FILE-11](../../changes/add-text-editor-module/specs/local-notes_delta.md)时保留单一可写缓冲与文本占用保护。分组整理不受文本标签占用限制，改名和回收仍须复核。

2026-12-19 已按以上顺序合并本次增量。先前的四项变更仍在各自的变更目录中，后续归档须保留已合并的 FILE-07～11 和 LINK-01 新规则。其他变更的历史验收状态保持原样。

## 归档复检（2026-12-19）

- `npm run check`、`npm test`、`npm run build` 和 `npm run test:e2e -- --reporter=list` 通过，前端单测 279 项，浏览器测试 128 项。
- `cargo test --locked --manifest-path src-tauri/Cargo.toml` 通过 94 项常规测试。用上一轮生成的单测日志作为只读样本，额外运行 `-- --ignored` 通过 1 项。全目标 Clippy 按 `-D warnings` 执行，前述 4 个 Rust 文件的格式检查通过。
- 已复核 12 月 18 日隔离 Windows 验收的 9 组结果和隐藏卸载计时。正式程序与安装包的 SHA-256 与上表一致。本轮未重新运行 Windows 回收流程或安装向导。
- [本地笔记](../../specs/local-notes.md)现有 FILE-01～13，[链接与双分屏](../../specs/note-links.md)现有 LINK-01～05。FILE-04、05 与 LINK-02～05 保留原文。
