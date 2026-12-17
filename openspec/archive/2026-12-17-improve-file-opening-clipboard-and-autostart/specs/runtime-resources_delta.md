# Delta: 剪贴板历史与后台资源

**Change ID:** `improve-file-opening-clipboard-and-autostart`
**Affects:** 修改 [PERF-02](../../../changes/add-text-editor-module/specs/runtime-resources_delta.md)，沿用 PERF-01、PERF-03～06，配合 [CLIP-03、CLIP-04](clipboard-view_delta.md)

## ADDED

（无。）

## MODIFIED

### Requirement: PERF-02 隐藏后的后台活动

隐藏主窗口必须（MUST）暂停界面渲染、搜索和页面订阅。宿主保留系统入口、配置、轻量恢复元数据及事件驱动的剪贴板监听和历史。不得轮询、为采集创建 WebView 或保持隐藏的编辑器。历史正文总量不超过 20 MiB UTF-8，每条最多 1 MiB。只向可见页面按需提供摘要及所选正文，不长期复制整份历史。

隐藏满 60 秒且笔记已保存、文本最新正文和会话恢复已提交、宿主确认仍有效时，必须可卸载主 WebView。剪贴板变化不重置卸载计时。保存失败、草稿未暂存或确认过期时仍须保留缓冲及错误。原有性能预算和历史验收状态保持不变。

#### Scenario: 隐藏时连续复制

- GIVEN 笔记和文本均满足卸载条件，历史已有 20 条接近上限的文本。
- WHEN 隐藏窗口，持续复制超过 60 秒，再唤起应用。
- THEN 主界面能按时卸载并在唤起后恢复。历史仅保留最新 20 条，淘汰即释放旧记录，后台不会重新创建主界面。
- AND 使用隔离环境分别记录空历史与满历史下的应用进程内存、卸载和唤起结果。20 MiB 是历史正文容量上限，不代表实际进程内存增量。

#### Scenario: 保存保护仍然有效

- GIVEN 笔记保存失败，或文本恢复提交尚未成功。
- WHEN 用户尝试隐藏，期间剪贴板又有变化。
- THEN 保留可处理的错误和编辑内容，剪贴板记录不能替代文档保存确认。

## REMOVED

取消隐藏时停止宿主剪贴板监听的限制。
