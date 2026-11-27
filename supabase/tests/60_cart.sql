\set ON_ERROR_STOP on
-- ===== Carrinho: prévia, cupom e regras =====
select t.as_admin();
update public.coupons set active = false where code = 'AGRO10';
insert into public.coupons (code, discount_type, discount_value, funded_by, min_subtotal_cents) values ('CART15','percent',15,'platform', 50000), ('BETA5','fixed',500,'seller', 0);
update public.coupons set organization_id = t.id('org_b') where code = 'BETA5';
-- estoque para este bloco
select t.as_user('alice');
do $$ begin perform public.adjust_inventory(t.id('var_a1'), 20, 'adjustment'); end $$;
select t.as_user('bob');
do $$ begin perform public.adjust_inventory(t.id('var_b1'), 5, 'adjustment'); end $$;

select t.as_user('dave');
do $$ declare pv jsonb; o uuid; shp jsonb; begin
  perform t.assert((public.cart_preview()->>'empty')::boolean, 'carrinho vazio retorna estado vazio');
  perform public.cart_set_item(t.id('var_a1'), 2);
  perform public.cart_set_item(t.id('var_b1'), 3);
  shp := jsonb_build_object(t.id('org_a')::text, t.id('ship_a'), t.id('org_b')::text, t.id('ship_b'));
  pv := public.cart_preview('MG', '{}'::jsonb);
  perform t.assert((pv->>'subtotal')::bigint = 2*25000 + 3*8000 and not (pv->>'can_checkout')::boolean, 'subtotal correto; sem frete escolhido não finaliza');
  pv := public.cart_preview('MG', shp);
  perform t.assert((pv->>'can_checkout')::boolean and (pv->>'shipping')::bigint = 3000 and (pv->>'total')::bigint = 74000 + 3000, 'prévia com frete: 740,00 + 30,00');
  pv := public.cart_preview('RS', shp);
  perform t.assert(not (pv->>'can_checkout')::boolean, 'frete que não atende a UF não libera o checkout');
  perform t.throws($q$select public.cart_apply_coupon('NAOEXISTE')$q$, 'cupom inexistente é rejeitado');
  perform public.cart_apply_coupon('cart15');
  pv := public.cart_preview('MG', shp);
  perform t.assert((pv->'coupon'->>'valid')::boolean and (pv->>'discount')::bigint = 11100, 'cupom 15% sobre R$ 740,00 = R$ 111,00 (aceita minúsculas)');
  -- a prévia precisa bater centavo a centavo com o pedido real
  o := public.checkout_create_order(t.id('addr_d'), shp);
  perform t.assert((select total_cents from public.orders where id = o) = (pv->>'total')::bigint, 'total do checkout = total da prévia');
  perform t.assert((select discount_cents from public.orders where id = o) = (pv->>'discount')::bigint, 'desconto do checkout = prévia');
  insert into t.ids values ('order3', o);
  perform t.throws($q$select public.cart_apply_coupon('CART15')$q$, 'sem carrinho aberto não aplica cupom');
end $$;

-- cupom de loja só vale para a loja; mínimo
select t.as_user('carol');
do $$ declare pv jsonb; begin
  perform public.cart_set_item(t.id('var_a1'), 1);
  perform public.cart_apply_coupon('BETA5');
  pv := public.cart_preview('MG');
  perform t.assert(not (pv->'coupon'->>'valid')::boolean and not (pv->>'can_checkout')::boolean, 'cupom de outra loja não se aplica e bloqueia o checkout até remover');
  perform public.cart_remove_coupon();
  perform public.cart_apply_coupon('CART15');
  pv := public.cart_preview('MG');
  perform t.assert(not (pv->'coupon'->>'valid')::boolean, 'valor mínimo do cupom (R$ 500,00) é respeitado');
  perform public.cart_remove_coupon();
  perform t.assert((public.cart_preview('MG')->'coupon') is null or (public.cart_preview('MG')->>'coupon') is null, 'cupom removido');
  perform public.cart_set_item(t.id('var_a1'), 0);
  perform t.assert((public.cart_preview()->>'subtotal')::bigint = 0, 'remover item zera o subtotal');
  perform public.cart_set_item(t.id('var_a1'), 500);
  perform t.assert((public.cart_preview('MG')->'lines'->0->>'issue') like 'Estoque insuficiente%', 'prévia sinaliza estoque insuficiente');
  perform public.cart_set_item(t.id('var_a1'), 0);
end $$;

-- não compra da própria empresa
select t.as_user('bob');
do $$ begin
  perform public.cart_set_item(t.id('var_b1'), 1);
  perform t.throws(format($q$select public.checkout_create_order(%L, jsonb_build_object(%L, %L))$q$, (select id from public.addresses limit 1), t.id('org_b')::text, t.id('ship_b')), 'vendedor não compra da própria empresa');
end $$;
select t.as_admin();
