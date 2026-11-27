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
