import { describe, expect, it } from 'vitest';
import { cadastroSchema, loginSchema, organizacaoSchema, redefinirSchema } from '@/lib/schemas';

const base = { fullName: 'Maria Souza', email: 'MARIA@exemplo.com', personType: 'pf', document: '529.982.247-25', phone: '(34) 99999-0000', password: 'Senha12345Forte', acceptTerms: 'on' };
describe('cadastro', () => {
  it('aceita dados válidos e normaliza e-mail', () => { const r = cadastroSchema.safeParse(base); expect(r.success).toBe(true); if (r.success) expect(r.data.email).toBe('maria@exemplo.com'); });
  it('rejeita CPF inválido', () => expect(cadastroSchema.safeParse({ ...base, document: '111.111.111-11' }).success).toBe(false));
  it('PJ exige CNPJ válido', () => { expect(cadastroSchema.safeParse({ ...base, personType: 'pj', document: '11.222.333/0001-81' }).success).toBe(true); expect(cadastroSchema.safeParse({ ...base, personType: 'pj', document: '529.982.247-25' }).success).toBe(false); });
  it('exige aceite dos termos', () => { const { acceptTerms: _a, ...rest } = base; expect(cadastroSchema.safeParse(rest).success).toBe(false); });
  it('senha fraca é rejeitada', () => { expect(cadastroSchema.safeParse({ ...base, password: 'curta' }).success).toBe(false); expect(redefinirSchema.safeParse({ password: 'semnumeroAAAAAA' }).success).toBe(false); });
});
describe('login e organização', () => {
  it('login exige e-mail válido', () => { expect(loginSchema.safeParse({ email: 'x', password: 'a' }).success).toBe(false); expect(loginSchema.safeParse({ email: 'a@b.co', password: 'a' }).success).toBe(true); });
  it('organização aceita CNPJ ou CPF válidos', () => {
    const o = { legalName: 'Alfa Agro Ltda', tradeName: 'Alfa', kind: 'empresa' };
    expect(organizacaoSchema.safeParse({ ...o, document: '11.222.333/0001-81' }).success).toBe(true);
    expect(organizacaoSchema.safeParse({ ...o, document: '529.982.247-25' }).success).toBe(true);
    expect(organizacaoSchema.safeParse({ ...o, document: '12345678000100' }).success).toBe(false);
  });
});
