import { headers } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getSellerContext } from '@/lib/seller';
import { ORG_ROLES, ROLE_LABELS, can, type OrgRole } from '@/lib/rbac';
import { ConfirmButton } from '@/components/forms';
import { Alert } from '@/components/ui';
import { siteUrl } from '@/lib/env';
import { z } from 'zod';

async function convidar(fd: FormData) {
  'use server';
  const org = String(fd.get('orgId'));
  const parsed = z.object({ email: z.string().trim().toLowerCase().email(), role: z.enum(ORG_ROLES) }).safeParse({ email: fd.get('email'), role: fd.get('role') });
  if (!parsed.success) redirect(`/vendedor/equipe?org=${org}&erro=${encodeURIComponent('Informe um e-mail válido e o papel.')}`);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('invite_member', { p_org: org, p_email: parsed.data.email, p_role: parsed.data.role });
  if (error) redirect(`/vendedor/equipe?org=${org}&erro=${encodeURIComponent(error.code === '42501' ? 'Sem permissão.' : 'Não foi possível criar o convite.')}`);
  // O envio por e-mail depende de SMTP; enquanto isso, o link é exibido uma única vez para o administrador repassar.
  redirect(`/vendedor/equipe?org=${org}&convite=${encodeURIComponent(`${siteUrl()}/convite/${data}`)}`);
}
async function alterar(fd: FormData) {
  'use server';
  const org = String(fd.get('orgId')), user = String(fd.get('userId')), op = String(fd.get('op'));
  const supabase = await createClient();
  const r = op === 'remove' ? await supabase.from('organization_members').delete().eq('organization_id', org).eq('user_id', user)
    : await supabase.from('organization_members').update({ role: String(fd.get('role')) }).eq('organization_id', org).eq('user_id', user);
  revalidatePath('/vendedor/equipe');
  if (r.error) redirect(`/vendedor/equipe?org=${org}&erro=${encodeURIComponent(r.error.message.includes('administrador') ? 'A empresa precisa de ao menos um administrador.' : 'Operação não permitida.')}`);
}

export default async function Equipe({ searchParams }: { searchParams: Promise<{ org?: string; erro?: string; convite?: string }> }) {
  const sp = await searchParams; const ctx = await getSellerContext(sp.org);
  if (!can(ctx.role, 'members.manage')) return <Alert>Apenas administradores da empresa gerenciam a equipe.</Alert>;
  const supabase = await createClient();
  const [{ data: members }, { data: invites }] = await Promise.all([
    supabase.from('organization_members').select('user_id, role, active, profiles(full_name)').eq('organization_id', ctx.org.id),
    supabase.from('organization_invitations').select('id, email, role, expires_at').eq('organization_id', ctx.org.id).is('accepted_at', null).gt('expires_at', new Date().toISOString()),
  ]);
  const hid = <input type="hidden" name="orgId" value={ctx.org.id} />;
  return (
    <div className="space-y-5"><h1 className="text-2xl font-bold">Equipe e permissões</h1>
      {sp.erro && <Alert>{sp.erro}</Alert>}
      {sp.convite && <Alert kind="success">Convite criado. Envie este link ao convidado (válido por 7 dias, uso único; ele precisa entrar com o e-mail convidado): <code className="break-all">{sp.convite}</code></Alert>}
      <section className="card"><h2 className="mb-2 font-semibold">Membros</h2><ul className="space-y-2 text-sm">{((members ?? []) as any[]).map((m) => (
        <li key={m.user_id} className="flex flex-wrap items-center justify-between gap-2"><span>{m.profiles?.full_name || m.user_id.slice(0, 8)} <span className="text-marinho/60">· {ROLE_LABELS[m.role as OrgRole]}</span></span>
          <span className="flex gap-2"><form action={alterar} className="flex gap-1">{hid}<input type="hidden" name="userId" value={m.user_id} /><input type="hidden" name="op" value="role" />
            <select name="role" defaultValue={m.role} className="input py-1 text-xs" aria-label="Papel">{ORG_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select><button className="btn-outline text-xs">Alterar</button></form>
            <form action={alterar}>{hid}<input type="hidden" name="userId" value={m.user_id} /><input type="hidden" name="op" value="remove" /><ConfirmButton message="Remover este membro da empresa?">Remover</ConfirmButton></form></span></li>))}</ul></section>
      <section className="card"><h2 className="mb-2 font-semibold">Convidar</h2>
        <form action={convidar} className="flex flex-wrap items-end gap-2">{hid}<div><label className="label" htmlFor="em">E-mail</label><input id="em" name="email" type="email" required className="input" /></div>
          <div><label className="label" htmlFor="rl">Papel</label><select id="rl" name="role" className="input">{ORG_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select></div><button className="btn-primary">Criar convite</button></form>
        {(invites ?? []).length > 0 && <ul className="mt-3 text-sm text-marinho/70">{(invites ?? []).map((i) => <li key={i.id}>Pendente: {i.email} ({ROLE_LABELS[i.role as OrgRole]})</li>)}</ul>}</section>
    </div>);
}
