-- INFINITEX MARKET — 0003 Catálogo: lojas, categorias, produtos, estoque, serviços
-- Valores monetários SEMPRE em centavos (bigint).

create table public.plans (
  code text primary key,
  name text not null,
  price_cents bigint not null default 0 check (price_cents >= 0),
  max_active_listings int not null check (max_active_listings > 0),
  features jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  sort_order int not null default 0,
  updated_at timestamptz not null default now()
);

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  plan_code text not null references public.plans(code),
  status public.subscription_status not null default 'active',
  price_cents_snapshot bigint not null default 0 check (price_cents_snapshot >= 0),
  max_active_listings_snapshot int not null,
  current_period_start timestamptz not null default now(),
  current_period_end timestamptz not null default now() + interval '30 days',
  cancel_at_period_end boolean not null default false,
  cancelled_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index uq_subscription_active_org on public.subscriptions (organization_id) where status in ('active','past_due');

create table public.stores (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null unique references public.organizations(id) on delete cascade,
  name text not null,
  slug text not null unique,
  tagline text,
  about text,
  banner_url text,
  city text, state char(2),
  featured boolean not null default false,
  status public.listing_status not null default 'active',
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger trg_stores_updated before update on public.stores for each row execute function app.set_updated_at();

create table public.shipping_options (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  method public.delivery_method not null,
  name text not null,
  price_cents bigint not null default 0 check (price_cents >= 0),
  estimated_days int check (estimated_days is null or estimated_days >= 0),
  service_states char(2)[],            -- UFs atendidas; null = todo o Brasil
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.categories(id) on delete restrict,
  name text not null,
  slug text not null unique,
  description text,
  icon text,
  sort_order int not null default 0,
  is_service boolean not null default false,
  requires_documentation boolean not null default false, -- produtos regulados (ex.: defensivos)
  documentation_hint text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index on public.categories (parent_id);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  category_id uuid not null references public.categories(id),
  subcategory_id uuid references public.categories(id),
  name text not null check (length(name) between 3 and 200),
  slug text not null,
  description text,
  brand text, manufacturer text,
  sku text,
  price_cents bigint not null check (price_cents >= 0),
  promo_price_cents bigint check (promo_price_cents is null or (promo_price_cents >= 0 and promo_price_cents < price_cents)),
  unit text not null default 'un',
  weight_grams int check (weight_grams is null or weight_grams >= 0),
  length_mm int, width_mm int, height_mm int,
  city text, state char(2),
  delivery_info text,
  allows_direct_purchase boolean not null default true,
  allows_quote boolean not null default true,
  status public.listing_status not null default 'draft',
  approval public.approval_status not null default 'draft',
  rejection_reason text,
  featured boolean not null default false,
  rating_avg numeric(3,2) not null default 0,
  rating_count int not null default 0,
  search tsvector,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (store_id, slug)
);
create unique index uq_product_sku on public.products (organization_id, sku) where sku is not null and deleted_at is null;
create index idx_products_public on public.products (category_id, created_at desc) where status='active' and approval='approved' and deleted_at is null;
create index idx_products_search on public.products using gin (search);
create index idx_products_name_trgm on public.products using gin (name gin_trgm_ops);
create index on public.products (organization_id);
create trigger trg_products_updated before update on public.products for each row execute function app.set_updated_at();

create or replace function app.products_search_update() returns trigger
language plpgsql as $$
begin
  new.search := setweight(to_tsvector('portuguese', unaccent(coalesce(new.name,''))),'A')
             || setweight(to_tsvector('portuguese', unaccent(coalesce(new.brand,'')||' '||coalesce(new.manufacturer,''))),'B')
             || setweight(to_tsvector('portuguese', unaccent(coalesce(new.description,''))),'C');
  return new;
end $$;
create trigger trg_products_search before insert or update of name, brand, manufacturer, description on public.products
  for each row execute function app.products_search_update();

create table public.product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  storage_path text not null,
  alt text,
  is_video boolean not null default false,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create index on public.product_images (product_id, sort_order);

create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  name text not null default 'Padrão',
  sku text,
  attributes jsonb not null default '{}'::jsonb,
  price_cents bigint check (price_cents is null or price_cents >= 0),  -- null = herda do produto
  is_default boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index uq_variant_default on public.product_variants (product_id) where is_default;

-- Estoque por variação. Constraints impedem estoque negativo e reserva acima do disponível.
create table public.inventory (
  variant_id uuid primary key references public.product_variants(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  quantity_on_hand int not null default 0 check (quantity_on_hand >= 0),
  quantity_reserved int not null default 0 check (quantity_reserved >= 0),
  low_stock_threshold int not null default 0,
  updated_at timestamptz not null default now(),
  constraint inv_reserved_lte_onhand check (quantity_reserved <= quantity_on_hand)
);
create index on public.inventory (organization_id);

create table public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  variant_id uuid not null references public.product_variants(id) on delete cascade,
  organization_id uuid not null,
  delta int not null,
  reason text not null check (reason in ('adjustment','sale','return','initial','reservation_release','correction')),
  reference_id uuid,
  note text,
  actor_id uuid,
  created_at timestamptz not null default now()
);
create index on public.inventory_movements (variant_id, created_at desc);

create table public.price_history (
  id bigint generated always as identity primary key,
  product_id uuid not null references public.products(id) on delete cascade,
  old_price_cents bigint, new_price_cents bigint not null,
  old_promo_cents bigint, new_promo_cents bigint,
  actor_id uuid,
  created_at timestamptz not null default now()
);

-- Documentação para produtos regulados
create table public.product_documents (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  kind text not null,                   -- ex.: registro MAPA, receituário, licença
  number text,
  storage_path text not null,
  status public.approval_status not null default 'pending',
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.service_listings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  category_id uuid not null references public.categories(id),
  title text not null check (length(title) between 3 and 200),
  slug text not null unique,
  description text,
  price_cents bigint check (price_cents is null or price_cents >= 0),  -- null = sob orçamento
  price_unit text,
  coverage_states char(2)[],
  city text, state char(2),
  availability text,
  service_conditions text,
  status public.listing_status not null default 'draft',
  approval public.approval_status not null default 'draft',
  rejection_reason text,
  search tsvector,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.service_listings (organization_id);
create index idx_services_search on public.service_listings using gin (search);
create trigger trg_services_updated before update on public.service_listings for each row execute function app.set_updated_at();
create or replace function app.services_search_update() returns trigger language plpgsql as $$
begin
  new.search := to_tsvector('portuguese', unaccent(coalesce(new.title,'')||' '||coalesce(new.description,'')));
  return new;
end $$;
create trigger trg_services_search before insert or update of title, description on public.service_listings
  for each row execute function app.services_search_update();

create table public.favorites (
  user_id uuid not null references public.profiles(id) on delete cascade,
  product_id uuid references public.products(id) on delete cascade,
  service_id uuid references public.service_listings(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint fav_one_target check ((product_id is not null)::int + (service_id is not null)::int = 1)
);
create unique index uq_fav_product on public.favorites (user_id, product_id) where product_id is not null;
create unique index uq_fav_service on public.favorites (user_id, service_id) where service_id is not null;

-- ---------- REGRAS DE NEGÓCIO NO BANCO ----------
-- Cria variação padrão + linha de estoque para cada produto novo
create or replace function app.product_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  insert into public.product_variants (product_id, name, is_default) values (new.id, 'Padrão', true) returning id into v;
  insert into public.inventory (variant_id, organization_id) values (v, new.organization_id);
  return new;
end $$;
create trigger trg_product_after_insert after insert on public.products
  for each row execute function app.product_after_insert();

-- Histórico de preços + coerência de loja/organização + publicação condicionada
create or replace function app.product_before_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare lim int; active_count int; need_docs boolean; cat_id uuid;
begin
  if not exists (select 1 from public.stores s where s.id = new.store_id and s.organization_id = new.organization_id) then
    raise exception 'store_id não pertence à organização do produto';
  end if;

  if tg_op = 'UPDATE' and (old.price_cents is distinct from new.price_cents or old.promo_price_cents is distinct from new.promo_price_cents) then
    insert into public.price_history (product_id, old_price_cents, new_price_cents, old_promo_cents, new_promo_cents, actor_id)
    values (new.id, old.price_cents, new.price_cents, old.promo_price_cents, new.promo_price_cents, auth.uid());
  end if;

  -- Só a equipe da plataforma pode aprovar/rejeitar ou destacar
  if tg_op = 'UPDATE' and (old.approval is distinct from new.approval or old.featured is distinct from new.featured)
     and new.approval in ('approved','rejected')
     and not (app.is_platform_staff('superadmin','administrador') or app.is_privileged()) then
    raise exception 'Apenas a plataforma pode aprovar, rejeitar ou destacar anúncios';
  end if;
  if tg_op = 'INSERT' and new.approval in ('approved','rejected') and not (app.is_platform_staff('superadmin','administrador') or app.is_privileged()) then
    new.approval := 'draft';
  end if;
  if tg_op = 'UPDATE' and old.featured is distinct from new.featured
     and not (app.is_platform_staff('superadmin','administrador') or app.is_privileged()) then
    raise exception 'Apenas a plataforma pode destacar anúncios';
  end if;

  if new.status = 'active' and new.deleted_at is null and (tg_op = 'INSERT' or old.status is distinct from 'active') then
    -- limite do plano
    select coalesce(s.max_active_listings_snapshot, 5) into lim
      from (select 1) x left join public.subscriptions s on s.organization_id = new.organization_id and s.status in ('active','past_due');
    select count(*) into active_count from (
      select id from public.products where organization_id = new.organization_id and status='active' and deleted_at is null and id <> new.id
      union all
      select id from public.service_listings where organization_id = new.organization_id and status='active' and deleted_at is null
    ) t;
    if active_count >= coalesce(lim, 5) then
      raise exception 'Limite de anúncios ativos do plano atingido (%)', coalesce(lim,5);
    end if;
    -- produtos regulados exigem documentação aprovada
    select c.requires_documentation into need_docs from public.categories c where c.id = new.category_id;
    if need_docs and tg_op = 'UPDATE' and not exists (select 1 from public.product_documents d where d.product_id = new.id and d.status = 'approved') then
      raise exception 'Categoria regulada: documentação obrigatória aprovada antes de publicar';
    end if;
    if need_docs and tg_op = 'INSERT' then
      raise exception 'Categoria regulada: salve como rascunho, anexe a documentação e publique depois';
    end if;
  end if;
  return new;
end $$;
create trigger trg_product_before_write before insert or update on public.products
  for each row execute function app.product_before_write();

-- Movimentação de estoque: ajuste manual sempre gera registro
create or replace function public.adjust_inventory(p_variant uuid, p_delta int, p_reason text default 'adjustment', p_note text default null)
returns public.inventory language plpgsql security definer set search_path = public as $$
declare org uuid; inv public.inventory;
begin
  select i.organization_id into org from public.inventory i where i.variant_id = p_variant;
  if org is null then raise exception 'Variação não encontrada'; end if;
  if not app.org_can(org, 'products.write') then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if p_reason not in ('adjustment','correction','initial','return') then raise exception 'Motivo inválido'; end if;
  update public.inventory set quantity_on_hand = quantity_on_hand + p_delta, updated_at = now()
    where variant_id = p_variant returning * into inv;
  insert into public.inventory_movements (variant_id, organization_id, delta, reason, note, actor_id)
    values (p_variant, org, p_delta, p_reason, p_note, auth.uid());
  return inv;
end $$;

-- Seed de planos e categorias
insert into public.plans (code,name,price_cents,max_active_listings,features,sort_order) values
 ('basico','Básico',0,5,'{"company_page":true,"quote_requests":true}',1),
 ('profissional','Profissional',7990,50,'{"company_page":true,"quote_requests":true,"reports":true,"visibility_boost":true,"sales_management":true}',2),
 ('enterprise','Enterprise',19990,1000,'{"company_page":true,"quote_requests":true,"reports":true,"visibility_boost":true,"sales_management":true,"team":true,"priority_support":true,"advanced":true}',3);

insert into public.categories (name, slug, sort_order, is_service, requires_documentation, documentation_hint) values
 ('Máquinas e equipamentos','maquinas-e-equipamentos',1,false,false,null),
 ('Implementos agrícolas','implementos-agricolas',2,false,false,null),
 ('Fertilizantes','fertilizantes',3,false,true,'Registro/cadastro no MAPA conforme o tipo de produto'),
 ('Defensivos agrícolas','defensivos-agricolas',4,false,true,'Registro no MAPA/órgão estadual, receituário agronômico e licenças aplicáveis (Lei 14.785/2023)'),
 ('Sementes e mudas','sementes-e-mudas',5,false,true,'Registro RENASEM e certificação/cultivar registrada no RNC quando aplicável'),
 ('Ferramentas','ferramentas',6,false,false,null),
 ('Irrigação','irrigacao',7,false,false,null),
 ('Pecuária','pecuaria',8,false,false,null),
 ('Nutrição animal','nutricao-animal',9,false,true,'Registro do estabelecimento/produto no MAPA (alimentos para animais)'),
 ('Insumos agrícolas','insumos-agricolas',10,false,false,null),
 ('Produtos agropecuários','produtos-agropecuarios',11,false,false,null),
 ('Produtos rurais','produtos-rurais',12,false,false,null),
 ('Transporte e logística','transporte-e-logistica',13,true,false,null),
 ('Serviços técnicos','servicos-tecnicos',14,true,false,null),
 ('Consultoria rural','consultoria-rural',15,true,false,null);
