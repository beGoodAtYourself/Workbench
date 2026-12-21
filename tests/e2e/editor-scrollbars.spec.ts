import {expect, test, type Locator, type Page} from '@playwright/test';

// 保留真实浏览器滚动条，便于用鼠标直接抓取滑块。
test.use({launchOptions: {ignoreDefaultArgs: ['--hide-scrollbars']}});

const lines = Array.from({length: 120}, (_, index) => `第 ${index + 1} 行`);
const longNote = ['# 笔记开头', '[打开另一篇](使用指南.md)', ...lines, '## 笔记末尾'].join('\n\n');
const longText = ['文本开头', ...lines, '文本末尾'].join('\n');
const wideText = longText.split('\n').map(line => line + ' 很长的一行'.repeat(50)).join('\n');

async function openNotes(page: Page, first = longNote) {
  await page.addInitScript(files => {
    localStorage.setItem('shiye-demo-files', JSON.stringify(files));
  }, {'欢迎使用拾页.md': first, '使用指南.md': longNote});
  await page.goto('/');
  return page.locator('.note-pane').first();
}

async function newText(page: Page, text: string) {
  await page.getByRole('button', {name: '新建文本', exact: true}).click();
  const editor = page.locator('.text-pane.active .cm-content');
  await editor.fill(text);
  await editor.press('Control+Home');
  return editor;
}

function geometry(region: Locator) {
  return region.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const gutter = Math.round(rect.width) - el.clientWidth;
    return {
      top: el.scrollTop,
      left: el.scrollLeft,
      max: el.scrollHeight - el.clientHeight,
      gutter,
      x: rect.right - gutter / 2,
      y: rect.top,
      height: el.clientHeight
    };
  });
}

async function dragThumb(region: Locator, other?: Locator) {
  const {mouse} = region.page();
  await expect.poll(async () => (await geometry(region)).gutter).toBeGreaterThanOrEqual(12);
  const {x, y, height, left} = await geometry(region);
  const otherTop = other && (await geometry(other)).top;
  const middle = y + height / 2;

  // 从顶部滑块内部按下，在松手前检查中间位置及两个边界。
  await mouse.move(x, y + 10);
  await mouse.down();
  try {
    await mouse.move(x, middle, {steps: 6});
    await expect.poll(async () => {
      const {top, max} = await geometry(region);
      return top > max / 4 && top < 3 * max / 4;
    }).toBe(true);
    if (other) {
      expect((await geometry(other)).top).toBe(otherTop);
    }

    await mouse.move(x, y + height - 1, {steps: 5});
    await expect(region.getByText(/末尾/)).toBeInViewport();
    await expect.poll(async () => {
      const {max, top} = await geometry(region);
      return max - top;
    }).toBeLessThanOrEqual(1);
    await mouse.move(x, y, {steps: 6});
    await expect.poll(() => geometry(region)).toMatchObject({top: 0, left});
    await expect(region.getByText(/开头/)).toBeInViewport();
    await mouse.move(x, middle);
    await expect.poll(async () => (await geometry(region)).top).toBeGreaterThan(0);
  } finally {
    await mouse.up();
  }

  const stopped = (await geometry(region)).top;
  await mouse.move(x, y + 10, {steps: 4});
  expect(await geometry(region)).toMatchObject({top: stopped, left});
  return stopped;
}

// 虚拟化编辑器可能已卸载选中行，使用编辑器的复制事件核对实际选区。
function selection(content: Locator) {
  return content.evaluate(el => {
    const data = new DataTransfer();
    el.dispatchEvent(new ClipboardEvent('copy', {clipboardData: data, bubbles: true, cancelable: true}));
    return data.getData('text/plain');
  });
}

test('笔记显示和编辑窗格可独立拖到首尾，保留工具栏和编辑选区', async ({page}) => {
  await page.setViewportSize({width: 1000, height: 800});
  const first = await openNotes(page);
  await first.getByRole('link', {name: '打开另一篇'}).click();
  const second = page.locator('.note-pane').nth(1);
  await second.getByRole('button', {name: '编辑模式'}).click();
  const preview = first.locator('.article');
  const editor = second.locator('.cm-scroller');
  const content = editor.locator('.cm-content');
  await content.press('Control+Home');
  await content.press('Shift+ArrowRight');
  const toolbar = second.locator('.format-toolbar');
  const position = await toolbar.boundingBox();

  const previewTop = await dragThumb(preview, editor);
  const editorTop = await dragThumb(editor, preview);
  expect(await toolbar.boundingBox()).toEqual(position);
  expect(await geometry(second.locator('.editor-host'))).toMatchObject({max: 0, gutter: 0});
  expect(await selection(content)).toBe('#');
  await expect(second.locator('.save-state')).toHaveText('已保存到本地');

  await page.locator('#nav-text').click();
  await expect(editor).toHaveCount(0);
  await page.locator('#nav-notes').click();
  await expect.poll(async () => (await geometry(preview)).top).toBe(previewTop);
  await expect.poll(async () => (await geometry(editor)).top).toBe(editorTop);
  await content.focus();
  expect(await selection(content)).toBe('#');

  await second.getByRole('button', {name: '显示模式'}).click();
  const article = second.locator('.article');
  await expect(article).toHaveText((await preview.textContent())!);
  await expect(editor).toHaveCount(0);
  await article.hover();
  await page.mouse.wheel(0, -10000);
  await expect.poll(async () => (await geometry(article)).top).toBe(0);
  await second.getByRole('button', {name: '编辑模式'}).click();
  await expect(editor.getByText(/笔记开头/)).toBeInViewport();
});

test('短笔记随窗口高度显示或收起滚动条，滚轮和标题链接仍可定位', async ({page}) => {
  const note = ['[到末尾](使用指南.md#笔记末尾)', ...lines.slice(0, 7)].join('\n\n');
  const pane = await openNotes(page, note);
  const article = pane.locator('.article');
  await expect.poll(() => geometry(article)).toMatchObject({max: 0, gutter: 0});
  await page.setViewportSize({width: 1100, height: 480});
  await expect.poll(async () => (await geometry(article)).gutter).toBeGreaterThan(0);
  await article.hover();
  await page.mouse.wheel(0, 55);
  await expect.poll(async () => (await geometry(article)).top).toBeGreaterThan(0);
  await article.getByRole('link').click();
  const target = page.locator('.note-pane').nth(1);
  await expect(target.getByRole('heading', {name: '笔记末尾'})).toBeInViewport();
  await target.getByRole('button', {name: '关闭右窗格'}).click();
  await page.setViewportSize({width: 1100, height: 900});
  await expect.poll(() => geometry(article)).toMatchObject({top: 0, max: 0, gutter: 0});
  await pane.getByRole('button', {name: '编辑模式'}).click();
  await expect.poll(() => geometry(pane.locator('.cm-scroller'))).toMatchObject({max: 0, gutter: 0});
});

test('文本双视图保留选区、保存状态和各自的拖动位置，短标签无竖条', async ({page}) => {
  await page.goto('/?empty');
  await page.locator('#nav-text').click();
  await newText(page, longText);
  await newText(page, '短文本');
  const saved = await newText(page, longText);
  await saved.press('Control+s');
  await expect(page.locator('.text-document-state')).toHaveText('已保存到示例数据');
  const original = await page.evaluate(() => localStorage.getItem('shiye-demo-text-files-v1'));
  await page.getByRole('button', {name: '双视图'}).click();
  const panes = page.locator('.text-pane');
  const left = panes.first().locator('.cm-scroller');
  const right = panes.nth(1).locator('.cm-scroller');
  const content = left.locator('.cm-content');
  const dirty = page.locator('.text-dirty-dot:visible');
  await expect(dirty).toHaveCount(2);
  const rightTop = await dragThumb(right, left);
  await content.press('Control+Home');
  await content.press('Shift+ArrowRight');
  const leftTop = await dragThumb(left, right);
  expect(await selection(content)).toBe('文');
  await expect(dirty).toHaveCount(2);
  await page.getByRole('tab', {name: /未命名 2$/}).click();
  await expect.poll(() => geometry(left)).toMatchObject({max: 0, gutter: 0});
  await page.getByRole('tab', {name: /另存文本/}).click();
  await expect.poll(async () => (await geometry(left)).top).toBe(leftTop);
  expect((await geometry(right)).top).toBe(rightTop);
  await expect(page.locator('.text-document-state')).toHaveText('已保存到示例数据');
  expect(await page.evaluate(() => localStorage.getItem('shiye-demo-text-files-v1'))).toBe(original);
});

test('竖向拖动保留横向位置，查找、跳转和自动换行更新可见范围', async ({page}) => {
  await page.goto('/?empty');
  await page.locator('#nav-text').click();
  const content = await newText(page, wideText);
  const editor = page.locator('.text-editor-host .cm-scroller');
  await editor.hover();
  await page.mouse.wheel(250, 0);
  await expect.poll(async () => (await geometry(editor)).left).toBeGreaterThan(0);
  await dragThumb(editor);
  expect(await geometry(page.locator('.text-editor-host'))).toMatchObject({max: 0, gutter: 0});

  await content.press('Control+g');
  const dialog = page.getByRole('dialog', {name: '跳转行列'});
  await dialog.locator('[name="line"]').fill('1');
  await dialog.locator('[name="column"]').fill('1');
  await dialog.getByRole('button', {name: '跳转', exact: true}).click();
  await expect(editor.getByText(/文本开头/)).toBeInViewport();
  await content.press('Control+f');
  await page.getByLabel('查找内容', {exact: true}).fill('文本末尾');
  await page.getByRole('button', {name: '下一个匹配'}).click();
  await expect(editor.locator('.text-search-match')).toBeInViewport();
  await page.getByRole('button', {name: '关闭查找'}).click();
  await content.press('Control+a');
  await page.keyboard.insertText(wideText.split('\n').slice(0, 14).join('\n'));
  await expect.poll(() => geometry(editor)).toMatchObject({max: 0, gutter: 0});
  const wrap = page.getByRole('button', {name: '自动换行'});
  await wrap.click();
  await expect.poll(async () => (await geometry(editor)).gutter).toBeGreaterThan(0);
  await wrap.click();
  await expect.poll(() => geometry(editor)).toMatchObject({max: 0, gutter: 0});
});
