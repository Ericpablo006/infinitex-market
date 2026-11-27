\set ON_ERROR_STOP on
-- ===== Preparação =====
select t.as_user('bob');
do $$ declare p uuid; begin
  insert into public.products (organization_id, store_id, category_id, name, slug, price_cents, status)
    values (t.id('org_b'), t.id('store_b'), t.id('cat_maq'), 'Adubo Orgânico 25kg', 'adubo-organico-25kg', 8000, 'active') returning id into p;
  insert into t.ids values ('prod_b1', p);
  perform public.adjust_inventory((select id from public.product_variants where product_id = p), 5, 'initial');
  insert into public.shipping_options (store_id, method, name, price_cents, estimated_days) values (t.id('store_b'),'pickup','Retirada na loja',0,0);
end $$;
select t.as_user('alice');
do $$ begin
  insert into public.shipping_options (store_id, method, name, price_cents, estimated_days, service_states) values (t.id('store_a'),'shipping','Transportadora própria',3000,5,array['MG','SP']);
  insert into t.ids select 'ship_a', id from public.shipping_options where store_id = t.id('store_a');
end $$;
select t.as_admin();
insert into t.ids select 'ship_b', id from public.shipping_options where store_id = t.id('store_b');
update public.products set approval = 'approved' where id = t.id('prod_b1');
insert into t.ids select 'var_a1', id from public.product_variants where product_id = t.id('prod_a1');
insert into t.ids select 'var_b1', id from public.product_variants where product_id = t.id('prod_b1');

select t.as_user('carol');
do $$ declare a uuid; begin
  insert into public.addresses (owner_user_id, recipient, cep, street, number, district, city, state)
    values (t.id('carol'), 'Carol', '38400000', 'Av. Rural', '100', 'Centro', 'Uberlândia', 'MG') returning id into a;
  insert into t.ids values ('addr_c', a);
end $$;
select t.as_user('dave');
do $$ declare a uuid; begin
  insert into public.addresses (owner_user_id, recipient, cep, street, number, district, city, state)
    values (t.id('dave'), 'Dave', '38400000', 'Av. Rural', '200', 'Centro', 'Uberlândia', 'MG') returning id into a;
  insert into t.ids values ('addr_d', a);
end $$;

-- ===== Carrinho e checkout multi-vendedor =====
select t.as_user('carol');
do $$ declare o uuid; so record; shp jsonb; begin
  perform public.cart_set_item(t.id('var_a1'), 2);
  perform public.cart_set_item(t.id('var_b1'), 1);
  perform t.throws(format($q$select public.cart_set_item(%L, 1)$q$, gen_random_uuid()), 'item inexistente não entra no carrinho');
  perform t.throws(format($q$select public.checkout_create_order(%L)$q$, t.id('addr_c')), 'checkout exige modalidade de entrega para cada vendedor');
  perform t.throws(format($q$select public.checkout_create_order(%L, jsonb_build_object(%L, %L, %L, %L))$q$,
     t.id('addr_c'), t.id('org_a')::text, t.id('ship_b')::text, t.id('org_b')::text, t.id('ship_b')::text), 'opção de entrega de outra loja é rejeitada');
  perform t.assert((select count(*) from public.orders) = 0, 'checkout com erro não deixa pedido parcial (transação)');
  shp := jsonb_build_object(t.id('org_a')::text, t.id('ship_a'), t.id('org_b')::text, t.id('ship_b'));
  o := public.checkout_create_order(t.id('addr_c'), shp);
  insert into t.ids values ('order1', o);
  perform t.assert((select count(*) from public.seller_orders where order_id = o) = 2, 'pedido dividido em 2 subpedidos (um por vendedor)');
  perform t.assert((select total_cents from public.orders where id = o) = 61000, 'total do pedido = 2x250,00 + 80,00 + frete 30,00 = 610,00');
  perform t.assert((select commission_cents from public.seller_orders where order_id = o and organization_id = t.id('org_a')) = 5000, 'comissão 10% do vendedor A = R$ 50,00');
  perform t.assert((select seller_net_cents from public.seller_orders where order_id = o and organization_id = t.id('org_a')) = 48000, 'líquido do vendedor A = 500 + 30 frete - 50');
  perform t.assert((select available from public.product_availability where variant_id = t.id('var_a1')) = 8, 'estoque reservado durante o checkout (10 - 2 = 8 disponíveis)');
  perform t.assert((select count(*) from public.carts where user_id = t.id('carol') and status='open') = 0, 'carrinho convertido');
  perform t.assert((select count(*) from public.order_items where order_id = o) = 2, 'itens com snapshot de preço');
  perform t.throws(format($q$update public.orders set total_cents = 1 where id = %L$q$, o), 'cliente não altera pedido');
  perform t.throws(format($q$insert into public.payments (order_id, provider, method, amount_cents, idempotency_key) values (%L,'sandbox','pix',1,'x')$q$, o), 'cliente não cria pagamento');
  perform t.throws(format($q$select public.confirm_payment(%L)$q$, gen_random_uuid()), 'cliente não confirma pagamento');
end $$;

-- Estoque: não permite vender além do disponível (A tem 10, 2 reservados -> 8 livres)
select t.as_user('dave');
do $$ declare shp jsonb; begin
  shp := jsonb_build_object(t.id('org_a')::text, t.id('ship_a'));
  perform public.cart_set_item(t.id('var_a1'), 9);
  perform t.throws(format($q$select public.checkout_create_order(%L, %L::jsonb)$q$, t.id('addr_d'), shp::text), 'não vende acima do estoque disponível (reservas contam)');
  perform public.cart_set_item(t.id('var_a1'), 8);
  insert into t.ids values ('order2', public.checkout_create_order(t.id('addr_d'), shp));
  perform t.assert((select available from public.product_availability where variant_id = t.id('var_a1')) = 0, 'estoque disponível zerado sem ficar negativo');
  perform t.assert((select count(*) from public.orders) = 1, 'Dave só enxerga o próprio pedido');
end $$;
select t.as_user('carol');
do $$ begin perform t.assert((select count(*) from public.orders) = 1, 'Carol só enxerga o próprio pedido'); end $$;
select t.as_user('bob');
do $$ begin
  perform t.assert((select count(*) from public.orders) = 0, 'vendedor não lê a tabela de pedidos principal (valores de outros vendedores)');
  perform t.assert((select count(*) from public.seller_orders) = 1, 'Bob vê apenas o seu subpedido');
  perform t.assert((select count(*) from public.ledger_entries) = 0, 'sem lançamentos antes do pagamento');
end $$;

-- ===== Pagamento (webhook => service_role) =====
select t.as_service();
do $$ declare pay uuid; begin
  perform t.throws(format($q$insert into public.payments (order_id, provider, method, amount_cents, idempotency_key) values (%L,'sandbox','pix',100,'k-wrong')$q$, t.id('order1')), 'cobrança com valor divergente é bloqueada');
  insert into public.payments (order_id, provider, provider_payment_id, method, amount_cents, idempotency_key)
    values (t.id('order1'), 'sandbox', 'sbx_1', 'pix', 61000, 'order1-pix') returning id into pay;
  insert into t.ids values ('pay1', pay);
  insert into public.payment_events (provider, provider_event_id, payment_id, event_type, payload, signature_valid)
    values ('sandbox','evt_1',pay,'payment.paid','{}',true);
  perform t.throws($q$insert into public.payment_events (provider, provider_event_id, event_type, payload, signature_valid) values ('sandbox','evt_1','payment.paid','{}',true)$q$, 'webhook duplicado é barrado (idempotência)');
  perform public.confirm_payment(pay);
  perform public.confirm_payment(pay);  -- reentrega do webhook
  perform t.assert((select status from public.orders where id = t.id('order1')) = 'paid', 'pedido pago');
  perform t.assert((select quantity_on_hand from public.inventory where variant_id = t.id('var_a1')) = 8 and (select quantity_reserved from public.inventory where variant_id = t.id('var_a1')) = 8, 'estoque baixado uma única vez (idempotente): 10-2=8, reservas restantes 8 (Dave)');
  perform t.assert((select count(*) from public.commissions) = 2, '2 comissões geradas (uma por subpedido), sem duplicar');
  perform t.assert((select sum(amount_cents) from public.ledger_entries where organization_id is null) = 5800, 'plataforma recebeu R$ 58,00 de comissão no razão');
  perform t.assert((select sum(amount_cents) from public.ledger_entries where organization_id = t.id('org_a')) = 48000, 'saldo do vendedor A = líquido (R$ 480,00)');
  perform t.assert((select count(*) from public.payouts where status = 'scheduled') = 2, 'repasses agendados');
  perform t.throws($q$update public.ledger_entries set amount_cents = 1$q$, 'razão financeiro é imutável');
  perform t.throws($q$delete from public.ledger_entries$q$, 'razão financeiro não permite exclusão');
  perform t.throws(format($q$select public.mark_payout_paid(%L,'x')$q$, (select id from public.payouts limit 1)), 'repasse só após prazo de liberação');
end $$;

-- Comissão congelada: nova regra não altera pedidos existentes
select t.as_user('root');
do $$ begin
  insert into public.commission_rules (scope, rate_bps, note) values ('global', 2000, 'nova regra 20%');
  perform t.assert((select count(*) from public.commission_rules where superseded_at is null) = 1, 'regra anterior encerrada ao criar nova versão');
  perform t.assert((select commission_bps from public.seller_orders where order_id = t.id('order1') and organization_id = t.id('org_a')) = 1000, 'pedido existente mantém 10% contratado');
  perform t.throws($q$update public.commission_rules set rate_bps = 1$q$, 'regras de comissão são imutáveis');
end $$;
select t.as_user('alice');
do $$ begin
  perform t.assert((select count(*) from public.ledger_entries) = 2, 'Alice vê só seus lançamentos');
  perform t.assert((select count(*) from public.commission_rules) = 0, 'Alice não vê regras internas de comissão');
  perform t.assert((select count(*) from public.audit_logs) = 0, 'Alice não lê auditoria');
  perform t.assert((select count(*) from public.payments) = 0, 'vendedor não lê pagamentos do comprador');
  perform t.throws(format($q$update public.seller_orders set status = 'shipped' where id = (select id from public.seller_orders limit 1)$q$), 'vendedor não altera status por update direto');
  perform t.throws(format($q$select public.seller_advance_order((select id from public.seller_orders where organization_id = %L limit 1), 'shipped')$q$, t.id('org_a')), 'não pula etapas (confirmado -> enviado)');
  perform public.seller_advance_order((select id from public.seller_orders where organization_id = t.id('org_a') and status='confirmed' limit 1), 'preparing');
  perform t.assert((select count(*) from public.shipments where status = 'ready') = 1, 'expedição criada ao preparar');
end $$;

-- ===== Expiração de reserva =====
select t.as_admin();
update public.orders set payment_deadline = now() - interval '1 minute' where id = t.id('order2');
select t.as_service();
do $$ begin
  perform t.assert(public.release_expired_reservations() = 1, 'reserva expirada liberada');
  perform t.assert((select quantity_reserved from public.inventory where variant_id = t.id('var_a1')) = 0, 'estoque devolvido ao disponível');
  perform t.assert((select status from public.orders where id = t.id('order2')) = 'expired', 'pedido marcado como expirado');
  perform t.assert(public.release_expired_reservations() = 0, 'liberação é idempotente');
end $$;

-- ===== Reembolso =====
do $$ begin
  perform public.refund_payment(t.id('pay1'));
  perform t.assert((select sum(amount_cents) from public.ledger_entries where organization_id = t.id('org_b')) = 0, 'estorno zera o saldo do vendedor B');
  perform t.assert((select sum(amount_cents) from public.ledger_entries where organization_id is null) = 0, 'estorno zera a comissão da plataforma');
  perform t.assert((select quantity_on_hand from public.inventory where variant_id = t.id('var_b1')) = 5, 'estoque devolvido no reembolso (item não expedido)');
  perform t.assert((select count(*) from public.payouts where status = 'cancelled') = 2, 'repasses cancelados');
end $$;

-- ===== Cupom =====
select t.as_admin();
insert into public.coupons (code, discount_type, discount_value, funded_by) values ('AGRO10','percent',10,'platform');
select t.as_user('carol');
do $$ declare o uuid; begin
  perform public.cart_set_item(t.id('var_a1'), 1);
  perform public.cart_set_item(t.id('var_b1'), 1);
  update public.carts set coupon_code = 'AGRO10' where user_id = t.id('carol') and status='open';
  o := public.checkout_create_order(t.id('addr_c'), jsonb_build_object(t.id('org_a')::text, t.id('ship_a'), t.id('org_b')::text, t.id('ship_b')));
  perform t.assert((select discount_cents from public.orders where id = o) = 3300, 'cupom 10% sobre R$ 330,00 = R$ 33,00');
  perform t.assert((select sum(discount_cents) from public.seller_orders where order_id = o) = 3300, 'desconto distribuído sem perder centavos');
  perform t.assert((select total_cents from public.orders where id = o) = 33000 - 3300 + 3000, 'total com cupom e frete');
end $$;

-- ===== Orçamentos =====
select t.as_user('carol');
do $$ declare q uuid; begin
  insert into public.quotes (buyer_id, seller_org_id, product_id, description) values (t.id('carol'), t.id('org_a'), t.id('prod_a1'), 'Preciso de 50 unidades') returning id into q;
  insert into t.ids values ('quote1', q);
  perform t.throws(format($q$update public.quotes set status = 'proposal_sent' where id = %L$q$, q), 'comprador não envia proposta como vendedor');
end $$;
select t.as_user('bob');
do $$ begin perform t.assert((select count(*) from public.quotes) = 0, 'outro vendedor não vê orçamento alheio'); end $$;
select t.as_user('alice');
do $$ begin
  perform t.assert((select count(*) from public.quotes) = 1, 'vendedor destinatário vê o orçamento');
  insert into public.quote_proposals (quote_id, author_id, author_side, total_cents, valid_until, payment_terms) values (t.id('quote1'), t.id('alice'), 'seller', 1100000, now() + interval '5 days', '30 dias');
  update public.quotes set status = 'proposal_sent' where id = t.id('quote1');
  perform t.throws(format($q$update public.quotes set status = 'accepted' where id = %L$q$, t.id('quote1')), 'vendedor não aceita a própria proposta');
end $$;
select t.as_user('carol');
do $$ begin
  update public.quotes set status = 'accepted' where id = t.id('quote1');
  perform t.assert((select status from public.quotes where id = t.id('quote1')) = 'accepted', 'comprador aceita a proposta');
  perform t.throws(format($q$update public.quotes set status = 'requested' where id = %L$q$, t.id('quote1')), 'orçamento aceito não retrocede');
end $$;

-- ===== Papéis globais e auditoria =====
select t.as_user('alice');
do $$ begin
  perform t.throws(format($q$select public.grant_platform_role(%L,'superadmin')$q$, t.id('alice')), 'usuário comum não se concede SUPERADMIN');
  perform t.throws($q$insert into public.platform_staff (user_id, role) values (auth.uid(),'superadmin')$q$, 'sem escrita direta em platform_staff');
end $$;
select t.as_user('root');
do $$ begin
  perform t.assert((select count(*) from public.audit_logs where table_name = 'products') > 0, 'auditoria registra alterações de produtos');
  perform t.assert((select count(*) from public.audit_logs where table_name = 'payments') > 0, 'auditoria registra pagamentos');
  perform t.throws($q$update public.audit_logs set action = 'x'$q$, 'auditoria é imutável');
end $$;
select t.as_admin();
