import {describe,expect,it} from 'vitest';
import {Lexer} from 'marked';
import {fileLink,makeLink,normalize,resolveLink,resolveImage,slug} from '../src/paths';
describe('portable Markdown links',()=>{
 it.each(['资料/API 说明.md','资料/[草稿](v2)#100%.md','中文 空格/😀笔记.md'])('round trips %s',target=>{
  const link=makeLink('项目/计划.md',target),token=Lexer.lexInline(link)[0];expect(token.type).toBe('link');if(token.type==='link')expect(resolveLink('项目/计划.md',token.href)).toEqual({kind:'note',path:target,fragment:''});
 });
 it('preserves literal percent encodings without decoding twice',()=>expect(resolveLink('A.md','notes/a%2523b.md')).toEqual({kind:'note',path:'notes/a%23b.md',fragment:''}));
 it('resolves fragments after the file path',()=>expect(resolveLink('项目/A.md','../B.md#%E5%86%85%E5%AE%B9')).toEqual({kind:'note',path:'B.md',fragment:'内容'}));
 it('resolves self fragments without replacing documents',()=>expect(resolveLink('A.md','#标题')).toEqual({kind:'note',path:'A.md',fragment:'标题'}));
 it.each(['%2fetc/x.md','javascript:alert(1)','//host/x.md','https://bad.test/a.png/../x'])('rejects unsafe/non-note destination %s',path=>{if(!path.startsWith('https:'))expect(()=>resolveLink('A.md',path)).toThrow();else expect(resolveLink('A.md',path).kind).toBe('external');});
 it('does not permit external image loads',()=>{expect(()=>resolveImage('A.md','https://host/image.png')).toThrow();expect(()=>resolveImage('A.md','../image.png')).toThrow();});
 it('normalizes relative folders and Unicode headings',()=>{expect(normalize('a/../b/C.md')).toBe('b/C.md');expect(slug(' 第一个 标题！ ')).toBe('第一个-标题');});
});

it('外部笔记只向宿主提出打开请求，不直接读取相邻文件', () => {
 const path = 'external:grant/A.md';
 expect(() => resolveImage(path, 'image.png')).toThrow();
 expect(resolveLink(path, 'B.md')).toEqual({kind: 'local', target: 'B.md', fragment: ''});
 expect(resolveLink(path, '#标题')).toMatchObject({path, fragment: '标题'});
 expect(resolveLink(path, 'https://example.com').kind).toBe('external');
});

it.each([
  ['../x.md', '../x.md', ''],
  ['D:/中文%20目录/B.MD#标题', 'D:/中文 目录/B.MD', '标题'],
  ['file:///C:/文档/预算%23甲.pdf', 'C:/文档/预算#甲.pdf', ''],
  ['C:\\笔记\\附件.png', 'C:/笔记/附件.png', ''],
  ['实验%2520记录.log', '实验%20记录.log', ''],
  ['README', 'README', '']
])('本地链接 %s 需要宿主授权', (href, target, fragment) => {
  expect(resolveLink('原件.md', href)).toEqual({kind: 'local', target, fragment});
});

it.each(['file://host/x.pdf', 'external:fake/x.md', '%5C%5Cserver/a', 'a.txt%3Astream', 'data:text/html', 'x%0ay'])(
  '拒绝特殊协议或非本机路径 %s',
  href => {
    expect(() => resolveLink('external:test/原件.md', href)).toThrow();
  }
);

it('从真实文件位置计算相对链接，拒绝跨盘和内部标识', () => {
  expect(fileLink('D:/资料/项目/计划.md', 'd:/资料/参考/API 说明.md'))
    .toBe('[API 说明](../%E5%8F%82%E8%80%83/API%20%E8%AF%B4%E6%98%8E.md)');
  expect(() => fileLink('D:/a.md', 'E:/b.md')).toThrow('不同盘符');
  expect(() => fileLink('D:/a.md', 'external:id/b.md')).toThrow();
});
