\set ON_ERROR_STOP on
-- ===== Isolamento multi-tenant, aprovação e catálogo =====
select t.as_user('alice');
do $$
declare o uuid; s uuid;
begin
  o := public.create_organization('Alfa Agro Ltda','Alfa Agro','11222333000181');
  insert into t.ids values ('org_a', o);
  perform t.assert((select count(*) from public.profiles where id = t.id('alice')) = 1, 'perfil criado automaticamente no cadastro');
  perform t.throws($q$select public.create_organization('X','X','11111111111111')$q$, 'CNPJ inválido é rejeitado');
end $$;
select t.as_user('bob');
do $$ declare o uuid; begin
  o := public.create_organization('Beta Insumos SA','Beta Insumos','11444777000161'); insert into t.ids values ('org_b', o);
end $$;
select t.as_admin();
insert into t.ids select 'store_a', id from public.stores where organization_id = t.id('org_a');
insert into t.ids select 'store_b', id from public.stores where organization_id = t.id('org_b');
insert into t.ids select 'cat_maq', id from public.categories where slug = 'maquinas-e-equipamentos';
insert into t.ids select 'cat_def', id from public.categories where slug = 'defensivos-agricolas';

-- Alice cadastra produto na sua empresa
select t.as_user('alice');
do $$ declare p uuid; begin
  insert into public.products (organization_id, store_id, category_id, name, slug, price_cents, sku)
    values (t.id('org_a'), t.id('store_a'), t.id('cat_maq'), 'Pulverizador Costal 20L', 'pulverizador-costal-20l', 25000, 'PUL-20') returning id into p;
  insert into t.ids values ('prod_a1', p);
  perform t.assert(exists (select 1 from public.product_variants where product_id = p and is_default), 'variação padrão criada');
  perform t.assert(exists (select 1 from public.inventory i join public.product_variants v on v.id=i.variant_id where v.product_id = p), 'linha de estoque criada');
  perform public.adjust_inventory((select id from public.product_variants where product_id = p), 10, 'initial');
  perform t.assert((select quantity_on_hand from public.inventory where organization_id = t.id('org_a')) = 10, 'ajuste de estoque aplicado');
  perform t.assert((select count(*) from public.inventory_movements where organization_id = t.id('org_a')) = 1, 'movimentação de estoque registrada');
  perform t.throws($q$select public.adjust_inventory((select variant_id from public.inventory limit 1), -11)$q$, 'estoque negativo é impedido');
  perform t.throws($q$update public.inventory set quantity_on_hand = 999$q$, 'cliente não altera estoque diretamente');
end $$;

select t.as_user('bob');
do $$ begin
  perform t.assert((select count(*) from public.products) = 0, 'Bob NÃO vê produtos (rascunho) da empresa Alfa');
  perform t.assert((select count(*) from public.inventory) = 0, 'Bob NÃO vê estoque da Alfa');
  perform t.assert((select count(*) from public.organizations where id = t.id('org_a')) = 0, 'Bob NÃO vê dados privados da empresa Alfa');
  perform t.throws(format($q$insert into public.products (organization_id, store_id, category_id, name, slug, price_cents) values (%L,%L,%L,'Invasor','invasor',1)$q$, t.id('org_a'), t.id('store_a'), t.id('cat_maq')), 'Bob não cadastra produto na empresa Alfa');
  perform t.throws(format($q$insert into public.products (organization_id, store_id, category_id, name, slug, price_cents) values (%L,%L,%L,'Invasor','invasor',1)$q$, t.id('org_b'), t.id('store_a'), t.id('cat_maq')), 'loja de outra empresa é rejeitada (store_id x organization_id)');
  perform t.assert(t.n($q$with u as (update public.products set price_cents = 1 returning 1) select count(*) from u$q$) = 0, 'Bob não altera produto da Alfa');
  perform t.throws($q$update public.organizations set status = 'active'$q$, 'dono da empresa não se auto-aprova');
end $$;

-- Alice tenta publicar sem aprovação / se auto-aprovar
select t.as_user('alice');
do $$ begin
  perform t.throws(format($q$update public.products set approval = 'approved' where id = %L$q$, t.id('prod_a1')), 'vendedor não aprova o próprio anúncio');
  perform t.throws(format($q$update public.products set featured = true where id = %L$q$, t.id('prod_a1')), 'vendedor não destaca o próprio anúncio');
  update public.products set status = 'active', approval = 'pending' where id = t.id('prod_a1');
end $$;
select t.as_user(null);
do $$ begin perform t.assert((select count(*) from public.products) = 0, 'visitante anônimo não vê anúncio pendente'); end $$;

-- Plataforma aprova empresa e anúncio
select t.as_user('root');
do $$ begin
  perform public.review_organization(t.id('org_a'), true);
  perform public.review_organization(t.id('org_b'), true);
  update public.products set approval = 'approved' where id = t.id('prod_a1');
end $$;
select t.as_user(null);
do $$ begin
  perform t.assert((select count(*) from public.products) = 1, 'visitante vê anúncio aprovado de empresa ativa');
  perform t.assert((select count(*) from public.public_organizations) = 2, 'vitrine pública de empresas ativas');
  perform t.assert((select count(*) from public.product_availability where available = 10) = 1, 'disponibilidade pública exposta');
  perform t.throws($q$select cnpj from public.organizations$q$, 'visitante não lê CNPJ (sem acesso à tabela)');
end $$;

-- Plano básico: limite de 5 anúncios ativos
select t.as_user('alice');
do $$ declare i int; begin
  for i in 2..5 loop
    insert into public.products (organization_id, store_id, category_id, name, slug, price_cents, status)
      values (t.id('org_a'), t.id('store_a'), t.id('cat_maq'), 'Item '||i, 'item-'||i, 1000, 'active');
  end loop;
  perform t.throws(format($q$insert into public.products (organization_id, store_id, category_id, name, slug, price_cents, status) values (%L,%L,%L,'Item 6','item-6',1000,'active')$q$, t.id('org_a'), t.id('store_a'), t.id('cat_maq')), 'limite de 5 anúncios do plano Básico');
  -- categoria regulada
  perform t.throws(format($q$insert into public.products (organization_id, store_id, category_id, name, slug, price_cents, status) values (%L,%L,%L,'Herbicida X','herbicida-x',1000,'active')$q$, t.id('org_a'), t.id('store_a'), t.id('cat_def')), 'categoria regulada exige documentação antes de publicar');
end $$;
-- limpar para os próximos testes: arquiva os extras
select t.as_admin();
update public.products set status = 'archived' where slug like 'item-%';

-- Cadastro com metadados: perfil, documento válido e consentimentos LGPD registrados
do $$ declare u uuid := gen_random_uuid(); begin
  insert into auth.users (id, email, raw_user_meta_data) values (u, 'novo@teste.local',
    jsonb_build_object('full_name','Novo Produtor','person_type','pf','document','529.982.247-25','phone','(34) 99999-0000','terms_version','2026-01'));
  perform t.assert((select cpf from public.profiles where id = u) = '52998224725', 'CPF válido gravado só com dígitos');
  perform t.assert((select count(*) from public.consents where user_id = u) = 2, 'consentimentos de termos e privacidade registrados');
  u := gen_random_uuid();
  insert into auth.users (id, email, raw_user_meta_data) values (u, 'ruim@teste.local', jsonb_build_object('person_type','pf','document','111.111.111-11'));
  perform t.assert((select cpf from public.profiles where id = u) is null, 'CPF inválido nunca é gravado');
end $$;
