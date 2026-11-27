import { createClient } from '@/lib/supabase/server';
import { getSellerContext } from '@/lib/seller';
import { ServiceForm } from '@/components/ServiceForm';
export default async function Novo({ searchParams }: { searchParams: Promise<{ org?: string }> }) {
  const ctx = await getSellerContext((await searchParams).org);
  const { data: cats } = await (await createClient()).from('categories').select('id, name, parent_id, is_service').eq('active', true).order('sort_order');
  return <div className="card"><h1 className="mb-4 text-2xl font-bold">Novo serviço</h1><ServiceForm orgId={ctx.org.id} cats={cats ?? []} /></div>;
}
