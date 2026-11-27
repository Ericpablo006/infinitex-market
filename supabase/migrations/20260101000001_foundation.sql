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
