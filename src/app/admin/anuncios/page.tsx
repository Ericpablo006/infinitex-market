import { createClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin';
import { anuncioAction } from '../actions';
import { formatBRL } from '@/lib/br';
import { Alert } from '@/components/ui';

export default async function Anuncios({ searchParams }: { searchParams: Promise<{ q?: string; erro?: string }> }) {
  await requireAdmin('empresas'); const sp = await searchParams; const supabase = await createClient();
  let pq = supabase.from('products').select('id, name, price_cents, status, approval, featured, organizations(trade_name)').is('deleted_at', null).order('created_at', { ascending: false }).limit(100);
  let sq = supabase.from('service_listings').select('id, title, status, approval, organizations(trade_name)').is('deleted_at', null).order('created_at', { ascending: false }).limit(100);
  if (sp.q) { const t = `%${sp.q.replace(/[%,()*]/g, ' ')}%`; pq = pq.ilike('name', t); sq = sq.ilike('title', t); }
  const [{ data: prods }, { data: svcs }] = await Promise.all([pq, sq]);
  const f = (kind: string, id: string, op: string, label: string) => <form action={anuncioAction}><input type="hidden" name="kind" value={kind} /><input type="hidden" name="id" value={id} /><button name="op" value={op} className="btn-outline text-xs">{label}</button></form>;
  return (
    <div className="space-y-4"><h1 className="text-2xl font-bold">Anúncios</h1>{sp.erro && <Alert>{sp.erro}</Alert>}
      <form className="flex gap-2" role="search"><input name="q" defaultValue={sp.q} placeholder="Buscar" className="input max-w-xs" aria-label="Buscar" /><button className="btn-outline">Buscar</button></form>
      <section><h2 className="mb-2 font-semibold">Produtos</h2><ul className="space-y-2">{((prods ?? []) as any[]).map((p) => <li key={p.id} className="card flex flex-wrap items-center justify-between gap-2 text-sm"><span>{p.featured && '★ '}<strong>{p.name}</strong> · {p.organizations?.trade_name} · {formatBRL(p.price_cents)} · {p.status}/{p.approval}</span><span className="flex gap-1">{p.featured ? f('product', p.id, 'unfeature', 'Remover destaque') : f('product', p.id, 'feature', 'Destacar')}{p.status === 'active' && f('product', p.id, 'pause', 'Pausar')}</span></li>)}</ul></section>
      <section><h2 className="mb-2 font-semibold">Serviços</h2><ul className="space-y-2">{((svcs ?? []) as any[]).map((s) => <li key={s.id} className="card flex flex-wrap items-center justify-between gap-2 text-sm"><span><strong>{s.title}</strong> · {s.organizations?.trade_name} · {s.status}/{s.approval}</span>{s.status === 'active' && f('service', s.id, 'pause', 'Pausar')}</li>)}</ul></section></div>);
}
