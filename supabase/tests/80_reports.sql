\set ON_ERROR_STOP on
-- ===== Relatórios por plano, resumo semanal e IA =====
select t.as_user('alice');
do $$ begin perform t.throws(format($q$select public.seller_report(%L, current_date - 7, current_date)$q$, t.id('org_a')), 'plano Básico não acessa relatórios (aplicado no banco)'); end $$;
do $$ declare inv uuid; begin inv := public.subscribe_plan(t.id('org_a'), 'profissional'); insert into t.ids values ('inv_a', inv); end $$;
select t.as_service();
do $$ begin perform public.pay_invoice(t.id('inv_a'), 'sbx-a'); end $$;

-- venda real para conferir números: 1 un a R$ 250,00 + frete R$ 30,00; comissão global vigente = 20%
select t.as_user('carol');
do $$ declare o uuid; begin
  perform public.cart_set_item(t.id('var_a1'), 1);
  o := public.checkout_create_order(t.id('addr_c'), jsonb_build_object(t.id('org_a')::text, t.id('ship_a')));
  insert into t.ids values ('order_r', o);
end $$;
select t.as_service();
do $$ declare p uuid; begin
  insert into public.payments (order_id, provider, provider_payment_id, method, amount_cents, idempotency_key) select id, 'sandbox', 'sbx_rep', 'pix', total_cents, 'rep-1' from public.orders where id = t.id('order_r') returning id into p;
  perform public.confirm_payment(p);
end $$;
select t.as_user('alice');
do $$ declare r jsonb; begin
  r := public.seller_report(t.id('org_a'), current_date - 1, current_date + 1);
  perform t.assert((r->'totals'->>'orders')::int = 1 and (r->'totals'->>'gross_cents')::bigint = 25000 and (r->'totals'->>'shipping_cents')::bigint = 3000, 'relatório: 1 venda, bruto R$ 250,00, frete R$ 30,00');
  perform t.assert((r->'totals'->>'commission_cents')::bigint = 5000 and (r->'totals'->>'net_cents')::bigint = 23000, 'relatório: comissão 20% = R$ 50,00; líquido R$ 230,00');
  perform t.assert(r->'top_products'->0->>'name' = 'Pulverizador Costal 20L' and (r->'top_products'->0->>'quantity')::int = 1, 'produto mais vendido');
  perform t.assert(jsonb_array_length(r->'by_day') = 1, 'série diária');
  perform t.assert((r->'quotes'->>'received')::int >= 1 and (r->'quotes'->>'accepted')::int >= 1, 'funil de orçamentos do período');
  perform t.assert((public.seller_report(t.id('org_a'), current_date + 10, current_date + 20)->'totals'->>'orders')::int = 0, 'período sem vendas retorna zero');
  perform t.throws(format($q$select public.seller_report(%L, current_date, current_date - 1)$q$, t.id('org_a')), 'período invertido é rejeitado');
  perform t.throws(format($q$select public.seller_report(%L, current_date - 400, current_date)$q$, t.id('org_a')), 'período maior que 366 dias é rejeitado');
  perform t.throws(format($q$select public.seller_report(%L, current_date - 7, current_date)$q$, t.id('org_b')), 'não lê relatório de outra empresa');
end $$;
select t.as_user('carol');
do $$ begin perform t.throws(format($q$select public.seller_report(%L, current_date - 7, current_date)$q$, t.id('org_a')), 'comprador não acessa relatórios de vendedor'); end $$;

select t.as_service();
do $$ begin
  perform t.assert(public.generate_weekly_summaries() >= 1, 'resumo semanal gerado para empresa com plano com relatórios');
  perform t.assert(public.generate_weekly_summaries() = 0, 'resumo semanal não duplica na mesma semana');
  perform t.assert((select count(*) from public.notifications where user_id = t.id('alice') and kind = 'weekly_report') = 1, 'administrador da empresa recebe o resumo');
  perform t.assert((select count(*) from public.notifications where user_id = t.id('bob') and kind = 'weekly_report') = 0, 'empresa sem o recurso não recebe');
end $$;

-- IA: registro de uso e isolamento
select t.as_user('alice');
do $$ begin
  insert into public.ai_interactions (user_id, organization_id, feature, prompt_summary, data_scope) values (t.id('alice'), t.id('org_a'), 'seller_insights', 'resumo', '{"org":"a"}');
  perform t.throws(format($q$insert into public.ai_interactions (user_id, feature) values (%L, 'x')$q$, t.id('bob')), 'não registra uso em nome de outro usuário');
  perform t.throws(format($q$insert into public.ai_interactions (user_id, organization_id, feature) values (%L, %L, 'x')$q$, t.id('alice'), t.id('org_b')), 'não vincula IA a empresa da qual não é membro');
  perform t.throws($q$update public.ai_interactions set human_approved = true$q$, 'registro de IA é imutável para o usuário');
end $$;
select t.as_user('bob');
do $$ begin perform t.assert((select count(*) from public.ai_interactions) = 0, 'usuário não lê interações de IA de outros'); end $$;
select t.as_user('root');
do $$ begin perform t.assert((select count(*) from public.ai_interactions) = 1, 'plataforma audita o uso de IA'); end $$;
select t.as_admin();
