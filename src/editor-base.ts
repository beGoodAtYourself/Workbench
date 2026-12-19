import {EditorState, type ChangeSet, type Extension} from '@codemirror/state';
import {drawSelection,highlightActiveLine,highlightActiveLineGutter,lineNumbers} from '@codemirror/view';
import {history} from '@codemirror/commands';

export function editorHistory() {
 return history({minDepth: 100});
}

export function editorBase(): Extension[] {
 return [lineNumbers(), drawSelection(), highlightActiveLine(), highlightActiveLineGutter(), editorHistory()];
}

interface HistoryMeter {
 changes: number;
 bytes: number;
}

const historyMeters = new WeakMap<object, HistoryMeter>();

export function measureHistory(meter: HistoryMeter, inserted: number) {
 meter.changes++;
 meter.bytes += inserted;
 return meter.changes >= 200 || meter.bytes > 4 * 1024 * 1024;
}

// 计数跟随文档，切换或复用编辑视图时仍能延续原来的撤销记录预算。
export function historyNeedsReset(doc: object, changes: ChangeSet): boolean {
 let meter = historyMeters.get(doc);
 if (!meter) {
  meter = {changes: 0, bytes: 0};
  historyMeters.set(doc, meter);
 }

 let inserted = 0;
 changes.iterChanges((_from, _to, _newFrom, _newTo, text) => {
  inserted += text.length;
 });
 if (!measureHistory(meter, inserted)) {
  return false;
 }
 historyMeters.delete(doc);
 return true;
}

export function editorPosition(state:EditorState){const head=state.selection.main.head,line=state.doc.lineAt(head);return {line:line.number,column:Array.from(line.text.slice(0,head-line.from)).length+1};}
export function lineColumnPosition(state:EditorState,line:number,column=1){
 const requestedLine=Number.isFinite(line)?Math.trunc(line):1,requestedColumn=Number.isFinite(column)?Math.trunc(column):1;
 const row=state.doc.line(Math.max(1,Math.min(state.doc.lines,requestedLine))),points=Array.from(row.text),col=Math.max(1,Math.min(points.length+1,requestedColumn));
 return {position:row.from+points.slice(0,col-1).join('').length,line:row.number,column:col,clamped:row.number!==requestedLine||col!==requestedColumn};
}
