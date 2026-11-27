\set ON_ERROR_STOP on
-- Fluxo de revisão, serviços e endurecimento do painel do vendedor
select t.as_user('alice');
do $$ declare p uuid; s uuid; d uuid; begin
  insert into public.products (organization_id, store_id, category_id, name, price_cents) values (t.id('org_a'), t.id('store_a'), t.id('cat_maq'), 'Grade Aradora 14 Discos', 990000) returning id into p;
  perform t.assert((select slug from public.products where id = p) = 'grade-aradora-14-discos', 'slug gerado no banco');
  update public.products set status = 'active' where id = p;
  perform t.assert((select approval from public.products where id = p) = 'pending', 'publicar envia o anúncio para revisão');
  d := public.duplicate_product(p);
  perform t.assert((select status::text || approval::text from public.products where id = d) = 'draftdraft' and (select slug from public.products where id = d) = 'grade-aradora-14-discos-copia', 'duplicar cria rascunho com slug próprio');
  perform t.assert((select quantity_on_hand from public.inventory i join public.product_variants v on v.id = i.variant_id where v.product_id = d) = 0, 'cópia nasce sem estoque');
  perform public.soft_delete_product(d);
  perform t.assert((select deleted_at is not null from public.products where id = d), 'exclusão lógica');
  perform t.throws(format($q$update public.stores set featured = true where id = %L$q$, t.id('store_a')), 'vendedor não destaca a própria loja');
  perform t.throws(format($q$insert into public.product_images (product_id, storage_path) values (%L, %L)$q$, p, t.id('org_b')::text || '/x.png'), 'imagem fora da pasta da empresa é rejeitada');
  insert into public.product_images (product_id, storage_path) values (p, t.id('org_a')::text || '/' || p::text || '/a.png');
  insert into public.service_listings (organization_id, category_id, title, description) values (t.id('org_a'), (select id from public.categories where slug='consultoria-rural'), 'Consultoria de Solo', 'Análise') returning id into s;
  insert into t.ids values ('svc_a', s), ('prod_a2', p);
  perform t.assert((select slug from public.service_listings where id = s) = 'consultoria-de-solo', 'slug de serviço gerado');
  perform t.throws(format($q$update public.service_listings set approval = 'approved' where id = %L$q$, s), 'vendedor não auto-aprova serviço');
  update public.service_listings set status = 'active' where id = s;
  perform t.assert((select approval from public.service_listings where id = s) = 'pending', 'serviço publicado vai para revisão');
  perform t.throws(format($q$select public.review_listing('product', %L, true)$q$, p), 'vendedor não chama revisão da plataforma');
end $$;
select t.as_user('root');
do $$ begin
  perform t.throws(format($q$select public.review_listing('product', %L, false)$q$, t.id('prod_a2')), 'rejeição exige motivo');
  perform public.review_listing('product', t.id('prod_a2'), true);
  perform public.review_listing('service', t.id('svc_a'), true);
end $$;
select t.as_user(null);
do $$ begin perform t.assert((select count(*) from public.service_listings) = 1, 'serviço aprovado fica público'); end $$;
select t.as_user('alice');
do $$ begin
  update public.products set description = 'Nova descrição' where id = t.id('prod_a2');
  perform t.assert((select approval from public.products where id = t.id('prod_a2')) = 'pending', 'edição material volta para revisão');
end $$;
select t.as_admin();

-- ===== Storage: políticas de bucket por empresa =====
select t.as_user('alice');
do $$ begin
  insert into storage.objects (bucket_id, name) values ('product-media', t.id('org_a')::text || '/p/x.png');
  perform t.assert(true, 'Alice envia mídia na pasta da própria empresa');
  perform t.throws(format($q$insert into storage.objects (bucket_id, name) values ('product-media', %L)$q$, t.id('org_b')::text || '/p/x.png'), 'Alice não envia mídia na pasta de outra empresa');
  insert into storage.objects (bucket_id, name) values ('org-documents', t.id('org_a')::text || '/doc.pdf');
end $$;
select t.as_user('bob');
do $$ begin
  perform t.assert((select count(*) from storage.objects where bucket_id = 'org-documents') = 0, 'Bob não lê documentos privados da Alfa');
  perform t.assert(t.n($q$with d as (delete from storage.objects where bucket_id='product-media' returning 1) select count(*) from d$q$) = 0, 'Bob não apaga mídia da Alfa');
end $$;
select t.as_user(null);
do $$ begin perform t.assert((select count(*) from storage.objects where bucket_id = 'product-media') = 1, 'mídia de produtos é pública para leitura'); perform t.assert((select count(*) from storage.objects where bucket_id = 'org-documents') = 0, 'documentos não são públicos'); end $$;
select t.as_user('root');
do $$ begin perform t.assert((select count(*) from storage.objects where bucket_id = 'org-documents') = 1, 'plataforma lê documentos para análise'); end $$;
select t.as_admin();
