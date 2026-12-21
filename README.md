# 拾页 · Workbench

拾页是一款 Windows 本地桌面工作台。你可以用 Markdown 写项目笔记，沿着链接在旁边查阅另一篇笔记，也可以在同一窗口打开日志、源码和配置文件。不同目录的笔记可以放进同一棵笔记树，原文件留在各自的目录里，也能直接用其他编辑器打开。

![拾页浏览器演示中，左侧列出笔记文件，右侧并排阅读《使用指南》和《灵感收集》](docs/images/workbench-notes.png)

## 用拾页做什么

| 模块 | 用法 |
| --- | --- |
| 笔记管理 | 新建笔记，或点「添加笔记」打开已有的 `.md`。在左侧树中拖动、排序和分组都保留原路径。停止输入约半秒后自动保存到原文件。 |
| 文本编辑 | 拖入日志、源码或配置文件，支持 UTF-8、GBK 等编码、查找替换、选区标注和双视图。重复打开会回到已有标签并保留草稿，按 `Ctrl+S` 写回原文件。 |
| 剪贴板 | 查看当前内容及最近 20 条文本。拾页从启动起在后台记录，隐藏窗口后继续，历史只在内存中保留，完全退出即清空。 |

在资源管理器中右键选择「打开方式 → 拾页」，`.md` 和 `.MD` 会进入笔记管理，其他文件由文本编辑检查并打开。在笔记窗格点击「添加到笔记」，就能把当前原件放进左侧笔记树。没有选择笔记库时也可以添加和分组。

**重命名笔记会更改原文件名，确认「移至回收站」会回收原文件。** 只想隐藏一篇笔记时，选「从树中移除」。移除整个分组时，直属笔记和子分组会回到上一级，所有文件和目录都保留。详见[整理文件夹与笔记](docs/usage.md#整理文件夹与笔记)。

笔记正文里的本地文件链接支持逐个授权。首次打开时，核对来源笔记和目标文件的完整路径，再决定是否允许。Markdown 在旁边的笔记窗格打开，其他文本进入文本编辑，图片和 PDF 等交给系统默认程序。

默认按 **Ctrl+Alt+Space** 显示或隐藏工作台，也可以点击悬浮入口或托盘图标。关闭主窗口后拾页会驻留后台，选择「设置 → 退出拾页」可完全退出。

## 在 Windows 上运行

项目已在 Windows 11 x64 上验证。使用安装包时，双击 `拾页_1.0.0_x64-setup.exe` 即可安装到当前用户。桌面版依赖 Microsoft Edge WebView2 Runtime，安装程序会在缺少运行环境时联网下载。

首次交互安装默认勾选「开机自启动」，可以取消。升级时沿用已有选择。启用后，拾页会在当前用户登录时启动并在后台记录剪贴板文本，可在「设置」中调整自启动。

### 从源码启动

准备 Node.js 22.12 或更高版本、Rust MSVC 工具链、Visual Studio C++ Build Tools、Windows SDK 和 WebView2。在 PowerShell 中运行以下命令。

```powershell
git clone https://github.com/beGoodAtYourself/Workbench.git
cd Workbench
npm ci
npm run desktop
```

如果想先看界面，在项目目录运行 `npm run dev`，打开终端显示的本地地址。浏览器演示用本地示例模拟添加和编辑，保存时不会写回电脑上的原文件。

### 构建安装包

```powershell
npm run package
```

构建成功后，可执行文件位于 `src-tauri/target/release/shiye.exe`，Windows 安装包位于 `src-tauri/target/release/bundle/nsis/`。

## 开发与文档

桌面宿主使用 Tauri 2 和 Rust，界面使用 TypeScript、Vite 和 CodeMirror 6。

```powershell
npm run check
npm test
npm run test:e2e
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

- 查看编辑快捷键、编码转换、草稿恢复和历次版本记录。[使用手册](docs/usage.md)
- 了解笔记、桌面入口和资源限制的行为约定。[项目规格](openspec/specs)
- 查看 [Windows 验收记录](docs/verification/README.md)及本次文件打开、剪贴板与自启动变更的[实机待验收清单](openspec/archive/2026-12-17-improve-file-opening-clipboard-and-autostart/pending-acceptance.md)。
