import { createClient } from '@/lib/supabase/server';
import { formatDateTime } from '@/lib/br';
import { StatefulForm, FField } from './forms';
import { atualizarChamadoAction, responderChamadoAction } from '@/app/suporte-actions';
import { Alert } from './ui';

export const KIND: Record<string, string> = { support: 'Suporte', dispute: 'Disputa', return: 'Devolução', refund: 'Reembolso', complaint: 'Reclamação' };
export const TSTATUS: Record<string, string> = { open: 'Aberto', in_progress: 'Em andamento', waiting_customer: 'Aguardando cliente', resolved: 'Resolvido', closed: 'Encerrado' };
const SIDE: Record<string, string> = { buyer: 'Comprador', seller: 'Vendedor', staff: 'INFINITEX' };

export async function TicketThread({ id, staff = false }: { id: string; staff?: boolean }) {
  const supabase = await createClient();
  const { data: t } = await supabase.from('support_tickets').select('*, organizations(trade_name)').eq('id', id).maybeSingle();
  if (!t) return null;
  const { data: msgs } = await supabase.from('ticket_messages').select('*').eq('ticket_id', id).order('created_at');
  const closed = ['resolved', 'closed'].includes(t.status);
  return (
    <div className="space-y-4">
      <header><p className="text-sm text-marinho/60">Chamado #{t.number} · {KIND[t.kind]} · {formatDateTime(t.created_at)}</p><h1 className="text-2xl font-bold">{t.subject}</h1>
        <p className="text-sm">Status: <strong>{TSTATUS[t.status]}</strong>{t.organizations?.trade_name ? ` · Vendedor: ${t.organizations.trade_name}` : ''}</p></header>
      <section className="card text-sm"><p className="whitespace-pre-line">{t.description}</p>{t.resolution && <p className="mt-3 rounded-lg bg-verde-50 p-3"><strong>Resolução:</strong> {t.resolution}</p>}</section>
      <section className="card"><h2 className="mb-2 font-semibold">Conversa</h2>
        <ul className="mb-3 space-y-2 text-sm">{(msgs ?? []).length === 0 && <li className="text-marinho/60">Sem mensagens.</li>}{(msgs ?? []).map((m) => <li key={m.id} className="rounded-lg bg-fundo px-3 py-2"><p className="text-xs text-marinho/60">{SIDE[m.sender_side]} · {formatDateTime(m.created_at)}</p><p className="whitespace-pre-line">{m.body}</p></li>)}</ul>
        {closed ? <Alert kind="info">Chamado encerrado.</Alert> : <StatefulForm action={responderChamadoAction} hidden={{ ticketId: id }} submit="Responder"><FField as="textarea" rows={3} label="Mensagem" name="body" maxLength={4000} /></StatefulForm>}</section>
      {staff && <section className="card"><h2 className="mb-2 font-semibold">Tratativa (equipe INFINITEX)</h2><StatefulForm action={atualizarChamadoAction} hidden={{ ticketId: id }} submit="Atualizar chamado">
        <FField as="select" label="Status" name="status" defaultValue={t.status}>{Object.entries(TSTATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</FField>
        <FField as="textarea" label="Resolução (obrigatória ao resolver/encerrar)" name="resolution" defaultValue={t.resolution ?? ''} /></StatefulForm>
        <p className="mt-2 text-xs text-marinho/60">Enquanto houver disputa, devolução ou reembolso em aberto neste pedido, o repasse ao vendedor fica retido.</p></section>}
    </div>);
}
