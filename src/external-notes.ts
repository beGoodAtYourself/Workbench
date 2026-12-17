import type {NoteReference} from './types';
import {basename} from './paths';

export function renderReferences(
  items: NoteReference[],
  current: string | undefined,
  open: (item: NoteReference) => void,
  remove: (item: NoteReference) => void
) {
  const host = document.getElementById('external-notes')!;
  host.hidden = !items.length;
  host.replaceChildren();
  if (!items.length) {
    return;
  }

  const title = document.createElement('div');
  title.className = 'section-label';
  title.textContent = '外部笔记';
  const list = document.createElement('div');
  list.className = 'reference-list';
  for (const item of items) {
    const name = basename(item.path);
    const row = document.createElement('div');
    row.className = 'reference-row';
    row.classList.toggle('active', current === item.path);
    const select = document.createElement('button');
    select.title = item.location;
    select.setAttribute('aria-label', '打开 ' + name);
    select.setAttribute('aria-pressed', String(current === item.path));
    select.onclick = () => open(item);
    const label = document.createElement('span');
    label.textContent = name;
    const path = document.createElement('small');
    path.textContent = item.location;
    select.append(label, path);
    const unlink = document.createElement('button');
    unlink.textContent = '×';
    unlink.title = '移除引用，保留原文件';
    unlink.setAttribute('aria-label', '移除引用 ' + name);
    unlink.onclick = () => remove(item);
    row.append(select, unlink);
    list.append(row);
  }
  host.append(title, list);
}

export function missingDialog(location: string) {
  const dialog = document.createElement('dialog');
  dialog.className = 'modal missing-note';
  dialog.innerHTML = '<form method="dialog"><h2>文件不存在</h2><p></p>' +
    '<div class="modal-actions"><button class="primary" autofocus>关闭</button></div></form>';
  dialog.querySelector('p')!.textContent = location;
  document.body.append(dialog);
  dialog.showModal();
  return new Promise<void>(resolve => {
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve();
    }, {once: true});
  });
}
