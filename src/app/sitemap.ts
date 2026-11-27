import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/env';
import { isSupabaseConfigured } from '@/lib/env';
import { createClient } from '@/lib/supabase/server';

export const revalidate = 3600;
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  const items: MetadataRoute.Sitemap = ['', '/produtos', '/servicos', '/termos', '/privacidade'].map((p) => ({ url: base + p, changeFrequency: 'weekly' }));
  if (!isSupabaseConfigured()) return items;
  const supabase = await createClient();
  const { data } = await supabase.from('products').select('slug, updated_at, stores(slug)').eq('status', 'active').eq('approval', 'approved').is('deleted_at', null).limit(5000);
  for (const p of (data ?? []) as unknown as { slug: string; updated_at: string; stores: { slug: string } | null }[]) {
    if (p.stores) items.push({ url: `${base}/produtos/${p.stores.slug}/${p.slug}`, lastModified: p.updated_at });
  }
  const { data: stores } = await supabase.from('stores').select('slug, updated_at').eq('status', 'active').is('deleted_at', null).limit(5000);
  for (const st of stores ?? []) items.push({ url: `${base}/empresas/${st.slug}`, lastModified: st.updated_at });
  const { data: svcs } = await supabase.from('service_listings').select('slug, updated_at').eq('status', 'active').eq('approval', 'approved').is('deleted_at', null).limit(5000);
  for (const sv of svcs ?? []) items.push({ url: `${base}/servicos/${sv.slug}`, lastModified: sv.updated_at });
  return items;
}
