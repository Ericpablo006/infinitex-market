import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { StatefulForm, FField } from '@/components/forms';
import { abrirChamadoAction } from '../../suporte-actions';
import { KIND, TSTATUS } from '@/components/TicketThread';
import { formatDateTime } from '@/lib/br';

export const metadata = { title: 'Suporte', robots: { index: false } };
export default async function Suporte({ searchParams }: { searchParams: Promise<{ pedido?: string }> }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const [{ data: tickets }, { data: sos }] = await Promise.all([
    supabase.from('support_tickets').select('id, number, kind, status, subject, created_at').eq('opened_by', user!.id).order('created_at', { ascending: false }),
    supabase.from('seller_orders').select('id, status, organizations(trade_name), orders(number)').eq('buyer_id', user!.id).order('created_at', { ascending: false }).limit(50),
  ]);
  return (
    <div className="space-y-5"><h1 className="text-2xl font-bold">Suporte, devoluções e reembolsos</h1>
      <section className="card"><h2 className="mb-3 font-semibold">Abrir chamado</h2><StatefulForm action={abrirChamadoAction} submit="Abrir chamado">
        <div className="grid gap-3 sm:grid-cols-2"><FField as="select" label="Tipo" name="kind">{Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</FField>
          <FField as="select" label="Pedido relacionado (obrigatório para disputa, devolução e reembolso)" name="sellerOrderId" defaultValue={sp.pedido ?? ''}><option value="">Nenhum</option>{((sos ?? []) as any[]).map((s) => <option key={s.id} value={s.id}>Pedido #{s.orders?.number} — {s.organizations?.trade_name}</option>)}</FField></div>
        <FField label="Assunto" name="subject" required maxLength={150} /><FField as="textarea" label="Descreva o problema" name="description" required /></StatefulForm></section>
      <section><h2 className="mb-2 font-semibold">Meus chamados</h2>{(tickets ?? []).length === 0 ? <div className="card text-sm">Nenhum chamado.</div> : <ul className="space-y-2">{(tickets ?? []).map((t) => <li key={t.id} className="card flex justify-between text-sm"><Link className="text-verde-500 underline" href={`/conta/suporte/${t.id}`}>#{t.number} · {t.subject}</Link><span>{KIND[t.kind]} · {TSTATUS[t.status]} · {formatDateTime(t.created_at)}</span></li>)}</ul>}</section></div>);
}
