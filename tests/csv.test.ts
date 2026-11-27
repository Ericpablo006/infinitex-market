import { describe, expect, it } from 'vitest';
import { csvCell, toCsv } from '@/lib/csv';
describe('CSV seguro', () => {
  it('neutraliza injeção de fórmula', () => { for (const f of ['=SOMA(A1)', '+cmd|calc', '@HYPERLINK("x")', '-2+3', '\tx']) expect(csvCell(f).replace(/^"/, '').startsWith("'")).toBe(true); });
  it('não altera números negativos legítimos nem texto comum', () => { expect(csvCell('-15')).toBe('-15'); expect(csvCell('-15,50')).toBe('-15,50'); expect(csvCell('Adubo')).toBe('Adubo'); });
  it('escapa aspas, separador e quebras de linha', () => { expect(csvCell('a;b')).toBe('"a;b"'); expect(csvCell('diz "oi"')).toBe('"diz ""oi"""'); expect(csvCell('l1\nl2')).toBe('"l1\nl2"'); });
  it('gera BOM, separador ; e CRLF; trata nulos', () => { const c = toCsv(['A', 'B'], [[1, null], ['x', undefined]]); expect(c.startsWith('﻿')).toBe(true); expect(c).toBe('﻿A;B\r\n1;\r\nx;\r\n'); });
});
