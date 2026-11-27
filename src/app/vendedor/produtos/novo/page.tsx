import { createClient } from '@/lib/supabase/server';
import { getSellerContext } from '@/lib/seller';
import { ProductForm } from '@/components/ProductForm';

export default async function Novo({ searchParams }: { searchParams: Promise<{ org?: string }> }) {
  const ctx = await getSellerContext((await searchParams).org);
  const supabase = await createClient();
  const { data: cats } = await supabase.from('categories').select('id, name, parent_id, is_service').eq('active', true).order('sort_order');
  return (<div className="card"><h1 className="mb-4 text-2xl font-bold">Novo produto</h1><p className="mb-4 text-sm text-marinho/70">Após criar, você poderá adicionar fotos e estoque, e então publicar para análise.</p><ProductForm orgId={ctx.org.id} cats={cats ?? []} /></div>);
}
