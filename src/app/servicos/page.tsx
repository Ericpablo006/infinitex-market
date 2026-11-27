import type { Metadata } from 'next';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { isSupabaseConfigured } from '@/lib/env';
import { formatBRL } from '@/lib/br';

export const metadata: Metadata = { title: 'Serviços agropecuários', description: 'Consultoria, assistência técnica, análise de solo, topografia, transporte e mais.' };
export default async function Servicos({ searchParams }: { searchParams: Promise<{ q?: string; categoria?: string; uf?: string }> }) {
  const sp = await searchParams;
  let items: any[] = [], cats: any[] = [];
  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    cats = (await supabase.from('categories').select('id,name,slug').eq('is_service', true).eq('active', true).order('sort_order')).data ?? [];
    let q = supabase.from('service_listings').select('id,title,slug,description,price_cents,price_unit,city,state,organizations(trade_name),categories(slug,name)').eq('status', 'active').eq('approval', 'approved').is('deleted_at', null).order('created_at', { ascending: false }).limit(60);
    if (sp.q) q = q.ilike('title', `%${sp.q.replace(/[%,()*]/g, ' ').slice(0, 100)}%`);
    if (sp.uf && /^[A-Za-z]{2}$/.test(sp.uf)) q = q.eq('state', sp.uf.toUpperCase());
    if (sp.categoria) { const c = cats.find((x) => x.slug === sp.categoria); if (c) q = q.eq('category_id', c.id); }
    items = (await q).data ?? [];
  }
  return (
    <div className="space-y-4"><h1 className="text-2xl font-bold">Serviços agropecuários</h1>
      <form role="search" className="flex flex-wrap gap-2"><input name="q" defaultValue={sp.q} placeholder="Buscar serviço" aria-label="Buscar serviço" className="input max-w-xs" />
        <select name="categoria" defaultValue={sp.categoria ?? ''} aria-label="Categoria" className="input max-w-xs"><option value="">Todas as categorias</option>{cats.map((c) => <option key={c.id} value={c.slug}>{c.name}</option>)}</select>
        <input name="uf" defaultValue={sp.uf} maxLength={2} placeholder="UF" aria-label="UF" className="input w-20" /><button className="btn-primary">Filtrar</button></form>
      {items.length === 0 ? <div className="card text-sm">Nenhum serviço encontrado.</div> : <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{items.map((s) => (
        <li key={s.id}><Link href={`/servicos/${s.slug}`} className="card block h-full hover:border-verde-500"><p className="text-xs text-marinho/60">{s.categories?.name}</p><h2 className="font-semibold">{s.title}</h2>
          <p className="mt-1 font-bold text-verde">{s.price_cents != null ? `${formatBRL(s.price_cents)}${s.price_unit ? ' / ' + s.price_unit : ''}` : 'Sob orçamento'}</p><p className="mt-1 text-xs text-marinho/60">{s.organizations?.trade_name}{s.city ? ` · ${s.city}/${s.state}` : ''}</p></Link></li>))}</ul>}
    </div>);
}
