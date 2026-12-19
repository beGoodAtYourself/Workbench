// Text-editor delivery installer QA; shares the audited startupqa identity and lifecycle hooks.
// Never executes the formal installer or formal application.
// Runs only the installed startupqa payload with isolated app data and synthetic files.
// 用法为 node scripts/text-installer-native.mjs [验收安装包路径]
import assert from 'node:assert/strict';
import {chromium, expect} from '@playwright/test';
import {createServer} from 'node:net';
import {spawn} from 'node:child_process';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {runInstallerQa} from './installer-qa.mjs';

async function installedApp(directory, {fixture, appName, report, check}) {
  const data=path.join(fixture,'app-data'),files=path.join(fixture,'files');
  await mkdir(data,{recursive:true});await mkdir(files,{recursive:true});
  const oldNote=path.join(files,'旧配置.md'),original=path.join(files,'安装验证.txt');
  await writeFile(oldNote,'# legacy note\n');await writeFile(original,'installed original\n');
  await writeFile(path.join(data,'settings.json'),JSON.stringify({root:files,shortcut:'Control+Alt+F10',floating:false,session:{module:'notes',panes:[{path:'旧配置.md',mode:'edit',cursor:0,scroll:0}],expanded:[]}}));
  const server=createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const port=server.address().port;await new Promise(resolve=>server.close(resolve));
  const env={...process.env,SHIYE_DATA_DIR:data,SHIYE_PROFILE:'1',SHIYE_TEXT_TEST_ROOT:files,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-port='+port};
  delete env.SHIYE_AUTOSTART_QA;
  let owner,browser,page;
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  async function connect(){for(let attempt=0;attempt<100;attempt++){if(owner.exitCode!==null)throw new Error('Installed QA exited unexpectedly');try{browser=await chromium.connectOverCDP('http://127.0.0.1:'+port,{timeout:1000});page=browser.contexts()[0].pages()[0];if(page){page.setDefaultTimeout(12000);await page.locator('#nav-text').waitFor();return;}}catch{}await wait(100);}throw new Error('Installed QA WebView unavailable');}
  async function invoke(command,args={}){return page.evaluate(([command,args])=>window.__TAURI_INTERNALS__.invoke(command,args),[command,args]);}
  async function ready(){await expect.poll(async()=>(await invoke('profile_text_status')).lifecycleReady).toBe(true);}
  async function exit(){await ready();await invoke('exit_app').catch(()=>{});await expect.poll(()=>owner.exitCode).toBe(0);await browser.close().catch(()=>{});browser=null;}
  try{
    owner=spawn(path.join(directory,appName),[],{env,windowsHide:true,stdio:'ignore'});await connect();
    await expect(page.locator('.cm-content')).toContainText('legacy note');
    await page.locator('#nav-text').click();await invoke('profile_text_queue_open',{paths:[original]});await page.getByRole('button',{name:'打开文本文件',exact:true}).click();
    await page.locator('.text-pane .cm-content').fill('installed explicit save\n');await page.getByRole('button',{name:'保存文本',exact:true}).click();await expect(page.locator('.text-document-state')).toContainText('已保存到原文件');assert.equal(await readFile(original,'utf8'),'installed explicit save\n');
    await page.getByRole('button',{name:'新建文本',exact:true}).click();await page.locator('.text-pane .cm-content').fill('installed unsaved draft 中文 😊');await exit();
    owner=spawn(path.join(directory,appName),[],{env,windowsHide:true,stdio:'ignore'});await connect();await expect(page.locator('.text-pane .cm-content')).toContainText('installed unsaved draft 中文 😊');
    await page.locator('#nav-notes').click();await expect(page.locator('.cm-content')).toContainText('legacy note');await exit();
    assert.equal(await readFile(oldNote,'utf8'),'# legacy note\n');assert.equal(await readFile(original,'utf8'),'installed explicit save\n');
    report.installedApp={data,files,legacyNote:oldNote,original,status:'passed',browserVersion:browser?.version?.()??'Recorded via actual WebView2 connection',offlineResources:'Local CSP release resources; text worker/language separately exercised by native performance and E2E.'};
    check('Installed release migrates legacy notes, saves synthetic text and restores an untitled draft after normal exit');
  }finally{if(owner?.exitCode===null)owner.kill();await browser?.close().catch(()=>{});}
}

await runInstallerQa(installedApp);
