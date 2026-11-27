-- INFINITEX MARKET — 0009 Painel do vendedor: fluxo de revisão, slugs, duplicação, endurecimento

-- Slug único por loja/serviço, gerado no banco quando não informado
create or replace function app.product_slug() returns trigger language plpgsql as $$
declare base text; s text; n int := 0;
begin
  if new.slug is null or new.slug = '' then
    base := nullif(app.slugify(new.name), ''); base := coalesce(base, 'produto'); s := base;
    while exists (select 1 from public.products p where p.store_id = new.store_id and p.slug = s) loop n := n + 1; s := base || '-' || n; end loop;
    new.slug := s;
  end if;
  return new;
end $$;
create trigger trg_product_slug before insert on public.products for each row execute function app.product_slug();

create or replace function app.service_slug() returns trigger language plpgsql as $$
declare base text; s text; n int := 0;
begin
  if new.slug is null or new.slug = '' then
    base := coalesce(nullif(app.slugify(new.title), ''), 'servico'); s := base;
    while exists (select 1 from public.service_listings p where p.slug = s) loop n := n + 1; s := base || '-' || n; end loop;
    new.slug := s;
  end if;
  return new;
end $$;
create trigger trg_service_slug before insert on public.service_listings for each row execute function app.service_slug();

-- Produtos: ao publicar, vai para revisão; edição material de anúncio aprovado volta para revisão
create or replace function app.product_review_flow() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if app.is_privileged() or app.is_platform_staff('superadmin','administrador') then return new; end if;
  if tg_op = 'INSERT' then
    if new.status = 'active' and new.approval = 'draft' then new.approval := 'pending'; end if;
    return new;
  end if;
  if new.approval = 'approved' and (new.name is distinct from old.name or new.description is distinct from old.description
     or new.category_id is distinct from old.category_id or new.brand is distinct from old.brand or new.manufacturer is distinct from old.manufacturer) then
    new.approval := 'pending';
  end if;
  if new.status = 'active' and new.approval in ('draft','rejected') then new.approval := 'pending'; new.rejection_reason := null; end if;
  return new;
end $$;
create trigger trg_product_review_flow before insert or update on public.products for each row execute function app.product_review_flow();

-- Serviços: mesmas proteções dos produtos (antes ausentes: o vendedor poderia se auto-aprovar)
create or replace function app.service_before_write() returns trigger language plpgsql security definer set search_path = public as $$
declare lim int; active_count int; staff boolean := app.is_privileged() or app.is_platform_staff('superadmin','administrador');
begin
  if not staff then
    if tg_op = 'INSERT' and new.approval in ('approved','rejected') then new.approval := 'draft'; end if;
    if tg_op = 'UPDATE' and new.approval is distinct from old.approval and new.approval in ('approved','rejected') then
      raise exception 'Apenas a plataforma pode aprovar ou rejeitar anúncios';
    end if;
    if tg_op = 'UPDATE' and new.approval = 'approved' and (new.title is distinct from old.title or new.description is distinct from old.description or new.category_id is distinct from old.category_id) then
      new.approval := 'pending';
    end if;
    if new.status = 'active' and new.approval in ('draft','rejected') then new.approval := 'pending'; new.rejection_reason := null; end if;
  end if;
  if new.status = 'active' and new.deleted_at is null and (tg_op = 'INSERT' or old.status is distinct from 'active') then
    select s.max_active_listings_snapshot into lim from public.subscriptions s where s.organization_id = new.organization_id and s.status in ('active','past_due');
    select count(*) into active_count from (
      select id from public.products where organization_id = new.organization_id and status='active' and deleted_at is null
      union all select id from public.service_listings where organization_id = new.organization_id and status='active' and deleted_at is null and id <> new.id) t;
    if active_count >= coalesce(lim, 5) then raise exception 'Limite de anúncios ativos do plano atingido (%)', coalesce(lim,5); end if;
  end if;
  return new;
end $$;
create trigger trg_service_before_write before insert or update on public.service_listings for each row execute function app.service_before_write();

-- Imagens: o arquivo precisa estar na pasta da própria organização
create or replace function app.image_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare org uuid;
begin
  select organization_id into org from public.products where id = new.product_id;
  if split_part(new.storage_path, '/', 1) <> org::text then raise exception 'Caminho de arquivo inválido para esta empresa'; end if;
  if (select count(*) from public.product_images where product_id = new.product_id) >= 10 and tg_op = 'INSERT' then raise exception 'Limite de 10 mídias por produto'; end if;
  return new;
end $$;
create trigger trg_image_guard before insert on public.product_images for each row execute function app.image_guard();

-- Duplicar produto (sem estoque, como rascunho)
create or replace function public.duplicate_product(p_id uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare src public.products; nid uuid;
begin
  select * into src from public.products where id = p_id and deleted_at is null;
  if src.id is null or not app.org_can(src.organization_id, 'products.write') then raise exception 'Produto não encontrado' using errcode = '42501'; end if;
  insert into public.products (organization_id, store_id, category_id, subcategory_id, name, description, brand, manufacturer, price_cents,
      unit, weight_grams, length_mm, width_mm, height_mm, city, state, delivery_info, allows_direct_purchase, allows_quote, status, approval)
  values (src.organization_id, src.store_id, src.category_id, src.subcategory_id, left(src.name || ' (cópia)', 200), src.description, src.brand, src.manufacturer, src.price_cents,
      src.unit, src.weight_grams, src.length_mm, src.width_mm, src.height_mm, src.city, src.state, src.delivery_info, src.allows_direct_purchase, src.allows_quote, 'draft', 'draft')
  returning id into nid;
  return nid;
end $$;

-- Exclusão lógica (arquiva e marca deleted_at)
create or replace function public.soft_delete_product(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare org uuid;
begin
  select organization_id into org from public.products where id = p_id and deleted_at is null;
  if org is null or not app.org_can(org, 'products.write') then raise exception 'Produto não encontrado' using errcode = '42501'; end if;
  update public.products set status = 'archived', deleted_at = now() where id = p_id;
end $$;

-- Endurecimento: vendedor não pode destacar a própria loja
revoke update on public.stores from authenticated;
grant update (name, tagline, about, banner_url, city, state) on public.stores to authenticated;

-- Revisão pela plataforma (aprovar/rejeitar anúncios) com motivo
create or replace function public.review_listing(p_kind text, p_id uuid, p_approve boolean, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not app.is_platform_staff('superadmin','administrador') then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if not p_approve and coalesce(trim(p_reason),'') = '' then raise exception 'Informe o motivo da rejeição'; end if;
  if p_kind = 'product' then
    update public.products set approval = case when p_approve then 'approved'::public.approval_status else 'rejected'::public.approval_status end,
      rejection_reason = case when p_approve then null else p_reason end where id = p_id;
  elsif p_kind = 'service' then
    update public.service_listings set approval = case when p_approve then 'approved'::public.approval_status else 'rejected'::public.approval_status end,
      rejection_reason = case when p_approve then null else p_reason end where id = p_id;
  else raise exception 'Tipo inválido'; end if;
end $$;
