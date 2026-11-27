'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { isValidPhone, onlyDigits } from '@/lib/br';
import { organizacaoSchema } from '@/lib/schemas';
import type { FormState } from '../auth/actions';

export async function atualizarPerfilAction(_: FormState, fd: FormData): Promise<FormState> {
  const fullName = String(fd.get('fullName') ?? '').trim();
  const phone = String(fd.get('phone') ?? '');
  if (fullName.length < 3) return { fieldErrors: { fullName: 'Informe o nome completo' } };
  if (!isValidPhone(phone)) return { fieldErrors: { phone: 'Telefone inválido' } };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'Sessão expirada. Entre novamente.' };
  const { error } = await supabase.from('profiles').update({ full_name: fullName, phone: onlyDigits(phone) }).eq('id', user.id);
  if (error) return { error: 'Não foi possível salvar os dados.' };
  revalidatePath('/conta');
  return { ok: 'Dados atualizados.' };
}

export async function criarEmpresaAction(_: FormState, fd: FormData): Promise<FormState> {
  const parsed = organizacaoSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) {
    const fe: Record<string, string> = {};
    for (const i of parsed.error.issues) { const k = String(i.path[0] ?? ''); if (k && !fe[k]) fe[k] = i.message; }
    return { fieldErrors: fe };
  }
  const v = parsed.data, d = onlyDigits(v.document);
  const supabase = await createClient();
  const { error } = await supabase.rpc('create_organization', {
    p_legal_name: v.legalName, p_trade_name: v.tradeName, p_cnpj: d.length === 14 ? d : null, p_cpf: d.length === 11 ? d : null,
    p_kind: v.kind, p_is_seller: true, p_is_service_provider: v.kind === 'prestador_autonomo',
  });
  if (error) return { error: error.message.includes('duplicate') ? 'Já existe uma empresa cadastrada com este documento.' : 'Não foi possível cadastrar a empresa.' };
  revalidatePath('/conta');
  return { ok: 'Empresa cadastrada! Ela ficará visível no marketplace após a aprovação da INFINITEX RURAL.' };
}
