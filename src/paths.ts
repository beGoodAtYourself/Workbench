export function externalNote(path: string): boolean {
  return path.startsWith('external:');
}

export function key(path: string): string { return path.replaceAll('\\','/').toLocaleLowerCase('en-US'); }
export function parent(path: string): string { return path.includes('/') ? path.slice(0,path.lastIndexOf('/')) : ''; }
export function basename(path: string): string { return path.split('/').at(-1) || path; }
export function belongs(path: string, folder: string): boolean { return key(path)===key(folder) || key(path).startsWith(key(folder)+'/'); }
export function normalize(path: string): string {
  if (/^(?:[a-z][a-z\d+.-]*:|[/\\])/i.test(path)) throw new Error('只能打开笔记文件夹内的相对路径。');
  const parts: string[]=[];
  for (const part of path.replaceAll('\\','/').split('/')) {
    if(!part || part==='.')continue;
    if(part==='..'){if(!parts.length)throw new Error('链接超出了笔记文件夹。');parts.pop();}
    else parts.push(part);
  }
  return parts.join('/');
}
export function makeLink(source: string, target: string): string {
  const from=parent(source).split('/').filter(Boolean), to=target.split('/');
  while(from.length && to.length && key(from[0])===key(to[0])){from.shift();to.shift();}
  const relative=[...from.map(()=>'..'),...to].map(part=>encodeURIComponent(part).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase())).join('/');
  const label=basename(target).replace(/\.md$/i,'').replace(/[\\[\]]/g,'\\$&');
  return '['+label+']('+relative+')';
}
/** 两个路径都由宿主复核，只将真实目录间的相对地址写入正文。 */
export function fileLink(source: string, target: string): string {
  const from = source.replaceAll('\\', '/');
  const to = target.replaceAll('\\', '/');
  if (!/^[a-z]:\//i.test(from) || !/^[a-z]:\//i.test(to) || key(from.slice(0, 2)) !== key(to.slice(0, 2))) {
    throw new Error('无法在不同盘符之间插入相对链接。');
  }
  return makeLink(from.slice(3), to.slice(3));
}

export type Destination =
  | {kind: 'external'; url: string}
  | {kind: 'note'; path: string; fragment: string}
  | {kind: 'local'; target: string; fragment: string};

export function resolveLink(source: string, href: string): Destination {
  if (/^https?:\/\//i.test(href)) {
    return {kind: 'external', url: href};
  }
  const index = href.indexOf('#');
  const raw = index < 0 ? href : href.slice(0, index);
  const fragment = index < 0 ? '' : decodeURIComponent(href.slice(index + 1));
  if (!raw) {
    return {kind: 'note', path: source, fragment};
  }

  // 只拆解 Markdown 链接，不在前端拼接原文件的绝对路径或签发授权。
  const decoded = decodeURIComponent(raw).replaceAll('\\', '/');
  const target = decoded.replace(/^file:\/\/\/(?=[a-z]:\/)/i, '');
  const absolute = /^[a-z]:\//i.test(target);
  if (target.startsWith('/') || target.slice(absolute ? 2 : 0).includes(':') || /[\u0000-\u001f]/.test(target)) {
    throw new Error('不支持这种本地路径或链接协议。');
  }
  if (absolute || externalNote(source) || !target.toLowerCase().endsWith('.md')) {
    return {kind: 'local', target, fragment};
  }

  const folder = parent(source);
  const relative = folder ? folder + '/' + target : target;
  try {
    return {kind: 'note', path: normalize(relative), fragment};
  } catch {
    // 超出笔记库的相对路径只能交由宿主逐文件确认。
    return {kind: 'local', target, fragment};
  }
}
export function resolveImage(source: string, href: string): string {
  if (externalNote(source)) {
    throw new Error('此笔记未授权读取相邻图片。');
  }
  const decoded=decodeURIComponent(href);
  if(/^(?:[a-z][a-z\d+.-]*:|[/\\])/i.test(decoded))throw new Error('仅显示笔记文件夹内的图片');
  return normalize((parent(source)?parent(source)+'/':'')+decoded);
}
export function slug(text: string): string { return text.trim().toLocaleLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu,'').replace(/\s+/g,'-'); }
