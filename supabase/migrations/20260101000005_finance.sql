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
