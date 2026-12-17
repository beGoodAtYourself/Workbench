import {describe, expect, it} from 'vitest';
import {splitClipboardText} from '../src/clipboard';

describe('剪贴板分页', () => {
  it('不拆开跨页代理项对，也不丢失原文', () => {
    const text = '文'.repeat(4095) + '😀' + '尾'.repeat(4096);
    const parts = splitClipboardText(text);
    expect(parts.map(part => part.length)).toEqual([4095, 4096, 2]);
    expect(parts[1].startsWith('😀')).toBe(true);
    expect(parts.join('')).toBe(text);
    expect(splitClipboardText('')).toEqual([]);
  });
});
