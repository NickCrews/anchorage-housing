import { describe, expect, it } from 'vitest';

import { blank, formatCsvRow, parseCsv } from '../src/csv.ts';

describe('csv', () => {
  it('round-trips quotes, commas, newlines and surrounding space', () => {
    const header = ['a', 'b', 'c'];
    const row = { a: 'SMITH, JOHN', b: 'said "hi"', c: ' padded\nline ' };
    const text = `${header.join(',')}\n${formatCsvRow(header, row)}\n`;
    expect(parseCsv(text)).toEqual({ header, rows: [row] });
  });

  it('reads empty fields, CRLF and a missing final newline', () => {
    expect(parseCsv('a,b\r\n,x\r\ny,').rows).toEqual([
      { a: '', b: 'x' },
      { a: 'y', b: '' },
    ]);
  });

  it('rejects a row with the wrong number of fields', () => {
    expect(() => parseCsv('a,b\n1,2,3\n')).toThrow('line 2');
  });

  it('reads an empty or whitespace field as null, and leaves others as they are', () => {
    expect(['', ' \n', ' a '].map(blank)).toEqual([null, null, ' a ']);
  });
});
