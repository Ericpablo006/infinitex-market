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
