import { describe, expect, it } from 'vitest';
import { enderecoSchema, orcamentoSchema, propostaSchema } from '@/lib/schemas';

const uuid = '3f2a1c9e-8b7d-4e6f-a5c4-1d2e3f4a5b6c';
const q = { sellerOrgId: uuid, description: 'Preciso de 50 unidades para a safra', quantity: '50', itemDescription: 'Pulverizador' };
describe('orçamento', () => {
  it('aceita dados válidos e converte quantidade com vírgula', () => { const r = orcamentoSchema.safeParse({ ...q, quantity: '2,5' }); expect(r.success && r.data.quantity).toBe(2.5); });
  it('rejeita descrição curta, quantidade zero e UF inválida', () => {
    expect(orcamentoSchema.safeParse({ ...q, description: 'curto' }).success).toBe(false);
    expect(orcamentoSchema.safeParse({ ...q, quantity: '0' }).success).toBe(false);
    expect(orcamentoSchema.safeParse({ ...q, quantity: 'abc' }).success).toBe(false);
    expect(orcamentoSchema.safeParse({ ...q, state: 'XYZ' }).success).toBe(false);
  });
  it('vendedor precisa ser UUID', () => expect(orcamentoSchema.safeParse({ ...q, sellerOrgId: 'x' }).success).toBe(false));
});
describe('proposta', () => {
  const p = { quoteId: uuid, total: '12.000,00', validDays: '7' };
  it('converte para centavos', () => { const r = propostaSchema.safeParse(p); expect(r.success && r.data.total).toBe(1200000); });
  it('rejeita valor zero e validade fora de 1–90 dias', () => {
    expect(propostaSchema.safeParse({ ...p, total: '0' }).success).toBe(false);
    expect(propostaSchema.safeParse({ ...p, validDays: '0' }).success).toBe(false);
    expect(propostaSchema.safeParse({ ...p, validDays: '91' }).success).toBe(false);
    expect(propostaSchema.safeParse({ ...p, validDays: '2.5' }).success).toBe(false);
  });
});
describe('endereço', () => {
  const e = { recipient: 'Carol', cep: '38400-000', street: 'Av. Rural', number: '100', district: 'Centro', city: 'Uberlândia', state: 'mg' };
  it('normaliza UF', () => { const r = enderecoSchema.safeParse(e); expect(r.success && r.data.state).toBe('MG'); });
  it('rejeita CEP inválido', () => expect(enderecoSchema.safeParse({ ...e, cep: '123' }).success).toBe(false));
});
