import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { favoritoAction } from '../actions2';
import { formatBRL } from '@/lib/br';

export const metadata = { title: 'Favoritos', robots: { index: false } };
export default async function Favoritos() {
  const { data } = await (await createClient()).from('favorites').select('product_id, service_id, products(id, name, slug, price_cents, stores(slug)), service_listings(id, title, slug)').order('created_at', { ascending: false });
  const rows = (data ?? []) as any[];
  return (
    <div className="space-y-4"><h1 className="text-2xl font-bold">Favoritos</h1>
      {rows.length === 0 ? <div className="card text-sm">Nada nos favoritos. Use “Favoritar” nas páginas de produtos e serviços.</div> : <ul className="space-y-2">{rows.map((f, i) => {
        const prod = f.products, svc = f.service_listings;
        if (!prod && !svc) return null;
        return <li key={i} className="card flex items-center justify-between text-sm"><Link className="text-verde-500 underline" href={prod ? `/produtos/${prod.stores?.slug}/${prod.slug}` : `/servicos/${svc.slug}`}>{prod ? `${prod.name} — ${formatBRL(prod.price_cents)}` : svc.title}</Link>
          <form action={favoritoAction}><input type="hidden" name="kind" value={prod ? 'product' : 'service'} /><input type="hidden" name="id" value={prod?.id ?? svc.id} /><input type="hidden" name="back" value="/conta/favoritos" /><button className="btn-outline text-xs">Remover</button></form></li>; })}</ul>}</div>);
}
