import { createClient } from './supabase/server';
/** URL pública de arquivos do bucket product-media (leitura pública; escrita restrita por RLS ao dono). */
export function mediaUrl(supabase: Awaited<ReturnType<typeof createClient>>, path: string) {
  return supabase.storage.from('product-media').getPublicUrl(path).data.publicUrl;
}
