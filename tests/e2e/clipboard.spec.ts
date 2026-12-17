import {expect, test} from '@playwright/test';

test('刷新和浏览不产生重复历史，模块切换释放页面', async ({page}) => {
  await page.goto('/');
  await page.locator('#nav-clipboard').click();
  const current = page.getByLabel('当前剪贴板文本');
  const history = page.getByLabel('历史记录文本');
  const items = page.locator('.clip-list button');
  await expect(current).toContainText('在这里查看');
  await expect(items).toHaveCount(3);
  await items.last().click();
  await expect(history).toHaveText('欢迎使用拾页');
  await page.locator('#clip-refresh').click();
  await expect(history).toHaveText('欢迎使用拾页');
  await expect(current).toContainText('在这里查看');
  await expect(items).toHaveCount(3);
  await page.locator('#nav-notes').click();
  await expect(page.locator('#clipboard > *')).toHaveCount(0);
  await page.locator('#nav-clipboard').click();
  await expect(items).toHaveCount(3);
});

test('后台变化只更新当前摘要，历史正文按需读取，非文本不覆盖已选内容', async ({page}) => {
  await page.addInitScript(() => {
    const callbacks: Array<() => void> = [];
    let update: (() => void) | undefined;
    let picture = false;
    window.addEventListener('test-picture', () => {
      picture = true;
      update?.();
    });
    Object.assign(window, {__TAURI_INTERNALS__: {
      transformCallback(callback: () => void) {
        callbacks.push(callback);
        return callbacks.length - 1;
      },
      async invoke(command: string, args: Record<string, unknown> = {}) {
        switch (command) {
          case 'plugin:event|listen':
            if (args.event === 'clipboard-changed') {
              update = callbacks[Number(args.handler)];
            }
            return args.handler;
          case 'get_settings':
            return {root: null, shortcut: 'Control+Alt+Space', floating: false, session: {module: 'clipboard', panes: [], expanded: []}};
          case 'text_restore':
            return {schema: 1, generation: 0, documents: [], views: [], active: 0};
          case 'read_clipboard':
            return {status: picture ? 'unsupported' : 'text', text: '当前剪贴板', truncated: false};
          case 'clipboard_history':
            return Array.from({length: 20}, (_, i) => ({id: 21 - i, preview: '内容' + (21 - i), truncated: i === 19}));
          case 'clipboard_entry':
            return {status: 'text', text: args.id === 2 ? '中'.repeat(4095) + '😀' : '当前剪贴板', truncated: args.id === 2};
          default:
            return null;
        }
      }
    }});
  });
  await page.goto('/');
  const items = page.locator('.clip-list button');
  await expect(items).toHaveCount(20);
  await expect(items.first()).toHaveText('内容21');
  await items.last().click();
  await expect(page.locator('#clip-selected footer')).toContainText('截断');
  await page.getByRole('button', {name: '下一段'}).click();
  await expect(page.getByLabel('历史记录文本')).toHaveText('😀');
  await page.evaluate(() => window.dispatchEvent(new Event('test-picture')));
  await expect(page.getByLabel('当前剪贴板文本')).toContainText('不是文本');
  await expect(page.getByLabel('历史记录文本')).toHaveText('😀');
});
