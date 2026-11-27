export type Report = {
  totals: { orders: number; gross_cents: number; commission_cents: number; net_cents: number; avg_ticket_cents: number };
  top_products: { name: string; quantity: number; revenue_cents: number }[];
  quotes: { received: number; with_proposal: number; accepted: number; rejected: number; expired: number };
  low_stock: { name: string; available: number }[];
  order_status: Record<string, number>;
};
const brl = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Sugestões determinísticas (sem IA) — funcionam sem chave e servem de base verificável para a análise do modelo. */
export function ruleBasedSuggestions(r: Report): string[] {
  const out: string[] = [];
  if (r.totals.orders === 0) out.push('Nenhuma venda confirmada no período: revise preço, fotos e descrição dos anúncios e considere divulgar cupons da loja.');
  if (r.low_stock.length) out.push(`${r.low_stock.length} produto(s) com estoque baixo ou zerado (ex.: ${r.low_stock.slice(0, 3).map((p) => p.name).join(', ')}). Reponha para não perder vendas.`);
  const q = r.quotes;
  if (q.received > 0 && q.with_proposal < q.received) out.push(`${q.received - q.with_proposal} de ${q.received} orçamento(s) ainda sem proposta enviada. Responder rápido aumenta a chance de fechamento.`);
  if (q.received >= 5 && q.accepted / q.received < 0.2) out.push(`Taxa de aceite de orçamentos em ${Math.round((q.accepted / q.received) * 100)}%. Reveja prazos de validade, condições de pagamento e preço.`);
  if (q.expired > 0) out.push(`${q.expired} orçamento(s) expiraram sem decisão. Considere validade maior ou acompanhamento ativo pelo chat.`);
  const top = r.top_products[0];
  if (top && r.totals.gross_cents > 0 && top.revenue_cents / r.totals.gross_cents > 0.6) out.push(`"${top.name}" concentra ${Math.round((top.revenue_cents / r.totals.gross_cents) * 100)}% do faturamento. Diversificar reduz risco.`);
  if (r.totals.orders > 0) out.push(`Ticket médio de ${brl(r.totals.avg_ticket_cents)}: avalie combos ou frete condicional para aumentá-lo.`);
  return out;
}
/** Dados enviados ao modelo: apenas indicadores agregados da própria empresa (sem nomes de clientes). */
export const reportForModel = (r: Report) => JSON.stringify({ totais: r.totals, produtos_mais_vendidos: r.top_products, orcamentos: r.quotes, estoque_baixo: r.low_stock, pedidos_por_status: r.order_status });
