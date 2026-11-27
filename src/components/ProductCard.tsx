import Link from 'next/link';
import { formatBRL } from '@/lib/br';
import type { ProductCard as P } from '@/lib/catalog';

export function ProductCardView({ p }: { p: P }) {
  const price = p.promo_price_cents ?? p.price_cents;
  return (
    <Link href={`/produtos/${p.stores?.slug}/${p.slug}`} className="card block transition hover:border-verde-500">
      {p.image_url
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={p.image_url} alt={p.name} loading="lazy" className="mb-3 aspect-[4/3] w-full rounded-lg object-cover" />
        : <div className="mb-3 flex aspect-[4/3] items-center justify-center rounded-lg bg-verde-50 text-sm text-verde-500" aria-hidden>Sem foto</div>}
      <p className="text-xs text-marinho/60">{p.categories?.name}</p>
      <h3 className="mt-1 line-clamp-2 font-semibold">{p.name}</h3>
      {p.promo_price_cents && <p className="text-xs text-marinho/50 line-through">{formatBRL(p.price_cents)}</p>}
      <p className="text-lg font-bold text-verde">{formatBRL(price)} <span className="text-xs font-normal text-marinho/60">/ {p.unit}</span></p>
      <p className="mt-1 text-xs text-marinho/60">{p.stores?.name}{p.city ? ` · ${p.city}/${p.state}` : ''}</p>
    </Link>
  );
}
