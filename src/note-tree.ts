import type {Entry, FolderAction, FolderOrder, NoteReference, Repository, Settings, TreeItem} from './types';
import {applyFolderOrder, ancestors, itemOf, treeParent, virtual} from './folder-tree';
import {basename, externalNote, key, parent} from './paths';

export type DiskRepository = Omit<Repository, 'arrangeFolder'> & {
  saveLayout(order: FolderOrder, action?: FolderAction): Promise<FolderOrder>;
};

function fail(code: string, message: string): never {
  throw {code, message};
}

export function diskLocation(root: string | null, path: string): string {
  const base = root?.replace(/[\\/]+$/, '') ?? '';
  return [base, path.replaceAll('/', '\\')].filter(Boolean).join('\\');
}

export function referencePath(root: string | null, item: NoteReference): string {
  const prefix = root && key(root).replace(/\/+$/, '') + '/';
  return prefix && key(item.location).startsWith(prefix)
    ? item.location.slice(prefix.length).replaceAll('\\', '/')
    : item.path;
}

function update(order: FolderOrder, path: string, changes: TreeItem) {
  order.items = {...order.items, [path]: {...itemOf(order, path), ...changes}};
}

function orderKey(order: FolderOrder, path: string) {
  return Object.keys(order.parents).find(p => key(p) === key(path)) ?? path;
}

function sequence(order: FolderOrder, path: string) {
  const name = orderKey(order, path);
  return Object.hasOwn(order.parents, name) ? order.parents[name] : undefined;
}

function rank(order: FolderOrder, group: string, list: string[]) {
  order.parents = {...order.parents, [orderKey(order, group)]: list};
}

function forget(order: FolderOrder, path: string) {
  if (order.items) {
    delete order.items[path];
  }
  for (const [group, list] of Object.entries(order.parents)) {
    order.parents[group] = list.filter(item => key(item) !== key(path));
  }
}

function checkGroupName(name: string) {
  if (!name.trim() || name.length > 240 || /[\u0000-\u001f]/.test(name)) {
    fail('name', '请输入有效的分组名称。');
  }
}

/** 略去同名文件共有的长目录前缀，让不同的路径片段优先可见。 */
function identifyDuplicates(list: Entry[]) {
  const groups = new Map<string, Entry[]>();
  for (const entry of list) {
    if (entry.location) {
      const name = key(entry.name);
      const group = groups.get(name) ?? [];
      group.push(entry);
      groups.set(name, group);
    }
  }
  for (const group of groups.values()) {
    if (group.length < 2) {
      continue;
    }
    const directories = group.map(entry => entry.location!.split(/[\\/]/).slice(0, -1));
    let start = 0;
    while (directories[0][start] && directories.every(dir => dir[start] === directories[0][start])) {
      start++;
    }
    for (const [index, entry] of group.entries()) {
      const dir = directories[index];
      const suffix = dir.slice(start);
      if (!suffix.length) {
        entry.detail = dir.at(-1) || entry.location;
      } else if (suffix.length > 2) {
        entry.detail = suffix[0] + '\\…\\' + suffix.at(-1);
      } else {
        entry.detail = suffix.join('\\');
      }
    }
  }
}

function visibleReferences(settings: Settings) {
  return new Map((settings.references ?? [])
    .filter(item => externalNote(referencePath(settings.root, item)))
    .map(item => [item.path, item]));
}

/** 目录内容按需读取。树中位置、名称、隐藏状态只存在于布局中。 */
export function withNoteTree(disk: DiskRepository): Repository {
  let cached: FolderOrder | undefined;
  let loading: Promise<FolderOrder> | undefined;
  let pending: FolderOrder | undefined;
  let settings: Settings;
  let epoch = 0;
  let unavailable = '';

  async function current() {
    const generation = epoch;
    if (!cached) {
      loading ??= disk.folderOrder().finally(() => {
        if (generation === epoch) {
          loading = undefined;
        }
      });
      const order = await loading;
      if (generation !== epoch) {
        fail('workspace', '笔记库已改变。');
      }
      cached ??= order;
    }
    settings ??= await disk.settings();
    return cached;
  }

  async function commit(next: FolderOrder, action?: FolderAction, diskChanged = false) {
    const generation = epoch;
    try {
      const saved = await disk.saveLayout(next, action);
      if (generation !== epoch) {
        fail('workspace', '已切换笔记库。');
      }
      cached = saved;
      pending = undefined;
    } catch (error) {
      if (!diskChanged || generation !== epoch) {
        throw error;
      }
      pending = next;
      cached = {...next, warning: '文件操作已完成，但笔记树未保存。请重试保存。'};
    }
    return structuredClone(cached!);
  }

  async function children(order: FolderOrder, group: string): Promise<Entry[]> {
    if (itemOf(order, group)?.removed || (virtual(group) && !itemOf(order, group))) {
      fail('missing', '分组已移除。');
    }
    const items = Object.entries(order.items ?? {});
    const refs = visibleReferences(settings);
    const results = new Map<string, Entry>();
    const pinnedIds = new Set([...refs.values()].map(item => item.fileKey).filter(Boolean));
    const identities = new Set<string>();
    const reserved = new Set(items.map(([, item]) => item.id).filter(Boolean));
    const folders = new Set<string>();
    if (!virtual(group) && settings.root) {
      folders.add(group);
    }
    for (const [path, item] of items) {
      if (item.removed && treeParent(order, path) === group && !virtual(path)) {
        folders.add(path);
      }
    }

    function include(entry: Entry) {
      const path = entry.path;
      const item = itemOf(order, path);
      if (item?.removed || item?.hidden || key(treeParent(order, path)) !== key(group)) {
        return;
      }
      if (entry.fileKey) {
        if (identities.has(entry.fileKey) || (!externalNote(path) && pinnedIds.has(entry.fileKey))) {
          return;
        }
        identities.add(entry.fileKey);
      }
      const name = entry.kind === 'folder' ? item?.name ?? entry.name : entry.name;
      const location = entry.kind === 'note'
        ? refs.get(path)?.location ?? diskLocation(settings.root, path)
        : undefined;
      let id = item?.id ?? path;
      if (!item?.id) {
        while (reserved.has(id)) {
          id = 'new:' + id;
        }
      }
      results.set(key(path), {...entry, name, location, id});
    }

    if (!group) {
      unavailable = '';
    }
    // 目录离线时保留通往独立授权笔记的路径，避免它们随来源目录一起消失。
    const needed = new Set<string>();
    for (const item of refs.values()) {
      for (const folder of ancestors(order, item.path)) {
        if (!virtual(folder) && treeParent(order, folder) === group) {
          needed.add(folder);
        }
      }
    }
    for (const folder of folders) {
      try {
        for (const entry of await disk.list(folder)) {
          include(entry);
        }
      } catch (error) {
        const hasReference = [...refs.keys()].some(path => treeParent(order, path) === group);
        if ((group && folder === group && !needed.size && !hasReference) || (!refs.size && !items.length)) {
          throw error;
        }
        unavailable = '笔记库目录不可访问，已保留原布局。';
      }
    }
    for (const item of refs.values()) {
      include({kind: 'note', path: item.path, name: basename(item.path), fileKey: item.fileKey});
    }
    // 折叠的来源目录不可递归扫描。只查询当前层实际需要的来源目录。
    const sources = new Map<string, Set<string>>();
    for (const [path, item] of items) {
      if (item.removed || item.hidden || externalNote(path) || key(treeParent(order, path)) !== key(group)) {
        continue;
      }
      if (virtual(path)) {
        include({path, kind: 'folder', name: item.name!});
      } else if (item.at !== undefined && !folders.has(parent(path))) {
        const paths = sources.get(parent(path)) ?? new Set<string>();
        paths.add(key(path));
        sources.set(parent(path), paths);
      }
    }
    for (const [folder, paths] of sources) {
      try {
        for (const entry of await disk.list(folder)) {
          if (paths.has(key(entry.path))) {
            include(entry);
          }
        }
      } catch {
        unavailable = '有来源目录不可访问，已保留原布局。';
      }
    }
    for (const path of needed) {
      if (!results.has(key(path))) {
        unavailable = '笔记库目录不可访问，已保留原布局。';
        include({kind: 'folder', path, name: basename(path)});
      }
    }
    const list = applyFolderOrder([...results.values()], sequence(order, group));
    identifyDuplicates(list);
    return list;
  }

  async function find(order: FolderOrder, path: string): Promise<Entry> {
    const group = treeParent(order, path);
    const list = await children(order, group);
    return list.find(item => key(item.path) === key(path)) ?? fail('missing', '目标已失效，请刷新笔记树。');
  }

  async function groupExists(order: FolderOrder, group: string) {
    if (group && (await find(order, group)).kind !== 'folder') {
      fail('boundary', '目标不是分组。');
    }
  }

  async function arrange(action: FolderAction) {
    const order = await current();
    if (key(action.root) !== key(order.root)) {
      fail('workspace', '笔记库已切换。');
    }
    if (action.revision !== order.revision) {
      fail('stale', '笔记树已改变，请刷新后重试。');
    }
    let destination = action.parent;
    const next = structuredClone(order);
    const unchanged = (path: string) => ({path, moved: false, order: structuredClone(order)});
    if ([destination, action.source, action.anchor ?? ''].some(path =>
      !externalNote(path) && !virtual(path) && (/[:\\]/.test(path) || path.split('/').some(p => p === '..' || p === '.')))) {
      fail('boundary', '分组路径无效。');
    }
    if (destination) {
      const folder = await find(order, destination);
      if (folder.kind !== 'folder') {
        fail('boundary', '目标不是分组。');
      }
      destination = folder.path;
    }
    if (action.placement === 'reset') {
      if (action.source || action.anchor) {
        fail('boundary', '恢复排序参数无效。');
      }
      if (!sequence(order, destination)) {
        return unchanged(destination);
      }
      delete next.parents[orderKey(next, destination)];
      return {path: destination, moved: false, order: await commit(next, action)};
    }
    if (!action.source) {
      fail('boundary', '不能移动根节点。');
    }
    const source = await find(order, action.source);
    const path = source.path;
    const origin = treeParent(order, path);
    const moved = key(origin) !== key(destination);
    if (!moved && action.placement === 'inside') {
      return unchanged(path);
    }
    if (moved) {
      update(next, path, {at: destination});
      ancestors(next, path);
      const old = sequence(next, origin);
      if (old) {
        rank(next, origin, old.filter(id => key(id) !== key(path)));
      }
    }
    const previous = await children(order, destination);
    const siblings = previous.filter(entry => key(entry.path) !== key(path));
    let index = siblings.length;
    if (action.placement !== 'inside') {
      const anchor = await find(order, action.anchor ?? '');
      if (anchor.kind !== source.kind) {
        fail('order', '请在同类项目之间调整顺序。');
      }
      index = siblings.findIndex(entry => entry.path === anchor.path);
      if (index < 0) {
        fail('stale', '插入位置已改变。');
      }
      if (action.placement === 'after') {
        index++;
      }
    } else if (source.kind === 'folder') {
      index = siblings.filter(entry => entry.kind === 'folder').length;
    }
    siblings.splice(index, 0, source);
    if (!moved && previous.every((entry, i) => entry.path === siblings[i].path)) {
      return unchanged(path);
    }
    rank(next, destination, siblings.map(entry => entry.path));
    return {path, moved, order: await commit(next, action)};
  }

  async function place(path: string, target: string, changed: boolean) {
    const order = await current();
    const next = structuredClone(order);
    if (target !== treeParent(order, path) || itemOf(order, path)?.hidden) {
      update(next, path, {at: target, hidden: false});
    }
    const sorted = sequence(next, target);
    if (sorted && !sorted.includes(path)) {
      rank(next, target, [...sorted, path]);
    }
    if (JSON.stringify(next) !== JSON.stringify(order)) {
      await commit(next, undefined, changed);
    }
  }

  async function removeGroup(order: FolderOrder, path: string) {
    const group = treeParent(order, path);
    const direct = await children(order, path);
    const siblings = await children(order, group);
    const next = structuredClone(order);
    for (const [id, item] of Object.entries(next.items ?? {})) {
      if (item.at === path) {
        update(next, id, {at: group});
      }
    }
    if (virtual(path)) {
      delete next.items![path];
    } else {
      update(next, path, {removed: true, at: group});
    }
    delete next.parents[orderKey(next, path)];
    const merged = siblings.flatMap(entry => entry.path === path ? direct : [entry]);
    rank(next, group, merged.map(entry => entry.path));
    await commit(next);
  }

  return {
    ...disk,
    async save(path, text, version) {
      const result = await disk.save(path, text, version);
      if (externalNote(path) && settings?.references?.some(item => item.path === path)) {
        try {
          settings = await disk.settings();
        } catch {
          // 原件已经保存成功。下次刷新时再核对文件身份。
        }
      }
      return result;
    },
    async settings() {
      settings = await disk.settings();
      return settings;
    },
    async workspace(root) {
      const result = await disk.workspace(root);
      epoch++;
      settings = result;
      cached = undefined;
      loading = undefined;
      pending = undefined;
      unavailable = '';
      return settings;
    },
    async folderOrder() {
      const order = structuredClone(await current());
      if (unavailable) {
        order.unavailable = true;
        order.warning ??= unavailable;
      }
      return order;
    },
    async retryFolderOrder(root) {
      if (pending) {
        if (pending.warning) {
          const repaired = await disk.retryFolderOrder(root);
          if (Object.keys(repaired.parents).length || Object.keys(repaired.items ?? {}).length) {
            fail('stale', '修复后的布局包含其他更改，请重新打开笔记库。');
          }
          pending.revision = repaired.revision;
          delete pending.warning;
        }
        return commit(pending);
      }
      cached = await disk.retryFolderOrder(root);
      return structuredClone(cached);
    },
    async list(group) {
      const order = await current();
      const result = await children(order, group);
      const previous = sequence(order, group);
      if (!unavailable && !order.warning && order === cached && Object.keys(order.parents).length) {
        const next = structuredClone(order);
        const actual = result.map(item => item.path);
        const keys = new Set(actual.map(key));
        if (previous) {
          rank(next, group, actual);
        }
        for (const parentId of Object.keys(next.parents)) {
          if (parentId && !virtual(parentId) && !itemOf(order, parentId)?.removed &&
              treeParent(order, parentId) === group && !keys.has(key(parentId))) {
            delete next.parents[parentId];
          }
        }
        if (JSON.stringify(next.parents) !== JSON.stringify(order.parents)) {
          await commit(next, undefined, true);
        }
      }
      return result;
    },
    arrangeFolder: arrange,
    async create(group, name, folder) {
      const order = await current();
      await groupExists(order, group);
      if (folder) {
        checkGroupName(name);
        const path = 'group:' + crypto.randomUUID();
        const next = structuredClone(order);
        update(next, path, {at: group, name});
        const sorted = sequence(next, group);
        if (sorted) {
          rank(next, group, [...sorted, path]);
        }
        await commit(next);
        return path;
      }
      const path = await disk.create(virtual(group) ? '' : group, name, false);
      if (externalNote(path)) {
        settings.references = await disk.setNoteReference(path, true);
      }
      await place(path, group, true);
      return path;
    },
    async setNoteReference(path, keep, group = '') {
      const order = await current();
      const pinned = settings.references?.find(item => referencePath(settings.root, item) === path);
      if (keep) {
        if (pinned || (!externalNote(path) && !itemOf(order, path)?.hidden)) {
          return settings.references ?? [];
        }
        await groupExists(order, group);
        if (externalNote(path)) {
          settings.references = await disk.setNoteReference(path, true);
        }
        try {
          await place(path, group, false);
        } catch (error) {
          if (externalNote(path)) {
            settings.references = await disk.setNoteReference(path, false);
          }
          throw error;
        }
      } else {
        const next = structuredClone(order);
        forget(next, path);
        if (!externalNote(path)) {
          update(next, path, {hidden: true});
        }
        await commit(next);
        if (pinned) {
          try {
            settings.references = await disk.setNoteReference(pinned.path, false);
          } catch (error) {
            await commit({...order, revision: cached!.revision});
            throw error;
          }
        }
      }
      return settings.references ?? [];
    },
    async rename(path, name) {
      const order = await current();
      const source = await find(order, path);
      const next = structuredClone(order);
      if (source.kind === 'folder') {
        checkGroupName(name);
        update(next, path, {name});
        await commit(next);
        return path;
      }
      const result = await disk.rename(path, name);
      if (result === path) {
        return path;
      }
      const item = itemOf(next, path);
      if (key(result) !== key(path)) {
        forget(next, result);
      }
      if (next.items) {
        delete next.items[path];
      }
      update(next, result, {...item, id: source.id});
      for (const [group, children] of Object.entries(next.parents)) {
        rank(next, group, children.map(id => key(id) === key(path) ? result : id));
      }
      await commit(next, undefined, true);
      settings = await disk.settings();
      return result;
    },
    async recycle(path) {
      const order = await current();
      const source = await find(order, path);
      if (source.kind === 'folder') {
        await removeGroup(order, path);
        return;
      }
      await disk.recycle(path);
      const next = structuredClone(order);
      forget(next, path);
      await commit(next, undefined, true);
      settings = await disk.settings();
    },
  };
}
