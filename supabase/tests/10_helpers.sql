create schema t;
grant usage on schema t to anon, authenticated, service_role;
create table t.ids (k text primary key, v uuid);
grant all on t.ids to anon, authenticated, service_role;
create function t.id(p text) returns uuid language sql stable as $$ select v from t.ids where k = p $$;
create function t.as_user(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(t.id(p)::text,''), false);
  perform set_config('request.jwt.claim.role', case when p is null then 'anon' else 'authenticated' end, false);
  execute 'set role ' || case when p is null then 'anon' else 'authenticated' end;
end $$;
create function t.as_service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub','', false);
  perform set_config('request.jwt.claim.role','service_role', false);
  set role service_role;
end $$;
create function t.as_admin() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claim.sub','', false);
  perform set_config('request.jwt.claim.role','', false);
end $$;
create function t.assert(c boolean, msg text) returns void language plpgsql as $$
begin if c is not true then raise exception 'FALHOU: %', msg; end if; raise notice 'ok  - %', msg; end $$;
-- Executa SQL esperando erro
create function t.throws(q text, msg text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then raise notice 'ok  - % (erro esperado: %)', msg, left(sqlerrm, 70); return; end;
  raise exception 'FALHOU: não lançou erro: %', msg;
end $$;
create function t.n(q text) returns bigint language plpgsql as $$
declare r bigint; begin execute q into r; return r; end $$;

-- Usuários de teste
do $$
declare k text; u uuid;
begin
  foreach k in array array['alice','bob','carol','dave','root'] loop
    u := gen_random_uuid();
    insert into auth.users (id, email, raw_user_meta_data) values (u, k||'@teste.local', jsonb_build_object('full_name', k));
    insert into t.ids values (k, u);
  end loop;
  insert into public.platform_staff (user_id, role) values (t.id('root'), 'superadmin');
end $$;
