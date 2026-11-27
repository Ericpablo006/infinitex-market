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
