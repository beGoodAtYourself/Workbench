import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const workspace = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export async function loopbackPort() {
  const listener = createServer();
  await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  return port;
}

export function textQaSource() {
  const selected = process.argv.slice(2).find(value => value.endsWith('.exe'));
  return path.resolve(workspace, selected ?? 'src-tauri/target/text-editor/qa/shiye-text-qa.exe');
}

export function inside(root, target) {
  const relative = path.relative(root, path.resolve(target));
  return !!relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

export async function command(program, args) {
  const child = spawn(program, args, {windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']});
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', value => {
    stdout += value;
  });
  child.stderr.on('data', value => {
    stderr += value;
  });
  const code = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', resolve);
  });
  if (code !== 0) {
    throw new Error(program + ' failed (' + code + '): ' + stderr);
  }
  return stdout.trim();
}

export async function runningTextQa(run = command) {
  const existing = await run('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    "@(Get-CimInstance Win32_Process -Filter \"Name='shiye-text-qa.exe'\" | Select-Object ProcessId,ExecutablePath) | ConvertTo-Json -Compress"
  ]);
  const instances = existing ? JSON.parse(existing) : [];
  if (Array.isArray(instances)) {
    return instances;
  }
  return instances ? [instances] : [];
}

// 唤醒后 WebView 可能已重建，每次调用时都获取当前页面。
export function createInvoker(getPage, {fallbackOnEmpty = false} = {}) {
  return async (command, args = {}) => {
    const result = await getPage().evaluate(async ([command, args, fallbackOnEmpty]) => {
      try {
        return {ok: true, value: await window.__TAURI_INTERNALS__.invoke(command, args)};
      } catch (error) {
        const message = fallbackOnEmpty ? (error?.message || String(error)) : (error?.message ?? String(error));
        return {ok: false, error: {code: error?.code, message}};
      }
    }, [command, args, fallbackOnEmpty]);
    if (!result.ok) {
      throw result.error;
    }
    return result.value;
  };
}

export async function waitForTextReady(invoke, expect) {
  await expect.poll(async () => {
    const status = await invoke('profile_text_status');
    return status.lifecycleReady && status.generation === status.confirmedGeneration;
  }, {timeout: 15000}).toBe(true);
}
