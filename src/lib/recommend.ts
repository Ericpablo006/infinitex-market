import { createClient } from './supabase/server';
import type { ProductCard } from './catalog';

/** Recomendação determinística (sem IA externa): afinidade de categoria a partir dos favoritos e orçamentos do PRÓPRIO usuário. */
export async function recommendFor(userId: string, limit = 8): Promise<ProductCard[]> {
  const supabase = await createClient();
  const [{ data: favs }, { data: quotes }] = await Promise.all([
    supabase.from('favorites').select('product_id, products(category_id)').eq('user_id', userId).not('product_id', 'is', null).limit(50),
    supabase.from('quotes').select('product_id, products(category_id)').eq('buyer_id', userId).not('product_id', 'is', null).limit(50),
  ]);
  const seen = new Set<string>(); const cats = new Map<string, number>();
  for (const r of [...(favs ?? []), ...(quotes ?? [])] as unknown as { product_id: string; products: { category_id: string } | null }[]) {
    seen.add(r.product_id); const c = r.products?.category_id; if (c) cats.set(c, (cats.get(c) ?? 0) + 1);
  }
  if (cats.size === 0) return [];
  const top = [...cats.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c]) => c);
  const { data } = await supabase.from('products')
    .select('id,name,slug,price_cents,promo_price_cents,unit,city,state,stores(name,slug),categories!products_category_id_fkey(name,slug),product_images(storage_path,sort_order)')
    .in('category_id', top).eq('status', 'active').eq('approval', 'approved').is('deleted_at', null).order('rating_avg', { ascending: false }).order('featured', { ascending: false }).limit(limit + seen.size);
  return ((data ?? []) as unknown as (ProductCard & { product_images?: { storage_path: string; sort_order: number }[] })[]).filter((p) => !seen.has(p.id)).slice(0, limit).map((p) => {
    const f = [...(p.product_images ?? [])].sort((a, b) => a.sort_order - b.sort_order)[0];
    return { ...p, image_url: f ? supabase.storage.from('product-media').getPublicUrl(f.storage_path).data.publicUrl : null };
  });
}
