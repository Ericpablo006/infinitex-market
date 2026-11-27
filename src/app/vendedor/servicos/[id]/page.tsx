import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getSellerContext } from '@/lib/seller';
import { ServiceForm } from '@/components/ServiceForm';
export default async function Editar({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ org?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]); const ctx = await getSellerContext(sp.org);
  const supabase = await createClient();
  const [{ data: s }, { data: cats }] = await Promise.all([supabase.from('service_listings').select('*').eq('id', id).eq('organization_id', ctx.org.id).is('deleted_at', null).maybeSingle(), supabase.from('categories').select('id, name, parent_id, is_service').eq('active', true).order('sort_order')]);
  if (!s) notFound();
  return <div className="card"><h1 className="mb-4 text-2xl font-bold">{s.title}</h1><ServiceForm orgId={ctx.org.id} cats={cats ?? []} d={s} /></div>;
}
