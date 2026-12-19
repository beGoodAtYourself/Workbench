import {withNoteTree} from './note-tree';
import type { Repository, Settings, Snapshot, AutostartStatus } from './types';
export const desktop = '__TAURI_INTERNALS__' in window;
export async function repository(): Promise<Repository> {
 if(!desktop)return (await import('./demo')).demoRepository();
 const {invoke}=await import('@tauri-apps/api/core');
 let ticket = '';
 return withNoteTree({
  settings:()=>invoke<Settings>('get_settings'),
  autostart:()=>invoke<AutostartStatus>('get_autostart_status'),
  workspace:root=>invoke<Settings>('set_workspace',{root}),
  list:parent=>invoke('list_entries',{parent}),
  folderOrder:()=>invoke('folder_order'),
  saveLayout: (order, action) => invoke('save_tree_layout', {order, action: action ?? null}),
  retryFolderOrder:root=>invoke('retry_folder_order',{root}),
  read:(path,allowLarge=false)=>invoke('read_note',{path,allowLarge}),
  save:(path,text,version)=>invoke('save_note',{path,text,version}),
  create:(parent,name,folder)=>invoke('create_entry',{parent,name,folder}),
  pickMarkdown: () => invoke('pick_markdown'),
  setNoteReference: (path, keep) => invoke('set_note_reference', {path, keep}),
  saveNoteCopy: (text, creating = false) => invoke('save_note_copy', {text, creating}),
  prepareNote: async path => {
    const result = await invoke<{ticket: string; location: string}>('prepare_note_operation', {path});
    ticket = result.ticket;
    return result.location;
  },
  linkPaths: (source, target) => invoke('note_link_paths', {source, target}),
  rename: (path, name) => invoke('rename_entry', {path, name, ticket}),
  recycle: path => invoke('recycle_entry', {path, ticket}),
  image:path=>invoke('read_image',{path}),
  configure:(shortcut,floating,autostart)=>invoke('update_settings',{shortcut,floating,autostart:autostart??null}),
  snapshot:(snapshot:Snapshot)=>invoke('save_snapshot',{snapshot}),
  clipboard: () => invoke('read_clipboard'),
  clipboardHistory: () => invoke('clipboard_history'),
  clipboardEntry: id => invoke('clipboard_entry', {id}),
  watchClipboard: enabled => invoke('watch_clipboard', {enabled}),
  external:url=>invoke('open_external',{url}),hide:()=>invoke('hide_window'),exit:()=>invoke('exit_app')
 });
}
export async function pickDirectory():Promise<string|null>{
 if(!desktop)return '演示笔记';
 const {open}=await import('@tauri-apps/plugin-dialog');
 return open({directory:true,multiple:false,title:'选择本地笔记文件夹'});
}
export async function subscribe(name:string,callback:()=>void){
 if(!desktop){window.addEventListener(name,callback);return ()=>window.removeEventListener(name,callback);}
 const {listen}=await import('@tauri-apps/api/event');return listen(name,callback);
}
