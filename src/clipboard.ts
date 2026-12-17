import {asFault, type Clipboard, type ClipboardSummary, type Repository} from './types';

export function splitClipboardText(text: string) {
  const parts: string[] = [];
  for (let start = 0; start < text.length;) {
    let end = Math.min(start + 4096, text.length);
    if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) {
      end--;
    }
    parts.push(text.slice(start, end));
    start = end;
  }
  return parts;
}

function showText(card: HTMLElement, clip: Clipboard | null, message = '') {
  const host = card.querySelector('pre')!;
  const pages = card.querySelector<HTMLElement>('.clipboard-pages')!;
  const footer = card.querySelector('footer')!;
  const parts = clip?.status === 'text' ? splitClipboardText(clip.text) : [];
  pages.replaceChildren();
  pages.hidden = parts.length < 2;
  host.scrollTop = 0;
  host.textContent = parts[0] ?? message;
  footer.textContent = '';
  if (clip?.status === 'empty') {
    host.textContent = '剪贴板当前为空。';
  } else if (clip?.status === 'unsupported') {
    host.textContent = '当前内容不是文本，暂不支持显示。';
  } else if (clip?.status === 'text') {
    footer.textContent = clip.truncated ? '内容已截断，仅保留前 1 MiB 的完整字符。' : '选中文字后按 Ctrl+C 复制';
  }

  if (!pages.hidden) {
    let page = 0;
    const previous = document.createElement('button');
    const next = document.createElement('button');
    const label = document.createElement('span');
    previous.className = 'secondary';
    next.className = 'secondary';
    previous.textContent = '上一段';
    next.textContent = '下一段';
    function go(index: number) {
      page = index;
      previous.disabled = page === 0;
      next.disabled = page === parts.length - 1;
      label.textContent = '第 ' + (page + 1) + ' / ' + parts.length + ' 段';
      host.textContent = parts[page];
      host.scrollTop = 0;
    }
    previous.onclick = () => go(page - 1);
    next.onclick = () => go(page + 1);
    pages.append(previous, label, next);
    go(0);
  }
}

export class ClipboardPanel {
  private epoch = 0;
  private selection = 0;
  private selected?: number;
  private lastList = '';

  constructor(private repo: Repository, private host: HTMLElement) {}

  async show() {
    this.selected = undefined;
    this.lastList = '';
    this.selection++;
    this.host.innerHTML =
      '<div class="clipboard-heading"><div><h1>当前剪贴板</h1>' +
      '<p>程序运行期间会在后台记录最近 20 条文本，完全退出后清空。</p></div>' +
      '<button id="clip-refresh" class="secondary text-button">刷新</button></div>' +
      '<div id="clip-current" class="clipboard-card"><pre id="clip-text" tabindex="0" aria-label="当前剪贴板文本"></pre>' +
      '<div class="clipboard-pages" hidden></div><footer id="clip-status"></footer></div>' +
      '<section class="clip-history"><h2>历史记录 <span></span></h2>' +
      '<div class="clip-history-body"><div class="clip-list" aria-label="历史列表"></div>' +
      '<div class="clipboard-card" id="clip-selected"><pre tabindex="0" aria-label="历史记录文本"></pre>' +
      '<div class="clipboard-pages" hidden></div><footer></footer></div></div></section>';
    this.host.querySelector<HTMLButtonElement>('#clip-refresh')!.onclick = () => void this.refresh();
    try {
      await this.repo.watchClipboard(true);
    } catch (error) {
      const message = this.host.querySelector('.clipboard-heading p');
      if (message) {
        message.textContent = asFault(error).message;
      }
    }
    await this.refresh();
  }

  async hide() {
    this.epoch++;
    this.selection++;
    this.selected = undefined;
    this.lastList = '';
    this.host.replaceChildren();
    await this.repo.watchClipboard(false);
  }

  async refresh() {
    const current = this.host.querySelector<HTMLElement>('#clip-current');
    if (!current) {
      return;
    }
    const epoch = ++this.epoch;
    const [clip, summaries] = await Promise.allSettled([this.repo.clipboard(), this.repo.clipboardHistory()]);
    if (epoch !== this.epoch || !current.isConnected) {
      return;
    }
    if (clip.status === 'fulfilled') {
      showText(current, clip.value);
    } else {
      showText(current, null, asFault(clip.reason).message + ' 可点击刷新重试。');
    }
    if (summaries.status === 'fulfilled') {
      await this.renderList(summaries.value ?? []);
    } else {
      this.host.querySelector('h2 span')!.textContent = asFault(summaries.reason).message;
    }
  }

  private async renderList(items: ClipboardSummary[]) {
    const list = this.host.querySelector<HTMLElement>('.clip-list')!;
    this.host.querySelector('h2 span')!.textContent = items.length + ' / 20';
    const ids = items.map(item => item.id).join(',');
    if (!items.length) {
      list.textContent = '暂无历史记录';
      this.lastList = ids;
      this.selected = undefined;
      this.selection++;
      showText(this.host.querySelector('#clip-selected')!, null, '复制的文本会显示在这里。');
    } else if (this.lastList !== ids) {
      this.lastList = ids;
      list.replaceChildren();
      for (const item of items) {
        const button = document.createElement('button');
        button.dataset.id = String(item.id);
        button.textContent = (item.truncated ? '已截断 · ' : '') + (item.preview.trim() || '空白文本');
        button.setAttribute('aria-pressed', String(item.id === this.selected));
        button.onclick = () => void this.select(item.id);
        list.append(button);
      }
      if (!items.some(item => item.id === this.selected)) {
        await this.select(items[0].id);
      }
    }
  }

  private async select(id: number) {
    const selection = ++this.selection;
    this.selected = id;
    for (const button of this.host.querySelectorAll<HTMLButtonElement>('.clip-list button')) {
      button.setAttribute('aria-pressed', String(button.dataset.id === String(id)));
    }
    const card = this.host.querySelector<HTMLElement>('#clip-selected')!;
    try {
      const clip = await this.repo.clipboardEntry(id);
      if (selection === this.selection) {
        showText(card, clip);
      }
    } catch (error) {
      if (selection === this.selection) {
        showText(card, null, asFault(error).message);
      }
    }
  }
}
