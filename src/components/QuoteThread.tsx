import { createClient } from '@/lib/supabase/server';
import { formatBRL, formatDateTime } from '@/lib/br';
import { StatefulForm, FField } from './forms';
import { anexarAction, enviarMensagemAction, enviarPropostaAction, responderPropostaAction, statusOrcamentoAction } from '@/app/orcamento/actions';
import { ConfirmButton } from './forms';
import { Alert } from './ui';
import { aiEnabled } from '@/lib/ai/client';
import { resumirNegociacaoAction, sugerirRespostaAction } from '@/app/ia/actions';

const STATUS: Record<string, string> = { requested: 'Solicitado', in_analysis: 'Em análise', proposal_sent: 'Proposta enviada', negotiating: 'Em negociação', accepted: 'Aceito', rejected: 'Recusado', expired: 'Expirado', cancelled: 'Cancelado' };
export const statusLabel = (s: string) => STATUS[s] ?? s;
const PSTATUS: Record<string, string> = { sent: 'Em aberto', accepted: 'Aceita', rejected: 'Recusada', countered: 'Substituída', expired: 'Expirada' };

/** Detalhe da negociação, compartilhado entre comprador (side=buyer) e vendedor (side=seller). Autorização real: RLS + RPCs. */
export async function QuoteThread({ quoteId, side, back, extra }: { quoteId: string; side: 'buyer' | 'seller'; back: string; extra?: React.ReactNode }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: q } = await supabase.from('quotes').select('*, quote_items(description, quantity, unit), products(name, slug, stores(slug)), service_listings(title, slug), organizations!quotes_seller_org_id_fkey(trade_name)').eq('id', quoteId).maybeSingle();
  if (!q) return null;
  const [{ data: proposals }, { data: conv }] = await Promise.all([
    supabase.from('quote_proposals').select('*').eq('quote_id', quoteId).order('version', { ascending: false }),
    supabase.from('conversations').select('id').eq('quote_id', quoteId).maybeSingle(),
  ]);
  const { data: msgs } = conv ? await supabase.from('messages').select('id, sender_id, body, created_at').eq('conversation_id', conv.id).order('created_at') : { data: [] };
  if (conv) await supabase.rpc('mark_conversation_read', { p_conversation: conv.id });
  const atts = (q.attachments as { path: string; name: string }[]) ?? [];
  const links = await Promise.all(atts.map(async (a) => ({ ...a, url: (await supabase.storage.from('quote-files').createSignedUrl(a.path, 300)).data?.signedUrl })));
  const open = (proposals ?? []).find((p) => p.status === 'sent' && new Date(p.valid_until) > new Date());
  const terminal = ['accepted', 'rejected', 'expired', 'cancelled'].includes(q.status);
  const canRespond = open && ((open.author_side === 'seller' && side === 'buyer') || (open.author_side === 'buyer' && side === 'seller'));
  const canPropose = !terminal && (side === 'seller' || ['proposal_sent', 'negotiating'].includes(q.status));
  const hid = (extra: Record<string, string>) => Object.entries(extra).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />);
  const target = q.products ? q.products.name : q.service_listings ? q.service_listings.title : 'Solicitação geral';

  return (
    <div className="space-y-5">
      <header><p className="text-sm text-marinho/60">Orçamento nº {q.number} · {formatDateTime(q.created_at)}</p>
        <h1 className="text-2xl font-bold">{target}</h1>
        <p className="text-sm">{side === 'buyer' ? <>Vendedor: <strong>{q.organizations?.trade_name}</strong></> : <>Comprador: <strong>{q.buyer_name}</strong></>} · Status: <strong>{statusLabel(q.status)}</strong></p></header>
      {extra}
      <section className="card text-sm"><h2 className="mb-2 font-semibold">Solicitação</h2><p className="whitespace-pre-line">{q.description}</p>
        <ul className="mt-2 list-disc pl-5">{(q.quote_items ?? []).map((i: any, k: number) => <li key={k}>{i.quantity} {i.unit} — {i.description}</li>)}</ul>
        {(q.delivery_city || q.needed_by) && <p className="mt-2 text-marinho/70">{q.delivery_city ? `Entrega: ${q.delivery_city}/${q.delivery_state ?? ''}. ` : ''}{q.needed_by ? `Necessário até ${new Date(q.needed_by + 'T12:00:00').toLocaleDateString('pt-BR')}.` : ''}</p>}
        {links.length > 0 && <ul className="mt-2">{links.map((a) => <li key={a.path}>📎 {a.url ? <a className="text-verde-500 underline" href={a.url} target="_blank" rel="noopener noreferrer">{a.name}</a> : a.name}</li>)}</ul>}
        {!terminal && <div className="mt-3"><StatefulForm action={anexarAction} hidden={{ quoteId }} submit="Anexar" pending="Enviando…" className="flex flex-wrap items-end gap-2"><FField label="Adicionar anexo (PDF/imagem, até 10 MB)" name="files" type="file" multiple accept="application/pdf,image/*" /></StatefulForm></div>}
      </section>

      <section className="card"><h2 className="mb-2 font-semibold">Propostas</h2>
        {(proposals ?? []).length === 0 ? <p className="text-sm text-marinho/60">Nenhuma proposta ainda.</p> : (
          <ul className="space-y-3">{(proposals ?? []).map((p) => (
            <li key={p.id} className="rounded-lg border border-prata/60 p-3 text-sm">
              <div className="flex flex-wrap justify-between gap-2"><span className="font-semibold">Versão {p.version} · {p.author_side === 'seller' ? 'Vendedor' : 'Comprador'} · {formatBRL(p.total_cents)}</span><span>{PSTATUS[p.status]}</span></div>
              <p className="text-marinho/70">Válida até {formatDateTime(p.valid_until)}</p>
              {p.payment_terms && <p>Pagamento: {p.payment_terms}</p>}{p.delivery_terms && <p>Entrega: {p.delivery_terms}</p>}{p.availability && <p>Disponibilidade: {p.availability}</p>}{p.notes && <p>Obs.: {p.notes}</p>}
              {canRespond && open?.id === p.id && (
                <form action={responderPropostaAction} className="mt-2 flex gap-2">{hid({ proposalId: p.id, back })}
                  <button name="decision" value="accept" className="btn-primary text-xs">Aceitar proposta</button>
                  <ConfirmButton name="decision" value="reject" message="Recusar encerra esta negociação. Para negociar, envie uma contraproposta. Continuar?">Recusar</ConfirmButton>
                </form>)}
            </li>))}</ul>)}
        {canPropose && <details className="mt-4"><summary className="cursor-pointer text-sm font-medium text-verde-500">{side === 'seller' ? 'Enviar proposta' : 'Enviar contraproposta'}</summary>
          <div className="mt-3"><StatefulForm action={enviarPropostaAction} hidden={{ quoteId }} submit="Enviar">
            <div className="grid gap-3 sm:grid-cols-2"><FField label="Valor total (R$)" name="total" required inputMode="decimal" /><FField label="Validade (dias)" name="validDays" required defaultValue="7" inputMode="numeric" /></div>
            <FField label="Condições de pagamento" name="paymentTerms" /><FField label="Prazo e condições de entrega" name="deliveryTerms" /><FField label="Disponibilidade" name="availability" /><FField as="textarea" label="Observações" name="notes" /></StatefulForm></div></details>}
        {side === 'seller' && ['requested', 'in_analysis'].includes(q.status) && (
          <form action={statusOrcamentoAction} className="mt-3 flex gap-2">{hid({ quoteId, back })}
            {q.status === 'requested' && <button name="status" value="in_analysis" className="btn-outline text-xs">Marcar como em análise</button>}
            <ConfirmButton name="status" value="rejected" message="Recusar esta solicitação?">Recusar solicitação</ConfirmButton></form>)}
        {side === 'buyer' && !terminal && (
          <form action={statusOrcamentoAction} className="mt-3">{hid({ quoteId, back })}<input type="hidden" name="status" value="cancelled" /><ConfirmButton message="Cancelar este orçamento?">Cancelar orçamento</ConfirmButton></form>)}
      </section>

      {aiEnabled() && !terminal && (
        <section className="card"><h2 className="mb-2 font-semibold">✨ Assistente de IA</h2><p className="mb-2 text-xs text-marinho/60">Trechos desta negociação (sem CPF/CNPJ, e-mail, telefone ou CEP) são enviados ao provedor de IA, com sua autorização. A IA só sugere.</p>
          <div className="grid gap-3 sm:grid-cols-2"><StatefulForm action={resumirNegociacaoAction} hidden={{ quoteId }} submit="Resumir negociação" pending="Resumindo…"><span /></StatefulForm>
            {side === 'seller' && <StatefulForm action={sugerirRespostaAction} hidden={{ quoteId }} submit="Sugerir resposta ao comprador" pending="Redigindo…"><span /></StatefulForm>}</div></section>)}
      <section className="card"><h2 className="mb-2 font-semibold">Conversa</h2>
        <ul className="mb-3 max-h-96 space-y-2 overflow-y-auto text-sm" aria-live="polite">{(msgs ?? []).length === 0 && <li className="text-marinho/60">Nenhuma mensagem.</li>}
          {(msgs ?? []).map((m) => <li key={m.id} className={`max-w-[85%] rounded-lg px-3 py-2 ${m.sender_id === user?.id ? 'ml-auto bg-verde-50' : 'bg-fundo'}`}><p className="whitespace-pre-line">{m.body}</p><p className="text-[11px] text-marinho/50">{formatDateTime(m.created_at)}</p></li>)}</ul>
        {conv && !['cancelled', 'expired', 'rejected'].includes(q.status) ? <StatefulForm action={enviarMensagemAction} hidden={{ conversationId: conv.id }} submit="Enviar mensagem" pending="Enviando…"><FField as="textarea" rows={2} label="Mensagem" name="body" maxLength={4000} /></StatefulForm> : <Alert kind="info">Negociação encerrada: não é possível enviar novas mensagens.</Alert>}
      </section>
    </div>);
}
