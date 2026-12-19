import {expect, test, type Page} from '@playwright/test';

async function addMarkdown(page: Page, name: string, content: string | Buffer, menu = false) {
  const selection = page.waitForEvent('filechooser');
  if (menu) {
    await page.locator('.context-menu').getByRole('button', {name: '添加笔记', exact: true}).click();
  } else {
    await page.getByRole('button', {name: '添加笔记', exact: true}).click();
  }
  const chooser = await selection;
  expect(chooser.isMultiple()).toBe(false);
  await chooser.setFiles({
    name,
    mimeType: 'text/markdown',
    buffer: typeof content === 'string' ? Buffer.from(content) : content,
  });
  await expect(page.locator('#app')).not.toHaveAttribute('inert', '');
}

test.beforeEach(async ({page}) => {
  await page.goto('/');
  await expect(page.locator('.note-pane')).toHaveCount(1);
});

test('添加的原件在笔记树内，重启后显示原件修改，移除不删除原件', async ({page}) => {
  await addMarkdown(page, '外部笔记.md', '\uFEFF# 标题\r\n\r\n保留中文正文\r\n');
  const entry = page.locator('.tree-row[data-path="外部笔记.md"]');
  await expect(entry).toBeVisible();
  await expect(entry).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.article')).toContainText('保留中文正文');
  await expect(page.locator('.note-title strong')).toHaveText('外部笔记');
  await expect(page.locator('#external-notes')).toHaveCount(0);
  await page.getByRole('button', {name: '编辑模式', exact: true}).click();
  await page.locator('.cm-content').fill('更新原件');
  await page.keyboard.press('Control+s');
  const original = () => page.evaluate(() => localStorage.getItem('shiye-demo-external:demo/外部笔记.md'));
  await expect.poll(original).toBe('更新原件');
  await page.reload();
  await expect(entry).toBeVisible();
  await expect(page.locator('.note-content')).toContainText('更新原件');
  await entry.click({button: 'right'});
  await page.getByRole('button', {name: '从树中移除'}).click();
  await expect(entry).toHaveCount(0);
  expect(await original()).toBe('更新原件');
  await page.reload();
  await expect(entry).toHaveCount(0);
});

test('右键和更多操作添加同名笔记时库内文件不变，重复添加不产生副本', async ({page}) => {
  await page.locator('.tree-row[data-path="灵感"]').click({button: 'right'});
  await addMarkdown(page, '灵感收集.md', '# 外部正文', true);
  await expect(page.locator('.article')).toContainText('外部正文');
  await page.locator('#more').click();
  await addMarkdown(page, '灵感收集.md', '# 外部正文', true);
  const pair = page.locator('.tree-row[data-path="灵感/灵感收集.md"]');
  await expect(pair).toHaveCount(2);
  await expect(pair.locator('.note-location')).toHaveCount(2);
  await pair.filter({hasText: '演示笔记'}).click();
  await expect(page.locator('.article')).toContainText('零散的想法');
  await expect(page.locator('#tree')).not.toContainText('(1)');
});

test('文件移走时显示路径，保留当前窗格和原引用', async ({page}) => {
  await addMarkdown(page, '失效.md', '# 外部原稿');
  await expect(page.locator('.article')).toContainText('外部原稿');
  await page.locator('.tree-row[data-path="欢迎使用拾页.md"]').click();
  await expect(page.locator('.article')).toContainText('给思绪');
  await page.evaluate(() => localStorage.removeItem('shiye-demo-external:demo/失效.md'));
  const reference = page.locator('.tree-row[data-path="失效.md"]');
  await reference.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('文件不存在');
  await expect(dialog).toContainText('失效.md');
  await dialog.getByRole('button', {name: '关闭'}).click();
  await expect(page.locator('.article')).toContainText('给思绪');
  await expect(reference).toBeVisible();
});

test('cancelling selection keeps the note and releases the busy state', async ({page}) => {
  const before = await page.locator('.article').textContent();
  const selection = page.waitForEvent('filechooser');
  await page.locator('#import-markdown').click();
  await selection;
  await expect(page.locator('#app')).toHaveAttribute('inert', '');
  await page.locator('input[type="file"]').dispatchEvent('cancel');
  await expect(page.locator('#app')).not.toHaveAttribute('inert', '');
  await expect(page.locator('input[type="file"]')).toHaveCount(0);
  expect(await page.locator('.article').textContent()).toBe(before);
  await page.locator('#new-note').click();
  await expect(page.getByRole('button', {name: '创建笔记', exact: true})).toBeVisible();
});

test('rejects unsupported extensions and invalid UTF-8 without adding files', async ({page}) => {
  const before = await page.locator('.article').textContent();
  await addMarkdown(page, '错误.txt', '正文');
  await expect(page.locator('#toast')).toContainText('请选择 Markdown');
  await addMarkdown(page, '乱码.md', Buffer.from([0xff, 0xfe, 0x00]));
  await expect(page.locator('#toast')).toContainText('不是有效 UTF-8');
  await expect(page.locator('.tree-row[data-path="乱码.md"]')).toHaveCount(0);
  expect(await page.locator('.article').textContent()).toBe(before);
});

test('saves current edits before opening an imported note', async ({page}) => {
  await page.getByRole('button', {name: '编辑模式', exact: true}).click();
  await page.locator('.cm-content').fill('导入前的未保存修改');
  await addMarkdown(page, '后续笔记.md', '# 新页面');
  await expect(page.locator('.article')).toContainText('新页面');
  await page.locator('.tree-row[data-path="欢迎使用拾页.md"]').click();
  await expect(page.locator('.article')).toContainText('导入前的未保存修改');
});

test('没有配置笔记库也能添加笔记并恢复', async ({page}) => {
  await page.goto('/?empty=1');
  await addMarkdown(page, '独立.MD', '# 无需选库');
  await expect(page.locator('.article')).toContainText('无需选库');
  await page.reload();
  await expect(page.locator('.article')).toContainText('无需选库');
  await expect(page.locator('#root-status')).toContainText('尚未选择');
});

test('未选库时在分组中新建和添加，删除分组后原件与编辑窗格都保留', async ({page}) => {
  await page.goto('/?empty=1');
  await page.locator('#new-folder').click();
  await page.getByLabel('名称', {exact: true}).fill('本周');
  await page.getByRole('button', {name: '创建文件夹', exact: true}).click();
  const group = page.locator('#tree .tree-row[data-path="本周"]');
  await expect(group).toBeVisible();
  await page.locator('#new-note').click();
  await page.getByLabel('名称', {exact: true}).fill('计划');
  await page.getByRole('button', {name: '创建笔记', exact: true}).click();
  await expect(page.locator('#tree .tree-row[data-path="本周/计划.md"]')).toBeVisible();
  await page.locator('.cm-content').fill('本周计划');
  await addMarkdown(page, '总结.md', '已完成');
  await expect(page.locator('#tree .tree-row[data-path="本周/总结.md"]')).toBeVisible();
  await page.reload();
  await expect(page.locator('.article')).toContainText('已完成');
  await group.click();
  await page.locator('#tree').press('Delete');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', {name: '移除分组', exact: true}).click();
  await expect(group).toHaveCount(0);
  await expect(page.locator('.article')).toContainText('已完成');
  await page.reload();
  await expect(page.locator('#tree .tree-row[data-path="总结.md"]')).toBeVisible();
  await page.locator('#tree .tree-row[data-path="计划.md"]').click();
  await expect(page.locator('.note-content')).toContainText('本周计划');
  await expect(group).toHaveCount(0);
});
