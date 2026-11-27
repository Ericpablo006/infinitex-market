-- INFINITEX MARKET — 0007 Regras de negócio transacionais (RPC)
-- Tudo que mexe em pedidos, estoque, dinheiro e permissões passa por aqui, nunca por escrita direta.

-- ---------- ORGANIZAÇÕES ----------
create or replace function public.create_organization(
  p_legal_name text, p_trade_name text, p_cnpj text default null, p_cpf text default null,
  p_kind text default 'empresa', p_is_seller boolean default true, p_is_service_provider boolean default false,
  p_email text default null, p_phone text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); org uuid; base text; v_slug text; n int := 0; pl public.plans;
begin
  if uid is null then raise exception 'Não autenticado' using errcode = '28000'; end if;
  base := app.slugify(p_trade_name);
  if base = '' then raise exception 'Nome fantasia inválido'; end if;
  v_slug := base;
  while exists (select 1 from public.organizations o where o.slug = v_slug) loop
    n := n + 1; v_slug := base || '-' || n;
  end loop;
  insert into public.organizations (legal_name, trade_name, slug, cnpj, cpf, kind, is_seller, is_service_provider, email, phone, created_by)
  values (p_legal_name, p_trade_name, v_slug, nullif(regexp_replace(coalesce(p_cnpj,''),'\D','','g'),''),
          nullif(regexp_replace(coalesce(p_cpf,''),'\D','','g'),''), p_kind, p_is_seller, p_is_service_provider, p_email, p_phone, uid)
  returning id into org;
  insert into public.organization_members (organization_id, user_id, role) values (org, uid, 'admin_empresa');
  insert into public.stores (organization_id, name, slug) values (org, p_trade_name, v_slug);
  select * into pl from public.plans where code = 'basico';
  insert into public.subscriptions (organization_id, plan_code, price_cents_snapshot, max_active_listings_snapshot)
  values (org, pl.code, pl.price_cents, pl.max_active_listings);
  return org;
end $$;

-- Só a plataforma altera status/aprovação da organização
create or replace function app.org_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (new.status is distinct from old.status or new.approved_by is distinct from old.approved_by
      or new.cnpj is distinct from old.cnpj or new.cpf is distinct from old.cpf or new.created_by is distinct from old.created_by)
     and not (app.is_platform_staff('superadmin','administrador') or app.is_privileged()) then
    raise exception 'Alteração restrita à plataforma' using errcode = '42501';
  end if;
  if new.status = 'active' and old.status <> 'active' then new.approved_at := now(); new.approved_by := coalesce(auth.uid(), new.approved_by); end if;
  return new;
end $$;
create trigger trg_org_guard before update on public.organizations for each row execute function app.org_guard();

-- Não permite remover/rebaixar o último admin da empresa
create or replace function app.member_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare remaining int;
begin
  if tg_op in ('UPDATE','DELETE') and old.role = 'admin_empresa' and old.active
     and (tg_op = 'DELETE' or new.role <> 'admin_empresa' or not new.active) then
    select count(*) into remaining from public.organization_members
      where organization_id = old.organization_id and role = 'admin_empresa' and active and user_id <> old.user_id;
    if remaining = 0 then raise exception 'A empresa precisa de ao menos um administrador'; end if;
  end if;
  return coalesce(new, old);
end $$;
create trigger trg_member_guard before update or delete on public.organization_members for each row execute function app.member_guard();

create or replace function public.review_organization(p_org uuid, p_approve boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not app.is_platform_staff('superadmin','administrador') then raise exception 'Sem permissão' using errcode='42501'; end if;
  update public.organizations set status = case when p_approve then 'active'::public.org_status else 'rejected'::public.org_status end where id = p_org;
end $$;

create or replace function public.grant_platform_role(p_user uuid, p_role public.platform_role)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not app.is_platform_staff('superadmin') then raise exception 'Apenas SUPERADMIN concede papéis globais' using errcode='42501'; end if;
  insert into public.platform_staff (user_id, role, granted_by) values (p_user, p_role, auth.uid()) on conflict do nothing;
end $$;

create or replace function public.revoke_platform_role(p_user uuid, p_role public.platform_role)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not app.is_platform_staff('superadmin') then raise exception 'Apenas SUPERADMIN revoga papéis globais' using errcode='42501'; end if;
  if p_role = 'superadmin' and (select count(*) from public.platform_staff where role='superadmin') <= 1 then
    raise exception 'Não é possível remover o último SUPERADMIN'; end if;
  delete from public.platform_staff where user_id = p_user and role = p_role;
end $$;

-- ---------- CONVITES ----------
create or replace function public.invite_member(p_org uuid, p_email text, p_role public.org_role)
returns text language plpgsql security definer set search_path = public as $$
declare tok text := encode(gen_random_bytes(24),'hex');
begin
  if not app.org_can(p_org, 'members.manage') then raise exception 'Sem permissão' using errcode='42501'; end if;
  insert into public.organization_invitations (organization_id, email, role, token_hash, invited_by)
  values (p_org, lower(trim(p_email)), p_role, encode(digest(tok,'sha256'),'hex'), auth.uid());
  return tok;   -- o chamador (servidor) envia por e-mail; nunca é armazenado em claro
end $$;

create or replace function public.accept_invitation(p_token text)
returns uuid language plpgsql security definer set search_path = public as $$
declare inv public.organization_invitations; em text;
begin
  select lower(email) into em from auth.users where id = auth.uid();
  select * into inv from public.organization_invitations
    where token_hash = encode(digest(p_token,'sha256'),'hex') and accepted_at is null and expires_at > now() for update;
  if inv.id is null then raise exception 'Convite inválido ou expirado'; end if;
  if lower(inv.email) <> em then raise exception 'Este convite foi emitido para outro e-mail' using errcode='42501'; end if;
  insert into public.organization_members (organization_id, user_id, role, invited_by)
  values (inv.organization_id, auth.uid(), inv.role, inv.invited_by)
  on conflict (organization_id, user_id) do update set role = excluded.role, active = true;
  update public.organization_invitations set accepted_at = now() where id = inv.id;
  return inv.organization_id;
end $$;

-- ---------- CARRINHO ----------
create or replace function public.cart_set_item(p_variant uuid, p_quantity int)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); cid uuid;
begin
  if uid is null then raise exception 'Não autenticado' using errcode='28000'; end if;
  select id into cid from public.carts where user_id = uid and status = 'open';
  if cid is null then insert into public.carts (user_id) values (uid) returning id into cid; end if;
  if p_quantity <= 0 then
    delete from public.cart_items where cart_id = cid and variant_id = p_variant;
  else
    if not exists (select 1 from public.product_variants v join public.products p on p.id = v.product_id
        join public.organizations o on o.id = p.organization_id
        where v.id = p_variant and v.active and p.status='active' and p.approval='approved' and p.deleted_at is null
          and p.allows_direct_purchase and o.status='active') then
      raise exception 'Produto indisponível para compra direta';
    end if;
    insert into public.cart_items (cart_id, variant_id, quantity) values (cid, p_variant, p_quantity)
    on conflict (cart_id, variant_id) do update set quantity = excluded.quantity;
  end if;
  update public.carts set updated_at = now() where id = cid;
  return cid;
end $$;

-- ---------- CHECKOUT ----------
-- p_shipping: {"<organization_id>": "<shipping_option_id>", ...}. Frete só vem de opções cadastradas
-- pelo vendedor; nunca é calculado/inventado aqui.
create or replace function public.checkout_create_order(p_address_id uuid, p_shipping jsonb default '{}'::jsonb, p_hold_minutes int default 30)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); cart public.carts; addr public.addresses; addr_json jsonb;
  oid uuid; so_id uuid; r record; it record; opt public.shipping_options; cp public.coupons;
  unit bigint; avail int; rule record; item_comm bigint; org_sub bigint;
  order_sub bigint := 0; order_disc bigint := 0; order_ship bigint := 0;
  elig_sub bigint := 0; total_disc bigint := 0; alloc bigint; remaining bigint; first_so boolean := true;
  so_disc bigint; so_ship bigint; so_comm bigint; so_sub bigint; so_net bigint; so_seller_disc bigint;
  hold interval := make_interval(mins => greatest(least(p_hold_minutes, 120), 5));
begin
  if uid is null then raise exception 'Não autenticado' using errcode='28000'; end if;
  select * into cart from public.carts where user_id = uid and status = 'open' for update;
  if cart.id is null or not exists (select 1 from public.cart_items where cart_id = cart.id) then raise exception 'Carrinho vazio'; end if;

  select * into addr from public.addresses where id = p_address_id and deleted_at is null
    and (owner_user_id = uid or (owner_org_id is not null and app.is_org_member(owner_org_id)));
  if addr.id is null then raise exception 'Endereço inválido'; end if;
  if cart.organization_id is not null and not app.has_org_role(cart.organization_id,'admin_empresa','gerente','comprador_empresarial') then
    raise exception 'Sem permissão para comprar em nome da empresa' using errcode='42501';
  end if;
  addr_json := jsonb_build_object('recipient',addr.recipient,'cep',addr.cep,'street',addr.street,'number',addr.number,
    'complement',addr.complement,'district',addr.district,'city',addr.city,'state',addr.state);

  -- Trava linhas de estoque em ordem determinística (evita deadlock entre checkouts concorrentes)
  perform 1 from public.inventory i
    where i.variant_id in (select variant_id from public.cart_items where cart_id = cart.id)
    order by i.variant_id for update;

  insert into public.orders (buyer_id, buyer_org_id, subtotal_cents, total_cents, coupon_code, shipping_address, payment_deadline)
  values (uid, cart.organization_id, 0, 0, cart.coupon_code, addr_json, now() + hold) returning id into oid;

  -- Itens, com validação de disponibilidade e reserva
  for it in
    select ci.variant_id, ci.quantity, v.name vname, v.sku vsku, v.price_cents vprice,
           p.id pid, p.name pname, p.price_cents pprice, p.promo_price_cents ppromo, p.category_id,
           p.organization_id org, p.store_id, p.status pstatus, p.approval, p.deleted_at, p.allows_direct_purchase,
           o.status ostatus, st.status sstatus, v.active vactive
    from public.cart_items ci
    join public.product_variants v on v.id = ci.variant_id
    join public.products p on p.id = v.product_id
    join public.organizations o on o.id = p.organization_id
    join public.stores st on st.id = p.store_id
    where ci.cart_id = cart.id order by p.organization_id, ci.variant_id
  loop
    if it.pstatus <> 'active' or it.approval <> 'approved' or it.deleted_at is not null or not it.allows_direct_purchase
       or it.ostatus <> 'active' or it.sstatus <> 'active' or not it.vactive then
      raise exception 'O produto "%" não está disponível para compra', it.pname;
    end if;
    select (i.quantity_on_hand - i.quantity_reserved) into avail from public.inventory i where i.variant_id = it.variant_id;
    if avail is null or avail < it.quantity then
      raise exception 'Estoque insuficiente para "%" (disponível: %)', it.pname, coalesce(avail,0) using errcode = 'P0001';
    end if;
    update public.inventory set quantity_reserved = quantity_reserved + it.quantity, updated_at = now() where variant_id = it.variant_id;
    insert into public.stock_reservations (order_id, variant_id, quantity, expires_at) values (oid, it.variant_id, it.quantity, now() + hold);

    unit := case when it.vprice is not null then it.vprice else coalesce(it.ppromo, it.pprice) end;
    select * into rule from app.resolve_commission(it.org, it.category_id);
    item_comm := (unit * it.quantity * coalesce(rule.rate_bps,0) + 5000) / 10000;   -- arredondamento comercial
    -- seller_order da organização (cria sob demanda)
    select id into so_id from public.seller_orders where order_id = oid and organization_id = it.org;
    if so_id is null then
      insert into public.seller_orders (order_id, organization_id, store_id, subtotal_cents, total_cents, delivery_method,
          commission_bps, commission_rule_id, payout_delay_days, buyer_id, shipping_address)
      values (oid, it.org, it.store_id, 0, 0, 'arranged', coalesce(rule.rate_bps,0), rule.rule_id, coalesce(rule.payout_delay_days,14), uid, addr_json)
      returning id into so_id;
    end if;
    insert into public.order_items (order_id, seller_order_id, product_id, variant_id, product_name, variant_name, sku,
        unit_price_cents, quantity, total_cents, commission_bps, commission_rule_id, commission_cents)
    values (oid, so_id, it.pid, it.variant_id, it.pname, it.vname, it.vsku, unit, it.quantity, unit * it.quantity,
        coalesce(rule.rate_bps,0), rule.rule_id, item_comm);
  end loop;

  -- Cupom (validado no servidor)
  if cart.coupon_code is not null then
    select * into cp from public.coupons where code = upper(cart.coupon_code) and active
      and valid_from <= now() and (valid_until is null or valid_until > now()) for update;
    if cp.id is null or (cp.max_uses is not null and cp.uses >= cp.max_uses) then raise exception 'Cupom inválido ou esgotado'; end if;
    select coalesce(sum(so_s),0) into elig_sub from (
      select sum(oi.total_cents) so_s from public.order_items oi join public.seller_orders so on so.id = oi.seller_order_id
      where oi.order_id = oid and (cp.organization_id is null or so.organization_id = cp.organization_id)) t;
    if elig_sub = 0 or elig_sub < cp.min_subtotal_cents then raise exception 'Cupom não se aplica a este carrinho'; end if;
    total_disc := case when cp.discount_type = 'percent' then elig_sub * cp.discount_value / 100 else least(cp.discount_value, elig_sub) end;
    update public.coupons set uses = uses + 1 where id = cp.id;
  end if;

  -- Fecha cada seller_order: subtotal, frete (opção cadastrada), desconto proporcional, comissão, líquido
  remaining := total_disc;
  for r in select so.id, so.organization_id org, so.store_id, so.commission_bps,
                  (select sum(total_cents) from public.order_items where seller_order_id = so.id) sub,
                  (select sum(commission_cents) from public.order_items where seller_order_id = so.id) comm
           from public.seller_orders so where so.order_id = oid order by so.organization_id
  loop
    so_sub := r.sub;
    if not exists (select 1 from public.shipping_options where store_id = r.store_id and active) then
      raise exception 'O vendedor ainda não configurou opções de entrega/retirada';
    end if;
    select * into opt from public.shipping_options where id = nullif(p_shipping->>(r.org::text),'')::uuid and store_id = r.store_id and active;
    if opt.id is null then raise exception 'Selecione a modalidade de entrega para todos os vendedores'; end if;
    if opt.service_states is not null and opt.method = 'shipping' and not (addr.state = any(opt.service_states)) then
      raise exception 'Esta opção de entrega não atende o estado %', addr.state;
    end if;
    so_ship := opt.price_cents;
    so_disc := 0;
    if total_disc > 0 and (cp.organization_id is null or cp.organization_id = r.org) then
      so_disc := total_disc * so_sub / elig_sub;
      if first_so or remaining < so_disc then null; end if;
    end if;
    so_disc := least(so_disc, so_sub);
    remaining := remaining - so_disc;
    so_seller_disc := case when so_disc > 0 and cp.funded_by = 'seller' then so_disc else 0 end;
    so_comm := case when so_sub = 0 then 0 else r.comm * (so_sub - so_seller_disc) / so_sub end;
    so_net := so_sub - so_seller_disc + so_ship - so_comm;
    update public.seller_orders set subtotal_cents = so_sub, discount_cents = so_disc, shipping_cents = so_ship,
      total_cents = so_sub - so_disc + so_ship, delivery_method = opt.method, shipping_option_id = opt.id,
      estimated_days = opt.estimated_days, commission_cents = so_comm, seller_funded_discount_cents = so_seller_disc,
      seller_net_cents = so_net where id = r.id;
    order_sub := order_sub + so_sub; order_disc := order_disc + so_disc; order_ship := order_ship + so_ship;
  end loop;
  -- Resto do arredondamento do desconto vai para o primeiro seller_order elegível (mantém soma exata)
  if remaining > 0 then
    update public.seller_orders set discount_cents = discount_cents + remaining, total_cents = total_cents - remaining,
      seller_net_cents = seller_net_cents - case when cp.funded_by='seller' then remaining else 0 end,
      seller_funded_discount_cents = seller_funded_discount_cents + case when cp.funded_by='seller' then remaining else 0 end
    where id = (select id from public.seller_orders where order_id = oid and discount_cents > 0 order by organization_id limit 1);
    order_disc := order_disc + remaining;
  end if;

  update public.orders set subtotal_cents = order_sub, discount_cents = order_disc, shipping_cents = order_ship,
    total_cents = order_sub - order_disc + order_ship where id = oid;
  update public.carts set status = 'converted', updated_at = now() where id = cart.id;
  return oid;
end $$;

-- ---------- LIBERAÇÃO DE ESTOQUE ----------
create or replace function app.release_order(p_order uuid, p_new_status public.order_status)
returns void language plpgsql security definer set search_path = public as $$
declare rs record;
begin
  for rs in select * from public.stock_reservations where order_id = p_order and status = 'active' order by variant_id for update loop
    update public.inventory set quantity_reserved = quantity_reserved - rs.quantity, updated_at = now() where variant_id = rs.variant_id;
    update public.stock_reservations set status = 'released' where id = rs.id;
    insert into public.inventory_movements (variant_id, organization_id, delta, reason, reference_id)
      select rs.variant_id, organization_id, 0, 'reservation_release', p_order from public.inventory where variant_id = rs.variant_id;
  end loop;
  update public.orders set status = p_new_status where id = p_order;
  update public.seller_orders set status = 'cancelled', cancel_reason = p_new_status::text where order_id = p_order;
  update public.payments set status = case when p_new_status = 'expired' then 'expired'::public.payment_status else 'cancelled'::public.payment_status end
    where order_id = p_order and status = 'pending';
  update public.coupons set uses = greatest(uses - 1, 0)
    where code = (select upper(coupon_code) from public.orders where id = p_order);
end $$;

create or replace function public.cancel_pending_order(p_order uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.orders where id = p_order and buyer_id = auth.uid() and status = 'pending_payment') then
    raise exception 'Pedido não encontrado ou não pode ser cancelado';
  end if;
  perform app.release_order(p_order, 'cancelled');
end $$;

-- Executar periodicamente (pg_cron / Edge Function agendada). Somente service_role.
create or replace function public.release_expired_reservations()
returns int language plpgsql security definer set search_path = public as $$
declare o record; n int := 0;
begin
  for o in select id from public.orders where status = 'pending_payment' and payment_deadline < now() order by id for update skip locked loop
    perform app.release_order(o.id, 'expired'); n := n + 1;
  end loop;
  return n;
end $$;

-- ---------- PAGAMENTOS ----------
-- A cobrança precisa bater com o total do pedido e o pedido precisa estar aguardando pagamento.
create or replace function app.payment_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  select * into o from public.orders where id = new.order_id;
  if o.id is null or o.status <> 'pending_payment' then raise exception 'Pedido não está aguardando pagamento'; end if;
  if new.amount_cents <> o.total_cents then raise exception 'Valor da cobrança diverge do total do pedido'; end if;
  return new;
end $$;
create trigger trg_payment_guard before insert on public.payments for each row execute function app.payment_guard();

-- Confirmação SOMENTE por webhook validado (service_role). Idempotente.
create or replace function public.confirm_payment(p_payment uuid)
returns void language plpgsql security definer set search_path = public as $$
declare pay public.payments; o public.orders; rs record; so record; avail int; delay int;
begin
  select * into pay from public.payments where id = p_payment for update;
  if pay.id is null then raise exception 'Pagamento não encontrado'; end if;
  if pay.status = 'paid' then return; end if;               -- idempotência
  select * into o from public.orders where id = pay.order_id for update;

  if o.status in ('expired','cancelled') then
    -- Pagamento chegou após a expiração: tenta reservar de novo; sem estoque => ticket de reembolso.
    perform 1 from public.stock_reservations where order_id = o.id order by variant_id;
    if exists (select 1 from public.stock_reservations sr join public.inventory i on i.variant_id = sr.variant_id
               where sr.order_id = o.id and (i.quantity_on_hand - i.quantity_reserved) < sr.quantity) then
      update public.payments set status = 'paid', paid_at = now() where id = pay.id;
      insert into public.support_tickets (opened_by, order_id, kind, subject, description)
      values (o.buyer_id, o.id, 'refund', 'Pagamento recebido após expiração sem estoque',
              'Pagamento confirmado depois da expiração da reserva e sem estoque disponível. Reembolso integral necessário.');
      return;
    end if;
    update public.stock_reservations set status = 'active' where order_id = o.id;
    for rs in select * from public.stock_reservations where order_id = o.id loop
      update public.inventory set quantity_reserved = quantity_reserved + rs.quantity where variant_id = rs.variant_id;
    end loop;
    update public.orders set status = 'pending_payment' where id = o.id;
    update public.seller_orders set status = 'awaiting_payment', cancel_reason = null where order_id = o.id;
  elsif o.status <> 'pending_payment' then
    raise exception 'Pedido em estado % não pode receber confirmação', o.status;
  end if;

  update public.payments set status = 'paid', paid_at = now() where id = pay.id;
  update public.orders set status = 'paid', paid_at = now() where id = o.id;

  for rs in select * from public.stock_reservations where order_id = o.id and status = 'active' order by variant_id loop
    update public.inventory set quantity_on_hand = quantity_on_hand - rs.quantity, quantity_reserved = quantity_reserved - rs.quantity, updated_at = now()
      where variant_id = rs.variant_id;
    update public.stock_reservations set status = 'consumed' where id = rs.id;
    insert into public.inventory_movements (variant_id, organization_id, delta, reason, reference_id)
      select rs.variant_id, organization_id, -rs.quantity, 'sale', o.id from public.inventory where variant_id = rs.variant_id;
  end loop;

  for so in select * from public.seller_orders where order_id = o.id loop
    update public.seller_orders set status = 'confirmed' where id = so.id;
    insert into public.commissions (seller_order_id, organization_id, rule_id, rate_bps, base_cents, amount_cents)
      values (so.id, so.organization_id, so.commission_rule_id, so.commission_bps, so.subtotal_cents - so.seller_funded_discount_cents, so.commission_cents);
    insert into public.ledger_entries (organization_id, kind, amount_cents, reference_type, reference_id, description) values
      (so.organization_id, 'sale', so.subtotal_cents - so.seller_funded_discount_cents + so.shipping_cents, 'seller_order', so.id, 'Venda pedido'),
      (so.organization_id, 'commission', -so.commission_cents, 'seller_order', so.id, 'Comissão da plataforma'),
      (null, 'commission', so.commission_cents, 'seller_order', so.id, 'Comissão recebida');
    if so.discount_cents - so.seller_funded_discount_cents > 0 then
      insert into public.ledger_entries (organization_id, kind, amount_cents, reference_type, reference_id, description)
      values (null, 'adjustment', -(so.discount_cents - so.seller_funded_discount_cents), 'seller_order', so.id, 'Cupom custeado pela plataforma');
    end if;
    insert into public.payouts (organization_id, seller_order_id, amount_cents, release_at)
      values (so.organization_id, so.id, so.seller_net_cents, now() + make_interval(days => so.payout_delay_days));
  end loop;
end $$;

-- Reembolso integral (parcial fica para a Etapa 5, com a política de devoluções)
create or replace function public.refund_payment(p_payment uuid)
returns void language plpgsql security definer set search_path = public as $$
declare pay public.payments; so record; rs record;
begin
  select * into pay from public.payments where id = p_payment for update;
  if pay.id is null or pay.status <> 'paid' then raise exception 'Pagamento não está pago'; end if;
  update public.payments set status = 'refunded', refunded_cents = amount_cents where id = pay.id;
  update public.orders set status = 'refunded' where id = pay.order_id;
  for so in select * from public.seller_orders where order_id = pay.order_id loop
    insert into public.ledger_entries (organization_id, kind, amount_cents, reference_type, reference_id, description, part) values
      (so.organization_id, 'refund', -(so.subtotal_cents - so.seller_funded_discount_cents + so.shipping_cents), 'seller_order', so.id, 'Estorno de venda', 'sale'),
      (so.organization_id, 'refund', so.commission_cents, 'seller_order', so.id, 'Estorno de comissão', 'commission'),
      (null, 'refund', -so.commission_cents, 'seller_order', so.id, 'Estorno de comissão', 'commission');
    if so.discount_cents - so.seller_funded_discount_cents > 0 then
      insert into public.ledger_entries (organization_id, kind, amount_cents, reference_type, reference_id, description, part)
      values (null, 'refund', so.discount_cents - so.seller_funded_discount_cents, 'seller_order', so.id, 'Estorno de cupom custeado pela plataforma', 'coupon');
    end if;
    update public.payouts set status = 'cancelled' where seller_order_id = so.id and status = 'scheduled';
    update public.seller_orders set status = 'returned' where id = so.id and status in ('shipped','delivered');
    update public.seller_orders set status = 'cancelled', cancel_reason = 'refunded' where id = so.id and status in ('confirmed','preparing');
  end loop;
  -- devolve estoque dos itens ainda não expedidos
  for rs in select oi.variant_id, oi.quantity, s2.organization_id org from public.order_items oi
      join public.seller_orders s2 on s2.id = oi.seller_order_id where oi.order_id = pay.order_id and s2.status = 'cancelled' loop
    update public.inventory set quantity_on_hand = quantity_on_hand + rs.quantity where variant_id = rs.variant_id;
    insert into public.inventory_movements (variant_id, organization_id, delta, reason, reference_id)
      values (rs.variant_id, rs.org, rs.quantity, 'return', pay.order_id);
  end loop;
end $$;

-- Marca repasse como pago e lança débito no razão (chamado após confirmação do provedor)
create or replace function public.mark_payout_paid(p_payout uuid, p_provider_payout_id text)
returns void language plpgsql security definer set search_path = public as $$
declare po public.payouts;
begin
  select * into po from public.payouts where id = p_payout for update;
  if po.id is null or po.status not in ('scheduled','processing') then raise exception 'Repasse inválido ou já processado'; end if;
  if po.release_at > now() then raise exception 'Repasse ainda não liberado'; end if;
  update public.payouts set status = 'paid', paid_at = now(), provider_payout_id = p_provider_payout_id where id = po.id;
  insert into public.ledger_entries (organization_id, kind, amount_cents, reference_type, reference_id, description)
    values (po.organization_id, 'payout', -po.amount_cents, 'payout', po.id, 'Repasse efetuado');
end $$;

-- ---------- LOGÍSTICA ----------
create or replace function public.seller_advance_order(p_seller_order uuid, p_status public.seller_order_status)
returns void language plpgsql security definer set search_path = public as $$
declare so public.seller_orders; ok boolean;
begin
  select * into so from public.seller_orders where id = p_seller_order for update;
  if so.id is null or not app.org_can(so.organization_id, 'orders.manage') then raise exception 'Sem permissão' using errcode='42501'; end if;
  ok := (so.status = 'confirmed' and p_status = 'preparing') or (so.status = 'preparing' and p_status = 'shipped')
     or (so.status = 'shipped' and p_status = 'delivered');
  if not ok then raise exception 'Transição inválida: % -> %', so.status, p_status; end if;
  update public.seller_orders set status = p_status where id = so.id;
  insert into public.shipments (seller_order_id, status) values (so.id, 'pending') on conflict do nothing;
  update public.shipments set status = case p_status when 'preparing' then 'ready' when 'shipped' then 'in_transit' else 'delivered' end::public.shipment_status,
    shipped_at = case when p_status = 'shipped' then now() else shipped_at end,
    delivered_at = case when p_status = 'delivered' then now() else delivered_at end,
    events = events || jsonb_build_array(jsonb_build_object('status', p_status, 'at', now())), updated_at = now()
  where seller_order_id = so.id;
end $$;

-- ---------- PERMISSÕES DE EXECUÇÃO ----------
revoke execute on function public.confirm_payment(uuid), public.refund_payment(uuid),
  public.mark_payout_paid(uuid, text), public.release_expired_reservations() from public, anon, authenticated;
grant execute on function public.confirm_payment(uuid), public.refund_payment(uuid),
  public.mark_payout_paid(uuid, text), public.release_expired_reservations() to service_role;
revoke execute on function app.release_order(uuid, public.order_status) from public, anon, authenticated;
