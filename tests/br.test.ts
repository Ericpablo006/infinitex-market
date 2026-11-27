import { describe, expect, it } from 'vitest';
import { formatBRL, isValidCnpj, isValidCpf, isValidPhone, maskCep, maskCnpj, maskCpf, maskPhone, parseBRLToCents } from '@/lib/br';

describe('CPF/CNPJ', () => {
  it('valida CPF', () => { expect(isValidCpf('529.982.247-25')).toBe(true); expect(isValidCpf('111.111.111-11')).toBe(false); expect(isValidCpf('529.982.247-24')).toBe(false); expect(isValidCpf('123')).toBe(false); });
  it('valida CNPJ', () => { expect(isValidCnpj('11.222.333/0001-81')).toBe(true); expect(isValidCnpj('11.222.333/0001-82')).toBe(false); expect(isValidCnpj('00000000000000')).toBe(false); });
});
describe('máscaras', () => {
  it('CPF', () => expect(maskCpf('52998224725')).toBe('529.982.247-25'));
  it('CNPJ', () => expect(maskCnpj('11222333000181')).toBe('11.222.333/0001-81'));
  it('CEP', () => expect(maskCep('38400000')).toBe('38400-000'));
  it('telefone fixo e celular', () => { expect(maskPhone('3433334444')).toBe('(34) 3333-4444'); expect(maskPhone('34999990000')).toBe('(34) 99999-0000'); expect(isValidPhone('(34) 99999-0000')).toBe(true); expect(isValidPhone('123')).toBe(false); });
  it('máscara parcial não quebra', () => { expect(maskCpf('5299')).toBe('529.9'); expect(maskPhone('3')).toBe('3'); });
});
describe('moeda BRL (centavos)', () => {
  it('formata', () => expect(formatBRL(7990).replace(/\s/g, ' ')).toBe('R$ 79,90'));
  it('interpreta', () => { expect(parseBRLToCents('R$ 1.234,56')).toBe(123456); expect(parseBRLToCents('79,9')).toBe(7990); expect(parseBRLToCents('abc')).toBeNull(); });
});
