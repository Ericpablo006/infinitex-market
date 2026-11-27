import { notFound } from 'next/navigation';
import { requireAdmin } from '@/lib/admin';
import { TicketThread } from '@/components/TicketThread';
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin('suporte'); const { id } = await params; if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  return <TicketThread id={id} staff />;
}
