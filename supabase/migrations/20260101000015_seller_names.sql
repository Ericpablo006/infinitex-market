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
