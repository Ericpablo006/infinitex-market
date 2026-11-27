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
