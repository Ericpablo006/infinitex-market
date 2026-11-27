-- INFINITEX MARKET — 0011 Carrinho: prévia de totais, cupom e regras de compra
-- A prévia usa as mesmas regras do checkout (preço, estoque, cupom). O checkout continua sendo a fonte da verdade.

-- Ninguém compra da própria empresa (nem por subpedido)
create or replace function app.seller_order_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if app.is_org_member(new.organization_id) then raise exception 'Você não pode comprar produtos da sua própria empresa'; end if;
  return new;
end $$;
create trigger trg_seller_order_guard before insert on public.seller_orders for each row execute function app.seller_order_guard();

create or replace function public.cart_apply_coupon(p_code text) returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); c public.coupons; v_code text := upper(trim(coalesce(p_code,'')));
begin
  if uid is null then raise exception 'Não autenticado' using errcode = '28000'; end if;
  select * into c from public.coupons where coupons.code = v_code and active and valid_from <= now() and (valid_until is null or valid_until > now());
  if c.id is null or (c.max_uses is not null and c.uses >= c.max_uses) then raise exception 'Cupom inválido, expirado ou esgotado'; end if;
  update public.carts set coupon_code = c.code, updated_at = now() where user_id = uid and status = 'open';
  if not found then raise exception 'Carrinho vazio'; end if;
end $$;

create or replace function public.cart_remove_coupon() returns void language sql security definer set search_path = public as $$
  update public.carts set coupon_code = null, updated_at = now() where user_id = auth.uid() and status = 'open'
$$;

-- p_shipping: {"<organization_id>": "<shipping_option_id>"}; p_state: UF do endereço de entrega
create or replace function public.cart_preview(p_state text default null, p_shipping jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); cid uuid; ccode text; lines jsonb; sellers jsonb := '[]'::jsonb; s record; opts jsonb; sel public.shipping_options;
  ship bigint; sub_total bigint := 0; ship_total bigint := 0; disc bigint := 0; elig bigint := 0; cp public.coupons;
  coupon jsonb := null; all_ok boolean := true; ship_ok boolean := true; n_sellers int := 0; st text := upper(nullif(p_state,''));
begin
  if uid is null then raise exception 'Não autenticado' using errcode = '28000'; end if;
  select id, coupon_code into cid, ccode from public.carts where user_id = uid and status = 'open';
  if cid is null then return jsonb_build_object('empty', true, 'lines', '[]'::jsonb, 'sellers', '[]'::jsonb, 'subtotal', 0, 'discount', 0, 'shipping', 0, 'total', 0, 'can_checkout', false); end if;

  select coalesce(jsonb_agg(x.l order by x.org, x.name), '[]'::jsonb) into lines from (
    select p.organization_id::text org, p.name, jsonb_build_object(
      'item_id', ci.id, 'variant_id', v.id, 'product_id', p.id, 'name', p.name, 'variant', v.name, 'slug', p.slug, 'store_slug', st2.slug,
      'org_id', p.organization_id, 'quantity', ci.quantity, 'unit_cents', u.unit, 'total_cents', u.unit * ci.quantity,
      'available', greatest(i.quantity_on_hand - i.quantity_reserved, 0), 'unit_label', p.unit,
      'image', (select storage_path from public.product_images pi where pi.product_id = p.id order by sort_order limit 1),
      'ok', (p.status = 'active' and p.approval = 'approved' and p.deleted_at is null and p.allows_direct_purchase and o.status = 'active' and st2.status = 'active' and v.active
             and (i.quantity_on_hand - i.quantity_reserved) >= ci.quantity),
      'issue', case when not (p.status = 'active' and p.approval = 'approved' and p.deleted_at is null and p.allows_direct_purchase and o.status = 'active' and st2.status = 'active' and v.active) then 'Produto indisponível para compra'
                    when (i.quantity_on_hand - i.quantity_reserved) < ci.quantity then 'Estoque insuficiente (disponível: ' || greatest(i.quantity_on_hand - i.quantity_reserved, 0) || ')' end) l
    from public.cart_items ci join public.product_variants v on v.id = ci.variant_id join public.products p on p.id = v.product_id
    join public.organizations o on o.id = p.organization_id join public.stores st2 on st2.id = p.store_id join public.inventory i on i.variant_id = v.id
    cross join lateral (select case when v.price_cents is not null then v.price_cents else coalesce(p.promo_price_cents, p.price_cents) end unit) u
    where ci.cart_id = cid) x;

  all_ok := not exists (select 1 from jsonb_array_elements(lines) e where (e->>'ok')::boolean = false);

  for s in select q.e->>'org_id' org, (select sum((l->>'total_cents')::bigint) from jsonb_array_elements(lines) l where l->>'org_id' = q.e->>'org_id') sub
           from (select distinct on (l->>'org_id') l as e from jsonb_array_elements(lines) l order by l->>'org_id') q loop
    n_sellers := n_sellers + 1;
    select coalesce(jsonb_agg(jsonb_build_object('id', so.id, 'method', so.method, 'name', so.name, 'price_cents', so.price_cents, 'days', so.estimated_days,
        'applicable', (so.method <> 'shipping' or so.service_states is null or st is null or st::char(2) = any(so.service_states))) order by so.price_cents), '[]'::jsonb)
      into opts from public.shipping_options so join public.stores t on t.id = so.store_id where t.organization_id = s.org::uuid and so.active;
    sel := null;
    select so.* into sel from public.shipping_options so join public.stores t on t.id = so.store_id
      where so.id = nullif(p_shipping->>s.org, '')::uuid and t.organization_id = s.org::uuid and so.active
        and (so.method <> 'shipping' or so.service_states is null or st is null or st::char(2) = any(so.service_states));
    ship := coalesce(sel.price_cents, 0);
    if sel.id is null then ship_ok := false; end if;
    sub_total := sub_total + s.sub; ship_total := ship_total + ship;
    sellers := sellers || jsonb_build_array(jsonb_build_object('org_id', s.org,
      'name', (select trade_name from public.organizations where id = s.org::uuid), 'store_slug', (select slug from public.stores where organization_id = s.org::uuid),
      'subtotal', s.sub, 'options', opts, 'has_options', jsonb_array_length(opts) > 0, 'selected', sel.id, 'shipping_cents', ship));
  end loop;

  if ccode is not null then
    select * into cp from public.coupons where code = upper(ccode) and active and valid_from <= now() and (valid_until is null or valid_until > now());
    select coalesce(sum((x->>'subtotal')::bigint), 0) into elig from jsonb_array_elements(sellers) x where cp.organization_id is null or x->>'org_id' = cp.organization_id::text;
    if cp.id is null or (cp.max_uses is not null and cp.uses >= cp.max_uses) then
      coupon := jsonb_build_object('code', ccode, 'valid', false, 'message', 'Cupom inválido, expirado ou esgotado');
    elsif elig = 0 then coupon := jsonb_build_object('code', ccode, 'valid', false, 'message', 'Este cupom não se aplica aos produtos do carrinho');
    elsif elig < cp.min_subtotal_cents then coupon := jsonb_build_object('code', ccode, 'valid', false, 'message', 'Valor mínimo para este cupom não atingido');
    else
      disc := case when cp.discount_type = 'percent' then elig * cp.discount_value / 100 else least(cp.discount_value, elig) end;
      coupon := jsonb_build_object('code', ccode, 'valid', true, 'discount_cents', disc);
    end if;
  end if;

  return jsonb_build_object('empty', false, 'lines', lines, 'sellers', sellers, 'subtotal', sub_total, 'discount', disc, 'shipping', ship_total,
    'platform_fees', 0, 'total', sub_total - disc + ship_total, 'coupon', coupon, 'can_checkout', all_ok and ship_ok and n_sellers > 0 and (coupon is null or (coupon->>'valid')::boolean));
end $$;
