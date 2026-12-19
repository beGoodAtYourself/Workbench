# Delta: 系统打开非 Markdown 文件

**Change ID:** `improve-file-opening-clipboard-and-autostart`
**Affects:** 修改 [TEXT-07](../../2026-12-19-add-text-editor-module/specs/text-editor_delta.md)，沿用 TEXT-01～06、TEXT-08～09，配合 [SHELL-07](desktop-shell_delta.md) 与 [FILE-11](local-notes_delta.md)

## ADDED

（无。）

## MODIFIED

### Requirement: TEXT-07 外部变化与授权

文本编辑必须（MUST）只接受宿主从原生打开或另存对话框、原生文件拖放、系统打开请求或[已确认的本地链接](note-links_delta.md)获得的具体文件。系统入口按 SHELL-07 将非 `.md` 文件交给文本编辑，模块内主动打开和原生拖放仍支持 Markdown。前端通过不透明标识使用授权，任意绝对路径和普通快照不构成授权。

沿用严格文本检测、编码选择、体积限制、显式保存和草稿恢复。重新获得焦点或刷新时检查磁盘变化，未修改且身份一致时更新内容，有本地修改时保留冲突双方。身份变化要求重新授权，删除、只读或不可读时保留缓冲，允许另存，不自动重建原件。

#### Scenario: 重复打开日志

- GIVEN `运行.log` 已在文本标签中打开，且有未保存修改。
- WHEN 在资源管理器中再次用拾页打开同一文件。
- THEN 聚焦原标签，保留最新草稿、编码和光标，不从磁盘覆盖草稿，不新建笔记或重复标签。

#### Scenario: 按内容检查非 Markdown 文件

- GIVEN 用户通过系统打开无扩展名的普通文本、`笔记.md.bak` 或二进制文件。
- WHEN 宿主将文件交给文本编辑。
- THEN 可解码文本按文本打开，二进制或超限文件明确提示原因，不执行文件，不创建无效标签或修改原件。

#### Scenario: 模块内主动打开 Markdown

- GIVEN 用户在「文本编辑」中选择打开尚未占用的 `.md`。
- WHEN 用户编辑内容后切换模块。
- THEN 文件仍在文本标签中，保留本机草稿，未经明确保存不写回原件。

## REMOVED

（无。）
