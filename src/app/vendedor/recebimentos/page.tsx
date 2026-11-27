import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getSellerContext, dbMessage } from '@/lib/seller';
import { getProvider } from '@/lib/payments';
import { ProviderError } from '@/lib/payments/types';
import { can } from '@/lib/rbac';
import { isValidCpf, onlyDigits, parseBRLToCents, isValidCep } from '@/lib/br';
import { siteUrl } from '@/lib/env';
import { rateLimit } from '@/lib/ratelimit';
import { Alert } from '@/components/ui';
import { StatefulForm, FField } from '@/components/forms';
import type { FormState } from '@/app/auth/actions';

export const metadata = { title: 'Recebimentos', robots: { index: false } };
const ST: Record<string, string> = { awaiting: 'Aguardando análise do provedor', pending: 'Pendente: complete o cadastro no provedor', approved: 'Aprovada — você já pode vender e receber', rejected: 'Rejeitada pelo provedor' };

async function habilitar(_: FormState, fd: FormData): Promise<FormState> {
  'use server';
  const str = (k: string) => String(fd.get(k) ?? '').trim();
  const ctx = await getSellerContext(str('orgId'));
  if (!can(ctx.role, 'org.manage')) return { error: 'Apenas administradores da empresa habilitam recebimentos.' };
  if (!rateLimit(`seller-acct:${ctx.org.id}`, 3, 3_600_000).ok) return { error: 'Muitas tentativas. Tente novamente mais tarde.' };
  const provider = getProvider();
  if (!provider.createSellerAccount) return { error: 'O provedor atual não exige conta de recebimento.' };
  const income = parseBRLToCents(str('income')); const cep = str('postalCode');
  const fe: Record<string, string> = {};
  if (!income || income <= 0) fe.income = 'Informe o faturamento/renda mensal estimado';
  if (!isValidCep(cep)) fe.postalCode = 'CEP inválido'; if (str('address').length < 3) fe.address = 'Informe o logradouro';
  if (!str('addressNumber')) fe.addressNumber = 'Informe o número'; if (str('province').length < 2) fe.province = 'Informe o bairro';
  if (!/^\d{10,11}$/.test(onlyDigits(str('mobilePhone')))) fe.mobilePhone = 'Celular inválido'; if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(str('email'))) fe.email = 'E-mail inválido';
  if (Object.keys(fe).length) return { fieldErrors: fe };
  const db = createAdminClient();
  const { data: org } = await db.from('organizations').select('legal_name, cnpj, cpf, kind').eq('id', ctx.org.id).single();
  const document = org!.cnpj ?? org!.cpf!;
  const isPf = onlyDigits(document).length === 11;
  if (isPf && (!/^\d{4}-\d{2}-\d{2}$/.test(str('birthDate')) || !isValidCpf(document))) return { fieldErrors: { birthDate: 'Informe a data de nascimento do titular' } };
  if (!isPf && !['MEI', 'LIMITED', 'INDIVIDUAL', 'ASSOCIATION'].includes(str('companyType'))) return { fieldErrors: { companyType: 'Selecione o tipo de empresa' } };
  const { data: exists } = await db.from('seller_provider_accounts').select('organization_id').eq('organization_id', ctx.org.id).eq('provider', provider.name).maybeSingle();
  if (exists) return { error: 'Esta empresa já possui conta de recebimento no provedor.' };
  try {
    const acct = await provider.createSellerAccount({ name: org!.legal_name, email: str('email'), document, mobilePhone: str('mobilePhone'), incomeCents: income!, postalCode: cep, address: str('address'), addressNumber: str('addressNumber'), complement: str('complement') || undefined, province: str('province'), birthDate: isPf ? str('birthDate') : undefined, companyType: isPf ? undefined : (str('companyType') as 'MEI'), webhookUrl: `${siteUrl()}/api/webhooks/payments`, alertEmail: process.env.PAYMENTS_ALERT_EMAIL ?? str('email') });
    const { error } = await db.from('seller_provider_accounts').insert({ organization_id: ctx.org.id, provider: provider.name, provider_account_id: acct.accountId, wallet_id: acct.walletId, status: 'awaiting' });
    if (error) return { error: 'Conta criada no provedor, mas não foi possível registrá-la. Contate o suporte com o e-mail informado.' };
  } catch (e) { if (e instanceof ProviderError) return { error: e.code === 'rejected' ? `O provedor recusou o cadastro: ${e.message}` : 'Provedor indisponível. Tente novamente.' }; throw e; }
  revalidatePath('/vendedor/recebimentos');
  return { ok: 'Conta de recebimento criada. O provedor enviará um e-mail ao titular para completar o cadastro (documentos e conta bancária). O status aqui é atualizado automaticamente.' };
}

export default async function Recebimentos({ searchParams }: { searchParams: Promise<{ org?: string }> }) {
  const ctx = await getSellerContext((await searchParams).org);
  if (!can(ctx.role, 'org.manage') && !can(ctx.role, 'finance.read')) return <Alert>Sem permissão.</Alert>;
  const provider = getProvider();
  const { data: acct } = await (await createClient()).from('seller_provider_accounts').select('status, provider, created_at').eq('organization_id', ctx.org.id).eq('provider', provider.name).maybeSingle();
  return (
    <div className="space-y-5"><h1 className="text-2xl font-bold">Recebimentos</h1>
      {!provider.createSellerAccount ? <Alert kind="info">No ambiente de simulação local não há conta de recebimento: nenhum dinheiro real é movimentado.</Alert> : acct ? (
        <section className="card text-sm"><p>Provedor: <strong>{provider.name === 'asaas' ? 'Asaas' : provider.name}</strong>{provider.sandbox ? ' (TESTES)' : ''}</p><p className="mt-1">Situação: <strong>{ST[acct.status]}</strong></p>
          <p className="mt-2 text-marinho/70">Com a conta aprovada, o valor de cada venda (já descontada a comissão) é repassado automaticamente pelo provedor via split, conforme as regras e prazos dele. Você não precisa fazer nada a cada venda.</p></section>
      ) : (
        <section className="card"><p className="mb-3 text-sm text-marinho/70">Para vender com pagamento online, a empresa precisa de uma conta de recebimento no provedor de pagamentos (Asaas). Criamos a conta com os dados abaixo e o titular conclui a validação (documentos e conta bancária) pelo e-mail que o provedor enviar. Seus dados cadastrais (CPF/CNPJ) são os da empresa já cadastrada.</p>
          <StatefulForm action={habilitar} hidden={{ orgId: ctx.org.id }} submit="Habilitar recebimentos" pending="Criando conta…">
            <div className="grid gap-3 sm:grid-cols-2"><FField label="E-mail do titular" name="email" type="email" required /><FField label="Celular do titular" name="mobilePhone" required inputMode="tel" /></div>
            <FField label="Faturamento/renda mensal estimado (R$)" name="income" required inputMode="decimal" />
            <div className="grid gap-3 sm:grid-cols-3"><FField label="CEP" name="postalCode" required /><div className="sm:col-span-2"><FField label="Logradouro" name="address" required /></div></div>
            <div className="grid gap-3 sm:grid-cols-3"><FField label="Número" name="addressNumber" required /><FField label="Complemento" name="complement" /><FField label="Bairro" name="province" required /></div>
            <div className="grid gap-3 sm:grid-cols-2"><FField label="Data de nascimento (somente CPF)" name="birthDate" type="date" /><FField as="select" label="Tipo de empresa (somente CNPJ)" name="companyType"><option value="">—</option><option value="MEI">MEI</option><option value="LIMITED">Limitada</option><option value="INDIVIDUAL">Empresário individual</option><option value="ASSOCIATION">Associação/cooperativa</option></FField></div></StatefulForm></section>)}</div>);
}
