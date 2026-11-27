import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getSellerContext } from '@/lib/seller';
import { QuoteThread } from '@/components/QuoteThread';
import { Alert } from '@/components/ui';

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ org?: string; erro?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const ctx = await getSellerContext(sp.org);
  const { data: q } = await (await createClient()).from('quotes').select('id').eq('id', id).eq('seller_org_id', ctx.org.id).maybeSingle();
  if (!q) notFound();
  return (<div className="space-y-3">{sp.erro && <Alert>{sp.erro}</Alert>}<QuoteThread quoteId={id} side="seller" back={`/vendedor/orcamentos/${id}?org=${ctx.org.id}`} /></div>);
}
