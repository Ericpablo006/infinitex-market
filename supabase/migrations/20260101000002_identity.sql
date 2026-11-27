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
