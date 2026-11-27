-- INFINITEX MARKET — 0013 Relatórios (por plano), resumos semanais e governança de IA

create or replace function app.org_has_feature(org uuid, feat text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select (p.features ->> feat)::boolean from public.subscriptions s join public.plans p on p.code = s.plan_code
                   where s.organization_id = org and s.status in ('active','past_due') limit 1), false)
$$;
grant execute on function app.org_has_feature(uuid, text) to anon, authenticated, service_role;

-- Relatório do vendedor: só a própria empresa, só planos com o recurso "reports" (aplicado no banco, não só na tela)
create or replace function public.seller_report(p_org uuid, p_from date, p_to date) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare t0 timestamptz; t1 timestamptz;
begin
  if not app.org_can(p_org, 'reports.read') then raise exception 'Sem permissão para relatórios' using errcode = '42501'; end if;
  if not app.org_has_feature(p_org, 'reports') then raise exception 'Relatórios estão disponíveis a partir do plano Profissional'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 366 then raise exception 'Período inválido (máximo de 366 dias)'; end if;
  t0 := (p_from::timestamp at time zone 'America/Sao_Paulo'); t1 := ((p_to + 1)::timestamp at time zone 'America/Sao_Paulo');
  return jsonb_build_object(
    'period', jsonb_build_object('from', p_from, 'to', p_to),
    'totals', (select jsonb_build_object('orders', count(*), 'gross_cents', coalesce(sum(so.subtotal_cents - so.seller_funded_discount_cents),0), 'shipping_cents', coalesce(sum(so.shipping_cents),0),
                 'commission_cents', coalesce(sum(so.commission_cents),0), 'net_cents', coalesce(sum(so.seller_net_cents),0), 'avg_ticket_cents', coalesce(round(avg(so.total_cents))::bigint,0))
               from public.seller_orders so join public.orders o on o.id = so.order_id
               where so.organization_id = p_org and so.status in ('confirmed','preparing','shipped','delivered') and o.paid_at >= t0 and o.paid_at < t1),
    'by_day', (select coalesce(jsonb_agg(jsonb_build_object('d', d, 'orders', n, 'net_cents', net) order by d), '[]'::jsonb) from (
                 select (o.paid_at at time zone 'America/Sao_Paulo')::date d, count(*) n, sum(so.seller_net_cents) net
                 from public.seller_orders so join public.orders o on o.id = so.order_id
                 where so.organization_id = p_org and so.status in ('confirmed','preparing','shipped','delivered') and o.paid_at >= t0 and o.paid_at < t1 group by 1) x),
    'top_products', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'quantity', qty, 'revenue_cents', rev) order by rev desc), '[]'::jsonb) from (
                 select oi.product_name name, sum(oi.quantity) qty, sum(oi.total_cents) rev
                 from public.order_items oi join public.seller_orders so on so.id = oi.seller_order_id join public.orders o on o.id = so.order_id
                 where so.organization_id = p_org and so.status in ('confirmed','preparing','shipped','delivered') and o.paid_at >= t0 and o.paid_at < t1
                 group by oi.product_id, oi.product_name order by rev desc limit 10) x),
    'order_status', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (select so.status, count(*) n from public.seller_orders so where so.organization_id = p_org and so.created_at >= t0 and so.created_at < t1 group by 1) x),
    'quotes', (select jsonb_build_object('received', count(*), 'with_proposal', count(*) filter (where exists (select 1 from public.quote_proposals qp where qp.quote_id = q.id and qp.author_side = 'seller')),
                 'accepted', count(*) filter (where status = 'accepted'), 'rejected', count(*) filter (where status = 'rejected'), 'expired', count(*) filter (where status = 'expired'))
               from public.quotes q where q.seller_org_id = p_org and q.created_at >= t0 and q.created_at < t1),
    'low_stock', (select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'available', greatest(i.quantity_on_hand - i.quantity_reserved, 0), 'threshold', i.low_stock_threshold) order by (i.quantity_on_hand - i.quantity_reserved)), '[]'::jsonb) from (
                 select i2.* from public.inventory i2 where i2.organization_id = p_org and (i2.quantity_on_hand - i2.quantity_reserved) <= greatest(i2.low_stock_threshold, 0) limit 20) i
               join public.product_variants v on v.id = i.variant_id join public.products p on p.id = v.product_id and p.deleted_at is null and p.status = 'active'));
end $$;

-- Resumo semanal automático (determinístico, sem IA): notificação para administradores de empresas com relatórios
create or replace function public.generate_weekly_summaries() returns int language plpgsql security definer set search_path = public as $$
declare o record; n int := 0; orders int; net bigint; quotes int;
begin
  for o in select distinct s.organization_id from public.subscriptions s join public.plans p on p.code = s.plan_code
           where s.status in ('active','past_due') and coalesce((p.features->>'reports')::boolean, false) loop
    if exists (select 1 from public.notifications nt join public.organization_members m on m.user_id = nt.user_id
               where m.organization_id = o.organization_id and nt.kind = 'weekly_report' and nt.created_at > now() - interval '6 days') then continue; end if;
    select count(*), coalesce(sum(so.seller_net_cents),0) into orders, net from public.seller_orders so join public.orders od on od.id = so.order_id
      where so.organization_id = o.organization_id and so.status in ('confirmed','preparing','shipped','delivered') and od.paid_at > now() - interval '7 days';
    select count(*) into quotes from public.quotes where seller_org_id = o.organization_id and created_at > now() - interval '7 days';
    insert into public.notifications (user_id, kind, title, body, link)
    select m.user_id, 'weekly_report', 'Resumo semanal da sua empresa',
      orders || ' venda(s) confirmada(s), líquido de R$ ' || to_char(net / 100.0, 'FM999G999G990D00') || ' e ' || quotes || ' orçamento(s) recebido(s) nos últimos 7 dias.',
      '/vendedor/relatorios?org=' || o.organization_id
    from public.organization_members m where m.organization_id = o.organization_id and m.active and m.role in ('admin_empresa','gerente');
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.generate_weekly_summaries() from public, anon, authenticated;
grant execute on function public.generate_weekly_summaries() to service_role;

-- IA: auditoria — a plataforma pode revisar o uso; o registro é do próprio usuário
create policy ai_staff_sel on public.ai_interactions for select using (app.is_platform_staff('superadmin','administrador'));
revoke update, delete on public.ai_interactions from authenticated;
