import {expect, test} from '@playwright/test';

test.beforeEach(async ({page}) => {
 await page.addInitScript(() => {
  const file = {
   id: 'host-log', path: 'D:\\日志 目录\\运行.log', name: '运行.log',
   text: '日志正文\n', encoding: 'gbk', eol: 'crlf', version: 'v1', size: 10, readonly: false
  };
  const pending = location.search.includes('markdown') ? ['markdown'] : ['text'];
  const callbacks: Array<() => void> = [];
  let restored: (() => void) | undefined;
  window.addEventListener('test-second-launch', event => {
   pending.push(...((event as CustomEvent<string[]>).detail ?? ['text']));
   restored?.();
  });

  Object.assign(window, {
   __TAURI_INTERNALS__: {
    transformCallback(callback: () => void) {
     callbacks.push(callback);
     return callbacks.length - 1;
    },
    async invoke(command: string, args: Record<string, unknown> = {}) {
     switch (command) {
      case 'plugin:event|listen':
       if (args.event === 'restored') {
        restored = callbacks[Number(args.handler)];
       }
       return args.handler;
      case 'get_settings':
       return {
        root: null, shortcut: 'Control+Alt+Space', floating: false,
        session: {module: 'notes', panes: [], expanded: []}
       };
      case 'get_autostart_status':
       return {state: 'disabled', revision: 'v1', target: null, message: null};
      case 'text_restore':
       return {schema: 1, generation: 0, documents: [], views: [], active: 0};
      case 'text_checkpoint':
       return {generation: (args.value as {generation: number}).generation, token: 'checkpoint'};
      case 'frontend_ready':
       return pending.length > 0;
      case 'folder_order':
       return {root: '', revision: '1', parents: {}};
      case 'save_tree_layout':
       return args.order;
      case 'set_note_reference':
       if (args.path !== 'external:unique/会议.MD') {
        throw new Error('目标不是当前外部笔记');
       }
       return args.keep ? [{path: args.path, location: 'D:\\工作 文件\\会议.MD'}] : [];
      case 'open_local_link': {
       if (args.source !== 'external:unique/会议.MD') {
        throw new Error('链接来源有误');
       }
       document.body.dataset.request = String(args.target);
       if (args.target === '同目录/附件.MD') {
        return {kind: 'markdown', item: {path: 'external:other/附件.MD', location: 'D:\\工作 文件\\同目录\\附件.MD'}};
       }
       if (args.target === '../运行.log') {
        return {kind: 'text', result: {files: [file], errors: [], notes: []}};
       }
       if (args.target === '缺失.txt') {
        throw {code: 'missing', message: '文件不存在：D:\\工作 文件\\缺失.txt'};
       }
       return null;
      }
      case 'read_note': {
       const body = [
        '# 原始正文',
        '[笔记](同目录/附件.MD#详情)',
        '[日志](../运行.log)',
        '[资料](<file:///D:/工作 文件/资料.pdf>)',
        '[取消](取消.txt)',
        '[丢失](缺失.txt)',
        '![流程图](图.png)'
       ].join('\n\n');
       const text = args.path === 'external:other/附件.MD' ? '# 详情' : body;
       return {path: args.path, text, version: 'orig', size: 140};
      }
      case 'open_next_file': {
       const kind = pending.shift();
       if (!kind) {
        return null;
       }
       if (kind === 'markdown') {
        return {kind, item: {path: 'external:unique/会议.MD', location: 'D:\\工作 文件\\会议.MD'}};
       }
       if (kind === 'missing') {
        return {kind: 'error', error: {code: 'missing', message: '文件不存在：D:\\丢失.md'}};
       }
       return {kind, result: {files: [file], errors: [], notes: []}};
      }
      case 'text_read':
       return {kind: 'unchanged', id: file.id, version: file.version, size: file.size, readonly: false};
      default:
       return null;
     }
    }
   }
  });
 });

});

test('system open enters the editor after startup and preserves a dirty tab on second launch', async ({page}) => {
 await page.goto('/');
 const editor = page.getByRole('textbox', {name: '运行.log 文本编辑器'});
 const tabs = page.locator('.text-tabs [role=tab]');
 await expect(page.locator('#nav-text')).toHaveClass(/selected/);
 await expect(editor).toContainText('日志正文');
 await expect(editor).toBeFocused();
 await editor.fill('未保存的草稿');

 await page.locator('#nav-notes').click();
 await page.locator('#settings').click();
 const dialog = page.getByRole('dialog');
 await expect(dialog).toBeVisible();
 await page.evaluate(() => window.dispatchEvent(new Event('test-second-launch')));
 await expect(page.locator('#nav-notes')).toHaveClass(/selected/);
 await dialog.getByRole('button', {name: '取消'}).click();

 await expect(page.locator('#nav-text')).toHaveClass(/selected/);
 await expect(tabs).toHaveCount(1);
 await expect(editor).toHaveText('未保存的草稿');
 await expect(editor).toBeFocused();
});

test('无库启动与混合批次逐项显示，系统打开不添加引用', async ({page}) => {
 await page.goto('/?markdown');
 await expect(page.locator('.article')).toContainText('原始正文');
 await expect(page.locator('#nav-notes')).toHaveClass(/selected/);
 await expect(page.locator('.tree-row[data-path="会议.MD"]')).toHaveCount(0);
 await expect(page.locator('.note-title small')).toContainText('工作 文件');
 await page.evaluate(() => window.dispatchEvent(new CustomEvent('test-second-launch', {
  detail: ['text', 'missing', 'markdown']
 })));
 await expect(page.getByRole('dialog')).toContainText('丢失.md');
 await expect(page.locator('#nav-text')).toHaveClass(/selected/);
 await page.getByRole('dialog').getByRole('button', {name: '关闭'}).click();
 await expect(page.locator('#nav-notes')).toHaveClass(/selected/);
 await expect(page.locator('.note-pane')).toHaveCount(1);
 await expect(page.locator('.tree-row[data-path="会议.MD"]')).toHaveCount(0);
 await page.locator('#nav-text').click();
 await expect(page.locator('.text-tabs [role=tab]')).toHaveCount(1);
});

test('右键打开的外部笔记直接添加到侧栏，移除后仍保留编辑窗格', async ({page}) => {
  await page.goto('/?markdown');
  const add = page.getByRole('button', {name: '添加到笔记', exact: true});
  const row = page.locator('.tree-row[data-path="会议.MD"]');
  await expect(add).toBeVisible();
  await page.getByRole('button', {name: '编辑模式'}).click();
  const body = page.locator('.cm-content');
  await body.fill('保留这段临时编辑');
  await add.click();
  await expect(row).toHaveCount(1);
  await expect(row).toHaveAttribute('title', 'D:\\工作 文件\\会议.MD');
  await expect(add).toBeHidden();
  await expect(body).toHaveText('保留这段临时编辑');
  await row.click({button: 'right'});
  await page.getByRole('button', {name: '从树中移除'}).click();
  await expect(row).toHaveCount(0);
  await expect(add).toBeVisible();
  await expect(body).toHaveText('保留这段临时编辑');
});

test('点击本地链接才请求授权，取消或打开图片和 PDF 保留原窗格', async ({page}) => {
  await page.goto('/?markdown');
  const image = page.getByRole('button', {name: '打开图片 · 流程图'});
  await expect(image).toBeVisible();
  await expect(page.locator('body')).not.toHaveAttribute('data-request');
  await image.click();
  await expect(page.locator('body')).toHaveAttribute('data-request', '图.png');
  await page.getByRole('link', {name: '资料'}).click();
  await expect(page.locator('body')).toHaveAttribute('data-request', 'D:/工作 文件/资料.pdf');
  await page.getByRole('link', {name: '取消'}).click();
  await expect(page.locator('body')).toHaveAttribute('data-request', '取消.txt');
  await page.getByRole('link', {name: '丢失'}).click();
  await expect(page.getByRole('dialog')).toContainText('工作 文件');
  await page.getByRole('button', {name: '关闭', exact: true}).click();
  await expect(page.locator('.note-pane')).toHaveCount(1);
  await expect(page.locator('.tree-row[data-path="会议.MD"]')).toHaveCount(0);
  await expect(page.locator('.article')).toContainText('原始正文');
});

test('已授权的本地笔记分屏打开，文本链接进入文本编辑并保留原笔记', async ({page}) => {
  await page.goto('/?markdown');
  await page.getByRole('link', {name: '笔记'}).click();
  await expect(page.locator('.note-pane')).toHaveCount(2);
  await expect(page.locator('.note-pane').last()).toContainText('详情');
  await expect(page.locator('.tree-row[data-path="会议.MD"]')).toHaveCount(0);
  await page.getByRole('link', {name: '日志'}).click();
  await expect(page.locator('#nav-text')).toHaveClass(/selected/);
  await expect(page.getByRole('textbox', {name: '运行.log 文本编辑器'})).toContainText('日志正文');
  await page.locator('#nav-notes').click();
  await expect(page.locator('.note-pane')).toHaveCount(2);
});
