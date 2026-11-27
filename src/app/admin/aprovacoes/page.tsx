import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { formatBRL, formatDateTime } from '@/lib/br';
import { canAdmin, type PlatformRole } from '@/lib/rbac';

export const metadata = { title: 'Aprovações', robots: { index: false } };

async function revisar(fd: FormData) {
  'use server';
  const supabase = await createClient();
  const kind = String(fd.get('kind')), id = String(fd.get('id')), approve = fd.get('decision') === 'approve';
  const reason = String(fd.get('reason') ?? '').trim() || null;
  const r = kind === 'org' ? await supabase.rpc('review_organization', { p_org: id, p_approve: approve })
    : kind === 'doc' ? await supabase.from('product_documents').update({ status: approve ? 'approved' : 'rejected', reviewed_at: new Date().toISOString() }).eq('id', id)
    : await supabase.rpc('review_listing', { p_kind: kind, p_id: id, p_approve: approve, p_reason: reason });
  revalidatePath('/admin/aprovacoes');
  if (r.error) redirect('/admin/aprovacoes?erro=' + encodeURIComponent(r.error.code === 'P0001' ? r.error.message : 'Ação não permitida.'));
}

export default async function Aprovacoes({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login?next=/admin/aprovacoes');
  const { data: staff } = await supabase.from('platform_staff').select('role').eq('user_id', user.id);
  if (!canAdmin((staff ?? []).map((s) => s.role as PlatformRole), 'empresas')) redirect('/conta');
  const [{ data: orgs }, { data: prods }, { data: svcs }, { data: docs }] = await Promise.all([
    supabase.from('organizations').select('id, trade_name, legal_name, cnpj, cpf, created_at').eq('status', 'pending').order('created_at'),
    supabase.from('products').select('id, name, price_cents, created_at, organizations(trade_name)').eq('approval', 'pending').is('deleted_at', null).order('created_at'),
    supabase.from('service_listings').select('id, title, created_at, organizations(trade_name)').eq('approval', 'pending').is('deleted_at', null).order('created_at'),
    supabase.from('product_documents').select('id, kind, number, storage_path, created_at, products(name)').eq('status', 'pending').order('created_at'),
  ]);
  for (const d of (docs ?? []) as any[]) d.url = (await supabase.storage.from('org-documents').createSignedUrl(d.storage_path, 300)).data?.signedUrl;
  const Row = ({ kind, id, title, sub, url }: { kind: string; id: string; title: string; sub: string; url?: string }) => (
    <li className="card space-y-2"><div><p className="font-medium">{title}</p><p className="text-xs text-marinho/60">{sub}</p>{url && <a href={url} target="_blank" rel="noopener noreferrer" className="text-xs text-verde-500 underline">Abrir documento (link temporário)</a>}</div>
      <form action={revisar} className="flex flex-wrap items-center gap-2"><input type="hidden" name="kind" value={kind} /><input type="hidden" name="id" value={id} />
        {kind !== 'org' && kind !== 'doc' && <input name="reason" placeholder="Motivo (obrigatório para rejeitar)" className="input max-w-xs" />}
        <button name="decision" value="approve" className="btn-primary text-xs">Aprovar</button><button name="decision" value="reject" className="btn-outline text-xs">Rejeitar</button></form></li>);
  const sections: [string, React.ReactNode[]][] = [
    ['Empresas', (orgs ?? []).map((o) => <Row key={o.id} kind="org" id={o.id} title={`${o.trade_name} (${o.legal_name})`} sub={`Documento ${o.cnpj ?? o.cpf} · ${formatDateTime(o.created_at)}`} />)],
    ['Produtos', ((prods ?? []) as any[]).map((p) => <Row key={p.id} kind="product" id={p.id} title={p.name} sub={`${p.organizations?.trade_name} · ${formatBRL(p.price_cents)}`} />)],
    ['Serviços', ((svcs ?? []) as any[]).map((s) => <Row key={s.id} kind="service" id={s.id} title={s.title} sub={s.organizations?.trade_name} />)],
    ['Documentos de produtos regulados', ((docs ?? []) as any[]).map((d) => <Row key={d.id} kind="doc" id={d.id} title={`${d.kind}${d.number ? ' nº ' + d.number : ''} — ${d.products?.name}`} sub={`${d.url ? '' : 'Arquivo indisponível'}`} url={d.url} />)],
  ];
  return (
    <div className="space-y-6"><h1 className="text-2xl font-bold">Aprovações pendentes</h1>
      {sp.erro && <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm">{sp.erro}</p>}
      {sections.map(([t, items]) => <section key={t}><h2 className="mb-2 font-semibold">{t} ({items.length})</h2>{items.length ? <ul className="space-y-2">{items}</ul> : <p className="text-sm text-marinho/60">Nada pendente.</p>}</section>)}
    </div>);
}
