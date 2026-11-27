import { createClient } from './supabase/server';
import { isSupabaseConfigured } from './env';

export type ProductCard = {
  id: string; name: string; slug: string; price_cents: number; promo_price_cents: number | null; unit: string;
  city: string | null; state: string | null; image_url?: string | null; stores: { name: string; slug: string } | null; categories: { name: string; slug: string } | null;
};
const CARD = 'id,name,slug,price_cents,promo_price_cents,unit,city,state,stores(name,slug),categories!products_category_id_fkey(name,slug),product_images(storage_path,sort_order)';

export async function getCategories() {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createClient();
  const { data } = await supabase.from('categories').select('id,name,slug,is_service').is('parent_id', null).eq('active', true).order('sort_order');
  return data ?? [];
}

export async function searchProducts(opts: { q?: string; category?: string; state?: string | null; maxPriceCents?: number | null; page?: number; pageSize?: number }) {
  if (!isSupabaseConfigured()) return { items: [] as ProductCard[], total: 0 };
  const pageSize = opts.pageSize ?? 24, page = Math.max(1, opts.page ?? 1);
  const supabase = await createClient();
  let query = supabase.from('products').select(CARD, { count: 'exact' })
    .eq('status', 'active').eq('approval', 'approved').is('deleted_at', null);
  if (opts.category) {
    const { data: cat } = await supabase.from('categories').select('id').eq('slug', opts.category).maybeSingle();
    if (!cat) return { items: [], total: 0 };
    query = query.eq('category_id', cat.id);
  }
  if (opts.state) query = query.eq('state', opts.state);
  if (opts.maxPriceCents) query = query.lte('price_cents', opts.maxPriceCents);
  const q = opts.q?.trim().slice(0, 100);
  if (q) query = query.or(`name.ilike.%${q.replace(/[%,()*]/g, ' ')}%,brand.ilike.%${q.replace(/[%,()*]/g, ' ')}%`);
  const { data, count } = await query.order('featured', { ascending: false }).order('created_at', { ascending: false }).range((page - 1) * pageSize, page * pageSize - 1);
  const items = ((data ?? []) as unknown as (ProductCard & { product_images?: { storage_path: string; sort_order: number }[] })[]).map((p) => {
    const first = [...(p.product_images ?? [])].sort((a, b) => a.sort_order - b.sort_order)[0];
    return { ...p, image_url: first ? supabase.storage.from('product-media').getPublicUrl(first.storage_path).data.publicUrl : null };
  });
  return { items: items as ProductCard[], total: count ?? 0 };
}
