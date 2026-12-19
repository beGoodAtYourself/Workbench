// 仅对独立标识的测试构建、空白配置和本次生成的原件运行。
import {chromium, expect} from '@playwright/test';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir, mkdtemp, readFile, writeFile, rename, readdir} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

const exe = path.resolve(process.argv[2]);
const binary = await readFile(exe);
if (!binary.includes(Buffer.from('local.shiye.workbench.unifytreeqa'))) {
  throw new Error('测试必须使用独立标识 local.shiye.workbench.unifytreeqa。');
}

await mkdir('.qa', {recursive: true});
const data = await mkdtemp(path.resolve('.qa', 'unified-'));
const root = path.join(data, '笔记库');
const other = path.join(data, '另一个库');
const cross = await mkdtemp(path.join(tmpdir(), 'shiye-unified-'));
const original = path.join(cross, '计划.md');
const local = path.join(root, '计划.md');
const renamed = path.join(cross, '评审.md');
const hash = content => createHash('sha256').update(content).digest('hex');
const report = {executable: hash(binary), data, cross, passed: []};

for (const folder of [root, other, path.join(root, '项目', '子组')]) {
  await mkdir(folder, {recursive: true});
}
await writeFile(original, '# 原件');
await writeFile(path.join(cross, '冲突.md'), '请保留');
await writeFile(local, '# 本地\n\n[查看](项目/记录.md)');
await writeFile(path.join(root, '项目', '记录.md'), '# 记录');
await writeFile(path.join(root, '项目', '子组', '保留.md'), '# 子组');
await writeFile(path.join(root, '图片.dat'), '其他文件');
await writeFile(path.join(data, 'settings.json'), JSON.stringify({floating: false, shortcut: 'Control+Alt+F10'}));
const key = root.replaceAll('\\', '/').toLowerCase();
await mkdir(path.join(data, 'tree-order'));
await writeFile(path.join(data, 'tree-order', hash(key) + '.json'), JSON.stringify({
  version: 1, root: key, parents: {'': ['项目', '计划.md']}
}));

const socket = createServer();
await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
const port = socket.address().port;
await new Promise(resolve => socket.close(resolve));
const env = {
  ...process.env,
  SHIYE_DATA_DIR: data,
  SHIYE_TEXT_TEST_ROOT: data,
  WEBVIEW2_USER_DATA_FOLDER: path.join(data, 'webview'),
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=' + port
};
delete env.SHIYE_PROFILE;
let child;
let browser;
let page;
const row = id => page.locator('.tree-row[data-path="' + id + '"]');
const action = label => page.getByRole('button', {name: label, exact: true});
const invoke = (name, args = {}) => page.evaluate(([cmd, payload]) => window.__TAURI_INTERNALS__.invoke(cmd, payload), [name, args]);

async function start(...args) {
  child = spawn(exe, args, {env, windowsHide: true, stdio: 'ignore'});
  await attach();
}

async function attach() {
  for (let i = 0; i < 90; i++) {
    if (child.exitCode !== null) {
      throw new Error('隔离进程已退出 ' + child.exitCode);
    }
    try {
      browser = await chromium.connectOverCDP('http://127.0.0.1:' + port, {timeout: 1200});
      page = browser.contexts()[0].pages()[0];
      if (page) {
        break;
      }
    } catch {
      // 主窗口仍在初始化。
    }
    await delay(200);
  }
  page.setDefaultTimeout(8000);
  await expect(page.locator('#tree')).toBeVisible({timeout: 12000});
  await expect(page.locator('#app')).not.toHaveAttribute('inert', '');
}

async function stop() {
  if (child?.exitCode === null) {
    await page.locator('#settings').click();
    await page.locator('#settings-exit').click().catch(() => {});
    await expect.poll(() => child.exitCode, {timeout: 6000}).not.toBeNull();
  }
  await browser?.close().catch(() => {});
  browser = undefined;
  page = undefined;
}

async function passed(name) {
  console.log(name);
  report.passed.push(name);
  await writeFile(path.join(data, 'result.json'), JSON.stringify(report, null, 2));
}

async function selectRoot(root) {
  await invoke('set_workspace', {root});
  await page.reload();
  await expect(page.locator('#app')).not.toHaveAttribute('inert', '');
}

async function menu(item, label) {
  await item.click({button: 'right'});
  await page.locator('.context-menu').getByRole('button', {name: label, exact: true}).click();
}

async function move(item, group) {
  await menu(item, '移动到…');
  await action('进入文件夹 ' + group).click();
  await action('移到此目录').click();
  await action('移动笔记').click();
  await expect(page.locator('#app')).not.toHaveAttribute('inert', '');
}

async function renameNote(item, name) {
  await menu(item, '重命名');
  await page.getByLabel('名称', {exact: true}).fill(name);
  await expect(page.locator('dialog')).toContainText(name + '.md');
  await action('重命名').click();
  await expect(page.locator('#app')).not.toHaveAttribute('inert', '');
}

async function recycle(item, location, cancel = false) {
  await menu(item, '移至回收站');
  await expect(page.locator('dialog')).toContainText(location);
  await action(cancel ? '取消' : '移至回收站').click();
  await expect(page.locator('#app')).not.toHaveAttribute('inert', '');
}

try {
  await start(original);
  await action('添加到笔记').click();
  await expect(row('计划.md')).toHaveCount(1);
  await expect(action('添加到笔记')).toBeHidden();
  await stop();
  await start(original);
  await expect(row('计划.md')).toHaveCount(1);
  await page.locator('#new-folder').click();
  await page.getByLabel('名称', {exact: true}).fill('临时分组');
  await action('创建文件夹').click();
  await expect(row('临时分组')).toBeVisible();
  await move(row('计划.md'), '临时分组');
  await expect(row('临时分组/计划.md')).toBeVisible();
  await stop();
  await start();
  await expect(row('临时分组/计划.md')).toBeVisible();
  await passed('无库添加、新建分组、重启和重复打开只保留一条引用');
  await selectRoot(root);
  const pinned = page.locator('.tree-row').filter({hasText: path.basename(cross)});
  await expect(row('计划.md')).toHaveCount(2);
  await expect(pinned).toHaveCount(1);
  await page.screenshot({path: path.join(data, 'same-name.png')});
  const originalRow = () => page.locator('.tree-row[data-node^="external:"]');
  await expect(originalRow()).toHaveAttribute('title', original);
  const originals = async () => Promise.all([local, original].map(async file => [file, hash(await readFile(file))]));
  const before = await originals();
  await move(originalRow(), '项目');
  await move(row('计划.md'), '项目');
  await expect(row('项目/计划.md')).toHaveCount(2);
  await expect(row('项目/子组')).toBeVisible();
  await page.locator('#refresh').click();
  await stop();
  await start();
  await expect(row('项目/计划.md')).toHaveCount(2);
  expect(await originals()).toEqual(before);
  expect(await readFile(original, 'utf8')).toBe('# 原件');
  expect(await readFile(local, 'utf8')).toContain('# 本地');
  expect(await readdir(path.join(root, '项目'))).not.toContain('计划.md');
  await passed('旧版排序兼容、跨盘同名笔记共同归组、刷新不搬迁');
  await originalRow().click();
  await action('编辑模式').click();
  const localRow = page.locator('.tree-row[title]').filter({hasText: path.basename(root)});
  if (path.parse(original).root !== path.parse(local).root) {
    const editor = page.locator('.cm-content');
    await localRow.dragTo(editor, {targetPosition: {x: 140, y: 12}});
    await expect(page.locator('#toast')).toContainText('不同盘符');
    await expect(editor).toHaveText('# 原件');
    await expect(row('项目/计划.md')).toHaveCount(2);
    await passed('跨盘正文拖动明确提示，保留原文和分组');
  }
  await page.locator('.cm-content').fill('修改原件');
  await page.keyboard.press('Control+s');
  await expect.poll(() => readFile(original, 'utf8')).toBe('修改原件');
  await renameNote(originalRow(), '冲突');
  expect(await readFile(path.join(cross, '冲突.md'), 'utf8')).toBe('请保留');
  await renameNote(originalRow(), '评审');
  await expect(row('项目/评审.md')).toBeVisible();
  await page.locator('.cm-content').fill('改名后保存');
  await page.keyboard.press('Control+s');
  await expect.poll(() => readFile(renamed, 'utf8')).toBe('改名后保存');
  await recycle(row('项目/评审.md'), renamed, true);
  await stop();
  await start();
  await expect(row('项目/评审.md')).toBeVisible();
  await expect(page.locator('.cm-content')).toContainText('改名后保存');
  await passed('单文件授权原件保存、同名拒绝、改名、删除取消及重启恢复');
  await row('项目/计划.md').click();
  await page.getByRole('link', {name: '查看'}).click();
  await expect(page.locator('.note-pane')).toHaveCount(2);
  for (const pane of await page.locator('.note-pane').all()) {
    await pane.getByRole('button', {name: '编辑模式'}).click();
    await pane.locator('.cm-content').press('Control+End');
    await page.keyboard.insertText('双窗格');
  }
  await expect(page.locator('.save-state')).toHaveText(['已保存到本地', '已保存到本地']);
  await expect.poll(() => readFile(local, 'utf8')).toContain('双窗格');
  await expect.poll(() => readFile(path.join(root, '项目', '记录.md'), 'utf8')).toContain('双窗格');
  await menu(row('项目'), '移除分组');
  await action('移除分组').click();
  await expect(row('子组')).toBeVisible();
  await expect(row('评审.md')).toBeVisible();
  await expect(row('计划.md')).toBeVisible();
  await passed('双窗格保存、移除分组提升直属项并保留子分组');
  const started = performance.now();
  const closed = page.waitForEvent('close', {timeout: 75000});
  await page.locator('#hide').click();
  await closed;
  report.idleMs = Math.round(performance.now() - started);
  expect(report.idleMs).toBeGreaterThanOrEqual(59000);
  expect(child.exitCode).toBeNull();
  await browser.close().catch(() => {});
  page = undefined;
  const wake = spawn(exe, [], {env, windowsHide: true, stdio: 'ignore'});
  await attach();
  await expect.poll(() => wake.exitCode).toBe(0);
  expect(child.exitCode).toBeNull();
  await expect(row('项目')).toHaveCount(0);
  await expect(row('子组')).toBeVisible();
  await expect(page.locator('.cm-content')).toHaveCount(2);
  await passed('隐藏满 60 秒自动卸载主窗口，二次唤起恢复布局');
  await selectRoot(other);
  await expect(row('评审.md')).toBeVisible();
  await expect(row('计划.md')).toHaveCount(0);
  await selectRoot(root);
  await expect(row('项目')).toHaveCount(0);
  await expect(row('计划.md')).toBeVisible();
  await passed('切库保留引用，返回原库恢复分组调整');
  await renameNote(row('计划.md'), '本地改名');
  const localNext = path.join(root, '本地改名.md');
  await expect(row('本地改名.md')).toBeVisible();
  await menu(row('本地改名.md'), '移至回收站');
  await expect(page.locator('dialog')).toContainText(localNext);
  await rename(localNext, local);
  await writeFile(localNext, '替换后的保护文件');
  await action('移至回收站').click();
  await expect(page.locator('#toast')).toContainText('变化');
  expect(await readFile(localNext, 'utf8')).toBe('替换后的保护文件');
  await page.locator('#refresh').click();
  await expect(row('计划.md')).toBeVisible();
  await passed('库内改名及回收确认期间的目标替换保护');
  await recycle(row('计划.md'), local);
  await expect(row('计划.md')).toHaveCount(0);
  await recycle(row('评审.md'), renamed);
  await expect(row('评审.md')).toHaveCount(0);
  expect(await readdir(cross)).not.toContain('评审.md');
  expect(await readdir(root)).not.toContain('计划.md');
  expect(await readFile(path.join(root, '图片.dat'), 'utf8')).toBe('其他文件');
  expect(await readFile(path.join(root, '项目', '子组', '保留.md'), 'utf8')).toBe('# 子组');
  await stop();
  await start();
  await expect(row('本地改名.md')).toBeVisible();
  await expect(row('评审.md')).toHaveCount(0);
  await expect(row('计划.md')).toHaveCount(0);
  await passed('两种原件均由系统回收，重启不重建，其他文件不变');
} catch (error) {
  console.log(data);
  if (page && !page.isClosed()) {
    await page.screenshot({path: path.join(data, 'failure.png')}).catch(() => {});
    console.log(await page.locator('body').innerText().catch(() => ''));
  }
  throw error;
} finally {
  await stop().catch(() => {
    if (child?.exitCode === null) {
      child.kill();
    }
  });
}
