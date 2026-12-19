import type {Repository,Settings,Note,Entry,FolderOrder} from './types';
import {key,parent,basename,externalNote} from './paths';
import {withNoteTree} from './note-tree';
import {ancestors, applyFolderOrder} from './folder-tree';
import {pickMarkdownFile} from './note-import';
let demoRevision=0n;
const initial:Record<string,string>={
 '欢迎使用拾页.md':'# 给思绪一个落脚点\n\n笔记是你自己的文件。记录一个念头，整理一段经验，然后继续手上的工作。\n\n## 从这里开始\n\n- 在左侧新建笔记和文件夹\n- 用右上角的 **编辑** 按钮开始书写\n- 把左侧笔记拖进编辑区，建立联系\n\n> 好的笔记不必完整，先把值得留下的事情写下来。\n\n## 连接你的笔记\n\n打开 [使用指南](使用指南.md)，在两个窗格中对照阅读。\n\n### 今日清单\n\n- [x] 留下第一条笔记\n- [ ] 整理一个想法\n- [ ] 记录今天学到的事\n',
 '使用指南.md':'# 让记录更顺手\n\n## 随时打开\n\n使用悬浮入口或 **Ctrl + Alt + Space** 调出桌面工作台。\n\n## 写下并连接\n\n源码编辑支持 Markdown，停止输入后自动保存。把文件树中的笔记拖到编辑区，即可插入相对链接。\n\n编辑时用 **Ctrl + 单击** 打开链接；显示模式中直接单击。\n\n看看 [灵感收集](灵感/灵感收集.md)，继续你的阅读。\n\n| 操作 | 方法 |\n| --- | --- |\n| 保存 | Ctrl + S |\n| 双分屏 | 打开笔记链接 |\n| 回到单栏 | 关闭右窗格 |\n',
 '灵感/灵感收集.md':'# 灵感收集\n\n零散的想法，也值得被看见。\n\n- 为每一次阅读留下一个问题\n- 把复杂的问题拆成一页笔记\n\n[回到起点](../欢迎使用拾页.md)\n'
};
export function demoRepository():Repository{
 const samples = ['今天的会议记录', '使用 Ctrl+Alt+Space 唤起拾页', '欢迎使用拾页'];
 let files:Record<string,string>={...initial}, folders=new Set<string>(['灵感']);
 let settings:Settings={root:'演示笔记',shortcut:'Control+Alt+Space',floating:true,floatX:40,floatY:180,session:{module:'notes',panes:[{path:'欢迎使用拾页.md',mode:'preview',cursor:0,scroll:0}],expanded:[]}};
 try {settings={...settings,...JSON.parse(localStorage.getItem('shiye-demo-settings')||'{}')};}catch{}
 if(new URLSearchParams(location.search).has('empty'))settings.root=null;
 const fail=(code:string,message:string):never=>{throw {code,message};};
 const rootId=(root:string)=>key(root).replace(/\/+$/,'');
 const currentRoot = () => settings.root ?? '';
 const checkRoot=(root:string)=>{if(rootId(root)!==rootId(currentRoot()))fail('workspace','笔记库已切换，请重新操作。');};
 const relative=(path:string)=>{
  if(path && (/[\\:*?"<>|\u0000-\u001f]/.test(path)||path.split('/').some(part=>!part||part==='.'||part==='..'||/[. ]$/.test(part))))fail('boundary','只能操作笔记库内的有效相对路径。');
  return path;
 };
 const syncContent=()=>{
  try{
   const rawFiles=localStorage.getItem('shiye-demo-files'),rawFolders=localStorage.getItem('shiye-demo-folders');
   const nextFiles:unknown=rawFiles===null?{...initial}:JSON.parse(rawFiles),nextFolders:unknown=rawFolders===null?['灵感']:JSON.parse(rawFolders);
   if(!nextFiles||typeof nextFiles!=='object'||Array.isArray(nextFiles)||!Object.entries(nextFiles).every(([p,v])=>typeof v==='string'&&!!relative(p)))throw new Error('files');
   if(!Array.isArray(nextFolders)||!nextFolders.every(p=>typeof p==='string'&&!!relative(p)))throw new Error('folders');
   files=nextFiles as Record<string,string>;folders=new Set(nextFolders);
   for(const path of Object.keys(files)){let p=parent(path);while(p){folders.add(p);p=parent(p);}}
  }catch{fail('io','演示笔记目录读取失败，已保留原有排序。');}
 };
 const persist=()=>{localStorage.setItem('shiye-demo-files',JSON.stringify(files));localStorage.setItem('shiye-demo-folders',JSON.stringify([...folders]));};
 const canonical=(path:string)=>Object.keys(files).find(p=>key(p)===key(path));
 const canonicalFolder=(path:string)=>[...folders].find(p=>key(p)===key(path));
 const resolveFolder=(path:string)=>{relative(path);if(!path)return '';return canonicalFolder(path)??fail('missing','目标文件夹已不存在，请刷新后重试。');};
 const entries=(path:string):Entry[]=>{
  const actual=resolveFolder(path),list:Entry[]=[];
  for(const p of folders)if(key(parent(p))===key(actual))list.push({path:p,name:basename(p),kind:'folder'});
  for(const p of Object.keys(files))if(key(parent(p))===key(actual)&&p.toLowerCase().endsWith('.md'))list.push({path:p,name:basename(p),kind:'note'});
  return applyFolderOrder(list);
 };
 const orderKey=()=>`shiye-demo-folder-order:${encodeURIComponent(rootId(currentRoot()))}`;
 const maxOrderBytes=1024*1024;
 let order:FolderOrder|undefined,orderBlocked=false,orderBaseline:string|null=null;
 const copyOrder = () => structuredClone(order!);
 const loadOrder=()=>{
  if(order)return;
  const root=currentRoot();order={root,revision:String(++demoRevision),parents:{}};orderBlocked=false;orderBaseline=null;
  try{
   const raw=localStorage.getItem(orderKey());if(raw===null)return;
   if(new TextEncoder().encode(raw).length>maxOrderBytes)throw new Error('size');
   const value=JSON.parse(raw);
   if(![1, 2].includes(value?.version)||value.root!==rootId(root)||typeof value.revision!=='string'||!/^\d+$/.test(value.revision)||!value.parents||typeof value.parents!=='object'||Array.isArray(value.parents))throw new Error('schema');
   if (value.version === 1) {
   const seen=new Set<string>();
   for(const [p,items] of Object.entries(value.parents)){
    relative(p);if(seen.has(key(p))||!Array.isArray(items))throw new Error('parent');seen.add(key(p));
    const children=new Set<string>();
    for(const child of items){if(typeof child!=='string'||!relative(child)||key(parent(child))!==key(p)||children.has(key(child)))throw new Error('child');children.add(key(child));}
   }
   } else {
     if (!value.items || typeof value.items !== 'object' || Array.isArray(value.items)) {
       throw new Error('items');
     }
     for (const children of Object.values(value.parents)) {
       if (!Array.isArray(children) || children.some(id => typeof id !== 'string')) {
         throw new Error('children');
       }
     }
     for (const path of Object.keys(value.items)) {
       ancestors(value, path);
     }
   }
   demoRevision=demoRevision>BigInt(value.revision)?demoRevision:BigInt(value.revision);
   order={root,revision:String(++demoRevision),parents:value.parents,items:value.items ?? {}};orderBaseline=raw;
  }catch{orderBlocked=true;order.warning='列表顺序读取失败，暂用默认排序。原记录已保留，修复后可重试。';}
 };
 const writeOrder=(next:FolderOrder)=>{
  if(orderBlocked)fail('order',order!.warning!);
  const raw=JSON.stringify({version:2,root:rootId(next.root),revision:next.revision,parents:next.parents,items:next.items ?? {}});
  if(new TextEncoder().encode(raw).length>maxOrderBytes)fail('order','列表顺序超过 1 MiB 上限，原记录已保留。');
  let actual:string|null=null;
  try{actual=localStorage.getItem(orderKey());}catch{fail('order','列表顺序未能读取，请重试。');}
  if(actual!==orderBaseline)fail('stale','磁盘中的列表顺序记录已改变，请重新打开笔记库后再操作。');
  try{localStorage.setItem(orderKey(),raw);}catch{fail('order','列表顺序未能保存，请重试。');}
  orderBaseline=raw;
 };
 // 浏览器没有桌面文件授权，单独模拟外部原件，避免写入演示笔记库。
 const read=async(path:string):Promise<Note>=>{
  if (externalNote(path)) {
   const text = localStorage.getItem('shiye-demo-' + path);
   if (text === null) {
    throw {code: 'missing', message: '文件不存在：' + basename(path)};
   }
   return {path, text, version: text, size: new TextEncoder().encode(text).length};
  }
  currentRoot();relative(path);syncContent();
  const p=canonical(path);if(!p)throw {code:'missing',message:'目标笔记已不存在。'};
  return {path:p,text:files[p],version:files[p],size:new TextEncoder().encode(files[p]).length};
 };
 const validate=(name:string)=>{if(!name||/[\\/:*?"<>|\u0000-\u001f]/.test(name)||/[. ]$/.test(name))throw {code:'name',message:'请输入有效名称。'};};
 const requireNote = (path: string) => {
   if (!path.toLowerCase().endsWith('.md')) {
     return fail('type', '请选择笔记文件。');
   }
   if (externalNote(path)) {
     if (!settings.references?.some(item => item.path === path)) {
       return fail('authorization', '请先添加笔记。');
     }
     if (localStorage.getItem('shiye-demo-' + path) === null) {
       return fail('missing', '文件不存在。');
     }
     return path;
   }
   relative(path);
   syncContent();
   return canonical(path) ?? fail('missing', '文件不存在。');
 };

 return withNoteTree({
  settings:async()=>settings,workspace:async root=>{settings={...settings,root,session:{module:'notes',panes:[],expanded:[]}};order=undefined;localStorage.setItem('shiye-demo-settings',JSON.stringify(settings));return settings;},
  autostart:async()=>({state:'unavailable',target:null,revision:null,message:'开机自启动仅 Windows 桌面版可用，浏览器预览无法注册系统启动项。'}),
  list: async group => {
    syncContent();
    return entries(group);
  },
  folderOrder: async () => {
    loadOrder();
    return copyOrder();
  },
  saveLayout: async next => {
    checkRoot(next.root);
    loadOrder();
    if (next.revision !== order!.revision) {
      return fail('stale', '笔记树已更新。');
    }
    const saved = {...next, revision: String(++demoRevision)};
    delete saved.warning;
    writeOrder(saved);
    order = saved;
    return copyOrder();
  },
  retryFolderOrder: async root => {
    checkRoot(root);
    order = undefined;
    loadOrder();
    const result = copyOrder();
    if (result.warning) {
      return fail('order', result.warning);
    }
    return result;
  },
  prepareNote: async path => {
    requireNote(path);
    return settings.references?.find(ref => ref.path === path)?.location ?? currentRoot() + '/' + path;
  },
  linkPaths: async (source, target) => {
    await read(source);
    requireNote(target);
    const location = (path: string) => externalNote(path) ? 'C:/示例/' + basename(path) : 'C:/演示笔记/' + path;
    return [location(source), location(target)];
  },
  read,
  save: async (path, text, version) => {
   const note = await read(path);
   if (note.version !== version) {
    throw {code: 'conflict', message: '磁盘内容已变化，请先处理冲突。'};
   }
   if (externalNote(path)) {
    localStorage.setItem('shiye-demo-' + path, text);
   } else {
    files[note.path] = text;
    persist();
   }
   return text;
  },
  create:async(root,input,folder)=>{
   currentRoot();syncContent();validate(input);const actual=resolveFolder(root);
   const name=folder||input.toLowerCase().endsWith('.md')?input:input+'.md';const path=(actual?actual+'/':'')+name;
   if(settings.root && (canonical(path)||canonicalFolder(path)))throw {code:'exists',message:'同名项目已存在。'};
   if (folder) {
     return fail('type', '分组只保存在笔记树中。');
   }
   if (!settings.root) {
     const source = 'external:demo/' + name;
     const id = 'shiye-demo-' + source;
     if (localStorage.getItem(id) !== null) {
       return fail('exists', '同名笔记已存在。');
     }
     localStorage.setItem(id, '');
     return source;
   }
   files[path] = '';
   persist();
   return path;
  },
  pickMarkdown: async () => {
    const selected = await pickMarkdownFile();
    if (!selected) {
      return null;
    }
    validate(selected.name);
    if (!selected.name.toLowerCase().endsWith('.md')) {
      return fail('type', '请选择 Markdown（.md）文件。');
    }
    if (selected.name.toLowerCase().startsWith('.shiye-')) {
      return fail('name', '文件名使用了内部保留前缀，请重命名后再打开。');
    }
    if (selected.size > 64 * 1024 * 1024) {
      return fail('large-limit', '笔记超过 64 MiB，无法打开。');
    }
    const bytes = await selected.arrayBuffer();
    let text: string;
    try {
      text = new TextDecoder('utf-8', {fatal: true}).decode(bytes).replace(/\r\n/g, '\n');
    } catch {
      return fail('encoding', '文件不是有效 UTF-8；请先转换编码后再打开。');
    }

    const path = 'external:demo/' + selected.name;
    const id = 'shiye-demo-' + path;
    if (localStorage.getItem(id) === null) {
      localStorage.setItem(id, text);
    }
    return {path, location: '浏览器示例 / ' + selected.name};
  },
  setNoteReference: async (path, keep) => {
    const references = (settings.references ?? []).filter(item => item.path !== path);
    if (keep) {
      references.push({path, location: '浏览器示例 / ' + basename(path)});
    }
    settings.references = references;
    localStorage.setItem('shiye-demo-settings', JSON.stringify(settings));
    return references;
  },
  saveNoteCopy: async () => fail('desktop', '请在桌面版中另存原文件。'),
  rename: async (path, input) => {
    const source = requireNote(path);
    validate(input);
    const name = /\.md$/i.test(input) ? input : input + '.md';
    const next = (parent(source) ? parent(source) + '/' : '') + name;
    if (source === next) {
      return source;
    }
    if (externalNote(path)) {
      const id = 'shiye-demo-' + next;
      if (localStorage.getItem(id) !== null) {
        return fail('exists', '同名文件已存在。');
      }
      localStorage.setItem(id, localStorage.getItem('shiye-demo-' + path)!);
      localStorage.removeItem('shiye-demo-' + path);
      settings.references = settings.references!.map(item => item.path === path
        ? {path: next, location: '浏览器示例 / ' + name}
        : item);
      localStorage.setItem('shiye-demo-settings', JSON.stringify(settings));
    } else {
      if (key(next) !== key(source) && (canonical(next) || canonicalFolder(next))) {
        return fail('exists', '同名文件或文件夹已存在。');
      }
      files[next] = files[source];
      delete files[source];
      persist();
    }
    return next;
  },
  recycle: async path => {
    const source = requireNote(path);
    if (externalNote(source)) {
      settings.references = settings.references!.filter(item => item.path !== source);
      localStorage.setItem('shiye-demo-settings', JSON.stringify(settings));
      localStorage.removeItem('shiye-demo-' + source);
    } else {
      delete files[source];
      persist();
    }
  },
  image:async()=>{throw {code:'image',message:'预览模式不读取本地图片。'};},
  configure:async(shortcut,floating,autostart)=>{if(autostart)fail('autostart','开机自启动仅 Windows 桌面版可用。');settings={...settings,shortcut,floating};localStorage.setItem('shiye-demo-settings',JSON.stringify(settings));return settings;},
  snapshot:async session=>{settings.session=session;localStorage.setItem('shiye-demo-settings',JSON.stringify(settings));},
  clipboard:async()=>({status:'text',text:'在这里查看当前复制的文字。\n\n桌面版会读取系统剪贴板；浏览器预览仅展示此示例。',truncated:false}),
  clipboardHistory: async () => samples.map((preview, id) => ({id, preview, truncated: false})),
  clipboardEntry: async id => ({status: 'text', text: samples[id], truncated: false}),
  watchClipboard:async()=>{},
  external:async url=>{window.open(url,'_blank','noopener,noreferrer');},
  hide:async()=>{document.dispatchEvent(new CustomEvent('demo-hidden'));},exit:async()=>{}
 });
}
