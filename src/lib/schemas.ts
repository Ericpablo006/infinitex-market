import { z } from 'zod';
import { isValidCnpj, isValidCpf, isValidPhone, onlyDigits } from './br';

const senha = z.string().min(10, 'Use ao menos 10 caracteres')
  .regex(/[a-z]/, 'Inclua uma letra minúscula').regex(/[A-Z]/, 'Inclua uma letra maiúscula').regex(/\d/, 'Inclua um número');

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('E-mail inválido'),
  password: z.string().min(1, 'Informe a senha'),
});

export const cadastroSchema = z.object({
  fullName: z.string().trim().min(3, 'Informe o nome completo').max(120),
  email: z.string().trim().toLowerCase().email('E-mail inválido'),
  personType: z.enum(['pf', 'pj']),
  document: z.string(),
  phone: z.string().refine(isValidPhone, 'Telefone inválido'),
  password: senha,
  acceptTerms: z.literal('on', { error: 'É necessário aceitar os Termos de Uso e a Política de Privacidade' }),
}).superRefine((v, ctx) => {
  const ok = v.personType === 'pf' ? isValidCpf(v.document) : isValidCnpj(v.document);
  if (!ok) ctx.addIssue({ code: 'custom', path: ['document'], message: v.personType === 'pf' ? 'CPF inválido' : 'CNPJ inválido' });
});

export const recuperarSchema = z.object({ email: z.string().trim().toLowerCase().email('E-mail inválido') });
export const redefinirSchema = z.object({ password: senha });

export const organizacaoSchema = z.object({
  legalName: z.string().trim().min(3).max(160),
  tradeName: z.string().trim().min(2).max(100),
  document: z.string(),
  kind: z.enum(['empresa', 'prestador_autonomo']),
}).superRefine((v, ctx) => {
  const d = onlyDigits(v.document);
  const ok = d.length === 14 ? isValidCnpj(d) : isValidCpf(d);
  if (!ok) ctx.addIssue({ code: 'custom', path: ['document'], message: 'CPF/CNPJ inválido' });
});

import { parseBRLToCents } from './br';
const money = (msg: string) => z.string().transform((v, ctx) => { const c = parseBRLToCents(v); if (c === null || c < 0) { ctx.addIssue({ code: 'custom', message: msg }); return z.NEVER; } return c; });
const optMoney = z.string().optional().transform((v, ctx) => { if (!v || !v.trim()) return null; const c = parseBRLToCents(v); if (c === null || c < 0) { ctx.addIssue({ code: 'custom', message: 'Valor inválido' }); return z.NEVER; } return c; });
const optInt = z.string().optional().transform((v) => (v && v.trim() !== '' && !isNaN(Number(v)) ? Math.round(Number(v)) : null));
const optText = z.string().trim().max(2000).optional().transform((v) => (v ? v : null));
const uf = z.string().trim().toUpperCase().optional().transform((v) => (v ? v : null)).refine((v) => v === null || /^[A-Z]{2}$/.test(v), 'UF inválida');

export const produtoSchema = z.object({
  name: z.string().trim().min(3, 'Informe o nome (mín. 3 caracteres)').max(200),
  categoryId: z.string().uuid('Selecione a categoria'),
  subcategoryId: z.string().optional().transform((v) => (v ? v : null)),
  description: optText, brand: optText, manufacturer: optText, sku: optText,
  price: money('Informe um preço válido'), promo: optMoney,
  unit: z.string().trim().min(1).max(20).default('un'),
  weight: optInt, length: optInt, width: optInt, height: optInt,
  city: optText, state: uf, deliveryInfo: optText,
  allowsDirect: z.string().optional().transform((v) => v === 'on'),
  allowsQuote: z.string().optional().transform((v) => v === 'on'),
}).superRefine((v, ctx) => {
  if (v.promo !== null && v.promo >= v.price) ctx.addIssue({ code: 'custom', path: ['promo'], message: 'A promoção deve ser menor que o preço' });
});

export const servicoSchema = z.object({
  title: z.string().trim().min(3, 'Informe o título').max(200),
  categoryId: z.string().uuid('Selecione a categoria'),
  description: optText, price: optMoney, priceUnit: optText,
  city: optText, state: uf, availability: optText, conditions: optText,
});

export const entregaSchema = z.object({
  method: z.enum(['shipping', 'pickup', 'arranged']),
  name: z.string().trim().min(2, 'Informe o nome').max(100),
  price: money('Valor inválido'),
  days: optInt,
  states: z.string().optional().transform((v) => (v ? v.split(/[\s,;]+/).map((s) => s.toUpperCase()).filter(Boolean) : null)).refine((v) => v === null || v.every((s) => /^[A-Z]{2}$/.test(s)), 'Use siglas de UF separadas por vírgula'),
});

export const orcamentoSchema = z.object({
  sellerOrgId: z.string().uuid(),
  productId: z.string().optional().transform((v) => v || null),
  serviceId: z.string().optional().transform((v) => v || null),
  description: z.string().trim().min(10, 'Descreva sua necessidade (mín. 10 caracteres)').max(4000),
  quantity: z.string().transform((v, ctx) => { const n = Number(v.replace(',', '.')); if (!isFinite(n) || n <= 0) { ctx.addIssue({ code: 'custom', message: 'Informe uma quantidade maior que zero' }); return z.NEVER; } return n; }),
  unit: z.string().trim().max(20).default('un'),
  itemDescription: z.string().trim().min(2, 'Informe o item').max(300),
  city: z.string().trim().max(100).optional(),
  state: z.string().trim().optional().refine((v) => !v || /^[A-Za-z]{2}$/.test(v), 'UF inválida'),
  neededBy: z.string().optional().transform((v) => v || null).refine((v) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Data inválida'),
  buyerOrgId: z.string().optional().transform((v) => v || null),
});

export const propostaSchema = z.object({
  quoteId: z.string().uuid(),
  total: z.string().transform((v, ctx) => { const c = parseBRLToCents(v); if (c === null || c <= 0) { ctx.addIssue({ code: 'custom', message: 'Informe um valor maior que zero' }); return z.NEVER; } return c; }),
  validDays: z.string().transform((v, ctx) => { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > 90) { ctx.addIssue({ code: 'custom', message: 'Validade de 1 a 90 dias' }); return z.NEVER; } return n; }),
  paymentTerms: optText, deliveryTerms: optText, availability: optText, notes: optText,
});

export const enderecoSchema = z.object({
  recipient: z.string().trim().min(2, 'Informe o destinatário').max(120),
  cep: z.string().refine((v) => /^\d{8}$/.test(v.replace(/\D/g, '')), 'CEP inválido'),
  street: z.string().trim().min(2, 'Informe a rua').max(200), number: z.string().trim().min(1, 'Informe o número').max(20),
  complement: optText, district: z.string().trim().min(2, 'Informe o bairro').max(100), city: z.string().trim().min(2, 'Informe a cidade').max(100),
  state: z.string().trim().toUpperCase().refine((v) => /^[A-Z]{2}$/.test(v), 'UF inválida'),
});
