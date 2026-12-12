import {describe, expect, it} from 'vitest';
import {csvCell, toCsv} from '@/lib/csv';

describe('csvCell()', () => {
  it('membungkus sel yang berisi koma, kutip, atau baris baru', () => {
    expect(csvCell('Budi, "Si" Kecil')).toBe('"Budi, ""Si"" Kecil"');
    expect(csvCell('baris1\nbaris2')).toBe('"baris1\nbaris2"');
  });

  it.each(['=1+1', '+62812345', '-5+3', '@SUM(A1)'])('menetralkan sel berawalan rumus: %s', (input) => {
    expect(csvCell(input)).toBe(`'${input}`);
  });

  it('null → kosong; angka dan tanggal tidak diubah', () => {
    expect(csvCell(null)).toBe('');
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell(new Date('2026-12-20T03:00:00Z'))).toBe('2026-12-20T03:00:00.000Z');
  });
});

describe('toCsv()', () => {
  it('memakai CRLF dan diakhiri CRLF', () => {
    expect(toCsv(['a', 'b'], [[1, 'x,y']])).toBe('a,b\r\n1,"x,y"\r\n');
  });
});
