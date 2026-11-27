import { describe, expect, it } from 'vitest';
import { entregaSchema, produtoSchema, servicoSchema } from '@/lib/schemas';

const cat = '3f2a1c9e-8b7d-4e6f-a5c4-1d2e3f4a5b6c';
const base = { name: 'Pulverizador 20L', categoryId: cat, price: 'R$ 1.250,50', unit: 'un' };
describe('produto', () => {
  it('converte preço para centavos', () => { const r = produtoSchema.safeParse(base); expect(r.success && r.data.price).toBe(125050); });
  it('rejeita promoção >= preço', () => expect(produtoSchema.safeParse({ ...base, promo: '1250,50' }).success).toBe(false));
  it('aceita promoção menor e opcionais vazios', () => { const r = produtoSchema.safeParse({ ...base, promo: '999,90', weight: '', state: '' }); expect(r.success && r.data.promo).toBe(99990); expect(r.success && r.data.weight).toBeNull(); });
  it('rejeita preço inválido, categoria ausente e UF inválida', () => {
    expect(produtoSchema.safeParse({ ...base, price: 'abc' }).success).toBe(false);
    expect(produtoSchema.safeParse({ ...base, categoryId: '' }).success).toBe(false);
    expect(produtoSchema.safeParse({ ...base, state: 'MGX' }).success).toBe(false);
  });
  it('checkboxes viram boolean', () => { const r = produtoSchema.safeParse({ ...base, allowsDirect: 'on' }); expect(r.success && r.data.allowsDirect).toBe(true); expect(r.success && r.data.allowsQuote).toBe(false); });
});
describe('serviço e entrega', () => {
  it('serviço sem preço = sob orçamento', () => { const r = servicoSchema.safeParse({ title: 'Análise de solo', categoryId: cat }); expect(r.success && r.data.price).toBeNull(); });
  it('entrega: UFs normalizadas e validadas', () => {
    const r = entregaSchema.safeParse({ method: 'shipping', name: 'Própria', price: '30,00', states: 'mg, sp' }); expect(r.success && r.data.states).toEqual(['MG', 'SP']);
    expect(entregaSchema.safeParse({ method: 'shipping', name: 'X1', price: '0', states: 'Minas' }).success).toBe(false);
    expect(entregaSchema.safeParse({ method: 'teleporte', name: 'X1', price: '0' }).success).toBe(false);
  });
});
