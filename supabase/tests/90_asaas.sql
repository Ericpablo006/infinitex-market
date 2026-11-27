\set ON_ERROR_STOP on
-- ===== Asaas: contas de recebimento, configurações, chargeback, split liquidado =====
select t.as_user('alice');
do $$ begin
  perform t.assert((select count(*) from public.platform_settings) = 0, 'vendedor não lê configurações da plataforma');
  perform t.throws($q$select public.set_platform_setting('payments.seller_wallet_provider', '"asaas"')$q$, 'vendedor não altera configurações');
  perform t.throws($q$insert into public.seller_provider_accounts (organization_id, provider, provider_account_id, wallet_id) values (gen_random_uuid(), 'asaas', 'x', 'y')$q$, 'cliente não cria conta de recebimento');
  perform t.throws($q$select * from public.provider_customers$q$, 'clientes do provedor não são acessíveis ao usuário');
end $$;

-- exigir conta de recebimento aprovada para vender
select t.as_user('root');
do $$ begin
  perform t.throws($q$select public.set_platform_setting('payments.seller_wallet_provider', '"stripe"')$q$, 'provedor desconhecido é rejeitado');
  perform public.set_platform_setting('payments.seller_wallet_provider', '"asaas"');
end $$;
select t.as_user('carol');
do $$ begin
  perform public.cart_set_item(t.id('var_a1'), 1);
  perform t.throws(format($q$select public.checkout_create_order(%L, jsonb_build_object(%L, %L))$q$, t.id('addr_c'), t.id('org_a')::text, t.id('ship_a')), 'sem conta de recebimento aprovada o vendedor não vende');
  perform public.cart_set_item(t.id('var_a1'), 0);
end $$;
select t.as_service();
do $$ begin
  insert into public.seller_provider_accounts (organization_id, provider, provider_account_id, wallet_id, status) values (t.id('org_a'), 'asaas', 'acc-a', 'wallet-a', 'pending');
end $$;
select t.as_user('carol');
do $$ begin
  perform public.cart_set_item(t.id('var_a1'), 1);
  perform t.throws(format($q$select public.checkout_create_order(%L, jsonb_build_object(%L, %L))$q$, t.id('addr_c'), t.id('org_a')::text, t.id('ship_a')), 'conta de recebimento pendente também bloqueia');
end $$;
select t.as_service();
do $$ begin update public.seller_provider_accounts set status = 'approved' where organization_id = t.id('org_a'); end $$;
select t.as_user('alice');
do $$ begin perform t.assert((select status from public.seller_provider_accounts where organization_id = t.id('org_a')) = 'approved', 'vendedor vê o status da própria conta de recebimento'); end $$;
select t.as_user('bob');
do $$ begin perform t.assert((select count(*) from public.seller_provider_accounts) = 0, 'vendedor não vê conta de recebimento de outra empresa'); end $$;
select t.as_user('carol');
do $$ declare o uuid; begin
  o := public.checkout_create_order(t.id('addr_c'), jsonb_build_object(t.id('org_a')::text, t.id('ship_a')));
  insert into t.ids values ('order_asaas', o);
  perform t.assert(true, 'com conta aprovada o checkout é permitido');
end $$;

-- pagamento, chargeback e split liquidado
select t.as_service();
do $$ declare p uuid; begin
  insert into public.payments (order_id, provider, provider_payment_id, method, amount_cents, idempotency_key, invoice_url, pix_payload)
    select id, 'asaas', 'pay_test_1', 'pix', total_cents, 'asaas-1', 'https://sandbox.asaas.com/i/x', '000201...' from public.orders where id = t.id('order_asaas') returning id into p;
  insert into t.ids values ('pay_asaas', p);
  perform public.confirm_payment(p);
  perform t.assert((select count(*) from public.payouts where status = 'scheduled' and seller_order_id in (select id from public.seller_orders where order_id = t.id('order_asaas'))) = 1, 'repasse agendado após pagamento');
  perform t.assert(public.flag_chargeback(p) = 1 and public.flag_chargeback(p) = 0, 'chargeback abre disputa por subpedido, sem duplicar');
  perform public.record_provider_payout((select id from public.seller_orders where order_id = t.id('order_asaas')), 'split:asaas:pay_test_1');
  perform public.record_provider_payout((select id from public.seller_orders where order_id = t.id('order_asaas')), 'split:asaas:pay_test_1');
  perform t.assert((select status from public.payouts where seller_order_id = (select id from public.seller_orders where order_id = t.id('order_asaas'))) = 'paid', 'split liquidado marca o repasse como pago (mesmo com disputa: o dinheiro já saiu)');
  perform t.assert((select count(*) from public.ledger_entries where kind = 'payout' and reference_type = 'payout' and description like '%provedor%') = 1, 'lançamento de repasse feito uma única vez');
  perform t.throws($q$select public.record_provider_payout(gen_random_uuid(), 'x')$q$, 'repasse inexistente é rejeitado');
end $$;
select t.as_user('alice');
do $$ begin
  perform t.throws(format($q$select public.flag_chargeback(%L)$q$, t.id('pay_asaas')), 'cliente não chama flag_chargeback');
  perform t.throws(format($q$select public.record_provider_payout(%L, 'x')$q$, gen_random_uuid()), 'cliente não registra repasse');
end $$;
-- restaura o modo de testes
select t.as_user('root');
do $$ begin perform public.set_platform_setting('payments.seller_wallet_provider', 'null'::jsonb); end $$;
select t.as_admin();

-- ===== Nome do vendedor visível a quem não lê a tabela organizations =====
select t.as_user(null);
do $$ begin
  perform t.assert((select count(*) from public.service_listings where provider_name is not null) >= 1, 'serviço público traz o nome do prestador sem ler organizations');
  perform t.throws($q$select cnpj from public.organizations$q$, 'visitante continua sem acesso a organizations');
end $$;
select t.as_user('carol');
do $$ begin
  perform t.assert((select count(*) from public.seller_orders where seller_name is not null) >= 1, 'comprador vê o nome do vendedor no subpedido');
  perform t.assert((select count(*) from public.organizations) = 0, 'comprador não lê dados privados de organizations');
end $$;
select t.as_user('alice');
do $$ begin update public.organizations set trade_name = 'Alfa Agro Máquinas' where id = t.id('org_a'); end $$;
select t.as_user('carol');
do $$ begin perform t.assert(exists (select 1 from public.seller_orders where seller_name = 'Alfa Agro Máquinas'), 'renomear a empresa propaga o nome aos subpedidos'); end $$;
select t.as_admin();
