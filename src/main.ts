import './style.css';
import {ClipboardPanel} from './clipboard';
import {missingDialog} from './external-notes';
import {diskLocation} from './note-tree';
import {repository,pickDirectory,subscribe,desktop} from './bridge';
import {Workbench,Document} from './model';
import {asFault, type Entry, type Fault, type FolderOrder, type Note, type NoteReference, type Settings} from './types';
import {ancestors, applyFolderOrder, groupLabel, itemOf, treeParent, virtual} from './folder-tree';
import {treeDrag,chooseFolderDestination,type FolderIntent} from './folder-interactions';
import {basename, externalNote, fileLink, key, parent, resolveLink, slug} from './paths';
import {preview,escape} from './markdown';
import {openSettings} from './autostart-settings';
import {TextWorkbench} from './text-model';
import {textRepository} from './text-bridge';
import type {TextOpenResult} from './text-types';

const TREE_ROW_HEIGHT = 34;
const MAX_EXPANDED_FOLDERS = 300;

const shapes:Record<string,string>={
 note:'M6 3h8l4 4v14H6z M14 3v5h4 M9 12h6 M9 16h6',
 folder:'M3 6h7l2 2h9v12H3z',
 import:'M12 3v12 M7 10l5 5 5-5 M4 15v6h16v-6',
 plus:'M12 5v14 M5 12h14',refresh:'M20 7v5h-5 M4 17v-5h5 M6 7a7 7 0 0 1 13 2 M18 17a7 7 0 0 1-13-2',
 edit:'m4 16 11-11 4 4-11 11H4z M13 7l4 4',eye:'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
 close:'m6 6 12 12 M18 6 6 18',clip:'M8 5H5v16h14V5h-3 M8 3h8v5H8z M8 12h8 M8 16h5',
 settings:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1z',
 hide: 'M5 12h14',
 chevron: 'm9 5 7 7-7 7',
 more: 'M5 12h1 M11 12h1 M17 12h1',
 split: 'M3 4h18v16H3z M12 4v16'
};
function icon(name:string){return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="'+(shapes[name]||shapes.note)+'"/></svg>';}
function button(id:string,label:string,image:string,cls='icon-button'){return '<button id="'+id+'" class="'+cls+'" title="'+label+'" aria-label="'+label+'">'+icon(image)+(cls.includes('text-button')?'<span>'+label+'</span>':'')+'</button>';}
const root=document.querySelector<HTMLElement>('#app')!;
root.inert=true;
let toastTimer:ReturnType<typeof setTimeout>|undefined;
function notify(message:string){let host=document.getElementById('toast');if(!host){host=document.createElement('div');host.id='toast';host.setAttribute('role','status');document.body.append(host);}host.textContent=message;host.classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>host!.classList.remove('visible'),5500);}
async function ask(title:string,message:string,value?:string,label='确定',original?:string):Promise<string|null>{
 const dialog=document.createElement('dialog');dialog.className='modal';
 dialog.innerHTML='<form method="dialog"><div class="modal-kicker">拾页 · 本地工作台</div><h2>'+escape(title)+'</h2><p>'+escape(message)+'</p>'+(value!==undefined?'<label class="field-label">名称<input name="value" autocomplete="off" value="'+escape(value)+'" required maxlength="240"></label>':'')+'<div class="modal-actions"><button value="cancel" formnovalidate class="secondary">取消</button><button value="confirm" class="primary">'+escape(label)+'</button></div></form>';
 document.body.append(dialog);dialog.showModal();const input=dialog.querySelector<HTMLInputElement>('input');input?.focus();input?.select();
 const description = dialog.querySelector('p')!;
 description.className = 'file-path';
 if (input && original) {
  const preview = () => {
   const value = input.value.trim();
   const next = original.replace(/[^\\/]+$/, () => /\.md$/i.test(value) ? value : value + '.md');
   description.textContent = message + '\n新路径：' + next;
  };
  input.addEventListener('input', preview);
  preview();
 }
 return new Promise(resolve=>dialog.addEventListener('close',()=>{const result=dialog.returnValue==='confirm'?(input?.value.trim()??'ok'):null;dialog.remove();resolve(result);},{once:true}));
}

async function main(){
 const repo=await repository();
 const textRepo=await textRepository();
 const textModel=new TextWorkbench(textRepo);
 let textUI:import('./text-workspace').TextWorkspace|undefined;
 let settings:Settings=await repo.settings();
 const model=new Workbench(repo,async message=>(await ask('打开较大的笔记',message,undefined,'继续加载'))!==null);
 let module:'notes'|'text'|'clipboard'=settings.session.module==='clipboard'?'clipboard':settings.session.module==='text'?'text':'notes';
 let selected:Entry|null=null;
 const expanded = new Set(settings.session.expanded.slice(0, MAX_EXPANDED_FOLDERS));
 const directories=new Map<string,Entry[]>();
 let rows:Array<Entry&{depth:number}>=[];
 let paneDisposers:Array<()=>void>=[];
 const editors=new Map<Document,ReturnType<typeof import('./editor').editor>>();
 let renderEpoch=0,hidden=false,treeEpoch=0;
 let lastRender:Promise<void>=Promise.resolve();
 let snapshotTimer:ReturnType<typeof setTimeout>|undefined;
 let refreshTimer:ReturnType<typeof setTimeout>|undefined;
 let switching=false;
 let folderOrder:FolderOrder={root:settings.root||'',revision:'',parents:{}};
 let indexedParents:FolderOrder['parents']|undefined,orderIndex=new Map<string,string[]>();
 function orderFor(path:string){if(indexedParents!==folderOrder.parents){indexedParents=folderOrder.parents;orderIndex=new Map(Object.entries(indexedParents).map(([path,order])=>[key(path),order]));}return orderIndex.get(key(path));}
 let drag:ReturnType<typeof treeDrag>|undefined;
 let operationTail:Promise<unknown>=Promise.resolve(),snapshotWarning='';
 const locations = new Map<string, string>();
 function rememberLocations(references?: readonly NoteReference[] | null) {
  for (const item of references ?? []) {
   locations.set(item.path, item.location);
  }
 }
 rememberLocations(settings.references);
 rememberLocations(settings.sessionNotes);
 const reporting = new Set<string>();
 let missingTail = Promise.resolve();

 function reportMissing(path: string) {
  const location = locations.get(path) ?? (externalNote(path) ? basename(path) : diskLocation(settings.root, path));
  if (reporting.has(location)) {
   return;
  }
  reporting.add(location);
  missingTail = missingTail.then(() => missingDialog(location)).finally(() => reporting.delete(location));
 }
 model.onMissing = reportMissing;

 function report(error: unknown, path?: string) {
  const fault = asFault(error);
  if (fault.code === 'missing') {
   if (path && (!reporting.size || !model.panes.some(doc => doc.error?.code === 'missing'))) {
    reportMissing(path);
   } else if (!reporting.size) {
    void missingDialog(fault.message.replace(/^文件不存在：/, ''));
   }
  } else if (fault.code !== 'cancelled') {
   notify(fault.message);
  }
 }

 function task(action: () => Promise<unknown>) {
  void action().catch(error => {
   const fault = asFault(error);
   if (fault.code !== 'missing' || !reporting.size) {
    notify(fault.message);
   }
  });
 }
 async function freeze<T>(action:()=>Promise<T>):Promise<T>{
  const previous=operationTail;let done!:()=>void;operationTail=new Promise<void>(resolve=>{done=resolve;});await previous;
  const inert=root.inert;root.inert=true;drag?.cancel();treeEpoch++;clearTimeout(refreshTimer);
  try{return await action();}finally{root.inert=inert;done();}
 }
 function checkpoint(){clearTimeout(snapshotTimer);snapshotTimer=setTimeout(()=>task(saveSession),350);}
 let snapshotTail:Promise<void>=Promise.resolve();
 let notesTail:Promise<void>=Promise.resolve();
 async function syncNotes(){const paths=model.records().map(record=>record.path);const write=notesTail.catch(()=>{}).then(()=>textRepo.notes(paths));notesTail=write;await write;}
 async function showText(){if(!textUI){const {TextWorkspace}=await import('./text-workspace');textUI=new TextWorkspace(document.getElementById('text-workspace')!,textModel,notify,!desktop);}textModel.resume();await textUI.show();}
 async function selectNote(path: string) {
  try {
   const owner = await textRepo.noteOwner(path);
   if (owner) {
    await switchModule('text');
    await textModel.activate(owner);
    notify('这份文件已在文本编辑中打开。');
    return;
   }
   if (module !== 'notes') {
    await switchModule('notes');
   }
   await model.select(path);
  } catch (error) {
   report(error, path);
  }
 }
 textModel.onNote=path=>task(()=>selectNote(path));
 async function saveSession() {
  const value = {
   module,
   panes: model.records(),
   expanded: [...expanded].slice(0, MAX_EXPANDED_FOLDERS)
  };
  const write = snapshotTail.catch(() => {}).then(() => repo.snapshot(value));
  snapshotTail = write;
  await write;
 }
 function disposePanes(){renderEpoch++;paneDisposers.forEach(dispose=>dispose());paneDisposers=[];editors.clear();}
 root.innerHTML='<header class="app-header"><div class="brand"><span class="brand-symbol">'+icon('note')+'</span><strong>拾页</strong><span class="brand-caption">个人工作台</span></div><nav class="navigation" aria-label="工作台模块"><button id="nav-notes">'+icon('note')+'笔记管理</button><button id="nav-text">'+icon('edit')+'文本编辑</button><button id="nav-clipboard">'+icon('clip')+'剪贴板</button></nav><div class="header-tools"><span class="local-badge"><i></i>'+(desktop?'只在本地':'浏览器预览 · 示例数据')+'</span>'+button('settings','设置','settings')+button('hide','隐藏工作台','hide')+'</div></header><div class="app-body"><aside class="sidebar"><div class="workspace-heading"><span class="eyebrow">我的空间</span>'+button('choose-root','选择笔记文件夹','folder')+'</div><button id="workspace-name" class="workspace-name"></button><div class="tree-toolbar">'+button('new-note','新建笔记','plus','primary text-button')+button('new-folder','新建文件夹','folder')+button('refresh','刷新文件列表','refresh')+button('more','更多文件操作','more')+'</div>'+button('import-markdown','添加笔记','import','secondary text-button import-markdown')+'<div class="section-label"><span>文件夹与笔记</span><span id="entry-count"></span></div><div id="tree" role="tree" aria-label="笔记文件树" tabindex="0"><div id="tree-space"></div></div><footer class="sidebar-footer"><span class="status-dot"></span><span id="root-status">选择本地文件夹</span></footer></aside><main class="main-area"><div id="workspace-bar"><span>'+icon('folder')+'<span id="breadcrumb">我的笔记</span></span><span class="reading-hint">'+icon('split')+'最多双分屏</span></div><div id="panes"></div><section id="clipboard" hidden></section><section id="text-workspace" hidden></section></main></div><footer class="app-footer"><span id="footer-message">把值得留下的事情，写在这里。</span><span><kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>Space</kbd> <span class="muted">随时调出</span></span></footer>';
 const tree=document.getElementById('tree')!;
 const folderStatus=document.createElement('div');folderStatus.className='folder-status';folderStatus.hidden=true;folderStatus.setAttribute('role','status');
 folderStatus.innerHTML='<span></span><button type="button">重试保存</button>';tree.after(folderStatus);
 folderStatus.querySelector('button')!.onclick=()=>task(()=>freeze(async()=>{
  folderOrder=await repo.retryFolderOrder(settings.root ?? '');snapshotWarning='';
  try{await saveSession();}catch(e){snapshotWarning='恢复记录未保存：'+asFault(e).message;}
  await refreshTree();
 }));
 function showFolderWarning(){const message=[folderOrder.warning,snapshotWarning].filter(Boolean).join(' ');folderStatus.hidden=!message;folderStatus.querySelector('span')!.textContent=message;}
 function showRootStatus() {
  const status = document.getElementById('root-status')!;
  if (folderOrder.unavailable) {
   status.textContent = '部分目录不可访问';
   return;
  }
  status.textContent = settings.root ? '本地文件夹 · 已连接' : '尚未选择笔记文件夹';
 }

 function updateShell(){
  refreshReferences();
  document.getElementById('nav-notes')!.classList.toggle('selected',module==='notes');
  document.getElementById('nav-text')!.classList.toggle('selected',module==='text');
  document.getElementById('nav-clipboard')!.classList.toggle('selected',module==='clipboard');
  document.querySelector('.sidebar')!.classList.toggle('muted-sidebar',module==='clipboard');
  (document.querySelector('.sidebar') as HTMLElement).hidden=module==='text';
  const name=document.getElementById('workspace-name')!;name.textContent=settings.root?basename(settings.root.replaceAll('\\','/')):'我的笔记';name.title=settings.root?settings.root+'\n点击返回笔记根目录':'返回笔记根目录';name.setAttribute('aria-label','返回笔记根目录');
  showRootStatus();
  document.getElementById('breadcrumb')!.textContent=module==='notes'?'我的笔记':module==='text'?'文本编辑':'剪贴板';
  document.getElementById('workspace-bar')!.hidden=module==='text';
  document.querySelector('.reading-hint')!.classList.toggle('invisible',module!=='notes');
  document.getElementById('panes')!.hidden=module!=='notes';
  document.getElementById('clipboard')!.hidden=module!=='clipboard';
  document.getElementById('text-workspace')!.hidden=module!=='text';
  document.querySelector('.app-footer>span:last-child')!.innerHTML=settings.shortcut.split('+').map(part=>'<kbd>'+escape(part.replace('Control','Ctrl'))+'</kbd>').join(' + ')+' <span class="muted">随时调出</span>';
 }

 function orderedEntries(path: string) {
  return applyFolderOrder(directories.get(path) ?? [], orderFor(path));
 }

 function flatten(){
  rows = [];
  const identities = new Set<string>();
  function visit(path: string, depth: number) {
   for (const entry of orderedEntries(path)) {
    if (entry.fileKey) {
     if (identities.has(entry.fileKey)) {
      continue;
     }
     identities.add(entry.fileKey);
    }
    rows.push({...entry, depth});
    if (entry.kind === 'folder' && expanded.has(entry.path)) {
     visit(entry.path, depth + 1);
    }
   }
  }
  visit('', 0);
  document.getElementById('entry-count')!.textContent=String(rows.filter(e=>e.kind==='note').length);renderTree();
 }
 function renderTree(){
  const rootSelected = !selected;
  const workspaceName = document.getElementById('workspace-name')!;
  workspaceName.classList.toggle('active',rootSelected);workspaceName.setAttribute('aria-pressed',String(rootSelected));
  const space = document.getElementById('tree-space')!;
  space.style.height = Math.max(rows.length * TREE_ROW_HEIGHT, 64) + 'px';
  if(!rows.length){space.innerHTML='<p class="tree-empty">文件夹还是空的<br>新建一篇笔记，开始记录。</p>';return;}
  const start = Math.max(0, Math.floor(tree.scrollTop / TREE_ROW_HEIGHT) - 6);
  const end = Math.min(rows.length, start + Math.ceil(tree.clientHeight / TREE_ROW_HEIGHT) + 14);
  space.innerHTML = rows.slice(start, end).map((entry, i) => {
   const active = selected !== null && key(selected.path) === key(entry.path);
   const folder = entry.kind === 'folder';
   const display = treePath(entry.path);
   const name = folder ? entry.name : entry.name.replace(/\.md$/i, '');
   const detail = entry.detail ? '<small class="note-location">' + escape(entry.detail) + '</small>' : '';
   const classes = 'tree-row' + (active ? ' active' : '') + (detail ? ' has-location' : '');
   return '<div class="' + classes + '" role="treeitem" aria-selected="' + active + '"' +
    (folder ? ' aria-expanded="' + expanded.has(entry.path) + '"' : '') +
    ' aria-level="' + (entry.depth + 1) + '" data-path="' + escape(display) +
    '" data-node="' + escape(entry.id ?? entry.path) + '" data-row="' + (start + i) +
    '" tabindex="-1" draggable="false" style="top:' + ((start + i) * TREE_ROW_HEIGHT) +
    'px;padding-left:' + (12 + entry.depth * 16) + 'px" title="' + escape(entry.location ?? display) +
    '"><span class="tree-chevron ' + (expanded.has(entry.path) ? 'expanded' : '') + '">' +
    (folder ? icon('chevron') : '') + '</span><span class="tree-file-icon ' + entry.kind + '">' +
    icon(folder ? 'folder' : 'note') + '</span><span class="tree-label">' + escape(name) + detail +
    '</span>' + (folder ? '' : '<span class="file-extension">md</span>') + '</div>';
  }).join('');
  drag?.paint();
 }
 async function refreshTree(){
  const epoch=++treeEpoch;
  try{
   const top=await repo.list('');if(epoch!==treeEpoch)return;directories.set('',top);
   for(const path of [...expanded]){try{const entries=await repo.list(path);if(epoch!==treeEpoch)return;directories.set(path,entries);}catch(e){if(epoch!==treeEpoch)return;if(asFault(e).code==='missing'){expanded.delete(path);directories.delete(path);}else notify('无法刷新“'+path+'”：'+asFault(e).message);}}
   const order=await repo.folderOrder();if(epoch!==treeEpoch)return;folderOrder=order;showFolderWarning();
   showRootStatus();
   flatten();
   if (selected) {
    const path = selected.path;
    selected = rows.find(entry => entry.path === path) ?? null;
   }
  }catch(e){if(epoch===treeEpoch){document.getElementById('root-status')!.textContent='文件夹不可访问';notify(asFault(e).message);}}
 }
 tree.addEventListener('scroll',renderTree,{passive:true});
 new ResizeObserver(renderTree).observe(tree);
 function rowAt(target:EventTarget|null){const row=(target as Element|null)?.closest<HTMLElement>('[data-row]');return row?rows[Number(row.dataset.row)]:undefined;}
 function selectRoot(){selected=null;document.querySelector('.context-menu')?.remove();renderTree();}

 function centerTreeRow(index: number) {
  if (index >= 0) {
   tree.scrollTop = Math.max(0, index * TREE_ROW_HEIGHT - tree.clientHeight / 2);
  }
  renderTree();
 }

 function expandAncestors(path: string): string | undefined {
  for (const parent of ancestors(folderOrder, path)) {
   if (!expanded.has(parent) && expanded.size >= MAX_EXPANDED_FOLDERS) {
    return parent;
   }
   expanded.add(parent);
  }
 }

 async function expandFolder(path: string, validDrag?: () => boolean) {
  if (expanded.size >= MAX_EXPANDED_FOLDERS) {
   if (!validDrag) {
    notify('已展开较多文件夹，请先折叠部分目录。');
   }
   return;
  }

  const epoch = treeEpoch;
  const current = validDrag
   ? () => validDrag() && epoch === treeEpoch
   : () => epoch === treeEpoch && !root.inert;
  const entries = await repo.list(path);
  if (!current()) {
   return;
  }
  const order = await repo.folderOrder();
  if (!current()) {
   return;
  }

  folderOrder = order;
  showFolderWarning();
  expanded.add(path);
  directories.set(path, entries);
  flatten();
  checkpoint();
 }

 function collapseFolder(path: string) {
  const inBranch = (id: string) => id === path || ancestors(folderOrder, id).includes(path);
  expanded.delete(path);
  for (const id of [...directories.keys()]) {
   if (inBranch(id)) {
    directories.delete(id);
   }
  }
  for (const id of [...expanded]) {
   if (inBranch(id)) {
    expanded.delete(id);
   }
  }
  flatten();
  checkpoint();
 }

 tree.addEventListener('click', event => {
  const entry = rowAt(event.target);
  if (!entry) {
   selectRoot();
   return;
  }
  selected = entry;
  renderTree();
  task(async () => {
   if (entry.kind === 'note') {
    await selectNote(entry.path);
   } else if (expanded.has(entry.path)) {
    collapseFolder(entry.path);
   } else {
    await expandFolder(entry.path);
   }
  });
 });
 drag=treeDrag({tree,layout:()=>folderOrder,workspace:document.getElementById('workspace-name')!,entryAt:rowAt,root:()=>settings.root,busy:()=>root.inert||hidden,render:renderTree,expanded:path=>expanded.has(path),
  expand: expandFolder,
  drop:intent=>task(()=>arrangeFolder(intent)),notify,
  note: (path, x, y) => {
   const target = document.elementFromPoint(x, y);
   const match = [...editors].find(([, editor]) => target && editor.view.dom.contains(target));
   if (!match) {
    notify('请将笔记拖入编辑模式中的正文区域。');
   } else {
    const [doc, view] = match;
    const source = doc.path;
    task(async () => {
     const [from, to] = await repo.linkPaths(source, path);
     if (editors.get(doc) === view && doc.path === source) {
      view.insertLink(fileLink(from, to), x, y);
     }
    });
   }
  }
 });
 tree.addEventListener('contextmenu',event=>{event.preventDefault();selected=rowAt(event.target)??null;renderTree();showMenu(event.clientX,event.clientY);});
 tree.addEventListener('keydown',event=>{
  if(event.key==='F2'){event.preventDefault();task(rename);}if(event.key==='Delete'){event.preventDefault();task(recycle);}
  if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
   event.preventDefault();
   let index = rows.findIndex(entry => selected && key(entry.path) === key(selected.path));
   if (event.key === 'Home') {
    index = 0;
   } else if (event.key === 'End') {
    index = rows.length - 1;
   } else {
    const step = event.key === 'ArrowDown' ? 1 : -1;
    index = Math.max(0, Math.min(rows.length - 1, index + step));
   }
   if (rows[index]) {
    selected = rows[index];
    centerTreeRow(index);
   }
  }
  if(event.key==='Enter'||event.key===' '){event.preventDefault();tree.querySelector<HTMLElement>('.tree-row.active')?.click();}
  if(event.key==='ContextMenu'||(event.shiftKey&&event.key==='F10')){event.preventDefault();const rect=tree.querySelector('.tree-row.active')?.getBoundingClientRect()||tree.getBoundingClientRect();showMenu(rect.left+15,rect.top+15);}
 });
 function active(doc: Document) {
  const index = model.panes.indexOf(doc);
  if (model.active !== index) {
   model.active = index;
   refreshReferences();
  }
  updateStatus();
 }
 function updateStatus(){
  model.panes.forEach((doc,index)=>{
   const pane=document.querySelector<HTMLElement>('.note-pane[data-index="'+index+'"]');if(!pane)return;
   pane.classList.toggle('active-pane',index===model.active);
   const label=doc.error?'保存需要处理':doc.saving?'正在保存…':doc.dirty?'未保存':'已保存到本地';
   const save=pane.querySelector<HTMLElement>('.save-state')!;save.textContent=label;save.classList.toggle('error',!!doc.error);save.title=doc.error?.message||'Ctrl + S 保存';
   pane.querySelector('.char-count')!.textContent=doc.text.length.toLocaleString()+' 字符';
   const error=pane.querySelector<HTMLElement>('.note-error')!;error.hidden=!doc.error;if(doc.error){error.querySelector('span')!.textContent=doc.error.message;}
  });
  renderTree();
 }
 async function renderPanes(){
  disposePanes();const epoch=renderEpoch;const container=document.getElementById('panes')!;container.replaceChildren();
  if(module!=='notes')return;
  container.classList.toggle('split',model.panes.length===2);
  if(!model.panes.length){
   container.innerHTML='<section class="empty-state"><div class="empty-illustration"><span>'+icon('note')+'</span><i>'+icon('plus')+'</i></div><p class="eyebrow">属于你的本地空间</p><h1>给思绪一个落脚点</h1><p>写下想法，连接笔记。<br>每一页，都保存在你自己的文件夹里。</p><button class="primary text-button" id="empty-action">'+icon(settings.root?'plus':'folder')+(settings.root?'新建第一篇笔记':'选择笔记文件夹')+'</button><div class="empty-details"><span>'+icon('note')+'Markdown 记录</span><span>'+icon('split')+'双分屏阅读</span></div></section>';
   document.getElementById('empty-action')!.onclick=()=>task(settings.root?()=>create(false):chooseRoot);return;
  }
  for(const [index,doc] of model.panes.entries()){
   const pane=document.createElement('section');pane.className='note-pane';pane.dataset.index=String(index);pane.setAttribute('aria-label',basename(doc.path)+' 窗格');
   const location = locations.get(doc.path);
   pane.innerHTML='<header class="note-header"><div class="note-title">'+icon('note')+'<div><strong>'+escape(basename(doc.path).replace(/\.md$/i,''))+'</strong><small>'+escape(location || parent(doc.path) || '我的笔记')+' <span> / Markdown</span></small></div></div><div class="note-actions"><div class="mode-switch"><button data-mode="preview" title="显示模式" aria-label="显示模式" class="'+(doc.mode==='preview'?'selected':'')+'">'+icon('eye')+'<span>显示</span></button><button data-mode="edit" title="编辑模式" aria-label="编辑模式" class="'+(doc.mode==='edit'?'selected':'')+'">'+icon('edit')+'<span>编辑</span></button></div>'+(index===1?'<button class="icon-button close-pane" aria-label="关闭右窗格" title="关闭右窗格">'+icon('close')+'</button>':'')+'</div></header><div class="note-error" hidden><span></span><button>处理</button></div><div class="note-content '+(doc.mode==='preview'?'article':'editor-host')+'"></div><footer class="note-footer"><button class="save-state"></button><span class="char-count"></span></footer>';
   container.append(pane);pane.addEventListener('pointerdown',()=>active(doc));
   pane.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach(b=>b.onclick=()=>{if(doc.mode!==b.dataset.mode){doc.mode=b.dataset.mode as 'edit'|'preview';active(doc);lastRender=renderPanes();checkpoint();}});
   pane.querySelector<HTMLElement>('.note-title')!.title = location ?? diskLocation(settings.root, doc.path);
   {
    const pin = document.createElement('button');
    pin.type = 'button';
    pin.className = 'pin-note';
    pin.title = '将原文件添加到笔记树';
    pin.setAttribute('aria-label', '添加到笔记');
    pin.innerHTML = icon('plus') + '<span>添加到笔记</span>';
    pin.hidden = referenced(doc.path);
    pin.onclick = () => task(() => pinNote(doc));
    pane.querySelector('.note-actions')!.prepend(pin);
   }
   pane.querySelector('.close-pane')?.addEventListener('click',()=>task(()=>model.closeRight()));
   pane.querySelector('.save-state')!.addEventListener('click',()=>task(()=>doc.error?repair(doc):model.flush(doc)));
   pane.querySelector('.note-error button')!.addEventListener('click',()=>task(()=>repair(doc)));
   const content=pane.querySelector<HTMLElement>('.note-content')!;
   if(doc.mode==='edit'){
    const {editor}=await import('./editor');if(epoch!==renderEpoch)return;
    const view=editor(content,doc,text=>model.edit(doc,text),href=>task(()=>openLink(doc,href)),()=>task(()=>model.flush(doc)),()=>active(doc));editors.set(doc,view);paneDisposers.push(()=>view.destroy());
   }else{
    const cleanup=preview(content,doc.text,doc.path,repo,href=>task(()=>openLink(doc,href)));
    content.scrollTop=doc.scroll;const onScroll=()=>{doc.scroll=content.scrollTop;};content.addEventListener('scroll',onScroll,{passive:true});
    paneDisposers.push(()=>{doc.scroll=content.scrollTop;content.removeEventListener('scroll',onScroll);cleanup();});
   }
  }
  updateStatus();
 }
 type LaunchFile =
  | {kind: 'markdown'; item: NoteReference}
  | {kind: 'text'; result: TextOpenResult}
  | {kind: 'error'; error: Fault};

 async function showLinkedText(opened: TextOpenResult) {
  const result = await textModel.openFiles(async () => opened);
  if (result.files.length) {
   await switchModule('text');
   textUI?.focus();
  }
  for (const error of result.errors) {
   notify(error.message);
  }
 }

 async function openLocalLink(doc: Document, target: string) {
  if (!desktop) {
   notify('请在桌面版打开本地文件链接。');
   return;
  }
  const next = await freeze(async () => {
   if (!model.panes.includes(doc)) {
    return null;
   }
   await model.flush(doc);
   await syncNotes();
   const {invoke} = await import('@tauri-apps/api/core');
   return invoke<LaunchFile | null>('open_local_link', {source: doc.path, target});
  });
  if (!next) {
   return;
  }
  if (next.kind === 'error') {
   report(next.error);
   return;
  }
  if (next.kind === 'text') {
   await showLinkedText(next.result);
   return;
  }
  const {path, location} = next.item;
  if (externalNote(path)) {
   locations.set(path, location);
  }
  return path;
 }

 async function openLink(doc: Document, href: string) {
  const destination = resolveLink(doc.path, href);
  if (destination.kind === 'external') {
   await repo.external(destination.url);
   return;
  }

  let path: string | undefined;
  try {
   path = destination.kind === 'local'
    ? await openLocalLink(doc, destination.target)
    : destination.path;
   if (!path) {
    return;
   }
   if (await textRepo.noteOwner(path)) {
    await selectNote(path);
    return;
   }
   await model.follow(doc, path);
   await lastRender;
   if (destination.kind === 'local') {
    await saveSession();
   }
  } catch (error) {
   report(error, path);
   return;
  }
  if (destination.fragment) {
   const target = model.panes.find(d => key(d.path) === key(path));
   if (!target) {
    return;
   }
   const index=model.panes.indexOf(target),pane=document.querySelector<HTMLElement>('.note-pane[data-index="'+index+'"]');
   if(target.mode==='edit'){
    let position=-1,offset=0;const counts=new Map<string,number>();
    for(const line of target.text.split('\n')){const heading=/^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);if(heading){const id=slug(heading[1]),n=counts.get(id)||0;counts.set(id,n+1);if(id+(n?'-'+n:'')===slug(destination.fragment)){position=offset;break;}}offset+=line.length+1;}
    if(position>=0)editors.get(target)?.goTo(position);else notify('笔记已打开，但没有找到链接中的标题。');
   }
   else{const heading=pane?.querySelector<HTMLElement>('[id="'+CSS.escape(destination.fragment)+'"]')||pane?.querySelector<HTMLElement>('[id="'+CSS.escape(slug(destination.fragment))+'"]');if(heading)heading.scrollIntoView({block:'start'});else notify('笔记已打开，但没有找到链接中的标题。');}
  }
 }
 async function repair(doc:Document){
  const dialog=document.createElement('dialog');dialog.className='modal';
  dialog.innerHTML='<form method="dialog"><div class="modal-kicker">保留你的修改</div><h2>处理保存问题</h2><p>'+escape(doc.error?.message||'这篇笔记尚未保存。')+'</p><div class="repair-options"><button value="retry">重试保存</button><button value="copy">另存本地副本</button><button value="reload">从磁盘重新载入</button></div><div class="modal-actions"><button value="cancel" class="secondary">取消</button></div></form>';
  document.body.append(dialog);dialog.showModal();const action=await new Promise<string>(resolve=>dialog.addEventListener('close',()=>{const value=dialog.returnValue;dialog.remove();resolve(value);},{once:true}));
  if(action==='retry')await model.flush(doc);
  if (action === 'reload' && await ask('重新载入磁盘内容', '这会丢弃当前窗格中尚未保存的修改。', undefined, '重新载入')) {
   await freeze(() => model.reload(doc)).catch(error => report(error, doc.path));
  }
  if(action==='copy'){
   if (externalNote(doc.path)) {
    await freeze(async () => {
     const target = await repo.saveNoteCopy(doc.text);
     if (!target) {
      return;
     }
     locations.set(target.path, target.location);
     const saved = await repo.read(target.path, true);
     doc.path = target.path;
     doc.version = saved.version;
     doc.savedRevision = doc.revision;
     doc.error = null;
     await syncNotes();
     await refreshTree();
     await renderPanes();
     checkpoint();
     notify('副本已保存到 ' + target.location);
    });
    return;
   }
   const name=await ask('另存本地副本','原文件保持不变，新文件创建在同一文件夹。',basename(doc.path).replace(/\.md$/i,'')+' - 副本','保存副本');if(!name)return;
   await freeze(async()=>{const path=await repo.create(parent(doc.path),name,false),empty=await repo.read(path);
    const revision=doc.revision,text=doc.text,version=await repo.save(path,text,empty.version);doc.path=path;doc.version=version;doc.savedRevision=revision;doc.error=null;
    await model.flush(doc);await refreshTree();lastRender=renderPanes();checkpoint();notify('副本已保存到本地。');});
  }
 }
 model.onChange = layout => {
  if (layout) {
   refreshReferences();
   lastRender = renderPanes();
   checkpoint();
   task(syncNotes);
  } else {
   updateStatus();
  }
 };
 function treePath(path: string): string {
  return [...ancestors(folderOrder, path), path].map(id => groupLabel(folderOrder, id)).join('/');
 }

 async function arrangeFolder(intent: FolderIntent) {
  const order = folderOrder;
  const source = rows.find(entry => entry.path === intent.source);
  if (intent.placement !== 'reset' && !source) {
   throw new Error('项目已改变，请刷新后重试。');
  }
  const label = source?.kind === 'note' ? '笔记' : '文件夹';
  const moving = source && treeParent(order, source.path) !== intent.parent;
  if (moving) {
   const target = [treePath(intent.parent), source.name].filter(Boolean).join('/');
   const info = '从：' + treePath(source.path) + '\n到：' + target +
    '\n\n只调整树中位置。原文件、相对链接和图片均保持不变。';
   if (!await ask('移动' + label, info, undefined, '移动' + label)) {
    return;
   }
  }
  await freeze(async () => {
   const result = await repo.arrangeFolder({...intent, root: order.root, revision: order.revision});
   folderOrder = result.order;
   let limited = false;
   if (source) {
    selected = source;
    const blocked = expandAncestors(source.path);
    if (blocked !== undefined) {
     selected = rows.find(entry => entry.path === blocked) ?? null;
     limited = true;
    }
   }
   await refreshTree();
   clearTimeout(snapshotTimer);
   snapshotWarning = '';
   try {
    await saveSession();
   } catch (error) {
    snapshotWarning = '恢复记录未保存：' + asFault(error).message;
   }
   showFolderWarning();
   centerTreeRow(rows.findIndex(entry => entry.path === selected?.path));
   if (limited) {
    notify('已定位可见的目标父目录，展开已达 300 个上限。');
   } else if (result.moved) {
    notify('已调整树中位置，原文件路径不变。');
   } else {
    notify(intent.placement === 'reset' ? '已恢复同级默认排序。' : label + '顺序已保存。');
   }
  });
 }

 async function moveFolder(target: Entry) {
  const workspace = settings.root;
  const destination = await chooseFolderDestination(folderOrder, target.path, async path => {
   const entries = await repo.list(path);
   if (settings.root !== workspace) {
    throw new Error('笔记库已改变。');
   }
   folderOrder = await repo.folderOrder();
   return entries;
  }, target.kind);
  if (destination !== null && settings.root === workspace) {
   await arrangeFolder({source: target.path, parent: destination, placement: 'inside'});
  }
 }

 async function stepFolder(target: Entry, step: number) {
  const group = treeParent(folderOrder, target.path);
  const siblings = (directories.get(group) ?? []).filter(entry => entry.kind === target.kind);
  const index = siblings.findIndex(entry => entry.path === target.path);
  const anchor = siblings[index + step];
  if (index >= 0 && anchor) {
   await arrangeFolder({
    source: target.path,
    parent: group,
    placement: step < 0 ? 'before' : 'after',
    anchor: anchor.path
   });
  }
 }
 async function chooseRoot() {
  await freeze(async () => {
   await model.flushAll();
   const path = await pickDirectory();
   if (!path) {
    return;
   }
   await model.flushAll();
   await textModel.checkpoint();
   clearTimeout(snapshotTimer);
   await snapshotTail.catch(() => {});
   const next = await repo.workspace(path);
   await model.clear();
   textUI?.hide();
   if (module === 'clipboard') {
    await clipboard.hide();
   }
   settings = next;
   locations.clear();
   rememberLocations(settings.references);
   folderOrder = {root: next.root || '', revision: '', parents: {}};
   snapshotWarning = '';
   expanded.clear();
   directories.clear();
   selected = null;
   module = 'notes';
   updateShell();
   await syncNotes();
   await refreshTree();
   await renderPanes();
   checkpoint();
  });
 }

 function selectedParent() {
  if (!selected) {
   return '';
  }
  return selected.kind === 'folder' ? selected.path : treeParent(folderOrder, selected.path);
 }

 function referenced(path: string) {
  if (!externalNote(path)) {
   return !itemOf(folderOrder, path)?.hidden;
  }
  return settings.references?.some(item => item.path === path) ?? false;
 }

 async function pinNote(doc: Document) {
  try {
   await freeze(async () => {
    if (!model.panes.includes(doc) || referenced(doc.path)) {
     return;
    }
    settings.references = await repo.setNoteReference(doc.path, true, selectedParent());
    await revealNote(doc.path);
    refreshReferences();
    notify('已添加到笔记树，重启后仍可打开。');
   });
  } catch (error) {
   report(error, doc.path);
  }
 }

 function refreshReferences() {
  for (const [index, doc] of model.panes.entries()) {
   const pin = document.querySelector<HTMLButtonElement>('.note-pane[data-index="' + index + '"] .pin-note');
   if (pin) {
    pin.hidden = referenced(doc.path);
   }
  }
 }

 async function revealNote(path: string) {
  folderOrder = await repo.folderOrder();
  if (expandAncestors(path) !== undefined) {
   notify('展开的目录已达上限，请折叠部分目录。');
   return;
  }
  selected = {path, name: basename(path), kind: 'note'};
  await refreshTree();
  const index = rows.findIndex(entry => key(entry.path) === key(path));
  if (index >= 0) {
   centerTreeRow(index);
  }
 }

 async function openOriginal(item: NoteReference, add: boolean) {
  const {path, location} = item;
  const destination = selectedParent();
  if (externalNote(path)) {
   locations.set(path, location);
  }
  try {
   const owner = await textRepo.noteOwner(path);
   let prepared: Document;
   if (owner) {
    const tab = textModel.documents.find(doc => doc.id === owner);
    if (!tab || tab.dirty || tab.error) {
     notify('该文件在文本编辑中有未处理的修改，请先保存或关闭对应标签。');
     return;
    }
    if (!await ask('转到笔记管理', '关闭现有文本标签并在笔记管理打开 ' + location + '？', undefined, '继续')) {
     return;
    }
    const {invoke} = await import('@tauri-apps/api/core');
    const read = (allowLarge: boolean) => invoke<Note>('prepare_note_transfer', {path, owner, allowLarge});
    try {
     prepared = new Document(await read(false));
    } catch (error) {
     const fault = asFault(error);
     if (fault.code !== 'large') {
      throw error;
     }
     if (!await ask('打开较大的笔记', fault.message, undefined, '继续加载')) {
      return;
     }
     prepared = new Document(await read(true));
    }
    await model.flushAll();
    await textModel.checkpoint();
    if (tab.dirty || !await textModel.close(owner)) {
     return;
    }
   } else {
    prepared = await freeze(() => model.load(path));
   }
   await switchModule('notes');
   if (module !== 'notes') {
    return;
   }
   await freeze(async () => {
    await model.select(path, undefined, prepared);
    const chosen = model.current()?.path ?? path;
    if (add && !referenced(chosen)) {
     settings.references = await repo.setNoteReference(chosen, true, destination);
     notify(desktop ? '已添加原文件，修改将保存到 ' + location : '浏览器仅模拟原文件，修改仅保存在示例中。');
    }
    if (referenced(chosen)) {
     await revealNote(chosen);
    } else {
     selected = null;
     renderTree();
    }
    refreshReferences();
    await saveSession();
   });
  } catch (error) {
   report(error, path);
  } finally {
   const visible = new Set(model.panes.map(doc => doc.path));
   for (const entry of settings.references ?? []) {
    visible.add(entry.path);
   }
   for (const id of locations.keys()) {
    if (!visible.has(id)) {
     locations.delete(id);
    }
   }
   await syncNotes();
  }
 }

 async function addMarkdown() {
  const selectedFile = await freeze(() => repo.pickMarkdown()).catch(error => {
   report(error);
   return null;
  });
  if (selectedFile) {
   await openOriginal(selectedFile, true);
  }
 }

 async function create(folder: boolean, inFolder = selectedParent()) {
  if (!folder && module !== 'notes') {
   await switchModule('notes');
  }
  if (!folder && !settings.root && desktop) {
   await freeze(async () => {
    const original = await repo.saveNoteCopy('', true);
    if (!original) {
     return;
    }
    locations.set(original.path, original.location);
    settings.references = await repo.setNoteReference(original.path, true, inFolder);
    await revealNote(original.path);
    await model.select(original.path, 'edit');
    checkpoint();
   });
   return;
  }
  const directory = virtual(inFolder) ? '' : inFolder;
  const actual = diskLocation(settings.root, directory);
  const message = folder
   ? '保存位置：' + (treePath(inFolder) || '笔记根目录') + '\n只创建分组，不创建磁盘目录。'
   : '保存位置：' + (actual || '浏览器示例');
  const name = await ask(folder ? '新建文件夹' : '新建笔记', message,
   folder ? '新建文件夹' : '未命名笔记', folder ? '创建文件夹' : '创建笔记');
  if (!name) {
   return;
  }
  await freeze(async () => {
   const path = await repo.create(inFolder, name, folder);
   if (externalNote(path)) {
    settings = await repo.settings();
    const item = settings.references?.find(ref => ref.path === path);
    if (item) {
     locations.set(path, item.location);
    }
   }
   if (inFolder && expanded.size < MAX_EXPANDED_FOLDERS) {
    expanded.add(inFolder);
   }
   if (folder && expanded.size < MAX_EXPANDED_FOLDERS) {
    expanded.add(path);
   }
   selected = {path, name, kind: folder ? 'folder' : 'note'};
   await refreshTree();
   if (!folder) {
    await model.select(path, 'edit');
   }
   checkpoint();
  });
 }

 async function removeFromTree(target: Entry) {
  await freeze(async () => {
   settings.references = await repo.setNoteReference(target.path, false);
   selected = null;
   await refreshTree();
   refreshReferences();
   checkpoint();
   notify('已从树中移除，原文件仍保留在原位置。');
  });
 }

 async function changeNote(target: Entry, deleting: boolean) {
  await freeze(async () => {
   clearTimeout(snapshotTimer);
   await snapshotTail.catch(() => {});
   const release = await model.beginFileOperation();
   try {
    const original = await repo.prepareNote(target.path);
    if (deleting) {
     const message = '确定将以下原文件移至系统回收站？\n' + original;
     if (!await ask('移至回收站', message, undefined, '移至回收站')) {
      return;
     }
     await repo.recycle(target.path);
     selected = null;
     model.remove(target.path);
    } else {
     const name = await ask('重命名', '原文件：' + original + '\n已有链接不会自动改写。',
      target.name, '重命名', original);
     if (!name) {
      return;
     }
     const path = await repo.rename(target.path, name);
     selected = {...target, path, name: basename(path)};
     if (externalNote(path)) {
      locations.set(path, original.replace(/[^\\/]+$/, () => basename(path)));
     }
     model.remap(target.path, path);
    }
    settings = await repo.settings();
    locations.delete(target.path);
    rememberLocations(settings.references);
    await refreshTree();
    refreshReferences();
    await syncNotes();
    await saveSession();
   } catch (error) {
    report(error, target.path);
   } finally {
    release();
   }
  });
 }

 async function rename() {
  const target = selected;
  if (!target) {
   notify('请先在笔记树中选择一个项目。');
   return;
  }
  if (target.kind === 'note') {
   return changeNote(target, false);
  }
  const name = await ask('重命名', '只更改分组名称，磁盘目录保持不变。', target.name, '重命名');
  if (name) {
   await freeze(async () => {
    await repo.rename(target.path, name);
    await refreshTree();
   });
  }
 }

 async function recycle() {
  const target = selected;
  if (!target) {
   notify('请先在笔记树中选择一个项目。');
   return;
  }
  if (target.kind === 'note') {
   return changeNote(target, true);
  }
  const message = '移除“' + target.name + '”后，直属笔记和子分组将回到上一级。原文件和磁盘目录都会保留。';
  if (await ask('移除分组', message, undefined, '移除分组')) {
   await freeze(async () => {
    await repo.recycle(target.path);
    expanded.delete(target.path);
    directories.delete(target.path);
    selected = null;
    await refreshTree();
    checkpoint();
   });
  }
 }
 function showMenu(x:number,y:number){
  const target=selected;
  document.querySelector('.context-menu')?.remove();
  const menu = document.createElement('div');
  menu.className = 'context-menu';
  menu.innerHTML = '<button data-action="note">新建笔记</button><button data-action="import">添加笔记</button><button data-action="folder">'+(target?.kind==='folder'?'新建子文件夹':'新建文件夹')+'</button>'+(target?.kind==='folder'?'<button data-action="sibling-folder">新建同级文件夹</button>':'')+'<hr><button data-action="rename"'+(!target?' disabled':'')+'>重命名</button><button data-action="delete" class="danger"'+(!target?' disabled':'')+'>' + (target?.kind === 'folder' ? '移除分组' : '移至回收站') + '</button>';
  if (target?.kind === 'note') {
   const remove = document.createElement('button');
   remove.textContent = '从树中移除';
   remove.title = '保留原文件和已打开的窗格';
   remove.onclick = () => task(() => removeFromTree(target));
   menu.querySelector('[data-action="delete"]')!.before(remove);
  }
  document.body.append(menu);
  menu.style.left=Math.max(4,Math.min(x,window.innerWidth-menu.offsetWidth-4))+'px';menu.style.top=Math.max(4,Math.min(y,window.innerHeight-menu.offsetHeight-4))+'px';
  if(target){
   const group = treeParent(folderOrder, target.path);
   const siblings = orderedEntries(group).filter(entry => entry.kind === target.kind);
   const index = siblings.findIndex(entry => key(entry.path) === key(target.path));
   const section=document.createElement('div');section.innerHTML='<hr><button data-action="up"'+(index<=0?' disabled':'')+'>上移</button><button data-action="down"'+(index<0||index>=siblings.length-1?' disabled':'')+'>下移</button><button data-action="move">移动到…</button><button data-action="reset-order">恢复同级默认排序</button>';menu.append(section);
   section.onclick=event=>{const action=(event.target as HTMLElement).dataset.action;if((event.target as HTMLButtonElement).disabled)return;if(action==='up')task(()=>stepFolder(target,-1));if(action==='down')task(()=>stepFolder(target,1));if(action==='move')task(()=>moveFolder(target));if(action==='reset-order')task(()=>arrangeFolder({source:'',parent:treeParent(folderOrder, target.path),placement:'reset'}));};
  }
  menu.style.top=Math.max(4,Math.min(y,window.innerHeight-menu.offsetHeight-4))+'px';menu.setAttribute('aria-label','文件操作');
  menu.addEventListener('keydown',event=>{const buttons=[...menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')],index=buttons.indexOf(document.activeElement as HTMLButtonElement);if(event.key==='Escape'){menu.remove();tree.focus();}if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();buttons[(index+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length]?.focus();}});
  menu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  menu.addEventListener('click', event => {
   const action = (event.target as HTMLElement).dataset.action;
   menu.remove();
   if (action === 'note') {
    task(() => create(false));
   }
   if (action === 'import') {
    task(addMarkdown);
   }
   if (action === 'folder') {
    task(() => create(true));
   }
   if (action === 'sibling-folder' && target) {
    task(() => create(true, treeParent(folderOrder, target.path)));
   }
   if (action === 'rename') {
    task(rename);
   }
   if (action === 'delete') {
    task(recycle);
   }
  });
  setTimeout(()=>document.addEventListener('pointerdown',event=>{if(!menu.contains(event.target as Node))menu.remove();},{once:true}),0);
 }
 const clipboard = new ClipboardPanel(repo, document.getElementById('clipboard')!);

 async function switchModule(next:'notes'|'text'|'clipboard'){
  if (textModel.opening) {
   notify('正在打开文本文件，请完成文件选择后再切换模块。');
   return;
  }
  if (switching || root.inert || next === module) {
   return;
  }
  switching = true;
  root.inert = true;
  const previous = module;
  try {
   await model.flushAll();
   await syncNotes();
   textUI?.hide();
   await textModel.suspend();
   await clipboard.hide();
   disposePanes();

   // 只在重新激活对应模块时刷新其文档。
   if (next === 'notes') {
    await model.refresh();
   } else if (next === 'text') {
    textModel.resume();
    await textModel.refresh();
   }
   module = next;
   updateShell();
   await showModule();
   await saveSession();
  } catch (error) {
   module = previous;
   updateShell();
   textModel.resume();
   await showModule();
   throw error;
  } finally {
   textModel.resume();
   switching = false;
   root.inert = false;
  }
 }

 async function showModule() {
  if (module === 'notes') {
   await renderPanes();
  } else if (module === 'text') {
   await showText();
  } else {
   await clipboard.show();
  }
 }

 async function hide(exit = false) {
  if (textModel.opening) {
   notify('正在打开文本文件，请完成文件选择后再隐藏或退出。');
   return;
  }
  if (switching || root.inert || document.querySelector('dialog[open]')) {
   return;
  }
  switching = true;
  root.inert = true;
  drag?.cancel();
  try {
   await model.flushAll();
   disposePanes();
   if (exit) {
    textUI?.hide();
   } else {
    textUI?.pause();
   }
   await textModel.suspend();
   await syncNotes();
   await saveSession();
   await clipboard.hide();
   hidden = true;
   if (exit) {
    await repo.exit();
   } else {
    await repo.hide();
   }
   if (!desktop) {
    hidden = false;
    root.inert = false;
    notify('桌面版会隐藏到悬浮入口。');
    await restored();
   }
  } catch (error) {
   hidden = false;
   textModel.resume();
   await showModule();
   throw error;
  } finally {
   switching = false;
   root.inert = false;
   if (!hidden && module === 'text') {
    textUI?.focus();
   }
  }
 }

 let windowActionTail = Promise.resolve();

 function queueWindowAction(action: () => Promise<void>) {
  windowActionTail = windowActionTail.then(action).catch(error => notify(asFault(error).message));
  return windowActionTail;
 }

 async function waitForFileOperation() {
  const busy = () => root.inert || textModel.opening || !!document.querySelector('dialog[open]');
  if (!busy()) {
   return;
  }

  await new Promise<void>(resolve => {
   const observer = new MutationObserver(() => {
    if (!busy()) {
     observer.disconnect();
     resolve();
    }
   });
   observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['inert', 'open', 'aria-busy']
   });
  });
 }

 async function openInTextWorkspace(open: () => Promise<TextOpenResult>) {
  await switchModule('text');
  const result = await open();
  if (result.errors.length) {
   notify(result.errors.map(error => error.message).join('；'));
  }
  textUI?.focus();
 }

 async function restored(){
  await waitForFileOperation();
  hidden = false;
  textModel.resume();
  if (module === 'text') {
   await textModel.refresh();
  } else if (module === 'notes') {
   await model.refresh();
  }
  await showModule();
  await refreshTree();
  await ready();
 }
 async function ready() {
  if (!desktop) {
   return;
  }

  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
  const {invoke} = await import('@tauri-apps/api/core');
  if (!await invoke<boolean>('frontend_ready')) {
   return;
  }
  while (true) {
   await waitForFileOperation();
   const next = await invoke<LaunchFile | null>('open_next_file');
   if (!next) {
    return;
   }
   if (next.kind === 'error') {
    report(next.error);
   } else if (next.kind === 'markdown') {
    await openOriginal(next.item, false);
   } else {
    await showLinkedText(next.result);
   }
  }
 }
 async function configure(){
  if(document.querySelector('dialog[open]'))return;
  settings=await repo.settings();
  if(document.querySelector('dialog[open]'))return;
  openSettings(repo,settings,{updated:next=>{settings=next;updateShell();},saved:notify,exit:()=>task(()=>hide(true)),folder:()=>task(chooseRoot)});
 }
 document.getElementById('nav-notes')!.onclick=()=>task(()=>switchModule('notes'));
 document.getElementById('nav-text')!.onclick=()=>task(()=>switchModule('text'));
 document.getElementById('nav-clipboard')!.onclick=()=>task(()=>switchModule('clipboard'));
 document.getElementById('choose-root')!.onclick=()=>task(chooseRoot);
 document.getElementById('workspace-name')!.onclick=()=>{selectRoot();};
 document.getElementById('new-note')!.onclick=()=>task(()=>create(false));
 document.getElementById('import-markdown')!.onclick = () => task(addMarkdown);
 document.getElementById('new-folder')!.onclick=()=>task(()=>create(true));
 async function refreshActiveModule(){if(module==='notes')await model.refresh();else if(module==='text')await textModel.refresh();}
 document.getElementById('refresh')!.onclick=()=>task(async()=>{await refreshTree();await refreshActiveModule();});
 document.getElementById('more')!.onclick=event=>showMenu((event.currentTarget as HTMLElement).getBoundingClientRect().left,160);
 document.getElementById('settings')!.onclick=()=>task(configure);
 document.getElementById('hide')!.onclick=()=>task(()=>hide());
 window.addEventListener('keydown',event=>{if(module==='notes'&&!event.defaultPrevented&&!document.querySelector('dialog[open]')&&event.ctrlKey&&event.key.toLowerCase()==='s'){event.preventDefault();const doc=model.current();if(doc)task(()=>model.flush(doc));}});
 const refresh=()=>{clearTimeout(refreshTimer);refreshTimer=setTimeout(()=>{if(!hidden&&!root.inert&&!drag?.active&&!document.querySelector('dialog[open]'))task(async()=>{await refreshActiveModule();await refreshTree();});},250);};
 await subscribe('refresh-files',refresh);
 await subscribe('restored', () => { void queueWindowAction(restored); });
 await subscribe('request-hide',()=>task(()=>hide()));await subscribe('request-exit',()=>task(()=>hide(true)));
 await subscribe('text-lifecycle-error', () => { void queueWindowAction(restored); });
 await subscribe('clipboard-changed', () => {
  if (module === 'clipboard' && !hidden && !document.hidden) {
   task(() => clipboard.refresh());
  }
 });
 await subscribe('settings-changed',()=>task(async()=>{settings=await repo.settings();updateShell();}));
 window.addEventListener('focus',refresh);
 document.addEventListener('visibilitychange', () => {
  if (module === 'clipboard' && !hidden) {
   task(() => document.hidden ? clipboard.hide() : clipboard.show());
  }
 });
 updateShell();
 try{await textModel.restore();if(desktop&&textModel.warning)notify(textModel.warning);}catch(error){notify('文本草稿恢复需要处理：'+asFault(error).message);}
 {
  await refreshTree();
  for(const record of settings.session.panes.slice(0,2)){
   if (!settings.root && !externalNote(record.path)) {
    continue;
   }
   try {
    const doc = await model.load(record.path);
    if (!model.panes.some(existing => key(existing.path) === key(doc.path))) {
     doc.mode = record.mode === 'edit' ? 'edit' : 'preview';
     doc.cursor = record.cursor;
     doc.scroll = record.scroll;
     model.panes.push(doc);
    }
   } catch (error) {
    report(error, record.path);
   }
  }
 }
 await syncNotes();
 refreshReferences();
 await showModule();
 if(settings.startupError)notify(settings.startupError);
 root.inert=false;
 if(module==='text')textUI?.focus();else if(module==='notes'){const doc=model.current();if(doc)editors.get(doc)?.view.focus();}
 if (desktop) {
  const {listen} = await import('@tauri-apps/api/event');
  await listen<boolean>('text-file-hover', event => {
   root.classList.toggle('text-file-hover', event.payload && !root.inert && !hidden);
  });
  await listen<import('./types').Fault>('text-drop-error', event => notify(event.payload.message));
  await listen<string>('text-files-dropped', event => {
   root.classList.remove('text-file-hover');
   void queueWindowAction(async () => {
    if (root.inert || hidden || textModel.opening || document.querySelector('dialog[open]')) {
     notify('请完成当前操作后重新拖入文件。');
     return;
    }
    await openInTextWorkspace(() => textModel.openDropped(event.payload));
   });
  });
 }
 await queueWindowAction(ready);
}
void main().catch(error=>{root.inert=false;root.innerHTML='<div class="startup-error"><h1>暂时无法打开工作台</h1><p>'+escape(asFault(error).message)+'</p><button class="primary">重新加载</button></div>';root.querySelector('button')!.onclick=()=>location.reload();});
