const fileLanguages: Readonly<Record<string, string>> = {
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  jsx: 'jsx',
  tsx: 'tsx',
  py: 'python',
  java: 'java',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  cs: 'csharp',
  go: 'go',
  rs: 'rust',
  html: 'html',
  htm: 'html',
  css: 'css',
  json: 'json',
  sql: 'sql',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  ps1: 'powershell',
  yaml: 'yaml',
  yml: 'yaml',
  md: 'markdown',
  markdown: 'markdown',
  xml: 'xml',
  svg: 'xml'
};

// 扩展识别支持更多别名，自动打开文件时仍沿用原有的默认语言范围。
const extraLanguages: Readonly<Record<string, string>> = {
  mts: 'typescript',
  cts: 'typescript',
  hxx: 'cpp',
  jsonc: 'json',
  psm1: 'powershell',
  psd1: 'powershell',
  mdown: 'markdown',
  xsl: 'xml',
  xslt: 'xml',
  xsd: 'xml',
  config: 'xml'
};

export function initialTextLanguage(path: string): string {
  const extension = path.toLowerCase().split('.').at(-1) ?? '';
  return fileLanguages[extension] ?? 'plain';
}

export function textLanguageForPath(path: string | null): string {
  const name = path?.replace(/\\/g, '/').split('/').pop()?.toLowerCase() ?? '';
  const extension = name.includes('.') ? name.split('.').pop()! : '';
  return fileLanguages[extension] ?? extraLanguages[extension] ?? 'plain';
}
