# Windows 验收记录

首版状态：2026-09-11 按用户要求提前归档。已完成检查与部分性能证据保留；剩余验收见 [待验收清单](deferred-tests.md)，继续按原计划延期。

## 笔记和文本正文滚动条

2026-12-21 的[滚动条验证和 1.0.0 安装包记录](editor-scrollbars.md)包含 WebView2 实拖数据、双窗格位置恢复结果、归档复检及 Windows x64 文件校验值。

## 四项变更归档复检

2026-12-19 在 `2eebc2e` 上重新检查当前实现。文件夹和单篇笔记整理按完成状态归档。自启动和文本编辑按用户要求提前归档，分别见[自启动待验收清单](../../openspec/archive/2026-12-19-add-launch-at-startup/pending-acceptance.md)和[文本编辑待验收清单](../../openspec/archive/2026-12-19-add-text-editor-module/pending-acceptance.md)。

| 检查 | 本次结果 |
|---|---|
| `npm run check`、`npm run build` | 类型检查和生产构建通过 |
| `npm test`、`npm run test:e2e -- --reporter=list` | 279 项单测和 128 项浏览器回归通过 |
| `cargo test --locked --manifest-path src-tauri/Cargo.toml` | 94 项通过。另用 `SHIYE_LOG_REGRESSION` 指向测试日志，单独运行 `-- --ignored`，1 项只读回归通过 |
| `cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` | 通过 |
| `node scripts/check-startup-installer.mjs` | 11 项安装器模拟检查通过 |

本次只复检自动化。原生验收、登录与安装生命周期、物理磁盘耗尽及性能测量仍采用各自的历史记录。下方 9 月两次整理验收中的磁盘移动属于当时的版本，当前整理行为见[统一笔记树规格](../../openspec/specs/local-notes.md)。

## 统一笔记树

2026-12-18 完成 Windows x64 打包及 9 组隔离实机检查。跨盘同名笔记归组后保持原路径，验证了单篇原件改名和回收、分组移除、隐藏卸载与重启恢复。2026-12-19 归档复检通过。详见[验证记录与安装包哈希](../../openspec/archive/2026-12-19-unify-note-tree/verification.md)。原生文件选择器、无库保存对话框和安装向导未手动验证。

## 文件打开、剪贴板历史与安装自启动

2026-12-17 完成正式打包。前端、Rust 和安装脚本检查通过，独立副本验证了原件写回、将当前原件加入侧栏、本地链接授权与取消、后台记录、隐藏卸载及静默安装生命周期。图片和 PDF 的系统查看器未实际启动。真实登录、图形安装向导、资源管理器菜单和系统剪贴板联动仍待验收。本项已于 2026-12-17 按用户要求提前归档。用户可在[实机待验收清单](../../openspec/archive/2026-12-17-improve-file-opening-clipboard-and-autostart/pending-acceptance.md)逐项回填。已有测试结果和安装包哈希见[验证记录](../../openspec/archive/2026-12-17-improve-file-opening-clipboard-and-autostart/verification.md)。

## 独立文本编辑模块

2026-10-26 18:30预约已执行，QA 8d0066c1b881538985f1b5a347a92b2dfd876e6793814b5cc76ccc6cd877172f 的56项已执行原生检查通过，工作区／shell保留partial。完整性能545／545帧有效；三轮工作集增长27.83984375／22.6484375／24.78125 MiB，Private Bytes增长28.796875／24.453125／26.20703125 MiB，三轮均超各20 MiB上限，完整结果budget-failed。静态样式复用未解决原生循环增长，全部有效失败与旧fb／d82／dfe／d1c5历史保留。自有测试进程已退出，18:56确认并通知恢复键鼠，一次性自动化已删除。本项已于 2026-12-19 提前归档，系统入口、物理磁盘耗尽和历史待验项目仍未全部验收。

程序及NSIS包位于 src-tauri/target/text-editor/，32项资源与封存QA相同；本轮原生及性能证据匹配当前8d0066c1封存QA哈希，完整性能仍为budget-failed，旧对话框、目录选择器与安装payload保留原哈希和限制。[原版验证](../../openspec/archive/2026-12-19-add-text-editor-module/verification.md)、[本轮汇总](raw/text-editor-retest-20261026-evening.json)、[当前候选](raw/text-editor-candidate-styles-20261026.json)、[交付记录](raw/text-editor-delivery.json)。

## 开机自启动

2026-10-14 的 `add-launch-at-startup` 增加默认关闭的当前用户登录后台启动、实际注册查询与失败恢复，以及升级／卸载的所属路径保护。类型检查、148 项前端单元测试、68 项界面回归、54 项 Rust 测试、Clippy、生产构建及 8 项安装器模拟通过。隔离发布版的 14 项原生启动／恢复和 8 组实际安装生命周期检查通过，12 次安装／卸载退出码均为 0；正式进程与 Run 值保持原状，QA 项已清理。

正式程序与安装包在 `src-tauri/target/startup/release/`。详情见[本次验证记录](../../openspec/archive/2026-12-19-add-launch-at-startup/verification.md)、[启动原始数据](raw/startup-native.json)、[安装原始数据](raw/startup-installer-native.json)及[产物哈希](raw/startup-delivery.json)。真实注销登录、完整系统入口、系统启动设置禁用及 GUI 跨版本升级仍待验收；本项已于 2026-12-19 提前归档，首版历史延期项目保留。

## 单篇 Markdown 笔记排序与移动

2026-09-14 的 `add-note-reordering-and-moves` 补齐笔记拖动和菜单排序、跨目录移动及保存路径映射。类型检查、148 项单元测试、52 项界面回归、31 项 Rust 测试、Clippy 及生产构建通过。隔离 Windows WebView2 的 7 组原生检查验证内容哈希、BOM／CRLF、双窗格保存／撤销、重启及真实失败恢复。详见[本次验证记录](../../openspec/archive/2026-12-19-add-note-reordering-and-moves/verification.md)和[原始报告](raw/note-moves-native.json)。首版历史延期项目状态不变。

正式程序与 NSIS 安装包独立输出到 `src-tauri/target/note-moves/`，25 个前端资源哈希与原生验收一致，见[交付记录](raw/note-moves-delivery.json)。

## 文件夹排序与移动

2026-09-14 的 `add-folder-reordering-and-moves` 已通过类型检查、128 项前端单元测试、39 项界面回归、24 项 Rust 测试、Clippy 和生产构建。隔离应用标识的 Windows WebView2 原生验收通过 7 组检查，覆盖真实移动、内容哈希、BOM/CRLF、双窗格新路径保存、重启与只读偏好失败恢复。正式标识程序和 NSIS 安装包输出至独立 `src-tauri/target/folder-moves/`，25 个前端资源哈希与隔离验收一致。

真实隐藏 60 秒后 WebView 卸载、同一宿主经第二实例唤醒的检查也已通过，排序、新路径会话和文件哈希保持一致。详见[本次验证记录](../../openspec/archive/2026-12-19-add-folder-reordering-and-moves/verification.md)、[原生报告](raw/folder-moves-native.json)、[隐藏恢复报告](raw/folder-moves-idle.json)与[交付哈希](raw/folder-moves-delivery.json)。首版历史延期的完整性能与安装兼容性验收保持原状态。

## 编辑器高亮与便捷排版

2026-09-11 的 `improve-editor-formatting` 已通过类型检查、69 项单元测试和 17 项界面回归；隔离应用标识的 Windows WebView2 实机验收通过 7 组检查，含 18 个语言选项的编辑/显示着色、真实 BOM/CRLF 文件保存和退出重开。2026-09-14 归档复核通过上述前端自动化、生产构建、9 项 Rust 测试及 Clippy，并核对原交付哈希。详见[本次验证记录](../../openspec/archive/2026-09-14-improve-editor-formatting/verification.md)与[原生报告](raw/editor-formatting-native.json)。原有延期的完整性能与安装兼容性验收仍按原记录处理。

## 同级文件夹修复

2026-09-11 的 `fix-sibling-folder-creation` 已通过归档前复核：27 项前端单元测试、9 项界面回归、9 项 Rust 文件测试，以及类型检查和 Clippy。前端生产构建及 Windows 发布程序／NSIS 安装包在修复实施期间生成，详见[独立验证记录](../../openspec/archive/2026-09-11-fix-sibling-folder-creation/verification.md)，包含新增用例、实际构建路径及 SHA-256。本次没有新增原生手工操作、安装／升级流程或性能验收；下文保留首版历史证据。

## 已完成的自动化检查

| 检查 | 结果 |
| --- | --- |
| TypeScript 严格类型检查 | 通过 |
| 状态、保存与路径单元测试 | 27 项通过 |
| Rust 文件系统测试 | 9 项通过 |
| Rust Clippy（warnings 视为错误） | 通过 |
| 浏览器交互回归 | 6 项，包含拖拽插入的编码路径、Ctrl 点击、撤销/重做、双分屏轮转、非法拖拽及脚本/远程图片限制 |
| Windows 发布版边界验收 | `raw/edges-summary.json`，实际 Tauri IPC 与本地文件 |

文件测试使用临时目录，覆盖中文路径、BOM/CRLF、同名、非法名称、只读、外部修改、删除后不重新创建、无效编码、Windows 独占锁导致的保存和回收站失败，以及真实 junction 边界。没有通过填满系统磁盘来模拟 ENOSPC；失败保存的缓冲保留另由状态测试及原生冲突界面测试验证。

边界测试检查实际注册的冲突热键，使用独立 Windows 消息窗口持有剪贴板锁。原先 NULL HWND 的占用夹具无法可靠排斥其他 NULL 调用，已改正，并用独立进程验证第二个调用失败。

## 实机与安装检查

[真实桌面操作记录](raw/desktop-smoke.json) 已确认文件树 B 拖入 A 生成链接、中文键盘输入与保存、显示模式打开 A｜B、右侧继续跳转形成 B｜C，以及关闭隐藏后闲置超过 60 秒，从其他应用按全局快捷键恢复同一会话。原生悬浮入口的物理单击、拖动与 DPI 检查尚未完成。

[安装检查](raw/install-summary.json) 使用实际 NSIS 安装到隔离目录后的程序，验证启动、创建/保存、本地会话退出重开及回收站；外部 WebView 网络请求被阻断。该检查不覆盖物理断网、无 WebView2 的干净系统、升级和卸载。

首版归档时的发布程序 SHA-256：`8228957c7ceb96bdacf8870b82536c516006958ac9d9fae5e9f52545fd4b2719`。安装后的程序为 `cf2e81f6f34786a719a2db94d6aae66a5658fae92ccda62c6782240659510126`，差异为 Tauri 将打包标记由 `UNK` 改为 `NSS`。边界报告保留此前构建的哈希，未伪装成最后构建的重新验收。

各项检查是实施期间分别执行的结果：最后一次状态测试为 27 项，发布编译包含刷新竞态修复；6 项浏览器回归与边界验收先于该小修复，没有在归档时重跑全部测试。

## 实测中修复的问题

- 原生 WebView 的 HTML5 拖拽不稳定，改为工作台内部 Pointer Events 拖拽，落点交给编辑器坐标映射。
- 编辑器重挂载时重新绑定当前文档回调，同时保留撤销状态，避免回调继续引用已销毁的视图。
- 较慢的右窗格关闭保存不能覆盖较新的导航结果；过期刷新结果不能覆盖随后已经保存的新编辑。
- 保存、切换目录、重命名和保存副本期间冻结相关界面，避免保存后又产生未处理的新输入。
- 大量中文及表情剪贴板一次排版会卡顿，改成有字符边界保护的分段浏览；单次保留仍上限 1 MiB。
- 悬浮入口改用原生 Win32 窗口，隐藏卸载计时使用单个 Condvar 工作线程。

## 大内容成本

这些是顺序执行边界场景时的五次样本 P95，包含宿主及全部 WebView2 子进程，不属于普通 100 KiB 笔记的三轮预算验收。切换到较小内容后，运行时可能仍保留此前分配的内存，表中不能理解为每个对象的独立增量。

| 场景 | 私有工作集 P95 |
| --- | ---: |
| 大于 1 MiB 的中文/表情剪贴板，分段显示 | 211.39 MiB |
| 大于 2 MiB 的长行笔记，确认加载后切换编辑 | 459.29 MiB |
| 恰好 2 MiB 的多行笔记，编辑器 DOM 有界 | 433.90 MiB |
| 随后切换到含本地图片的短笔记 | 295.63 MiB |

原始 PID、Private Bytes 和私有工作集记录分别见 `raw/large-clipboard.json`、`raw/over-two-mib-long-line.json`、`raw/two-mib-editor.json`、`raw/local-image.json`。两种大笔记均完整读取；取消大文件提示时布局保持不变，长行和多行未被截断后保存。本地图片正常显示，远程图片保留占位。

## 未完成的普通内存测量

[部分采样摘要](raw/memory-summary.json) 明确标记 `incomplete-deferred-by-user`，没有整体通过结论。已保存 9/15 组，每组 30 个样本；PDH 计数器配合 Toolhelp 进程树汇总，实际平均采样间隔约 1.05–1.08 秒。

| 状态 | 第 1 轮私有工作集 P95 / MiB | 第 2 轮 | 第 3 轮 |
| --- | ---: | ---: | --- |
| 单笔记编辑 | 174.50 | 181.49 | 未测 |
| 单笔记显示 | 174.20 | 169.46 | 未测 |
| 双笔记编辑 | 185.75 | 179.43 | 未测 |
| 双笔记显示 | 182.10 | 186.49 | 未测 |
| 隐藏闲置卸载 | 4.54 | 未测 | 未测 |

这些局部数值不能代替三轮验收。唤起各 30 次和三轮各 100 次循环也未完成。此前 WMI 预采样的间隔约 3.5 秒，已移至 [预采样说明](preliminary-wmi/README.md)，避免与当前记录混用；原型短采样保留在 `prototype/`，仅用于技术选择。

## 后续复测方法

在 Windows 11 x64 上构建发布版，退出其他拾页实例，再执行：

```powershell
python scripts/make-fixtures.py
node scripts/native-benchmark.mjs edges
node scripts/native-benchmark.mjs memory
node scripts/native-benchmark.mjs stress
node scripts/native-benchmark.mjs wake
```

当前内存脚本使用 PDH 性能计数器，需要当前账户具有读取权限；旧 WMI 脚本仅保留作历史参考。测试脚本只启动 `.qa/benchmark-*/shiye.exe` 并使用 `.qa/notes`，运行结束关闭自己的进程。边界脚本会把系统剪贴板设置为生成的验收文本、空内容或测试格式；不会读取或记录此前个人剪贴板内容。复测期间不要在这个隔离实例中编辑个人笔记。

基准生成 50 个目录，每个目录 20 篇恰好 20 KiB 的笔记；另外包含 A/B/C 三篇恰好 100 KiB 的测量样本以及边界夹具。正文不整库预读。

内存按宿主 PID 递归收集所有后代，每个 PID 仅计一次；同时记录私有工作集与 Private Bytes。计划的完整流程为普通状态预热 10 秒，每组 30 次采样，三轮；隐藏时等待 65 秒确保释放。本次只执行了上表记录的部分。循环测量在同一 WebView 内执行，先预热十轮，再测量 100 轮，前后各等待 60 秒稳定。

性能脚本显式启用本地 CDP 和 `SHIYE_PROFILE=1`，日常运行没有 CDP 端口。唤起埋点以进入应用显示处理函数为起点，以文档视图建立后首帧为终点；原始时间包括文件读取及界面重建，不包括测试进程派发之前的时间。冷唤起重复测试用已隐藏窗口的 `profile_unload` 快进 60 秒计时；真正的 60 秒释放由内存场景独立验证。此测量和人工按键到可交互的端到端时间有边界差别，应单独说明而不混用。
