import { notFound } from 'next/navigation';
import { TicketThread } from '@/components/TicketThread';
import { createClient } from '@/lib/supabase/server';
import { getSellerContext } from '@/lib/seller';
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ org?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]); if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const ctx = await getSellerContext(sp.org);
  const { data: t } = await (await createClient()).from('support_tickets').select('organization_id').eq('id', id).maybeSingle();
  if (!t || t.organization_id !== ctx.org.id) notFound();
  return <TicketThread id={id} />;
}
