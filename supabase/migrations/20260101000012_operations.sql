-- INFINITEX MARKET — 0012 Operação: logística, suporte/disputas, assinaturas, financeiro administrativo, dashboard

-- ---------- LOGÍSTICA ----------
create table public.carriers (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  tracking_url_template text check (tracking_url_template is null or (tracking_url_template like 'https://%' and tracking_url_template like '%{code}%')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.carriers enable row level security;
create policy carriers_sel on public.carriers for select using (active or app.is_platform_staff());
create policy carriers_w on public.carriers for all using (app.is_platform_staff('superadmin','administrador')) with check (app.is_platform_staff('superadmin','administrador'));
create trigger trg_audit_carriers after insert or update or delete on public.carriers for each row execute function app.audit_row();
insert into public.carriers (name) values ('Correios'), ('Jadlog'), ('Transportadora própria'), ('Retirada pelo comprador');

create or replace function public.buyer_confirm_delivery(p_seller_order uuid) returns void language plpgsql security definer set search_path = public as $$
declare so public.seller_orders;
begin
  select * into so from public.seller_orders where id = p_seller_order and buyer_id = auth.uid() for update;
  if so.id is null then raise exception 'Pedido não encontrado' using errcode = '42501'; end if;
  if so.status <> 'shipped' then raise exception 'O pedido ainda não foi enviado'; end if;
  update public.seller_orders set status = 'delivered' where id = so.id;
  update public.shipments set status = 'delivered', delivered_at = now(), events = events || jsonb_build_array(jsonb_build_object('status','delivered','at',now(),'by','buyer')) where seller_order_id = so.id;
end $$;

do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public) values ('delivery-proofs','delivery-proofs',false) on conflict (id) do nothing;
    -- caminho: <seller_order_id>/<arquivo>
    execute $p$create policy "proof_write" on storage.objects for insert to authenticated with check (bucket_id = 'delivery-proofs' and exists (
      select 1 from public.seller_orders so where so.id = ((storage.foldername(name))[1])::uuid and app.org_can(so.organization_id, 'orders.manage')))$p$;
    execute $p$create policy "proof_read" on storage.objects for select to authenticated using (bucket_id = 'delivery-proofs' and exists (
      select 1 from public.seller_orders so where so.id = ((storage.foldername(name))[1])::uuid))$p$;
  end if;
end $$;

-- ---------- SUPORTE / DISPUTAS / DEVOLUÇÕES ----------
create table public.ticket_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  sender_id uuid not null references public.profiles(id),
  sender_side text not null check (sender_side in ('buyer','seller','staff')),
  body text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index on public.ticket_messages (ticket_id, created_at);
alter table public.ticket_messages enable row level security;
create policy tm_sel on public.ticket_messages for select using (exists (select 1 from public.support_tickets t where t.id = ticket_id));
revoke insert, update, delete on public.ticket_messages from anon, authenticated;
revoke insert, update, delete on public.support_tickets from anon, authenticated;
drop policy tk_ins on public.support_tickets; drop policy tk_upd on public.support_tickets;

create or replace function app.ticket_notify(p_ticket uuid, p_actor uuid, p_title text) returns void language plpgsql security definer set search_path = public as $$
declare t public.support_tickets;
begin
  select * into t from public.support_tickets where id = p_ticket;
  insert into public.notifications (user_id, kind, title, body, link)
  select distinct u, 'ticket', p_title, 'Chamado #' || t.number || ': ' || left(t.subject, 80), case when u = t.opened_by then '/conta/suporte/' || t.id else '/vendedor/suporte/' || t.id end from (
    select t.opened_by u union
    select m.user_id from public.organization_members m join public.role_permissions rp on rp.role = m.role and rp.permission in ('orders.manage') where m.organization_id = t.organization_id and m.active
  ) x where u <> coalesce(p_actor, '00000000-0000-0000-0000-000000000000'::uuid);
end $$;

create or replace function public.open_ticket(p_seller_order uuid, p_kind public.ticket_kind, p_subject text, p_description text)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); so public.seller_orders; tid uuid;
begin
  if uid is null then raise exception 'Não autenticado' using errcode = '28000'; end if;
  if length(trim(coalesce(p_subject,''))) < 5 or length(p_subject) > 150 then raise exception 'Informe o assunto (5 a 150 caracteres)'; end if;
  if length(trim(coalesce(p_description,''))) < 10 or length(p_description) > 4000 then raise exception 'Descreva o problema (10 a 4000 caracteres)'; end if;
  if (select count(*) from public.support_tickets where opened_by = uid and created_at > now() - interval '1 day') >= 10 then raise exception 'Limite diário de chamados atingido'; end if;
  if p_seller_order is not null then
    select * into so from public.seller_orders where id = p_seller_order and buyer_id = uid;
    if so.id is null then raise exception 'Pedido não encontrado' using errcode = '42501'; end if;
  elsif p_kind in ('dispute','return','refund') then raise exception 'Informe o pedido relacionado';
  end if;
  insert into public.support_tickets (opened_by, organization_id, order_id, seller_order_id, kind, subject, description)
  values (uid, so.organization_id, so.order_id, so.id, p_kind, trim(p_subject), trim(p_description)) returning id into tid;
  perform app.ticket_notify(tid, uid, 'Novo chamado aberto');
  return tid;
end $$;

create or replace function public.post_ticket_message(p_ticket uuid, p_body text) returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); t public.support_tickets; side text;
begin
  select * into t from public.support_tickets where id = p_ticket;
  if t.id is null then raise exception 'Chamado não encontrado' using errcode = '42501'; end if;
  if app.is_platform_staff('superadmin','administrador','suporte') then side := 'staff';
  elsif t.opened_by = uid then side := 'buyer';
  elsif t.organization_id is not null and (app.org_can(t.organization_id,'orders.manage') or app.org_can(t.organization_id,'orders.read')) then side := 'seller';
  else raise exception 'Chamado não encontrado' using errcode = '42501'; end if;
  if t.status in ('resolved','closed') then raise exception 'Chamado encerrado'; end if;
  if length(trim(coalesce(p_body,''))) = 0 or length(p_body) > 4000 then raise exception 'Mensagem inválida'; end if;
  insert into public.ticket_messages (ticket_id, sender_id, sender_side, body) values (t.id, uid, side, trim(p_body));
  update public.support_tickets set status = case when side = 'staff' then 'waiting_customer' when t.status = 'waiting_customer' then 'in_progress' else t.status end::public.ticket_status where id = t.id;
  perform app.ticket_notify(t.id, uid, 'Nova resposta no chamado');
end $$;

create or replace function public.staff_update_ticket(p_ticket uuid, p_status public.ticket_status, p_resolution text default null, p_assign uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not app.is_platform_staff('superadmin','administrador','suporte') then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if p_status in ('resolved','closed') and length(trim(coalesce(p_resolution,''))) < 5 then raise exception 'Informe a resolução'; end if;
  update public.support_tickets set status = p_status, resolution = coalesce(p_resolution, resolution), assigned_to = coalesce(p_assign, assigned_to, auth.uid()) where id = p_ticket;
  if not found then raise exception 'Chamado não encontrado'; end if;
  perform app.ticket_notify(p_ticket, auth.uid(), 'Chamado atualizado: ' || p_status);
end $$;

-- Repasse bloqueado enquanto houver disputa/devolução/reembolso em aberto no subpedido
create or replace function app.payout_blocked(p_seller_order uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.support_tickets t where t.seller_order_id = p_seller_order and t.kind in ('dispute','return','refund') and t.status not in ('resolved','closed'))
$$;
create or replace function public.mark_payout_paid(p_payout uuid, p_provider_payout_id text)
returns void language plpgsql security definer set search_path = public as $$
declare po public.payouts;
begin
  select * into po from public.payouts where id = p_payout for update;
  if po.id is null or po.status not in ('scheduled','processing') then raise exception 'Repasse inválido ou já processado'; end if;
  if po.release_at > now() then raise exception 'Repasse ainda não liberado'; end if;
  if po.seller_order_id is not null and app.payout_blocked(po.seller_order_id) then raise exception 'Repasse retido: há disputa, devolução ou reembolso em aberto'; end if;
  update public.payouts set status = 'paid', paid_at = now(), provider_payout_id = p_provider_payout_id where id = po.id;
  insert into public.ledger_entries (organization_id, kind, amount_cents, reference_type, reference_id, description)
    values (po.organization_id, 'payout', -po.amount_cents, 'payout', po.id, 'Repasse efetuado');
end $$;

-- ---------- FINANCEIRO ADMINISTRATIVO (com trilha de auditoria) ----------
create or replace function app.audit_event(p_action text, p_table text, p_record text, p_data jsonb) returns void language sql security definer set search_path = public as $$
  insert into public.audit_logs (actor_id, actor_role, action, table_name, record_id, new_data)
  values (auth.uid(), (select string_agg(role::text, ',') from public.platform_staff where user_id = auth.uid()), p_action, p_table, p_record, p_data)
$$;

create or replace function public.staff_refund(p_payment uuid, p_reason text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not app.is_platform_staff('superadmin','administrador','financeiro') then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason,''))) < 5 then raise exception 'Informe o motivo do reembolso'; end if;
  perform public.refund_payment(p_payment);
  perform app.audit_event('staff_refund', 'payments', p_payment::text, jsonb_build_object('reason', p_reason));
  insert into public.notifications (user_id, kind, title, body, link)
  select o.buyer_id, 'order', 'Reembolso processado', 'O pagamento do pedido #' || o.number || ' foi reembolsado.', '/conta/pedidos/' || o.id
  from public.payments p join public.orders o on o.id = p.order_id where p.id = p_payment;
end $$;

create or replace function public.staff_process_payout(p_payout uuid, p_reference text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not app.is_platform_staff('superadmin','administrador','financeiro') then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reference,''))) < 3 then raise exception 'Informe a referência da transferência'; end if;
  perform public.mark_payout_paid(p_payout, p_reference);
  perform app.audit_event('staff_payout', 'payouts', p_payout::text, jsonb_build_object('reference', p_reference));
end $$;

create or replace function public.staff_set_payout_status(p_payout uuid, p_status public.payout_status, p_reason text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not app.is_platform_staff('superadmin','administrador','financeiro') then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if p_status not in ('failed','scheduled','cancelled') then raise exception 'Status inválido'; end if;
  if length(trim(coalesce(p_reason,''))) < 5 then raise exception 'Informe o motivo'; end if;
  update public.payouts set status = p_status, failure_reason = case when p_status = 'failed' then p_reason else null end where id = p_payout and status in ('scheduled','processing','failed');
  if not found then raise exception 'Repasse não encontrado ou já finalizado'; end if;
  perform app.audit_event('staff_payout_status', 'payouts', p_payout::text, jsonb_build_object('status', p_status, 'reason', p_reason));
end $$;

create or replace function public.set_organization_status(p_org uuid, p_status public.org_status, p_reason text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not app.is_platform_staff('superadmin','administrador') then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if p_status in ('suspended','rejected') and length(trim(coalesce(p_reason,''))) < 5 then raise exception 'Informe o motivo'; end if;
  update public.organizations set status = p_status where id = p_org;
  perform app.audit_event('org_status', 'organizations', p_org::text, jsonb_build_object('status', p_status, 'reason', p_reason));
end $$;

-- ---------- ASSINATURAS ----------
create table public.subscription_invoices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  plan_code text not null references public.plans(code),
  kind text not null check (kind in ('new','renewal')),
  amount_cents bigint not null check (amount_cents >= 0),
  period_days int not null default 30 check (period_days between 1 and 366),
  due_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending','overdue','paid','cancelled')),
  paid_at timestamptz, provider_ref text,
  created_at timestamptz not null default now()
);
create unique index uq_open_invoice on public.subscription_invoices (organization_id) where status in ('pending','overdue');
alter table public.subscription_invoices enable row level security;
create policy inv2_sel on public.subscription_invoices for select using (app.org_can(organization_id,'subscription.manage') or app.is_platform_staff('superadmin','administrador','financeiro','diretor'));
revoke insert, update, delete on public.subscription_invoices from anon, authenticated;
create trigger trg_audit_invoices after insert or update on public.subscription_invoices for each row execute function app.audit_row();

create or replace function public.subscribe_plan(p_org uuid, p_plan text) returns uuid language plpgsql security definer set search_path = public as $$
declare pl public.plans; cur public.subscriptions; iid uuid;
begin
  if not app.org_can(p_org, 'subscription.manage') then raise exception 'Sem permissão' using errcode = '42501'; end if;
  select * into pl from public.plans where code = p_plan and active;
  if pl.code is null then raise exception 'Plano indisponível'; end if;
  select * into cur from public.subscriptions where organization_id = p_org and status in ('active','past_due');
  if cur.plan_code = pl.code and not cur.cancel_at_period_end then raise exception 'Sua empresa já está neste plano'; end if;
  update public.subscription_invoices set status = 'cancelled' where organization_id = p_org and status in ('pending','overdue');
  if pl.price_cents = 0 then
    update public.subscriptions set cancel_at_period_end = true where id = cur.id;   -- rebaixamento só no fim do período já pago
    return null;
  end if;
  if cur.plan_code = pl.code then update public.subscriptions set cancel_at_period_end = false where id = cur.id; return null; end if;
  insert into public.subscription_invoices (organization_id, plan_code, kind, amount_cents, due_at) values (p_org, pl.code, 'new', pl.price_cents, now() + interval '3 days') returning id into iid;
  return iid;
end $$;

create or replace function public.cancel_subscription(p_org uuid, p_cancel boolean default true) returns void language plpgsql security definer set search_path = public as $$
begin
  if not app.org_can(p_org, 'subscription.manage') then raise exception 'Sem permissão' using errcode = '42501'; end if;
  update public.subscriptions set cancel_at_period_end = p_cancel where organization_id = p_org and status in ('active','past_due') and price_cents_snapshot > 0;
  if p_cancel then update public.subscription_invoices set status = 'cancelled' where organization_id = p_org and kind = 'renewal' and status in ('pending','overdue'); end if;
end $$;

-- Pagamento de fatura: somente servidor (webhook do provedor/sandbox). Idempotente.
create or replace function public.pay_invoice(p_invoice uuid, p_ref text) returns void language plpgsql security definer set search_path = public as $$
declare inv public.subscription_invoices; cur public.subscriptions; pl public.plans;
begin
  select * into inv from public.subscription_invoices where id = p_invoice for update;
  if inv.id is null then raise exception 'Fatura não encontrada'; end if;
  if inv.status = 'paid' then return; end if;
  if inv.status = 'cancelled' then raise exception 'Fatura cancelada'; end if;
  select * into cur from public.subscriptions where organization_id = inv.organization_id and status in ('active','past_due') for update;
  update public.subscription_invoices set status = 'paid', paid_at = now(), provider_ref = p_ref where id = inv.id;
  if inv.kind = 'renewal' and cur.id is not null and cur.plan_code = inv.plan_code then
    update public.subscriptions set status = 'active', current_period_end = greatest(current_period_end, now()) + make_interval(days => inv.period_days) where id = cur.id;
  else
    select * into pl from public.plans where code = inv.plan_code;
    if cur.id is not null then update public.subscriptions set status = 'cancelled', cancelled_at = now() where id = cur.id; end if;
    insert into public.subscriptions (organization_id, plan_code, price_cents_snapshot, max_active_listings_snapshot, current_period_start, current_period_end)
    values (inv.organization_id, pl.code, inv.amount_cents, pl.max_active_listings, now(), now() + make_interval(days => inv.period_days));
  end if;
  if inv.amount_cents > 0 then
    insert into public.ledger_entries (organization_id, kind, amount_cents, reference_type, reference_id, description)
    values (null, 'subscription_fee', inv.amount_cents, 'invoice', inv.id, 'Assinatura ' || inv.plan_code);
  end if;
  insert into public.notifications (user_id, kind, title, body, link)
  select m.user_id, 'subscription', 'Assinatura confirmada', 'Plano ' || inv.plan_code || ' ativo.', '/vendedor/assinatura?org=' || inv.organization_id
  from public.organization_members m where m.organization_id = inv.organization_id and m.active and m.role = 'admin_empresa';
end $$;

-- Rotina diária/horária: renovações, inadimplência (carência 7 dias) e rebaixamento
create or replace function public.process_subscriptions() returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.subscriptions; r jsonb := jsonb_build_object('renewal_invoices',0,'overdue',0,'downgraded',0,'paused_listings',0); n int; basic public.plans; lim int; x record;
begin
  select * into basic from public.plans where code = 'basico';
  -- 1) faturas de renovação (5 dias antes do fim)
  for s in select * from public.subscriptions where status = 'active' and price_cents_snapshot > 0 and not cancel_at_period_end and current_period_end <= now() + interval '5 days'
      and not exists (select 1 from public.subscription_invoices i where i.organization_id = subscriptions.organization_id and i.status in ('pending','overdue')) loop
    insert into public.subscription_invoices (organization_id, plan_code, kind, amount_cents, due_at) values (s.organization_id, s.plan_code, 'renewal', s.price_cents_snapshot, s.current_period_end);
    r := jsonb_set(r, '{renewal_invoices}', to_jsonb((r->>'renewal_invoices')::int + 1));
  end loop;
  -- 2) vencidas => inadimplente
  with o as (update public.subscription_invoices set status = 'overdue' where status = 'pending' and due_at < now() returning organization_id)
  select count(*) into n from o;
  r := jsonb_set(r, '{overdue}', to_jsonb(n));
  update public.subscriptions su set status = 'past_due' where su.status = 'active' and su.current_period_end < now()
    and exists (select 1 from public.subscription_invoices i where i.organization_id = su.organization_id and i.status = 'overdue');
  -- 3) rebaixa: cancelamento agendado vencido OU inadimplência além da carência
  for s in select * from public.subscriptions where status in ('active','past_due') and price_cents_snapshot > 0 and
      ((cancel_at_period_end and current_period_end < now()) or (status = 'past_due' and current_period_end + interval '7 days' < now())) loop
    update public.subscriptions set status = case when cancel_at_period_end then 'cancelled' else 'expired' end::public.subscription_status, cancelled_at = now() where id = s.id;
    update public.subscription_invoices set status = 'cancelled' where organization_id = s.organization_id and status in ('pending','overdue');
    insert into public.subscriptions (organization_id, plan_code, price_cents_snapshot, max_active_listings_snapshot, current_period_start, current_period_end)
    values (s.organization_id, basic.code, 0, basic.max_active_listings, now(), now() + interval '100 years');
    lim := basic.max_active_listings;
    for x in select kind, id from (
        select 'product' kind, id, created_at from public.products where organization_id = s.organization_id and status = 'active' and deleted_at is null
        union all select 'service', id, created_at from public.service_listings where organization_id = s.organization_id and status = 'active' and deleted_at is null
      ) t order by created_at offset lim loop
      if x.kind = 'product' then update public.products set status = 'paused' where id = x.id; else update public.service_listings set status = 'paused' where id = x.id; end if;
      r := jsonb_set(r, '{paused_listings}', to_jsonb((r->>'paused_listings')::int + 1));
    end loop;
    insert into public.notifications (user_id, kind, title, body, link)
    select m.user_id, 'subscription', 'Plano rebaixado para Básico', 'Sua assinatura não foi renovada. Anúncios acima do limite foram pausados.', '/vendedor/assinatura?org=' || s.organization_id
    from public.organization_members m where m.organization_id = s.organization_id and m.active and m.role = 'admin_empresa';
    r := jsonb_set(r, '{downgraded}', to_jsonb((r->>'downgraded')::int + 1));
  end loop;
  return r;
end $$;
revoke execute on function public.pay_invoice(uuid, text), public.process_subscriptions() from public, anon, authenticated;
grant execute on function public.pay_invoice(uuid, text), public.process_subscriptions() to service_role;

-- ---------- AVALIAÇÕES: média e contagem ----------
create or replace function app.review_rollup() returns trigger language plpgsql security definer set search_path = public as $$
declare pid uuid := coalesce(new.product_id, old.product_id);
begin
  if pid is not null then
    update public.products set rating_avg = coalesce((select round(avg(rating)::numeric, 2) from public.reviews where product_id = pid and status = 'approved'), 0),
      rating_count = (select count(*) from public.reviews where product_id = pid and status = 'approved') where id = pid;
  end if;
  return coalesce(new, old);
end $$;
create trigger trg_review_rollup after insert or update of status or delete on public.reviews for each row execute function app.review_rollup();

-- ---------- DASHBOARD ADMINISTRATIVO ----------
create or replace function public.admin_dashboard() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not app.is_platform_staff() then raise exception 'Sem permissão' using errcode = '42501'; end if;
  return jsonb_build_object(
    'orgs_total', (select count(*) from public.organizations where deleted_at is null),
    'orgs_active', (select count(*) from public.organizations where status = 'active' and deleted_at is null),
    'orgs_pending', (select count(*) from public.organizations where status = 'pending'),
    'buyers', (select count(*) from public.profiles where deleted_at is null),
    'sellers', (select count(distinct organization_id) from public.products where status = 'active' and deleted_at is null),
    'products_published', (select count(*) from public.products where status = 'active' and approval = 'approved' and deleted_at is null),
    'services_published', (select count(*) from public.service_listings where status = 'active' and approval = 'approved' and deleted_at is null),
    'orders_total', (select count(*) from public.orders),
    'orders_paid', (select count(*) from public.orders where status = 'paid'),
    'quotes_total', (select count(*) from public.quotes),
    'quotes_accepted', (select count(*) from public.quotes where status = 'accepted'),
    'gmv_cents', (select coalesce(sum(total_cents),0) from public.orders where status = 'paid'),
    'commission_cents', (select coalesce(sum(amount_cents),0) from public.ledger_entries where organization_id is null and kind = 'commission'),
    'subscription_cents', (select coalesce(sum(amount_cents),0) from public.ledger_entries where organization_id is null and kind = 'subscription_fee'),
    'platform_revenue_cents', (select coalesce(sum(amount_cents),0) from public.ledger_entries where organization_id is null and kind in ('commission','subscription_fee','refund')),
    'payouts_scheduled_cents', (select coalesce(sum(amount_cents),0) from public.payouts where status = 'scheduled'),
    'tickets_open', (select count(*) from public.support_tickets where status in ('open','in_progress','waiting_customer')),
    'subscriptions_by_plan', (select coalesce(jsonb_object_agg(plan_code, c), '{}'::jsonb) from (select plan_code, count(*) c from public.subscriptions where status in ('active','past_due') group by plan_code) t),
    'orders_by_day', (select coalesce(jsonb_agg(jsonb_build_object('d', d, 'orders', n, 'gmv', g) order by d), '[]'::jsonb) from (
        select (created_at at time zone 'America/Sao_Paulo')::date d, count(*) n, coalesce(sum(total_cents) filter (where status = 'paid'),0) g
        from public.orders where created_at > now() - interval '30 days' group by 1) t));
end $$;

grant select on public.carriers to anon, authenticated;
