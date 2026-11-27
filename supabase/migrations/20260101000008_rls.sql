-- INFINITEX MARKET — 0008 Row Level Security
-- Princípio: RLS ligado em TODAS as tabelas; sem política = sem acesso. Tabelas financeiras e de pedidos
-- não têm política de escrita: só funções SECURITY DEFINER / service_role escrevem.

do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end $$;

-- Defesa em profundidade: revoga escrita direta do cliente nas tabelas sensíveis
revoke insert, update, delete on
  public.orders, public.seller_orders, public.order_items, public.stock_reservations, public.payments,
  public.payment_events, public.commissions, public.payouts, public.ledger_entries, public.inventory,
  public.inventory_movements, public.price_history, public.audit_logs, public.platform_staff,
  public.subscriptions, public.role_permissions, public.organizations, public.stores,
  public.notifications, public.organization_invitations
from anon, authenticated;
grant update (read_at) on public.notifications to authenticated;
grant update (name, tagline, about, banner_url, city, state, featured, status) on public.stores to authenticated;
grant update (legal_name, trade_name, state_registration, email, phone, website, description, logo_url, status, kind, is_seller, is_service_provider, cnpj, cpf) on public.organizations to authenticated;
revoke all on public.payment_events, public.ledger_entries, public.audit_logs from anon;
-- Dados cadastrais/fiscais e pessoais nunca são lidos por visitantes (vitrine usa public_organizations)
revoke all on public.organizations, public.profiles, public.addresses, public.organization_members,
  public.consents, public.data_requests, public.orders, public.seller_orders, public.order_items, public.payments,
  public.commissions, public.payouts, public.carts, public.cart_items from anon;

-- Helpers
create or replace function app.visible_org(org uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.organizations o where o.id = org and o.status = 'active' and o.deleted_at is null)
$$;
create or replace function app.shares_org_with(u uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.organization_members a join public.organization_members b on a.organization_id = b.organization_id
    where a.user_id = auth.uid() and b.user_id = u and a.active and b.active)
$$;
create or replace function app.is_quote_party(q uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.quotes x where x.id = q and
    (x.buyer_id = auth.uid() or (x.buyer_org_id is not null and app.is_org_member(x.buyer_org_id))
     or app.org_can(x.seller_org_id,'quotes.manage'))) or app.is_platform_staff('superadmin','administrador','suporte')
$$;
grant execute on all functions in schema app to anon, authenticated, service_role;

-- ---------- IDENTIDADE ----------
create policy profiles_self_sel on public.profiles for select using (id = auth.uid() or app.is_platform_staff() or app.shares_org_with(id));
create policy profiles_self_upd on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());
create policy staff_sel on public.platform_staff for select using (user_id = auth.uid() or app.is_platform_staff());

create policy org_sel on public.organizations for select using (app.is_org_member(id) or app.is_platform_staff());
create policy org_upd on public.organizations for update using (app.org_can(id,'org.manage')) with check (app.org_can(id,'org.manage'));

create policy members_sel on public.organization_members for select using (user_id = auth.uid() or app.is_org_member(organization_id) or app.is_platform_staff());
create policy members_upd on public.organization_members for update using (app.org_can(organization_id,'members.manage')) with check (app.org_can(organization_id,'members.manage'));
create policy members_del on public.organization_members for delete using (app.org_can(organization_id,'members.manage'));

create policy inv_sel on public.organization_invitations for select using (app.org_can(organization_id,'members.manage'));
create policy inv_del on public.organization_invitations for delete using (app.org_can(organization_id,'members.manage'));
create policy roleperm_sel on public.role_permissions for select to authenticated using (true);

create policy addr_all on public.addresses for all
  using (owner_user_id = auth.uid() or (owner_org_id is not null and app.org_can(owner_org_id,'org.manage')))
  with check (owner_user_id = auth.uid() or (owner_org_id is not null and app.org_can(owner_org_id,'org.manage')));

create policy consents_sel on public.consents for select using (user_id = auth.uid() or app.is_platform_staff('superadmin','administrador','suporte'));
create policy consents_ins on public.consents for insert with check (user_id = auth.uid());
create policy dr_sel on public.data_requests for select using (user_id = auth.uid() or app.is_platform_staff('superadmin','administrador','suporte'));
create policy dr_ins on public.data_requests for insert with check (user_id = auth.uid() and status = 'open');
create policy dr_upd on public.data_requests for update using (app.is_platform_staff('superadmin','administrador','suporte'));

-- ---------- CATÁLOGO ----------
create policy plans_sel on public.plans for select using (active or app.is_platform_staff());
create policy plans_w on public.plans for all using (app.is_platform_staff('superadmin','administrador')) with check (app.is_platform_staff('superadmin','administrador'));
create policy subs_sel on public.subscriptions for select using (app.is_org_member(organization_id) or app.is_platform_staff('superadmin','administrador','financeiro','diretor'));

create policy stores_pub on public.stores for select using ((status = 'active' and deleted_at is null and app.visible_org(organization_id)) or app.is_org_member(organization_id) or app.is_platform_staff());
create policy stores_upd on public.stores for update using (app.org_can(organization_id,'org.manage')) with check (app.org_can(organization_id,'org.manage'));
create policy ship_sel on public.shipping_options for select using (
  (active and exists (select 1 from public.stores s where s.id = store_id)) or
  exists (select 1 from public.stores s where s.id = store_id and app.is_org_member(s.organization_id)));
create policy ship_w on public.shipping_options for all
  using (exists (select 1 from public.stores s where s.id = store_id and app.org_can(s.organization_id,'shipping.manage')))
  with check (exists (select 1 from public.stores s where s.id = store_id and app.org_can(s.organization_id,'shipping.manage')));

create policy cat_sel on public.categories for select using (active or app.is_platform_staff());
create policy cat_w on public.categories for all using (app.is_platform_staff('superadmin','administrador')) with check (app.is_platform_staff('superadmin','administrador'));

create policy prod_pub on public.products for select using (
  (status = 'active' and approval = 'approved' and deleted_at is null and app.visible_org(organization_id))
  or app.is_org_member(organization_id) or app.is_platform_staff());
create policy prod_ins on public.products for insert with check (app.org_can(organization_id,'products.write'));
create policy prod_upd on public.products for update using (app.org_can(organization_id,'products.write')) with check (app.org_can(organization_id,'products.write'));
-- sem política de DELETE: exclusão é lógica (deleted_at)

create policy img_sel on public.product_images for select using (exists (select 1 from public.products p where p.id = product_id));
create policy img_w on public.product_images for all
  using (exists (select 1 from public.products p where p.id = product_id and app.org_can(p.organization_id,'products.write')))
  with check (exists (select 1 from public.products p where p.id = product_id and app.org_can(p.organization_id,'products.write')));
create policy var_sel on public.product_variants for select using (exists (select 1 from public.products p where p.id = product_id));
create policy var_w on public.product_variants for all
  using (exists (select 1 from public.products p where p.id = product_id and app.org_can(p.organization_id,'products.write')))
  with check (exists (select 1 from public.products p where p.id = product_id and app.org_can(p.organization_id,'products.write')));
create policy pdoc_sel on public.product_documents for select using (exists (select 1 from public.products p where p.id = product_id and (app.is_org_member(p.organization_id) or app.is_platform_staff())));
create policy pdoc_ins on public.product_documents for insert with check (status = 'pending' and exists (select 1 from public.products p where p.id = product_id and app.org_can(p.organization_id,'products.write')));
create policy pdoc_upd on public.product_documents for update using (app.is_platform_staff('superadmin','administrador'));

create policy inv_sel on public.inventory for select using (app.is_org_member(organization_id) or app.is_platform_staff());
create policy invm_sel on public.inventory_movements for select using (app.is_org_member(organization_id) or app.is_platform_staff());
create policy ph_sel on public.price_history for select using (exists (select 1 from public.products p where p.id = product_id and (app.is_org_member(p.organization_id) or app.is_platform_staff())));

create policy svc_pub on public.service_listings for select using (
  (status = 'active' and approval = 'approved' and deleted_at is null and app.visible_org(organization_id))
  or app.is_org_member(organization_id) or app.is_platform_staff());
create policy svc_ins on public.service_listings for insert with check (app.org_can(organization_id,'services.write'));
create policy svc_upd on public.service_listings for update using (app.org_can(organization_id,'services.write')) with check (app.org_can(organization_id,'services.write'));

create policy fav_all on public.favorites for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Disponibilidade pública (sem expor quantidades exatas de outras empresas além do necessário)
create or replace view public.product_availability as
  select v.id as variant_id, v.product_id, greatest(i.quantity_on_hand - i.quantity_reserved, 0) as available
  from public.inventory i join public.product_variants v on v.id = i.variant_id
  join public.products p on p.id = v.product_id
  where p.status = 'active' and p.approval = 'approved' and p.deleted_at is null and app.visible_org(p.organization_id);
grant select on public.product_availability to anon, authenticated;

-- Vitrine pública de empresas (sem CNPJ/CPF/contatos privados)
create or replace view public.public_organizations as
  select o.id, o.trade_name, o.slug, o.description, o.logo_url, o.kind, o.is_seller, o.is_service_provider
  from public.organizations o where o.status = 'active' and o.deleted_at is null;
grant select on public.public_organizations to anon, authenticated;

-- ---------- COMÉRCIO ----------
create policy cp_sel on public.coupons for select using (
  (organization_id is not null and app.org_can(organization_id,'products.write')) or app.is_platform_staff('superadmin','administrador','financeiro'));
create policy cp_ins on public.coupons for insert with check (
  (organization_id is not null and funded_by = 'seller' and app.org_can(organization_id,'org.manage')) or app.is_platform_staff('superadmin','administrador'));
create policy cp_upd on public.coupons for update using (
  (organization_id is not null and app.org_can(organization_id,'org.manage')) or app.is_platform_staff('superadmin','administrador'))
  with check ((organization_id is not null and funded_by = 'seller') or app.is_platform_staff('superadmin','administrador'));

create policy cart_all on public.carts for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy ci_all on public.cart_items for all
  using (exists (select 1 from public.carts c where c.id = cart_id and c.user_id = auth.uid()))
  with check (exists (select 1 from public.carts c where c.id = cart_id and c.user_id = auth.uid()));

create policy ord_sel on public.orders for select using (
  buyer_id = auth.uid() or (buyer_org_id is not null and app.org_can(buyer_org_id,'buy')) or app.is_platform_staff('superadmin','administrador','financeiro','suporte','diretor'));
create policy so_sel on public.seller_orders for select using (
  buyer_id = auth.uid() or app.org_can(organization_id,'orders.read') or app.org_can(organization_id,'orders.manage')
  or app.is_platform_staff('superadmin','administrador','financeiro','suporte','diretor'));
create policy oi_sel on public.order_items for select using (exists (select 1 from public.seller_orders so where so.id = seller_order_id));
create policy sr_sel on public.stock_reservations for select using (app.is_platform_staff('superadmin','administrador'));

-- Orçamentos
create policy q_sel on public.quotes for select using (buyer_id = auth.uid() or app.is_quote_party(id));
create policy q_ins on public.quotes for insert with check (buyer_id = auth.uid() and status = 'requested' and app.visible_org(seller_org_id)
  and (buyer_org_id is null or app.org_can(buyer_org_id,'quotes.request')));
create policy q_upd on public.quotes for update using (app.is_quote_party(id)) with check (app.is_quote_party(id));
create policy qi_sel on public.quote_items for select using (app.is_quote_party(quote_id));
create policy qi_ins on public.quote_items for insert with check (exists (select 1 from public.quotes q where q.id = quote_id and q.buyer_id = auth.uid() and q.status = 'requested'));
create policy qp_sel on public.quote_proposals for select using (app.is_quote_party(quote_id));
create policy qp_ins on public.quote_proposals for insert with check (author_id = auth.uid() and app.is_quote_party(quote_id) and
  ((author_side = 'seller' and exists (select 1 from public.quotes q where q.id = quote_id and app.org_can(q.seller_org_id,'quotes.manage')))
   or (author_side = 'buyer' and exists (select 1 from public.quotes q where q.id = quote_id and (q.buyer_id = auth.uid() or (q.buyer_org_id is not null and app.is_org_member(q.buyer_org_id)))))));
create policy qp_upd on public.quote_proposals for update using (app.is_quote_party(quote_id)) with check (app.is_quote_party(quote_id));
create policy conv_sel on public.conversations for select using (buyer_id = auth.uid() or app.org_can(seller_org_id,'quotes.manage') or app.is_platform_staff('superadmin','administrador','suporte'));
create policy conv_ins on public.conversations for insert with check (buyer_id = auth.uid() and app.visible_org(seller_org_id));
create policy msg_sel on public.messages for select using (exists (select 1 from public.conversations c where c.id = conversation_id));
create policy msg_ins on public.messages for insert with check (sender_id = auth.uid() and exists (select 1 from public.conversations c where c.id = conversation_id
  and (c.buyer_id = auth.uid() or app.org_can(c.seller_org_id,'quotes.manage'))));

create policy rev_sel on public.reviews for select using (status = 'approved' or user_id = auth.uid() or app.is_platform_staff('superadmin','administrador','suporte'));
create policy rev_ins on public.reviews for insert with check (user_id = auth.uid());
create policy rev_upd on public.reviews for update using (app.is_platform_staff('superadmin','administrador','suporte'));

-- Transrições de status de orçamento
create or replace function app.quote_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare seller_side boolean; buyer_side boolean; allowed boolean;
begin
  if new.status = old.status then return new; end if;
  seller_side := app.org_can(old.seller_org_id,'quotes.manage');
  buyer_side := old.buyer_id = auth.uid() or (old.buyer_org_id is not null and app.is_org_member(old.buyer_org_id));
  allowed := case old.status
    when 'requested' then new.status in ('in_analysis','proposal_sent','rejected','expired','cancelled')
    when 'in_analysis' then new.status in ('proposal_sent','rejected','expired','cancelled')
    when 'proposal_sent' then new.status in ('negotiating','accepted','rejected','expired','cancelled')
    when 'negotiating' then new.status in ('proposal_sent','accepted','rejected','expired','cancelled')
    else false end;
  if not allowed then raise exception 'Transição de orçamento inválida: % -> %', old.status, new.status; end if;
  if new.status in ('in_analysis','proposal_sent') and not seller_side then raise exception 'Apenas o vendedor pode fazer isso' using errcode='42501'; end if;
  if new.status = 'accepted' and not buyer_side then raise exception 'Apenas o comprador aceita propostas' using errcode='42501'; end if;
  if new.status = 'cancelled' and not buyer_side then raise exception 'Apenas o comprador cancela' using errcode='42501'; end if;
  return new;
end $$;
create trigger trg_quote_guard before update of status on public.quotes for each row execute function app.quote_guard();

-- ---------- FINANCEIRO ----------
create policy pay_sel on public.payments for select using (
  exists (select 1 from public.orders o where o.id = order_id and o.buyer_id = auth.uid()) or app.is_platform_staff('superadmin','administrador','financeiro'));
create policy pe_sel on public.payment_events for select using (app.is_platform_staff('superadmin','administrador','financeiro'));
create policy com_sel on public.commissions for select using (app.org_can(organization_id,'finance.read') or app.is_platform_staff('superadmin','administrador','financeiro','diretor'));
create policy po_sel on public.payouts for select using (app.org_can(organization_id,'finance.read') or app.is_platform_staff('superadmin','administrador','financeiro','diretor'));
create policy le_sel on public.ledger_entries for select using (
  (organization_id is not null and app.org_can(organization_id,'finance.read')) or app.is_platform_staff('superadmin','administrador','financeiro','diretor'));

create policy cr_sel on public.commission_rules for select using (app.is_platform_staff('superadmin','administrador','financeiro','diretor'));
create policy cr_ins on public.commission_rules for insert with check (app.is_platform_staff('superadmin','administrador','financeiro'));
create policy cr_upd on public.commission_rules for update using (app.is_platform_staff('superadmin','administrador','financeiro'));

-- Regras versionadas: imutáveis, só podem ser encerradas; nova regra encerra a anterior do mesmo escopo
create or replace function app.commission_rule_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if (to_jsonb(new) - 'superseded_at') <> (to_jsonb(old) - 'superseded_at') then
      raise exception 'Regras de comissão são imutáveis; crie uma nova versão';
    end if;
    return new;
  end if;
  new.created_by := coalesce(auth.uid(), new.created_by);
  update public.commission_rules set superseded_at = now()
    where superseded_at is null and scope = new.scope
      and category_id is not distinct from new.category_id and organization_id is not distinct from new.organization_id;
  return new;
end $$;
create trigger trg_commission_rule_guard before insert or update on public.commission_rules for each row execute function app.commission_rule_guard();

create policy ship_so_sel on public.shipments for select using (exists (select 1 from public.seller_orders so where so.id = seller_order_id));
create policy ship_so_upd on public.shipments for update using (exists (select 1 from public.seller_orders so where so.id = seller_order_id and app.org_can(so.organization_id,'orders.manage')))
  with check (exists (select 1 from public.seller_orders so where so.id = seller_order_id and app.org_can(so.organization_id,'orders.manage')));
revoke insert, delete on public.shipments from anon, authenticated;
revoke update on public.shipments from authenticated;
grant update (carrier, tracking_code, estimated_delivery, proof_path) on public.shipments to authenticated;

-- ---------- PLATAFORMA ----------
create policy notif_sel on public.notifications for select using (user_id = auth.uid());
create policy notif_upd on public.notifications for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy tk_sel on public.support_tickets for select using (opened_by = auth.uid() or (organization_id is not null and app.is_org_member(organization_id)) or app.is_platform_staff('superadmin','administrador','suporte'));
create policy tk_ins on public.support_tickets for insert with check (opened_by = auth.uid() and status = 'open');
create policy tk_upd on public.support_tickets for update using (app.is_platform_staff('superadmin','administrador','suporte'));
create policy audit_sel on public.audit_logs for select using (app.is_platform_staff('superadmin','administrador','diretor'));
create policy ai_sel on public.ai_interactions for select using (user_id = auth.uid());
create policy ai_ins on public.ai_interactions for insert with check (user_id = auth.uid() and (organization_id is null or app.is_org_member(organization_id)));

-- ---------- STORAGE (somente no Supabase) ----------
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public) values
      ('product-media','product-media',true), ('org-documents','org-documents',false)
    on conflict (id) do nothing;
    -- Caminho obrigatório: <organization_id>/<arquivo>
    execute $p$create policy "media_read" on storage.objects for select using (bucket_id = 'product-media')$p$;
    execute $p$create policy "media_write" on storage.objects for insert to authenticated
      with check (bucket_id = 'product-media' and app.org_can(((storage.foldername(name))[1])::uuid, 'products.write'))$p$;
    execute $p$create policy "media_update" on storage.objects for update to authenticated
      using (bucket_id = 'product-media' and app.org_can(((storage.foldername(name))[1])::uuid, 'products.write'))$p$;
    execute $p$create policy "media_delete" on storage.objects for delete to authenticated
      using (bucket_id = 'product-media' and app.org_can(((storage.foldername(name))[1])::uuid, 'products.write'))$p$;
    execute $p$create policy "docs_rw" on storage.objects for all to authenticated
      using (bucket_id = 'org-documents' and (app.org_can(((storage.foldername(name))[1])::uuid, 'org.manage') or app.is_platform_staff('superadmin','administrador')))
      with check (bucket_id = 'org-documents' and app.org_can(((storage.foldername(name))[1])::uuid, 'org.manage'))$p$;
  end if;
end $$;
