import {key, parent, basename, externalNote} from './paths';
import type {Entry, FolderAction, FolderOrder, TreeItem} from './types';

// Rust compares lowercase UTF-8 strings by Unicode scalar value, independent of locale.
function compareNames(a: string, b: string): number {
  const left = Array.from(a.toLowerCase(), c => c.codePointAt(0)!);
  const right = Array.from(b.toLowerCase(), c => c.codePointAt(0)!);
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    if (left[i] !== right[i]) return left[i] - right[i];
  }
  return left.length - right.length;
}

/** Merge saved item order while preserving separate folder and Markdown-note groups. */
export function applyFolderOrder(entries: readonly Entry[], order?: readonly string[]): Entry[] {
  const ranks = new Map<string, number>();
  for (const path of order ?? []) if (!ranks.has(key(path))) ranks.set(key(path), ranks.size);
  return [...entries].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
    const left = ranks.get(key(a.path)), right = ranks.get(key(b.path));
    if (left !== undefined || right !== undefined) {
      if (left === undefined) return 1;
      if (right === undefined) return -1;
      if (left !== right) return left - right;
    }
    return compareNames(a.name, b.name) || compareNames(a.location ?? a.path, b.location ?? b.path);
  });
}

export function virtual(path: string) {
  return path.startsWith('group:');
}

export function itemOf(order: FolderOrder, path: string): TreeItem | undefined {
  const items = order.items;
  return items && Object.hasOwn(items, path) ? items[path] : undefined;
}

function directParent(order: FolderOrder, path: string) {
  return itemOf(order, path)?.at ?? (externalNote(path) || virtual(path) ? '' : parent(path));
}

/** 已移除的目录只保留发现原件的用途，新增文件也要提升到可见的上一级。 */
export function treeParent(order: FolderOrder, path: string): string {
  const seen = new Set<string>();
  let current = directParent(order, path);
  while (current && itemOf(order, current)?.removed) {
    if (seen.has(current)) {
      throw {code: 'order', message: '笔记树中存在循环分组。'};
    }
    seen.add(current);
    current = directParent(order, current);
  }
  return current;
}

export function ancestors(order: FolderOrder, path: string): string[] {
  const result: string[] = [];
  const visited = new Set([key(path)]);
  let current = treeParent(order, path);
  while (current) {
    if (visited.has(key(current))) {
      throw {code: 'boundary', message: '不能把分组移入自身或后代。'};
    }
    visited.add(key(current));
    result.unshift(current);
    current = treeParent(order, current);
  }
  return result;
}

export function groupLabel(order: FolderOrder, path: string) {
  return itemOf(order, path)?.name ?? basename(path);
}

function validRelative(path: string): boolean {
  return path === '' || (!/[\\:*?"<>|\u0000-\u001f]/.test(path) &&
    path.split('/').every(part => !!part && part !== '.' && part !== '..' && !/[. ]$/.test(part)));
}

export type FolderDropIntent = Omit<FolderAction, 'root' | 'revision'>;

/** 拖动按树的层级计算，落点提交后仍由宿主复核。 */
export function folderDropIntent(
  source: string,
  target: string,
  position: 'before' | 'after' | 'inside',
  order: FolderOrder = {root: '', revision: '', parents: {}}
): FolderDropIntent | null {
  const valid = (path: string) => validRelative(path) || /^(?:group:[a-z0-9-]+|external:[a-z0-9-]+\/[^/\\]+\.md)$/i.test(path);
  if (!source || !valid(source) || !valid(target) || key(source) === key(target)) {
    return null;
  }
  if ((!target && position !== 'inside') || (externalNote(target) && position === 'inside')) {
    return null;
  }
  const destination = position === 'inside' ? target : treeParent(order, target);
  if (key(destination) === key(source) || ancestors(order, destination).some(id => key(id) === key(source))) {
    return null;
  }
  if (position === 'inside' && key(treeParent(order, source)) === key(destination)) {
    return null;
  }
  return {source, parent: destination, placement: position, ...(position === 'inside' ? {} : {anchor: target})};
}
