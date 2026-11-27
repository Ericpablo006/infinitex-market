-- INFINITEX MARKET — esquema completo (gerado por `npm run db:bundle` a partir de supabase/migrations). NÃO edite à mão.
-- 15 migrations, em ordem. Execute UMA vez em um projeto Supabase novo.

-- ======================================================================
-- 20260101000001_foundation.sql
-- ======================================================================
-- INFINITEX MARKET — 0001 Fundação: extensões, schema privado, enums, utilitários
create extension if not exists pgcrypto;
create extension if not exists pg_trgm;
create extension if not exists unaccent;

-- Schema privado (não exposto pela API do Supabase) para funções auxiliares de segurança.
create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to anon, authenticated, service_role;

-- ---------- ENUMS ----------
create type public.platform_role as enum ('superadmin','diretor','administrador','financeiro','suporte');
create type public.org_role as enum ('admin_empresa','gerente','vendedor','comprador_empresarial','prestador');
create type public.person_type as enum ('pf','pj');
create type public.org_status as enum ('pending','active','suspended','rejected');
create type public.approval_status as enum ('draft','pending','approved','rejected');
create type public.listing_status as enum ('draft','active','paused','archived');
create type public.order_status as enum ('pending_payment','paid','cancelled','expired','refunded','partially_refunded');
create type public.seller_order_status as enum ('awaiting_payment','confirmed','preparing','shipped','delivered','cancelled','returned');
create type public.payment_status as enum ('pending','authorized','paid','failed','cancelled','refunded','partially_refunded','expired');
create type public.quote_status as enum ('requested','in_analysis','proposal_sent','negotiating','accepted','rejected','expired','cancelled');
create type public.subscription_status as enum ('active','past_due','cancelled','expired');
create type public.shipment_status as enum ('pending','ready','in_transit','delivered','failed','returned');
create type public.delivery_method as enum ('shipping','pickup','arranged');
create type public.payout_status as enum ('scheduled','processing','paid','failed','cancelled');
create type public.ticket_status as enum ('open','in_progress','waiting_customer','resolved','closed');
create type public.ticket_kind as enum ('support','dispute','return','refund','complaint');
create type public.ledger_kind as enum ('sale','commission','refund','payout','adjustment','subscription_fee');

-- ---------- UTILITÁRIOS ----------
create or replace function app.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- Validação de CPF / CNPJ (dígitos verificadores)
create or replace function app.is_valid_cpf(p text) returns boolean
language plpgsql immutable as $$
declare d text := regexp_replace(coalesce(p,''), '\D', '', 'g'); s int; r int; i int;
begin
  if length(d) <> 11 or d ~ '^(\d)\1{10}$' then return false; end if;
  s := 0; for i in 1..9 loop s := s + substr(d,i,1)::int * (11-i); end loop;
  r := (s*10) % 11; if r = 10 then r := 0; end if;
  if r <> substr(d,10,1)::int then return false; end if;
  s := 0; for i in 1..10 loop s := s + substr(d,i,1)::int * (12-i); end loop;
  r := (s*10) % 11; if r = 10 then r := 0; end if;
  return r = substr(d,11,1)::int;
end $$;

create or replace function app.is_valid_cnpj(p text) returns boolean
language plpgsql immutable as $$
declare d text := regexp_replace(coalesce(p,''), '\D', '', 'g');
  w1 int[] := array[5,4,3,2,9,8,7,6,5,4,3,2];
  w2 int[] := array[6,5,4,3,2,9,8,7,6,5,4,3,2];
  s int; r int; i int;
begin
  if length(d) <> 14 or d ~ '^(\d)\1{13}$' then return false; end if;
  s := 0; for i in 1..12 loop s := s + substr(d,i,1)::int * w1[i]; end loop;
  r := s % 11; r := case when r < 2 then 0 else 11 - r end;
  if r <> substr(d,13,1)::int then return false; end if;
  s := 0; for i in 1..13 loop s := s + substr(d,i,1)::int * w2[i]; end loop;
  r := s % 11; r := case when r < 2 then 0 else 11 - r end;
  return r = substr(d,14,1)::int;
end $$;

create or replace function app.slugify(p text) returns text
language sql immutable as $$
  select trim(both '-' from regexp_replace(lower(unaccent(coalesce(p,''))), '[^a-z0-9]+', '-', 'g'))
$$;

-- ======================================================================
-- 20260101000002_identity.sql
-- ======================================================================
-- INFINITEX MARKET — 0002 Identidade, multi-tenant e RBAC
-- Dados fiscais (CPF/CNPJ) ficam em tabelas privadas por RLS; a vitrine pública usa views seguras.

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  person_type public.person_type not null default 'pf',
  cpf text unique,
  cnpj text unique,
  phone text,
  phone_verified_at timestamptz,
  avatar_url text,
  terms_accepted_at timestamptz,
  terms_version text,
  privacy_accepted_at timestamptz,
  preferences jsonb not null default '{}'::jsonb,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_cpf_valid check (cpf is null or app.is_valid_cpf(cpf)),
  constraint profiles_cnpj_valid check (cnpj is null or app.is_valid_cnpj(cnpj))
);
create trigger trg_profiles_updated before update on public.profiles for each row execute function app.set_updated_at();

-- Papéis globais da plataforma (INFINITEX RURAL). Só o service_role/superadmin concede.
create table public.platform_staff (
  user_id uuid not null references public.profiles(id) on delete cascade,
  role public.platform_role not null,
  granted_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  primary key (user_id, role)
);

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  legal_name text not null,
  trade_name text not null,
  slug text not null unique,
  cnpj text unique,
  cpf text unique,
  state_registration text,
  kind text not null default 'empresa' check (kind in ('empresa','prestador_autonomo')),
  is_seller boolean not null default true,
  is_service_provider boolean not null default false,
  email text,
  phone text,
  website text,
  description text,
  logo_url text,
  status public.org_status not null default 'pending',
  approved_by uuid references public.profiles(id),
  approved_at timestamptz,
  created_by uuid not null references public.profiles(id),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint org_doc_required check (cnpj is not null or cpf is not null),
  constraint org_cnpj_valid check (cnpj is null or app.is_valid_cnpj(cnpj)),
  constraint org_cpf_valid check (cpf is null or app.is_valid_cpf(cpf))
);
create trigger trg_org_updated before update on public.organizations for each row execute function app.set_updated_at();

create table public.organization_members (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role public.org_role not null,
  active boolean not null default true,
  invited_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);
create index on public.organization_members (user_id) where active;

create table public.organization_invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  email text not null,
  role public.org_role not null,
  token_hash text not null unique,        -- SHA-256 do token; o token em claro só vai por e-mail
  invited_by uuid not null references public.profiles(id),
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);

-- Mapa papel -> permissões (configurável, usado por app.org_can)
create table public.role_permissions (
  role public.org_role not null,
  permission text not null,
  primary key (role, permission)
);

create table public.addresses (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid references public.profiles(id) on delete cascade,
  owner_org_id uuid references public.organizations(id) on delete cascade,
  label text,
  recipient text,
  cep text not null check (cep ~ '^\d{8}$'),
  street text not null,
  number text not null,
  complement text,
  district text not null,
  city text not null,
  state char(2) not null,
  ibge_code text,
  latitude numeric(9,6),
  longitude numeric(9,6),
  is_default boolean not null default false,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint addr_one_owner check ((owner_user_id is not null)::int + (owner_org_id is not null)::int = 1)
);
create index on public.addresses (owner_user_id);
create index on public.addresses (owner_org_id);
create trigger trg_addr_updated before update on public.addresses for each row execute function app.set_updated_at();

-- Consentimentos LGPD (registro imutável)
create table public.consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('terms','privacy','marketing','ai_processing')),
  version text not null,
  granted boolean not null,
  ip inet,
  created_at timestamptz not null default now()
);
create index on public.consents (user_id);

-- Solicitações LGPD (acesso, correção, exclusão, portabilidade)
create table public.data_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('access','correction','deletion','portability','revoke_consent')),
  status text not null default 'open' check (status in ('open','in_progress','completed','rejected')),
  details text,
  resolved_by uuid references public.profiles(id),
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

-- Chamador privilegiado: service_role (chave de servidor) ou sessão administrativa direta no banco
-- (SQL editor / migrations). NÃO usar current_user: dentro de SECURITY DEFINER ele é o dono da função.
create or replace function app.is_privileged() returns boolean language sql stable as $$
  select coalesce(auth.role(),'') = 'service_role'
      or (auth.uid() is null and coalesce(auth.role(),'') not in ('anon','authenticated')
          and session_user in ('postgres','supabase_admin'))
$$;

-- ---------- FUNÇÕES DE AUTORIZAÇÃO (SECURITY DEFINER: evitam recursão de RLS) ----------
create or replace function app.is_platform_staff(variadic roles public.platform_role[] default null)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.platform_staff s
    where s.user_id = auth.uid() and (roles is null or s.role = any(roles))
  )
$$;

create or replace function app.is_org_member(org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.organization_members m
    where m.organization_id = org and m.user_id = auth.uid() and m.active)
$$;

create or replace function app.has_org_role(org uuid, variadic roles public.org_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.organization_members m
    where m.organization_id = org and m.user_id = auth.uid() and m.active and m.role = any(roles))
$$;

create or replace function app.org_can(org uuid, perm text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.organization_members m
    join public.role_permissions rp on rp.role = m.role
    where m.organization_id = org and m.user_id = auth.uid() and m.active and rp.permission = perm
  ) or app.is_platform_staff('superadmin','administrador')
$$;

grant execute on all functions in schema app to anon, authenticated, service_role;

-- Cria o perfil automaticamente quando um usuário se cadastra no Supabase Auth
create or replace function app.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb); pt public.person_type; doc text; tv text;
begin
  pt := case when m->>'person_type' = 'pj' then 'pj'::public.person_type else 'pf'::public.person_type end;
  doc := nullif(regexp_replace(coalesce(m->>'document',''), '\D', '', 'g'), '');
  tv := m->>'terms_version';
  insert into public.profiles (id, full_name, person_type, cpf, cnpj, phone, terms_accepted_at, privacy_accepted_at, terms_version)
  values (new.id, coalesce(m->>'full_name',''), pt,
          case when pt = 'pf' and doc is not null and app.is_valid_cpf(doc) then doc end,
          case when pt = 'pj' and doc is not null and app.is_valid_cnpj(doc) then doc end,
          nullif(regexp_replace(coalesce(m->>'phone',''), '\D', '', 'g'), ''),
          case when tv is not null then now() end, case when tv is not null then now() end, tv)
  on conflict (id) do nothing;
  if tv is not null then
    insert into public.consents (user_id, kind, version, granted) values (new.id,'terms',tv,true),(new.id,'privacy',tv,true);
  end if;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function app.handle_new_user();

-- Permissões por papel
insert into public.role_permissions (role, permission) values
 ('admin_empresa','org.manage'),('admin_empresa','members.manage'),('admin_empresa','products.write'),
 ('admin_empresa','orders.manage'),('admin_empresa','quotes.manage'),('admin_empresa','finance.read'),
 ('admin_empresa','reports.read'),('admin_empresa','subscription.manage'),('admin_empresa','shipping.manage'),
 ('gerente','products.write'),('gerente','orders.manage'),('gerente','quotes.manage'),
 ('gerente','reports.read'),('gerente','shipping.manage'),('gerente','finance.read'),
 ('vendedor','products.write'),('vendedor','quotes.manage'),('vendedor','orders.read'),
 ('prestador','services.write'),('prestador','quotes.manage'),
 ('comprador_empresarial','buy'),('comprador_empresarial','quotes.request'),
 ('admin_empresa','services.write'),('gerente','services.write'),
 ('gerente','orders.read'),('admin_empresa','orders.read');

-- ======================================================================
-- 20260101000003_catalog.sql
-- ======================================================================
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

-- ======================================================================
-- 20260101000004_commerce.sql
-- ======================================================================
-- INFINITEX MARKET — 0004 Comércio: carrinho, cupons, pedidos, orçamentos, mensagens

create table public.coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code = upper(code)),
  organization_id uuid references public.organizations(id) on delete cascade, -- null = cupom da plataforma
  funded_by text not null default 'platform' check (funded_by in ('platform','seller')),
  discount_type text not null check (discount_type in ('percent','fixed')),
  discount_value bigint not null check (discount_value > 0),
  min_subtotal_cents bigint not null default 0,
  max_uses int, uses int not null default 0,
  valid_from timestamptz not null default now(),
  valid_until timestamptz,
  active boolean not null default true,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  constraint coupon_percent_range check (discount_type <> 'percent' or discount_value <= 100)
);

create table public.carts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  organization_id uuid references public.organizations(id) on delete set null, -- compra em nome da empresa
  coupon_code text,
  status text not null default 'open' check (status in ('open','converted','abandoned')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index uq_open_cart on public.carts (user_id) where status = 'open';

create table public.cart_items (
  id uuid primary key default gen_random_uuid(),
  cart_id uuid not null references public.carts(id) on delete cascade,
  variant_id uuid not null references public.product_variants(id),
  quantity int not null check (quantity > 0 and quantity <= 100000),
  created_at timestamptz not null default now(),
  unique (cart_id, variant_id)
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity,
  buyer_id uuid not null references public.profiles(id),
  buyer_org_id uuid references public.organizations(id),
  status public.order_status not null default 'pending_payment',
  subtotal_cents bigint not null check (subtotal_cents >= 0),
  discount_cents bigint not null default 0 check (discount_cents >= 0),
  shipping_cents bigint not null default 0 check (shipping_cents >= 0),
  total_cents bigint not null check (total_cents >= 0),
  coupon_code text,
  shipping_address jsonb not null,
  payment_deadline timestamptz not null,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint order_total_consistent check (total_cents = subtotal_cents - discount_cents + shipping_cents)
);
create index on public.orders (buyer_id, created_at desc);
create trigger trg_orders_updated before update on public.orders for each row execute function app.set_updated_at();

create table public.seller_orders (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  organization_id uuid not null references public.organizations(id),
  store_id uuid not null references public.stores(id),
  status public.seller_order_status not null default 'awaiting_payment',
  subtotal_cents bigint not null check (subtotal_cents >= 0),
  discount_cents bigint not null default 0 check (discount_cents >= 0),
  shipping_cents bigint not null default 0 check (shipping_cents >= 0),
  total_cents bigint not null check (total_cents >= 0),
  delivery_method public.delivery_method not null,
  shipping_option_id uuid references public.shipping_options(id),
  estimated_days int,
  -- Condições comerciais congeladas no momento da contratação
  commission_bps int not null check (commission_bps between 0 and 10000),
  commission_rule_id uuid,
  commission_cents bigint not null default 0 check (commission_cents >= 0),
  payout_delay_days int not null default 14,
  seller_funded_discount_cents bigint not null default 0,
  seller_net_cents bigint not null default 0,
  buyer_id uuid not null references public.profiles(id),
  shipping_address jsonb not null,
  cancel_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (order_id, organization_id),
  constraint so_total_consistent check (total_cents = subtotal_cents - discount_cents + shipping_cents)
);
create index on public.seller_orders (organization_id, created_at desc);
create trigger trg_so_updated before update on public.seller_orders for each row execute function app.set_updated_at();

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  seller_order_id uuid not null references public.seller_orders(id) on delete cascade,
  product_id uuid not null references public.products(id),
  variant_id uuid not null references public.product_variants(id),
  product_name text not null,                -- snapshot
  variant_name text,
  sku text,
  unit_price_cents bigint not null check (unit_price_cents >= 0),
  quantity int not null check (quantity > 0),
  total_cents bigint not null check (total_cents = unit_price_cents * quantity),
  commission_bps int not null default 0,
  commission_rule_id uuid,
  commission_cents bigint not null default 0
);
create index on public.order_items (seller_order_id);

create table public.stock_reservations (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  variant_id uuid not null references public.product_variants(id),
  quantity int not null check (quantity > 0),
  status text not null default 'active' check (status in ('active','consumed','released')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index on public.stock_reservations (status, expires_at);

-- ---------- ORÇAMENTOS ----------
create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity,
  buyer_id uuid not null references public.profiles(id),
  buyer_org_id uuid references public.organizations(id),
  seller_org_id uuid not null references public.organizations(id),
  product_id uuid references public.products(id),
  service_id uuid references public.service_listings(id),
  status public.quote_status not null default 'requested',
  description text not null,
  delivery_city text, delivery_state char(2),
  needed_by date,
  attachments jsonb not null default '[]'::jsonb,
  accepted_proposal_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.quotes (seller_org_id, status);
create index on public.quotes (buyer_id);
create trigger trg_quotes_updated before update on public.quotes for each row execute function app.set_updated_at();

create table public.quote_items (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.quotes(id) on delete cascade,
  product_id uuid references public.products(id),
  description text not null,
  quantity numeric(14,3) not null check (quantity > 0),
  unit text not null default 'un'
);

create table public.quote_proposals (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.quotes(id) on delete cascade,
  version int not null default 1,
  author_id uuid not null references public.profiles(id),
  author_side text not null check (author_side in ('seller','buyer')),
  total_cents bigint not null check (total_cents >= 0),
  payment_terms text,
  delivery_terms text,
  availability text,
  valid_until timestamptz not null,
  notes text,
  status text not null default 'sent' check (status in ('sent','accepted','rejected','countered','expired')),
  created_at timestamptz not null default now(),
  unique (quote_id, version)
);

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid references public.quotes(id) on delete cascade,
  buyer_id uuid not null references public.profiles(id),
  seller_org_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  unique (quote_id)
);
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id),
  body text not null check (length(body) between 1 and 4000),
  attachments jsonb not null default '[]'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.messages (conversation_id, created_at);

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  product_id uuid references public.products(id) on delete cascade,
  service_id uuid references public.service_listings(id) on delete cascade,
  seller_order_id uuid references public.seller_orders(id),
  rating int not null check (rating between 1 and 5),
  comment text check (comment is null or length(comment) <= 2000),
  status public.approval_status not null default 'pending',
  created_at timestamptz not null default now(),
  constraint review_one_target check ((product_id is not null)::int + (service_id is not null)::int = 1)
);
create unique index uq_review_product on public.reviews (user_id, product_id) where product_id is not null;

-- Só avaliam compradores que receberam o produto
create or replace function app.review_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.product_id is not null and not exists (
    select 1 from public.order_items oi join public.seller_orders so on so.id = oi.seller_order_id
    join public.orders o on o.id = oi.order_id
    where oi.product_id = new.product_id and o.buyer_id = new.user_id and so.status = 'delivered') then
    raise exception 'Somente compradores com pedido entregue podem avaliar este produto';
  end if;
  new.status := 'pending';
  return new;
end $$;
create trigger trg_review_guard before insert on public.reviews for each row execute function app.review_guard();

-- ======================================================================
-- 20260101000005_finance.sql
-- ======================================================================
-- INFINITEX MARKET — 0005 Financeiro: regras versionadas, pagamentos, razão, repasses, logística
-- Nenhuma destas tabelas aceita escrita direta do cliente (ver RLS). Escrita apenas por funções
-- SECURITY DEFINER / service_role. O razão é append-only.

create table public.commission_rules (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('global','category','organization')),
  category_id uuid references public.categories(id),
  organization_id uuid references public.organizations(id),
  rate_bps int not null check (rate_bps between 0 and 10000),   -- 1000 = 10,00%
  payout_delay_days int not null default 14 check (payout_delay_days >= 0),
  valid_from timestamptz not null default now(),
  superseded_at timestamptz,
  created_by uuid references public.profiles(id),
  note text,
  created_at timestamptz not null default now(),
  constraint rule_scope_cols check (
    (scope='global' and category_id is null and organization_id is null) or
    (scope='category' and category_id is not null and organization_id is null) or
    (scope='organization' and organization_id is not null))
);
create index on public.commission_rules (scope, category_id, organization_id, valid_from desc);

-- Regra mais específica vigente: organização > categoria > global
create or replace function app.resolve_commission(p_org uuid, p_category uuid, p_at timestamptz default now())
returns table (rule_id uuid, rate_bps int, payout_delay_days int) language sql stable as $$
  select r.id, r.rate_bps, r.payout_delay_days from public.commission_rules r
  where r.valid_from <= p_at and (r.superseded_at is null or r.superseded_at > p_at)
    and ((r.scope='organization' and r.organization_id = p_org)
      or (r.scope='category' and r.category_id = p_category)
      or r.scope='global')
  order by case r.scope when 'organization' then 1 when 'category' then 2 else 3 end, r.valid_from desc
  limit 1
$$;

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id),
  provider text not null,                      -- 'sandbox' enquanto não homologado
  provider_payment_id text,
  method text not null check (method in ('pix','credit_card','boleto','other')),
  status public.payment_status not null default 'pending',
  amount_cents bigint not null check (amount_cents > 0),
  refunded_cents bigint not null default 0 check (refunded_cents >= 0 and refunded_cents <= amount_cents),
  is_sandbox boolean not null default true,
  idempotency_key text not null unique,
  expires_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index uq_payment_provider_id on public.payments (provider, provider_payment_id) where provider_payment_id is not null;
create index on public.payments (order_id);
create trigger trg_payments_updated before update on public.payments for each row execute function app.set_updated_at();

create table public.payment_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  provider_event_id text not null,
  payment_id uuid references public.payments(id),
  event_type text not null,
  payload jsonb not null,
  signature_valid boolean not null,
  processed_at timestamptz,
  process_error text,
  received_at timestamptz not null default now(),
  unique (provider, provider_event_id)          -- idempotência de webhooks
);

create table public.commissions (
  id uuid primary key default gen_random_uuid(),
  seller_order_id uuid not null unique references public.seller_orders(id),
  organization_id uuid not null references public.organizations(id),
  rule_id uuid references public.commission_rules(id),
  rate_bps int not null,
  base_cents bigint not null check (base_cents >= 0),
  amount_cents bigint not null check (amount_cents >= 0),
  created_at timestamptz not null default now()
);

create table public.payouts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  seller_order_id uuid references public.seller_orders(id),
  amount_cents bigint not null check (amount_cents > 0),
  status public.payout_status not null default 'scheduled',
  release_at timestamptz not null,
  provider_payout_id text,
  paid_at timestamptz,
  failure_reason text,
  created_at timestamptz not null default now()
);
create unique index uq_payout_seller_order on public.payouts (seller_order_id) where seller_order_id is not null;
create index on public.payouts (organization_id, status);

-- Razão financeiro append-only: o saldo é SEMPRE a soma dos lançamentos.
create table public.ledger_entries (
  id bigint generated always as identity primary key,
  organization_id uuid references public.organizations(id),   -- null = conta da plataforma
  kind public.ledger_kind not null,
  amount_cents bigint not null,                               -- positivo = crédito, negativo = débito
  reference_type text,
  reference_id uuid,
  description text,
  created_at timestamptz not null default now()
);
create index on public.ledger_entries (organization_id, created_at);
-- 'part' distingue lançamentos do mesmo tipo/referência (ex.: estorno de venda x estorno de comissão); evita duplicidade em reentregas
alter table public.ledger_entries add column part text not null default 'main';
create unique index uq_ledger_ref on public.ledger_entries (kind, reference_type, reference_id, coalesce(organization_id,'00000000-0000-0000-0000-000000000000'::uuid), part) where reference_id is not null;

create or replace function app.block_mutation() returns trigger language plpgsql as $$
begin raise exception 'Tabela % é imutável (append-only)', tg_table_name using errcode = '42501'; end $$;
create trigger trg_ledger_immutable before update or delete on public.ledger_entries for each row execute function app.block_mutation();

create or replace view public.organization_balances with (security_invoker = true) as
  select organization_id, sum(amount_cents)::bigint as balance_cents from public.ledger_entries group by organization_id;

create table public.shipments (
  id uuid primary key default gen_random_uuid(),
  seller_order_id uuid not null unique references public.seller_orders(id) on delete cascade,
  carrier text,
  tracking_code text,
  status public.shipment_status not null default 'pending',
  estimated_delivery date,
  shipped_at timestamptz,
  delivered_at timestamptz,
  proof_path text,                              -- comprovante de entrega (Storage)
  events jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

-- Regra global inicial (configurável pelo admin; 10% é um valor de partida, não definitivo)
insert into public.commission_rules (scope, rate_bps, payout_delay_days, note)
values ('global', 1000, 14, 'Regra inicial configurável');

-- ======================================================================
-- 20260101000006_platform.sql
-- ======================================================================
-- INFINITEX MARKET — 0006 Plataforma: notificações, suporte, auditoria, IA

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null,
  title text not null,
  body text,
  link text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.notifications (user_id, created_at desc);

create table public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity,
  opened_by uuid not null references public.profiles(id),
  organization_id uuid references public.organizations(id),
  order_id uuid references public.orders(id),
  seller_order_id uuid references public.seller_orders(id),
  kind public.ticket_kind not null default 'support',
  status public.ticket_status not null default 'open',
  subject text not null,
  description text not null,
  assigned_to uuid references public.profiles(id),
  resolution text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger trg_tickets_updated before update on public.support_tickets for each row execute function app.set_updated_at();

create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid,
  actor_role text,
  organization_id uuid,
  action text not null,           -- INSERT/UPDATE/DELETE ou evento nomeado (login_failed, access_denied...)
  table_name text,
  record_id text,
  old_data jsonb,
  new_data jsonb,
  ip inet,
  created_at timestamptz not null default now()
);
create index on public.audit_logs (table_name, record_id);
create index on public.audit_logs (actor_id, created_at desc);
create index on public.audit_logs (created_at desc);
create trigger trg_audit_immutable before update or delete on public.audit_logs for each row execute function app.block_mutation();

create or replace function app.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare rec jsonb; oldj jsonb; org uuid; rid text;
begin
  if tg_op = 'DELETE' then rec := to_jsonb(old); oldj := rec; else rec := to_jsonb(new); oldj := case when tg_op='UPDATE' then to_jsonb(old) end; end if;
  rid := rec->>'id';
  if rid is null then rid := coalesce(rec->>'variant_id', rec->>'user_id'); end if;
  begin org := (rec->>'organization_id')::uuid; exception when others then org := null; end;
  insert into public.audit_logs (actor_id, action, organization_id, table_name, record_id, old_data, new_data)
  values (auth.uid(), tg_op, org, tg_table_name, rid, oldj, case when tg_op='DELETE' then null else rec end);
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['organizations','organization_members','products','service_listings','inventory',
    'orders','seller_orders','payments','payouts','commission_rules','coupons','subscriptions','plans',
    'platform_staff','stores','categories','shipping_options','support_tickets','quote_proposals','shipments']
  loop
    execute format('create trigger trg_audit_%1$s after insert or update or delete on public.%1$I for each row execute function app.audit_row()', t);
  end loop;
end $$;

create table public.ai_interactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  organization_id uuid references public.organizations(id) on delete cascade,
  feature text not null,
  prompt_summary text,
  response_summary text,
  data_scope jsonb not null default '{}'::jsonb,    -- que dados autorizados foram usados
  human_approved boolean,
  created_at timestamptz not null default now()
);

-- ======================================================================
-- 20260101000007_functions.sql
-- ======================================================================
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

-- ======================================================================
-- 20260101000008_rls.sql
-- ======================================================================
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

-- ======================================================================
-- 20260101000009_seller_panel.sql
-- ======================================================================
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

-- ======================================================================
-- 20260101000010_quotes.sql
-- ======================================================================
-- INFINITEX MARKET — 0010 Orçamentos e negociação: RPCs transacionais, notificações, anexos
-- Os clientes deixam de escrever diretamente em quotes/quote_items/quote_proposals: tudo passa pelas funções abaixo.

alter table public.quotes add column buyer_name text;

revoke insert, update, delete on public.quotes, public.quote_items, public.quote_proposals, public.conversations from anon, authenticated;
revoke all on public.quotes, public.quote_items, public.quote_proposals, public.conversations, public.messages, public.notifications from anon;
grant select on public.quotes, public.quote_items, public.quote_proposals, public.conversations to authenticated;
-- mensagens: só inserir (leitura é marcada por RPC)
revoke update, delete on public.messages from authenticated;

-- ---------- Notificações ----------
create or replace function app.notify_quote(p_quote uuid, p_actor uuid, p_title text, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare q public.quotes;
begin
  select * into q from public.quotes where id = p_quote;
  -- lado comprador
  insert into public.notifications (user_id, kind, title, body, link)
  select distinct u, 'quote', p_title, p_body, '/conta/orcamentos/' || q.id from (
    select q.buyer_id u union select m.user_id from public.organization_members m where m.organization_id = q.buyer_org_id and m.active
  ) x where u is not null and u <> coalesce(p_actor, '00000000-0000-0000-0000-000000000000'::uuid);
  -- lado vendedor (quem gerencia orçamentos)
  insert into public.notifications (user_id, kind, title, body, link)
  select m.user_id, 'quote', p_title, p_body, '/vendedor/orcamentos/' || q.id || '?org=' || q.seller_org_id
  from public.organization_members m join public.role_permissions rp on rp.role = m.role and rp.permission = 'quotes.manage'
  where m.organization_id = q.seller_org_id and m.active and m.user_id <> coalesce(p_actor, '00000000-0000-0000-0000-000000000000'::uuid);
end $$;

-- ---------- Solicitação ----------
create or replace function public.request_quote(p_seller_org uuid, p_product uuid, p_service uuid, p_description text,
  p_city text, p_state text, p_needed_by date, p_items jsonb, p_buyer_org uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); qid uuid; it jsonb; n int := 0; bname text;
begin
  if uid is null then raise exception 'Não autenticado' using errcode = '28000'; end if;
  if length(trim(coalesce(p_description,''))) < 10 or length(p_description) > 4000 then raise exception 'Descreva sua necessidade (10 a 4000 caracteres)'; end if;
  if not app.visible_org(p_seller_org) then raise exception 'Empresa indisponível para orçamentos'; end if;
  if app.is_org_member(p_seller_org) then raise exception 'Você não pode solicitar orçamento à sua própria empresa'; end if;
  if p_product is not null and not exists (select 1 from public.products p where p.id = p_product and p.organization_id = p_seller_org
      and p.status = 'active' and p.approval = 'approved' and p.deleted_at is null and p.allows_quote) then raise exception 'Este produto não aceita solicitação de orçamento'; end if;
  if p_service is not null and not exists (select 1 from public.service_listings s where s.id = p_service and s.organization_id = p_seller_org
      and s.status = 'active' and s.approval = 'approved' and s.deleted_at is null) then raise exception 'Serviço indisponível'; end if;
  if p_buyer_org is not null and not app.org_can(p_buyer_org, 'quotes.request') and not app.has_org_role(p_buyer_org, 'admin_empresa', 'gerente') then
    raise exception 'Sem permissão para solicitar em nome desta empresa' using errcode = '42501'; end if;
  if (select count(*) from public.quotes where buyer_id = uid and created_at > now() - interval '1 day') >= 20 then
    raise exception 'Limite diário de solicitações atingido. Tente novamente amanhã.'; end if;
  if p_state is not null and p_state !~ '^[A-Za-z]{2}$' then raise exception 'UF inválida'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 50 then raise exception 'Informe de 1 a 50 itens'; end if;

  select coalesce((select trade_name from public.organizations where id = p_buyer_org), (select full_name from public.profiles where id = uid), 'Comprador') into bname;
  insert into public.quotes (buyer_id, buyer_org_id, seller_org_id, product_id, service_id, description, delivery_city, delivery_state, needed_by, buyer_name)
  values (uid, p_buyer_org, p_seller_org, p_product, p_service, trim(p_description), nullif(trim(p_city),''), upper(nullif(p_state,'')), p_needed_by, bname) returning id into qid;
  for it in select * from jsonb_array_elements(p_items) loop
    if length(trim(coalesce(it->>'description',''))) = 0 or coalesce((it->>'quantity')::numeric, 0) <= 0 or (it->>'quantity')::numeric > 1000000000 then
      raise exception 'Item inválido: informe descrição e quantidade maior que zero'; end if;
    insert into public.quote_items (quote_id, product_id, description, quantity, unit)
    values (qid, nullif(it->>'product_id','')::uuid, left(trim(it->>'description'), 300), (it->>'quantity')::numeric, left(coalesce(nullif(it->>'unit',''),'un'), 20));
    n := n + 1;
  end loop;
  insert into public.conversations (quote_id, buyer_id, seller_org_id) values (qid, uid, p_seller_org);
  perform app.notify_quote(qid, uid, 'Nova solicitação de orçamento', bname || ' solicitou um orçamento.');
  return qid;
end $$;

-- ---------- Proposta / contraproposta ----------
create or replace function public.submit_proposal(p_quote uuid, p_total_cents bigint, p_payment_terms text, p_delivery_terms text,
  p_availability text, p_valid_until timestamptz, p_notes text)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); q public.quotes; seller_side boolean; buyer_side boolean; v int; pid uuid; side text;
begin
  select * into q from public.quotes where id = p_quote for update;
  if q.id is null then raise exception 'Orçamento não encontrado'; end if;
  seller_side := app.org_can(q.seller_org_id, 'quotes.manage');
  buyer_side := q.buyer_id = uid or (q.buyer_org_id is not null and app.is_org_member(q.buyer_org_id));
  if not seller_side and not buyer_side then raise exception 'Orçamento não encontrado' using errcode = '42501'; end if;
  if p_total_cents is null or p_total_cents <= 0 then raise exception 'Informe um valor total maior que zero'; end if;
  if p_valid_until is null or p_valid_until <= now() or p_valid_until > now() + interval '90 days' then raise exception 'A validade deve ser futura e de até 90 dias'; end if;
  if q.status not in ('requested','in_analysis','proposal_sent','negotiating') then raise exception 'Este orçamento não aceita novas propostas (status: %)', q.status; end if;
  if seller_side then side := 'seller';
  else
    if q.status not in ('proposal_sent','negotiating') then raise exception 'Aguarde a proposta do vendedor para enviar uma contraproposta'; end if;
    side := 'buyer';
  end if;
  select coalesce(max(version),0) + 1 into v from public.quote_proposals where quote_id = q.id;
  update public.quote_proposals set status = 'countered' where quote_id = q.id and status = 'sent';
  insert into public.quote_proposals (quote_id, version, author_id, author_side, total_cents, payment_terms, delivery_terms, availability, valid_until, notes)
  values (q.id, v, uid, side, p_total_cents, left(p_payment_terms,1000), left(p_delivery_terms,1000), left(p_availability,500), p_valid_until, left(p_notes,2000)) returning id into pid;
  perform set_config('app.in_quote_rpc', '1', true);
  update public.quotes set status = case when side = 'seller' then 'proposal_sent' else 'negotiating' end::public.quote_status where id = q.id;
  perform app.notify_quote(q.id, uid, case when side = 'seller' then 'Nova proposta recebida' else 'Contraproposta recebida' end, 'Versão ' || v);
  return pid;
end $$;

create or replace function public.respond_proposal(p_proposal uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); pr public.quote_proposals; q public.quotes; seller_side boolean; buyer_side boolean;
begin
  select * into pr from public.quote_proposals where id = p_proposal for update;
  if pr.id is null then raise exception 'Proposta não encontrada'; end if;
  select * into q from public.quotes where id = pr.quote_id for update;
  seller_side := app.org_can(q.seller_org_id, 'quotes.manage');
  buyer_side := q.buyer_id = uid or (q.buyer_org_id is not null and app.is_org_member(q.buyer_org_id));
  if not ((pr.author_side = 'seller' and buyer_side) or (pr.author_side = 'buyer' and seller_side)) then
    raise exception 'Apenas a outra parte pode responder a esta proposta' using errcode = '42501'; end if;
  if pr.status <> 'sent' then raise exception 'Esta proposta não está mais em aberto'; end if;
  if pr.valid_until <= now() then
    update public.quote_proposals set status = 'expired' where id = pr.id;
    raise exception 'Proposta expirada';   -- a transação é revertida; expire_quotes() consolida o estado
  end if;
  perform set_config('app.in_quote_rpc', '1', true);
  if p_accept then
    update public.quote_proposals set status = 'accepted' where id = pr.id;
    update public.quotes set status = 'accepted', accepted_proposal_id = pr.id where id = q.id;
    perform app.notify_quote(q.id, uid, 'Proposta aceita', 'Versão ' || pr.version || ' aceita.');
  else
    update public.quote_proposals set status = 'rejected' where id = pr.id;
    update public.quotes set status = 'rejected' where id = q.id;
    perform app.notify_quote(q.id, uid, 'Proposta recusada', 'Versão ' || pr.version || ' recusada.');
  end if;
end $$;

-- Mudanças simples de status: vendedor analisa/recusa a solicitação; comprador cancela
create or replace function public.set_quote_status(p_quote uuid, p_status public.quote_status)
returns void language plpgsql security definer set search_path = public as $$
declare q public.quotes; seller_side boolean; buyer_side boolean;
begin
  select * into q from public.quotes where id = p_quote for update;
  if q.id is null then raise exception 'Orçamento não encontrado'; end if;
  seller_side := app.org_can(q.seller_org_id, 'quotes.manage');
  buyer_side := q.buyer_id = auth.uid() or (q.buyer_org_id is not null and app.is_org_member(q.buyer_org_id));
  if not seller_side and not buyer_side then raise exception 'Orçamento não encontrado' using errcode = '42501'; end if;
  if p_status = 'in_analysis' then
    if not seller_side or q.status <> 'requested' then raise exception 'Operação inválida'; end if;
  elsif p_status = 'rejected' then
    if not seller_side or q.status not in ('requested','in_analysis') then raise exception 'Operação inválida'; end if;
  elsif p_status = 'cancelled' then
    if not buyer_side then raise exception 'Apenas o comprador cancela' using errcode = '42501'; end if;
  else raise exception 'Use as funções de proposta para este status'; end if;
  update public.quotes set status = p_status where id = q.id;
  perform app.notify_quote(q.id, auth.uid(), 'Orçamento atualizado', 'Novo status: ' || p_status);
end $$;

-- Guarda: "aceito" só dentro de respond_proposal
create or replace function app.quote_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare allowed boolean;
begin
  if new.status = old.status then return new; end if;
  allowed := case old.status
    when 'requested' then new.status in ('in_analysis','proposal_sent','rejected','expired','cancelled')
    when 'in_analysis' then new.status in ('proposal_sent','rejected','expired','cancelled')
    when 'proposal_sent' then new.status in ('negotiating','accepted','rejected','expired','cancelled')
    when 'negotiating' then new.status in ('proposal_sent','accepted','rejected','expired','cancelled')
    else false end;
  if not allowed then raise exception 'Transição de orçamento inválida: % -> %', old.status, new.status; end if;
  if new.status = 'accepted' and coalesce(current_setting('app.in_quote_rpc', true),'') <> '1' then
    raise exception 'Aceite apenas via resposta a uma proposta' using errcode = '42501'; end if;
  return new;
end $$;

-- Expiração (service_role / cron)
create or replace function public.expire_quotes() returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform set_config('app.in_quote_rpc', '1', true);
  update public.quote_proposals set status = 'expired' where status = 'sent' and valid_until <= now();
  with e as (update public.quotes q set status = 'expired' where q.status in ('proposal_sent','negotiating')
      and not exists (select 1 from public.quote_proposals p where p.quote_id = q.id and p.status = 'sent') returning q.id)
  select count(*) into n from e;
  return n;
end $$;
revoke execute on function public.expire_quotes() from public, anon, authenticated;
grant execute on function public.expire_quotes() to service_role;

-- ---------- Mensagens ----------
create or replace function app.message_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare q public.quotes;
begin
  select qq.* into q from public.conversations c join public.quotes qq on qq.id = c.quote_id where c.id = new.conversation_id;
  if q.id is not null and q.status in ('cancelled','expired','rejected') then raise exception 'Esta negociação está encerrada'; end if;
  if q.id is not null then perform app.notify_quote(q.id, new.sender_id, 'Nova mensagem', left(new.body, 120)); end if;
  return new;
end $$;
create trigger trg_message_guard before insert on public.messages for each row execute function app.message_guard();

create or replace function public.mark_conversation_read(p_conversation uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.conversations c where c.id = p_conversation and (c.buyer_id = auth.uid() or app.org_can(c.seller_org_id,'quotes.manage'))) then
    raise exception 'Conversa não encontrada' using errcode = '42501'; end if;
  update public.messages set read_at = now() where conversation_id = p_conversation and read_at is null and sender_id <> auth.uid();
end $$;

-- ---------- Anexos ----------
create or replace function public.add_quote_attachment(p_quote uuid, p_path text, p_name text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not app.is_quote_party(p_quote) or split_part(p_path, '/', 1) <> p_quote::text then raise exception 'Operação inválida' using errcode = '42501'; end if;
  if (select jsonb_array_length(attachments) from public.quotes where id = p_quote) >= 10 then raise exception 'Limite de 10 anexos'; end if;
  update public.quotes set attachments = attachments || jsonb_build_array(jsonb_build_object('path', p_path, 'name', left(p_name, 150), 'at', now())) where id = p_quote;
end $$;

do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public) values ('quote-files','quote-files',false) on conflict (id) do nothing;
    execute $p$create policy "quote_files_rw" on storage.objects for all to authenticated
      using (bucket_id = 'quote-files' and app.is_quote_party(((storage.foldername(name))[1])::uuid))
      with check (bucket_id = 'quote-files' and app.is_quote_party(((storage.foldername(name))[1])::uuid))$p$;
  end if;
end $$;

-- ---------- Perfil: LGPD / preferências / notificações ----------
grant update (preferences) on public.profiles to authenticated;
revoke update on public.profiles from authenticated;
grant update (full_name, phone, avatar_url, preferences) on public.profiles to authenticated;
grant insert on public.data_requests, public.consents to authenticated;

-- Avaliação: apenas via comprador de pedido entregue (guard existente); lista pública só aprovadas
-- Favoritos: política própria já existente.

-- ======================================================================
-- 20260101000011_cart.sql
-- ======================================================================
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

-- ======================================================================
-- 20260101000012_operations.sql
-- ======================================================================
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

-- ======================================================================
-- 20260101000013_reports_ai.sql
-- ======================================================================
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

-- ======================================================================
-- 20260101000014_asaas.sql
-- ======================================================================
-- INFINITEX MARKET — 0014 Provedor de pagamento Asaas: clientes, contas de recebimento (split), configurações, chargeback

alter table public.payments
  add column invoice_url text, add column pix_payload text, add column pix_expires_at timestamptz, add column provider_cancelled_at timestamptz;
create index on public.payments (status) where provider_cancelled_at is null and status in ('cancelled','expired');

-- Cliente do provedor (CPF/CNPJ do pagador fica só no provedor e no perfil): acesso apenas por service_role
create table public.provider_customers (
  user_id uuid not null references public.profiles(id) on delete cascade,
  provider text not null,
  provider_customer_id text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, provider)
);
alter table public.provider_customers enable row level security;
revoke all on public.provider_customers from anon, authenticated;

-- Conta de recebimento (subconta) de cada empresa vendedora no provedor. A chave de API da subconta NÃO é armazenada.
create table public.seller_provider_accounts (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  provider text not null,
  provider_account_id text not null,
  wallet_id text not null,
  status text not null default 'awaiting' check (status in ('awaiting','pending','approved','rejected')),
  status_detail jsonb not null default '{}'::jsonb,
  last_event_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (organization_id, provider),
  unique (provider, provider_account_id)
);
alter table public.seller_provider_accounts enable row level security;
create policy spa_sel on public.seller_provider_accounts for select using (app.org_can(organization_id, 'finance.read') or app.org_can(organization_id, 'org.manage') or app.is_platform_staff('superadmin','administrador','financeiro'));
revoke insert, update, delete on public.seller_provider_accounts from anon, authenticated;
create trigger trg_audit_spa after insert or update on public.seller_provider_accounts for each row execute function app.audit_row();

-- Configurações da plataforma (auditadas)
create table public.platform_settings (
  key text primary key,
  value jsonb not null,
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now()
);
alter table public.platform_settings enable row level security;
create policy ps_sel on public.platform_settings for select using (app.is_platform_staff());
revoke insert, update, delete on public.platform_settings from anon, authenticated;
create trigger trg_audit_ps after insert or update on public.platform_settings for each row execute function app.audit_row();
-- provedor cujo cadastro de recebimento é OBRIGATÓRIO para vender (null = não exige; modo de testes)
insert into public.platform_settings (key, value) values ('payments.seller_wallet_provider', 'null'::jsonb);

create or replace function public.set_platform_setting(p_key text, p_value jsonb) returns void language plpgsql security definer set search_path = public as $$
begin
  if not app.is_platform_staff('superadmin','administrador') then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if p_key not in ('payments.seller_wallet_provider') then raise exception 'Configuração desconhecida'; end if;
  if p_value <> 'null'::jsonb and p_value not in ('"asaas"'::jsonb) then raise exception 'Valor inválido'; end if;
  insert into public.platform_settings (key, value, updated_by) values (p_key, p_value, auth.uid())
  on conflict (key) do update set value = excluded.value, updated_by = auth.uid(), updated_at = now();
end $$;

-- Com a exigência ativa, só vende (subpedido) quem tem conta de recebimento aprovada
create or replace function app.seller_order_wallet_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare prov text;
begin
  select value #>> '{}' into prov from public.platform_settings where key = 'payments.seller_wallet_provider';
  if prov is not null and prov <> 'null' and not exists (select 1 from public.seller_provider_accounts a where a.organization_id = new.organization_id and a.provider = prov and a.status = 'approved') then
    raise exception 'O vendedor ainda não está habilitado para receber pagamentos';
  end if;
  return new;
end $$;
create trigger trg_seller_order_wallet_guard before insert on public.seller_orders for each row execute function app.seller_order_wallet_guard();

-- Chargeback: abre disputa por subpedido (idempotente). Com Asaas o split pode já ter liquidado; a tratativa é manual.
create or replace function public.flag_chargeback(p_payment uuid) returns int language plpgsql security definer set search_path = public as $$
declare pay public.payments; o public.orders; so record; n int := 0;
begin
  select * into pay from public.payments where id = p_payment;
  if pay.id is null then raise exception 'Pagamento não encontrado'; end if;
  select * into o from public.orders where id = pay.order_id;
  for so in select * from public.seller_orders where order_id = o.id loop
    if exists (select 1 from public.support_tickets t where t.seller_order_id = so.id and t.subject = 'Chargeback recebido' and t.status not in ('resolved','closed')) then continue; end if;
    insert into public.support_tickets (opened_by, organization_id, order_id, seller_order_id, kind, subject, description)
    values (o.buyer_id, so.organization_id, o.id, so.id, 'dispute', 'Chargeback recebido', 'O provedor de pagamentos informou um chargeback neste pagamento. Verifique a documentação da venda e a entrega. Repasses já liquidados não são retidos automaticamente.');
    n := n + 1;
  end loop;
  perform app.audit_event('chargeback', 'payments', p_payment::text, '{}'::jsonb);
  return n;
end $$;

-- Repasse realizado pelo provedor (split liquidado): registra sem as regras de retenção, pois o dinheiro já foi movimentado
create or replace function public.record_provider_payout(p_seller_order uuid, p_reference text) returns void language plpgsql security definer set search_path = public as $$
declare po public.payouts;
begin
  select * into po from public.payouts where seller_order_id = p_seller_order for update;
  if po.id is null then raise exception 'Repasse não encontrado'; end if;
  if po.status = 'paid' then return; end if;
  if po.status = 'cancelled' then raise exception 'Repasse cancelado'; end if;
  update public.payouts set status = 'paid', paid_at = now(), provider_payout_id = left(p_reference, 200) where id = po.id;
  insert into public.ledger_entries (organization_id, kind, amount_cents, reference_type, reference_id, description)
  values (po.organization_id, 'payout', -po.amount_cents, 'payout', po.id, 'Repasse efetuado pelo provedor (split)');
end $$;

revoke execute on function public.flag_chargeback(uuid), public.record_provider_payout(uuid, text) from public, anon, authenticated;
grant execute on function public.flag_chargeback(uuid), public.record_provider_payout(uuid, text) to service_role;

-- ======================================================================
-- 20260101000015_seller_names.sql
-- ======================================================================
-- INFINITEX MARKET — 0015 Nome do vendedor denormalizado
-- A tabela organizations é privada (CNPJ/CPF/contatos): compradores e visitantes NÃO podem embutir `organizations(...)`.
-- Para exibir o nome comercial em listagens públicas e telas do comprador, o nome é copiado (trade_name) para as tabelas
-- que o comprador/visitante já pode ler. Mantido por trigger (inclusive quando a empresa renomeia).

alter table public.seller_orders add column seller_name text;
alter table public.quotes add column seller_name text;
alter table public.conversations add column seller_name text;
alter table public.support_tickets add column seller_name text;
alter table public.service_listings add column provider_name text;

update public.seller_orders t set seller_name = o.trade_name from public.organizations o where o.id = t.organization_id;
update public.quotes t set seller_name = o.trade_name from public.organizations o where o.id = t.seller_org_id;
update public.conversations t set seller_name = o.trade_name from public.organizations o where o.id = t.seller_org_id;
update public.support_tickets t set seller_name = o.trade_name from public.organizations o where o.id = t.organization_id;
update public.service_listings t set provider_name = o.trade_name from public.organizations o where o.id = t.organization_id;

create or replace function app.fill_org_name() returns trigger language plpgsql security definer set search_path = public as $$
declare j jsonb := to_jsonb(new); oid uuid := coalesce(j->>'seller_org_id', j->>'organization_id')::uuid; n text;
begin
  select trade_name into n from public.organizations where id = oid;
  new := jsonb_populate_record(new, jsonb_build_object(case when tg_table_name = 'service_listings' then 'provider_name' else 'seller_name' end, n));
  return new;
end $$;
create trigger trg_fill_name before insert on public.seller_orders for each row execute function app.fill_org_name();
create trigger trg_fill_name before insert on public.quotes for each row execute function app.fill_org_name();
create trigger trg_fill_name before insert on public.conversations for each row execute function app.fill_org_name();
create trigger trg_fill_name before insert on public.support_tickets for each row execute function app.fill_org_name();
create trigger trg_fill_name before insert on public.service_listings for each row execute function app.fill_org_name();

create or replace function app.propagate_org_name() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.trade_name is distinct from old.trade_name then
    update public.seller_orders set seller_name = new.trade_name where organization_id = new.id;
    update public.quotes set seller_name = new.trade_name where seller_org_id = new.id;
    update public.conversations set seller_name = new.trade_name where seller_org_id = new.id;
    update public.support_tickets set seller_name = new.trade_name where organization_id = new.id;
    update public.service_listings set provider_name = new.trade_name where organization_id = new.id;
  end if;
  return new;
end $$;
create trigger trg_propagate_name after update of trade_name on public.organizations for each row execute function app.propagate_org_name();
