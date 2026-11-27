import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { isSupabaseConfigured } from '@/lib/env';
import { ProductCardView } from '@/components/ProductCard';
import { formatBRL } from '@/lib/br';
import Link from 'next/link';

async function load(slug: string) {
  if (!isSupabaseConfigured()) return null;
  const supabase = await createClient();
  const { data: store } = await supabase.from('stores').select('id, name, slug, tagline, about, city, state, organization_id').eq('slug', slug).eq('status', 'active').is('deleted_at', null).maybeSingle();
  if (!store) return null;
  const [{ data: prods }, { data: svcs }] = await Promise.all([
    supabase.from('products').select('id,name,slug,price_cents,promo_price_cents,unit,city,state,stores(name,slug),categories!products_category_id_fkey(name,slug),product_images(storage_path,sort_order)').eq('store_id', store.id).eq('status', 'active').eq('approval', 'approved').is('deleted_at', null).order('created_at', { ascending: false }).limit(48),
    supabase.from('service_listings').select('id,title,slug,price_cents,price_unit').eq('organization_id', store.organization_id).eq('status', 'active').eq('approval', 'approved').is('deleted_at', null).limit(24),
  ]);
  const products = ((prods ?? []) as any[]).map((p) => { const f = [...(p.product_images ?? [])].sort((a: any, b: any) => a.sort_order - b.sort_order)[0]; return { ...p, image_url: f ? supabase.storage.from('product-media').getPublicUrl(f.storage_path).data.publicUrl : null }; });
  return { store, products, services: svcs ?? [] };
}
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const d = await load((await params).slug);
  return d ? { title: d.store.name, description: d.store.tagline ?? `Produtos e serviços de ${d.store.name} no INFINITEX MARKET`, alternates: { canonical: `/empresas/${d.store.slug}` } } : { title: 'Empresa não encontrada' };
}
export default async function Empresa({ params }: { params: Promise<{ slug: string }> }) {
  const d = await load((await params).slug); if (!d) notFound();
  const ld = { '@context': 'https://schema.org', '@type': 'Organization', name: d.store.name, description: d.store.about ?? undefined, address: d.store.city ? { '@type': 'PostalAddress', addressLocality: d.store.city, addressRegion: d.store.state } : undefined };
  return (
    <div className="space-y-8"><script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />
      <header className="rounded-xl bg-white p-6 card"><h1 className="text-3xl font-bold">{d.store.name}</h1>{d.store.tagline && <p className="text-marinho/70">{d.store.tagline}</p>}{d.store.city && <p className="mt-1 text-sm text-marinho/60">{d.store.city}/{d.store.state}</p>}{d.store.about && <p className="mt-3 whitespace-pre-line text-sm">{d.store.about}</p>}</header>
      <section><h2 className="mb-3 text-xl font-bold">Produtos</h2>{d.products.length === 0 ? <p className="text-sm text-marinho/60">Nenhum produto publicado.</p> : <ul className="grid grid-cols-2 gap-4 lg:grid-cols-4">{d.products.map((p: any) => <li key={p.id}><ProductCardView p={p} /></li>)}</ul>}</section>
      {d.services.length > 0 && <section><h2 className="mb-3 text-xl font-bold">Serviços</h2><ul className="grid gap-3 sm:grid-cols-2">{d.services.map((s) => <li key={s.id}><Link href={`/servicos/${s.slug}`} className="card block hover:border-verde-500"><p className="font-semibold">{s.title}</p><p className="text-sm text-marinho/60">{s.price_cents != null ? `${formatBRL(s.price_cents)}${s.price_unit ? ' / ' + s.price_unit : ''}` : 'Sob orçamento'}</p></Link></li>)}</ul></section>}
    </div>);
}
