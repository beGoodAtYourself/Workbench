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
