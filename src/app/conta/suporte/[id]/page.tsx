import { notFound } from 'next/navigation';
import { TicketThread } from '@/components/TicketThread';
import { createClient } from '@/lib/supabase/server';
export const metadata = { title: 'Chamado', robots: { index: false } };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient(); const { data: { user } } = await supabase.auth.getUser();
  const { data: t } = await supabase.from('support_tickets').select('opened_by').eq('id', id).maybeSingle();
  if (!t || t.opened_by !== user?.id) notFound();
  return <TicketThread id={id} />;
}
