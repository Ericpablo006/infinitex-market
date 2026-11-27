\set ON_ERROR_STOP on
-- ===== Operação: logística, suporte, financeiro administrativo, assinaturas =====
select t.as_admin();
do $$ declare u uuid; k text; begin
  foreach k in array array['fin','sup'] loop
    u := gen_random_uuid(); insert into auth.users (id, email, raw_user_meta_data) values (u, k||'@teste.local', jsonb_build_object('full_name', k)); insert into t.ids values (k, u);
  end loop;
  insert into public.platform_staff (user_id, role) values (t.id('fin'), 'financeiro'), (t.id('sup'), 'suporte');
end $$;

-- pedido de Dave (order3) é pago via webhook/service
select t.as_service();
do $$ declare pay uuid; begin
  insert into public.payments (order_id, provider, provider_payment_id, method, amount_cents, idempotency_key)
    select id, 'sandbox', 'sbx_ops', 'pix', total_cents, 'ops-1' from public.orders where id = t.id('order3') returning id into pay;
  insert into t.ids values ('pay3', pay);
  perform public.confirm_payment(pay);
  perform t.assert((select status from public.orders where id = t.id('order3')) = 'paid', 'pedido de teste pago');
end $$;
select t.as_admin();
insert into t.ids select 'so3a', id from public.seller_orders where order_id = t.id('order3') and organization_id = t.id('org_a');
insert into t.ids select 'so3b', id from public.seller_orders where order_id = t.id('order3') and organization_id = t.id('org_b');

-- Logística: avanço, comprovante, confirmação pelo comprador
select t.as_user('alice');
do $$ begin
  perform public.seller_advance_order(t.id('so3a'), 'preparing');
  perform public.seller_advance_order(t.id('so3a'), 'shipped');
  update public.shipments set carrier = 'Jadlog', tracking_code = 'JD123' where seller_order_id = t.id('so3a');
  insert into storage.objects (bucket_id, name) values ('delivery-proofs', t.id('so3a')::text || '/canhoto.jpg');
  perform t.assert((select tracking_code from public.shipments where seller_order_id = t.id('so3a')) = 'JD123', 'vendedor registra rastreio');
  perform t.throws(format($q$insert into storage.objects (bucket_id, name) values ('delivery-proofs', %L)$q$, t.id('so3b')::text || '/x.jpg'), 'vendedor não envia comprovante de pedido de outro vendedor');
  perform t.throws(format($q$select public.buyer_confirm_delivery(%L)$q$, t.id('so3a')), 'vendedor não confirma como comprador');
end $$;
select t.as_user('dave');
do $$ begin
  perform t.assert((select count(*) from storage.objects where bucket_id = 'delivery-proofs') = 1, 'comprador vê o comprovante da própria entrega');
  perform public.buyer_confirm_delivery(t.id('so3a'));
  perform t.assert((select status from public.seller_orders where id = t.id('so3a')) = 'delivered', 'comprador confirma o recebimento');
  perform t.throws(format($q$select public.buyer_confirm_delivery(%L)$q$, t.id('so3b')), 'não confirma entrega de pedido não enviado');
end $$;
select t.as_user('carol');
do $$ begin perform t.assert((select count(*) from storage.objects where bucket_id = 'delivery-proofs') = 0, 'outro comprador não vê comprovantes alheios'); end $$;

-- Suporte / disputa
select t.as_user('dave');
do $$ declare tk uuid; begin
  perform t.throws(format($q$select public.open_ticket(%L, 'dispute', 'ok', 'Descrição longa o suficiente')$q$, t.id('so3a')), 'assunto curto é rejeitado');
  perform t.throws($q$select public.open_ticket(null, 'dispute', 'Sem pedido informado', 'Descrição longa o suficiente')$q$, 'disputa exige pedido');
  tk := public.open_ticket(t.id('so3a'), 'dispute', 'Produto veio danificado', 'O produto chegou quebrado, anexei fotos.');
  insert into t.ids values ('tk1', tk);
  perform t.assert((select organization_id from public.support_tickets where id = tk) = t.id('org_a'), 'chamado vinculado à empresa vendedora');
  perform t.throws(format($q$update public.support_tickets set status = 'resolved' where id = %L$q$, tk), 'comprador não altera o chamado diretamente');
end $$;
select t.as_user('carol');
do $$ begin
  perform t.assert((select count(*) from public.support_tickets) = 0, 'outro comprador não vê chamados alheios');
  perform t.throws(format($q$select public.open_ticket(%L, 'refund', 'Reembolso indevido', 'Tentando abrir chamado de pedido alheio')$q$, t.id('so3a')), 'não abre chamado de pedido alheio');
end $$;
select t.as_user('alice');
do $$ begin
  perform t.assert((select count(*) from public.support_tickets) = 1, 'vendedor vê chamado do próprio pedido');
  perform t.assert((select count(*) from public.notifications where user_id = t.id('alice') and kind = 'ticket') = 1, 'vendedor é notificado');
  perform public.post_ticket_message(t.id('tk1'), 'Lamentamos, vamos analisar.');
  perform t.throws(format($q$select public.staff_update_ticket(%L, 'resolved', 'feito ok')$q$, t.id('tk1')), 'vendedor não resolve chamado');
end $$;
select t.as_user('bob');
do $$ begin
  perform t.assert((select count(*) from public.support_tickets) = 0 and (select count(*) from public.ticket_messages) = 0, 'outro vendedor não vê chamado nem mensagens');
  perform t.throws(format($q$select public.post_ticket_message(%L, 'intruso')$q$, t.id('tk1')), 'terceiro não escreve no chamado');
end $$;

-- repasse retido por disputa
select t.as_admin();
update public.payouts set release_at = now() - interval '1 day' where seller_order_id in (t.id('so3a'), t.id('so3b'));
select t.as_user('fin');
do $$ begin
  perform t.throws(format($q$select public.staff_process_payout((select id from public.payouts where seller_order_id = %L), 'TED-1')$q$, t.id('so3a')), 'repasse retido enquanto houver disputa aberta');
  perform public.staff_process_payout((select id from public.payouts where seller_order_id = t.id('so3b')), 'TED-2');
  perform t.assert((select status from public.payouts where seller_order_id = t.id('so3b')) = 'paid', 'repasse sem pendência é processado pelo financeiro');
  perform t.throws(format($q$select public.staff_process_payout((select id from public.payouts where seller_order_id = %L), 'TED-2')$q$, t.id('so3b')), 'repasse não é pago duas vezes');
  perform t.throws(format($q$select public.staff_process_payout((select id from public.payouts where seller_order_id = %L), 'ab')$q$, t.id('so3a')), 'referência obrigatória');
  perform t.assert((select count(*) from public.audit_logs) = 0, 'financeiro não lê o log de auditoria geral');
end $$;
select t.as_user('sup');
do $$ begin
  perform t.throws(format($q$select public.staff_refund(%L, 'tentativa sem permissão')$q$, t.id('pay3')), 'suporte não reembolsa');
  perform t.throws(format($q$select public.staff_process_payout((select id from public.payouts limit 1), 'TED-9')$q$), 'suporte não processa repasses');
  perform t.assert((select count(*) from public.support_tickets) = 1, 'suporte vê chamados');
  perform public.post_ticket_message(t.id('tk1'), 'Equipe INFINITEX acompanhando o caso.');
  perform t.throws(format($q$select public.staff_update_ticket(%L, 'resolved', 'x')$q$, t.id('tk1')), 'resolução exige descrição');
  perform public.staff_update_ticket(t.id('tk1'), 'resolved', 'Acordo: troca do produto pelo vendedor.');
  perform t.assert((select status from public.support_tickets where id = t.id('tk1')) = 'resolved', 'suporte resolve o chamado');
  perform t.throws(format($q$select public.post_ticket_message(%L, 'depois de encerrado')$q$, t.id('tk1')), 'chamado encerrado não recebe mensagens');
end $$;
select t.as_user('fin');
do $$ begin
  perform public.staff_process_payout((select id from public.payouts where seller_order_id = t.id('so3a')), 'TED-3');
  perform t.assert((select status from public.payouts where seller_order_id = t.id('so3a')) = 'paid', 'repasse liberado após resolução da disputa');
  perform public.staff_refund(t.id('pay3'), 'Reembolso acordado na disputa');
  perform t.assert((select status from public.orders where id = t.id('order3')) = 'refunded', 'financeiro reembolsa com motivo');
  perform t.throws(format($q$select public.staff_refund(%L, 'segunda tentativa')$q$, t.id('pay3')), 'pagamento já reembolsado não é reembolsado de novo');
end $$;
select t.as_user('root');
do $$ begin
  perform t.assert((select count(*) from public.audit_logs where action in ('staff_refund','staff_payout')) >= 3, 'ações financeiras de staff ficam na auditoria');
  perform t.assert((public.admin_dashboard()->>'orders_total')::int >= 3, 'dashboard administrativo para staff');
  perform public.set_organization_status(t.id('org_b'), 'suspended', 'Documentação irregular');
end $$;
select t.as_user(null);
do $$ begin perform t.assert((select count(*) from public.products where organization_id = t.id('org_b')) = 0 and (select count(*) from public.public_organizations where id = t.id('org_b')) = 0, 'empresa suspensa some da vitrine'); end $$;
select t.as_user('alice');
do $$ begin
  perform t.throws($q$select public.admin_dashboard()$q$, 'vendedor não acessa o dashboard administrativo');
  perform t.throws(format($q$select public.set_organization_status(%L, 'active', null)$q$, t.id('org_b')), 'vendedor não altera status de empresa');
end $$;
select t.as_user('root');
do $$ begin perform public.set_organization_status(t.id('org_b'), 'active', null); end $$;

-- ===== Assinaturas =====
select t.as_user('bob');
do $$ declare inv uuid; begin
  perform t.throws(format($q$select public.subscribe_plan(%L, 'profissional')$q$, t.id('org_a')), 'não assina plano de outra empresa');
  perform t.throws(format($q$select public.subscribe_plan(%L, 'basico')$q$, t.id('org_b')), 'já está no plano Básico');
  inv := public.subscribe_plan(t.id('org_b'), 'profissional');
  insert into t.ids values ('inv1', inv);
  perform t.assert((select amount_cents from public.subscription_invoices where id = inv) = 7990, 'fatura do Profissional = R$ 79,90');
  perform t.assert((select plan_code from public.subscriptions where organization_id = t.id('org_b') and status = 'active') = 'basico', 'plano só muda após o pagamento');
  perform t.throws(format($q$select public.pay_invoice(%L, 'x')$q$, inv), 'cliente não confirma fatura');
  perform t.throws(format($q$update public.subscription_invoices set status = 'paid' where id = %L$q$, inv), 'cliente não altera fatura');
end $$;
select t.as_service();
do $$ begin
  perform public.pay_invoice(t.id('inv1'), 'sbx-inv-1'); perform public.pay_invoice(t.id('inv1'), 'sbx-inv-1');
  perform t.assert((select max_active_listings_snapshot from public.subscriptions where organization_id = t.id('org_b') and status = 'active') = 50, 'limite sobe para 50 após o pagamento');
  perform t.assert((select count(*) from public.subscriptions where organization_id = t.id('org_b') and status = 'active') = 1, 'uma única assinatura ativa (idempotente)');
  perform t.assert((select sum(amount_cents) from public.ledger_entries where kind = 'subscription_fee') = 7990, 'receita de assinatura lançada uma vez');
end $$;
-- preço do plano muda: assinatura vigente mantém condições contratadas
select t.as_user('root');
do $$ begin update public.plans set price_cents = 9990 where code = 'profissional'; end $$;
select t.as_admin();
do $$ begin perform t.assert((select price_cents_snapshot from public.subscriptions where organization_id = t.id('org_b') and status = 'active') = 7990, 'assinatura vigente mantém o preço contratado'); end $$;
-- renovação, inadimplência e rebaixamento
update public.subscriptions set current_period_end = now() + interval '3 days' where organization_id = t.id('org_b') and status = 'active';
select t.as_service();
do $$ begin
  perform t.assert((public.process_subscriptions()->>'renewal_invoices')::int = 1, 'fatura de renovação gerada 5 dias antes');
  perform t.assert((select amount_cents from public.subscription_invoices where organization_id = t.id('org_b') and kind = 'renewal') = 7990, 'renovação usa o preço contratado');
  perform t.assert((public.process_subscriptions()->>'renewal_invoices')::int = 0, 'não duplica fatura');
end $$;
select t.as_admin();
update public.subscriptions set current_period_end = now() - interval '1 day' where organization_id = t.id('org_b') and status = 'active';
update public.subscription_invoices set due_at = now() - interval '1 day' where organization_id = t.id('org_b') and status = 'pending';
select t.as_service();
do $$ begin
  perform public.process_subscriptions();
  perform t.assert((select status from public.subscriptions where organization_id = t.id('org_b') and plan_code = 'profissional') = 'past_due', 'sem pagamento: assinatura inadimplente (carência)');
  perform t.assert((select status from public.subscription_invoices where organization_id = t.id('org_b') and kind = 'renewal') = 'overdue', 'fatura vencida');
end $$;
select t.as_admin();
update public.subscriptions set current_period_end = now() - interval '10 days' where organization_id = t.id('org_b') and status = 'past_due';
select t.as_user('bob');
do $$ begin
  for i in 1..7 loop insert into public.products (organization_id, store_id, category_id, name, price_cents, status) values (t.id('org_b'), t.id('store_b'), t.id('cat_maq'), 'Extra '||i, 1000, 'active'); end loop;
end $$;
select t.as_service();
do $$ declare r jsonb; begin
  r := public.process_subscriptions();
  perform t.assert((r->>'downgraded')::int = 1, 'após a carência: rebaixado para o Básico');
  perform t.assert((select plan_code from public.subscriptions where organization_id = t.id('org_b') and status = 'active') = 'basico', 'plano ativo é o Básico');
  perform t.assert((select count(*) from public.products where organization_id = t.id('org_b') and status = 'active' and deleted_at is null) = 5, 'anúncios acima do limite são pausados (mantém 5)');
end $$;

-- ===== Avaliações: média =====
select t.as_admin();
do $$ declare so uuid; begin
  update public.seller_orders set status = 'delivered' where id = t.id('so3b');
  insert into public.reviews (user_id, product_id, rating) values (t.id('dave'), t.id('prod_b1'), 4);
end $$;
select t.as_admin();
do $$ begin
  perform t.assert((select status from public.reviews where product_id = t.id('prod_b1')) = 'pending' and (select rating_count from public.products where id = t.id('prod_b1')) = 0, 'avaliação nasce em moderação e não conta na média');
  update public.reviews set status = 'approved' where product_id = t.id('prod_b1');
  perform t.assert((select rating_avg from public.products where id = t.id('prod_b1')) = 4.00 and (select rating_count from public.products where id = t.id('prod_b1')) = 1, 'aprovação atualiza média e contagem');
end $$;
