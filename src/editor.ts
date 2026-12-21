import {EditorState,StateEffect,type Extension} from '@codemirror/state';
import {EditorView,keymap} from '@codemirror/view';
import {defaultKeymap,historyKeymap,indentWithTab} from '@codemirror/commands';
import {editorBase, historyNeedsReset} from './editor-base';
import {markdown} from '@codemirror/lang-markdown';
import {syntaxTree,syntaxHighlighting} from '@codemirror/language';
import {Lexer} from 'marked';
import {basename} from './paths';
import type {Document} from './model';
import {codeDescriptions,tokenHighlighter} from './code-languages';
import {formatTransaction,type FormatAction,type FormatOptions} from './formatting';
import {formatToolbar} from './format-toolbar';

interface SavedEditor {
 state: EditorState;
 top: number;
 scrollTo: ReturnType<EditorView['scrollSnapshot']>;
}

const memory = new WeakMap<Document, SavedEditor>();

export function editor(parent:HTMLElement,doc:Document,edit:(text:string)=>void,link:(href:string)=>void,save:()=>void,focus:()=>void){
 let disposed=false;
 let updateToolbar=()=>{};
 function extensions():Extension[]{
  return [
   ...editorBase(),
   markdown({codeLanguages:codeDescriptions}),syntaxHighlighting(tokenHighlighter),EditorView.lineWrapping,
   EditorView.contentAttributes.of({'aria-label':basename(doc.path)+' 编辑器',spellcheck:'true'}),
   keymap.of([{key:'Mod-s',run:()=>{save();return true;}},{key:'Mod-b',run:()=>format('bold')},{key:'Mod-i',run:()=>format('italic')},...defaultKeymap,...historyKeymap,indentWithTab]),
   EditorView.updateListener.of(update=>{
    doc.cursor = update.state.selection.main.head;
    if(update.docChanged||update.selectionSet)updateToolbar();
    if (update.docChanged) {
     edit(update.state.doc.toString());
     if (historyNeedsReset(doc, update.changes)) {
      queueMicrotask(() => {
       if (!disposed) {
        const next = state(view.state.doc.toString(), view.state.selection.main.head);
        view.setState(next);
        updateToolbar();
       }
      });
     }
    }
   }),
   EditorView.domEventHandlers({
    focus:()=>{focus();},scroll:()=>{doc.scroll=view.scrollDOM.scrollTop;},
    click:(event,view)=>{
     if(!event.ctrlKey)return false;const position=view.posAtCoords({x:event.clientX,y:event.clientY});if(position===null)return false;
     let node=syntaxTree(view.state).resolveInner(position,1);while(node.parent&&node.name!=='Link')node=node.parent;
     if(node.name!=='Link')return false;
     const token=Lexer.lexInline(view.state.sliceDoc(node.from,node.to)).find(t=>t.type==='link');
     if(token&&token.type==='link'){event.preventDefault();link(token.href);return true;}return false;
    },
   })
  ];
 }
 function state(text:string,cursor=doc.cursor):EditorState{
  return EditorState.create({doc:text,selection:{anchor:Math.min(cursor,text.length)},extensions:extensions()});
 }

 const cached = memory.get(doc);
 memory.delete(doc);
 const saved = cached?.state.doc.toString() === doc.text ? cached : undefined;
 const restored = saved
  ? saved.state.update({effects: StateEffect.reconfigure.of(extensions())}).state
  : state(doc.text);

 // 快照保留首个可见行的像素偏移。显示模式已经滚动过时，优先使用新的位置。
 const scrollTo = saved?.top === doc.scroll ? saved.scrollTo : undefined;
 const view = new EditorView({parent, state: restored, scrollTo});

 function format(action:FormatAction,options?:FormatOptions){
  if(disposed)return false;
  const transaction=formatTransaction(view.state,action,options);
  if(transaction)view.dispatch(transaction);
  view.focus();return true;
 }
 const toolbar=formatToolbar(parent,view,format);updateToolbar=toolbar.update;
 if (!scrollTo) {
  requestAnimationFrame(() => {
   if (!disposed) {
    view.scrollDOM.scrollTop = doc.scroll;
   }
  });
 }

 return {view,
 insertLink(text: string, x: number, y: number) {
  if (disposed) {
   return;
  }
  const pos = view.posAtCoords({x, y}) ?? view.state.doc.length;
  view.dispatch({changes: {from: pos, insert: text}, selection: {anchor: pos + text.length}});
  view.focus();
 },
 goTo(position:number){view.dispatch({selection:{anchor:position},effects:EditorView.scrollIntoView(position,{y:'start'})});view.focus();},

 destroy() {
  disposed = true;
  toolbar.destroy();
  doc.cursor = view.state.selection.main.head;
  doc.scroll = view.scrollDOM.scrollTop;
  memory.set(doc, {
   state: view.state,
   top: doc.scroll,
   scrollTo: view.scrollSnapshot()
  });
  view.destroy();
 }
 };
}
