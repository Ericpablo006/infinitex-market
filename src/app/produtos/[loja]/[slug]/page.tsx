import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { isSupabaseConfigured, siteUrl } from '@/lib/env';
import { formatBRL } from '@/lib/br';
import Link from 'next/link';
import { favoritoAction } from '@/app/conta/actions2';

type Row = {
  id: string; name: string; slug: string; description: string | null; brand: string | null; manufacturer: string | null; sku: string | null;
  price_cents: number; promo_price_cents: number | null; unit: string; city: string | null; state: string | null; delivery_info: string | null;
  allows_direct_purchase: boolean; allows_quote: boolean; product_images: { storage_path: string; sort_order: number }[]; categories: { name: string } | null; stores: { name: string; slug: string } | null;
};
async function load(loja: string, slug: string): Promise<Row | null> {
  if (!isSupabaseConfigured()) return null;
  const supabase = await createClient();
  const { data: store } = await supabase.from('stores').select('id').eq('slug', loja).maybeSingle();
  if (!store) return null;
  const { data } = await supabase.from('products')
    .select('id,name,slug,description,brand,manufacturer,sku,price_cents,promo_price_cents,unit,city,state,delivery_info,allows_direct_purchase,allows_quote,categories!products_category_id_fkey(name),stores(name,slug),product_images(storage_path,sort_order)')
    .eq('store_id', store.id).eq('slug', slug).eq('status', 'active').eq('approval', 'approved').is('deleted_at', null).maybeSingle();
  return (data as unknown as Row) ?? null;
}

export async function generateMetadata({ params }: { params: Promise<{ loja: string; slug: string }> }): Promise<Metadata> {
  const { loja, slug } = await params; const p = await load(loja, slug);
  if (!p) return { title: 'Produto não encontrado' };
  return { title: p.name, description: (p.description ?? p.name).slice(0, 155), alternates: { canonical: `/produtos/${loja}/${slug}` }, openGraph: { title: p.name, type: 'website' } };
}

export default async function Produto({ params }: { params: Promise<{ loja: string; slug: string }> }) {
  const { loja, slug } = await params; const p = await load(loja, slug);
  if (!p) notFound();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const fav = user ? (await supabase.from('favorites').select('user_id').eq('user_id', user.id).eq('product_id', p.id).maybeSingle()).data : null;
  const imgs = [...p.product_images].sort((a, b) => a.sort_order - b.sort_order).map((i) => supabase.storage.from('product-media').getPublicUrl(i.storage_path).data.publicUrl);
  const price = p.promo_price_cents ?? p.price_cents;
  const ld = { '@context': 'https://schema.org', '@type': 'Product', name: p.name, description: p.description ?? undefined, sku: p.sku ?? undefined, image: imgs.length ? imgs : undefined,
    brand: p.brand ? { '@type': 'Brand', name: p.brand } : undefined, url: `${siteUrl()}/produtos/${loja}/${slug}`,
    offers: { '@type': 'Offer', priceCurrency: 'BRL', price: (price / 100).toFixed(2), seller: { '@type': 'Organization', name: p.stores?.name } } };
  return (
    <article className="grid gap-8 md:grid-cols-2">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />
      <div className="space-y-2">
        {imgs[0] ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={imgs[0]} alt={p.name} className="aspect-[4/3] w-full rounded-xl object-cover" /> : <div className="flex aspect-[4/3] items-center justify-center rounded-xl bg-verde-50 text-verde-500">Sem foto</div>}
        {imgs.length > 1 && <ul className="flex gap-2">{imgs.slice(1).map((u) => <li key={u}>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={u} alt="" loading="lazy" className="h-16 w-16 rounded-lg object-cover" /></li>)}</ul>}
      </div>
      <div>
        <p className="text-sm text-marinho/60">{p.categories?.name}</p>
        <h1 className="mt-1 text-3xl font-bold">{p.name}</h1>
        <p className="mt-1 text-sm">Vendido por <strong>{p.stores?.name}</strong>{p.city ? ` · ${p.city}/${p.state}` : ''}</p>
        <p className="mt-4 text-3xl font-extrabold text-verde">{formatBRL(price)} <span className="text-sm font-normal text-marinho/60">/ {p.unit}</span></p>
        {p.promo_price_cents && <p className="text-sm text-marinho/50 line-through">{formatBRL(p.price_cents)}</p>}
        <p className="mt-4 whitespace-pre-line text-sm leading-relaxed">{p.description}</p>
        <dl className="mt-4 grid grid-cols-2 gap-2 text-sm">
          {p.brand && <><dt className="text-marinho/60">Marca</dt><dd>{p.brand}</dd></>}
          {p.manufacturer && <><dt className="text-marinho/60">Fabricante</dt><dd>{p.manufacturer}</dd></>}
          {p.sku && <><dt className="text-marinho/60">SKU</dt><dd>{p.sku}</dd></>}
          {p.delivery_info && <><dt className="text-marinho/60">Entrega</dt><dd>{p.delivery_info}</dd></>}
        </dl>
        <div className="mt-6 flex flex-wrap gap-3">
          {p.allows_quote && <Link href={`/orcamento/novo?produto=${p.id}`} className="btn-primary">Solicitar orçamento</Link>}
          <form action={favoritoAction}><input type="hidden" name="kind" value="product" /><input type="hidden" name="id" value={p.id} /><input type="hidden" name="back" value={`/produtos/${loja}/${slug}`} /><button className="btn-outline">{fav ? '♥ Remover dos favoritos' : '♡ Favoritar'}</button></form>
        </div>
        {p.allows_direct_purchase && <p className="mt-3 text-sm text-marinho/60">A compra direta com carrinho será habilitada na Etapa 4.</p>}
      </div>
    </article>
  );
}
