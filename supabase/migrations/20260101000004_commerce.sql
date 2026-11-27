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
