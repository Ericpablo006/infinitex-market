\set ON_ERROR_STOP on
-- ===== Orçamentos e negociação =====
select t.as_user('carol');
do $$ declare q uuid; begin
  perform t.throws(format($q$select public.request_quote(%L,%L,null,'curto',null,null,null,'[{"description":"x","quantity":1}]')$q$, t.id('org_a'), t.id('prod_a1')), 'descrição curta é rejeitada');
  perform t.throws(format($q$select public.request_quote(%L,%L,null,'Preciso de 50 unidades',null,null,null,'[]')$q$, t.id('org_a'), t.id('prod_a1')), 'orçamento sem itens é rejeitado');
  perform t.throws(format($q$select public.request_quote(%L,%L,null,'Preciso de 50 unidades',null,null,null,'[{"description":"x","quantity":0}]')$q$, t.id('org_a'), t.id('prod_a1')), 'quantidade zero é rejeitada');
  perform t.throws(format($q$select public.request_quote(%L,%L,null,'Preciso de 50 unidades',null,null,null,'[{"description":"x","quantity":1}]')$q$, t.id('org_a'), t.id('prod_b1')), 'produto de outra empresa é rejeitado');
  q := public.request_quote(t.id('org_a'), t.id('prod_a1'), null, 'Preciso de 50 unidades com entrega em Uberlândia', 'Uberlândia', 'mg', current_date + 30, '[{"description":"Pulverizador Costal 20L","quantity":50,"unit":"un","product_id":null}]');
  insert into t.ids values ('q1', q);
  insert into t.ids select 'conv1', id from public.conversations where quote_id = q;
  perform t.assert((select count(*) from public.quote_items where quote_id = q) = 1 and (select count(*) from public.conversations where quote_id = q) = 1, 'solicitação cria itens e conversa de forma atômica');
  perform t.assert((select buyer_name from public.quotes where id = q) = 'carol', 'nome do comprador é registrado');
  perform t.throws(format($q$update public.quotes set description = 'x' where id = %L$q$, q), 'cliente não altera orçamento diretamente');
  perform t.throws(format($q$update public.quotes set status = 'accepted' where id = %L$q$, q), 'cliente não aceita por update direto');
  perform t.throws(format($q$select public.submit_proposal(%L, 1000, null, null, null, now() + interval '3 days', null)$q$, q), 'comprador não envia a 1ª proposta');
  perform t.throws(format($q$select public.set_quote_status(%L, 'in_analysis')$q$, q), 'comprador não marca como em análise');
end $$;
select t.as_user('alice');
do $$ declare p1 uuid; begin
  perform t.assert((select count(*) from public.notifications where user_id = t.id('alice') and kind = 'quote') = 1, 'vendedor é notificado da solicitação');
  perform t.assert((select count(*) from public.quotes) = 1, 'vendedor vê o orçamento');
  perform public.set_quote_status(t.id('q1'), 'in_analysis');
  perform t.throws(format($q$select public.submit_proposal(%L, 0, null, null, null, now() + interval '3 days', null)$q$, t.id('q1')), 'proposta com valor zero é rejeitada');
  perform t.throws(format($q$select public.submit_proposal(%L, 1000, null, null, null, now() - interval '1 day', null)$q$, t.id('q1')), 'validade no passado é rejeitada');
  p1 := public.submit_proposal(t.id('q1'), 1200000, '30 dias', 'CIF Uberlândia', 'Pronta entrega', now() + interval '5 days', 'Válida para 50 un');
  insert into t.ids values ('p1', p1);
  perform t.assert((select status from public.quotes where id = t.id('q1')) = 'proposal_sent', 'status: proposta enviada');
  perform t.throws(format($q$select public.respond_proposal(%L, true)$q$, p1), 'vendedor não aceita a própria proposta');
  insert into public.messages (conversation_id, sender_id, body) select id, t.id('alice'), 'Posso melhorar o prazo.' from public.conversations where quote_id = t.id('q1');
end $$;
select t.as_user('bob');
do $$ begin
  perform t.assert((select count(*) from public.quotes) = 0 and (select count(*) from public.quote_proposals) = 0 and (select count(*) from public.messages) = 0, 'terceiros não veem orçamento, propostas nem mensagens');
  perform t.throws(format($q$select public.submit_proposal(%L, 1000, null, null, null, now() + interval '3 days', null)$q$, t.id('q1')), 'terceiro não envia proposta');
  perform t.throws(format($q$insert into public.messages (conversation_id, sender_id, body) values (%L, auth.uid(), 'intruso')$q$, t.id('conv1')), 'terceiro não escreve na conversa');
end $$;
select t.as_user('carol');
do $$ declare p2 uuid; begin
  perform t.assert((select count(*) from public.notifications where user_id = t.id('carol') and title = 'Nova proposta recebida') = 1, 'comprador é notificado da proposta');
  perform t.assert((select count(*) from public.messages) = 1, 'comprador lê mensagens');
  perform public.mark_conversation_read((select id from public.conversations where quote_id = t.id('q1')));
  perform t.assert((select read_at is not null from public.messages limit 1), 'mensagem marcada como lida');
  p2 := public.submit_proposal(t.id('q1'), 1100000, 'à vista', null, null, now() + interval '5 days', 'Contraproposta');
  perform t.assert((select status from public.quotes where id = t.id('q1')) = 'negotiating', 'status: em negociação');
  perform t.assert((select status from public.quote_proposals where id = t.id('p1')) = 'countered' and (select version from public.quote_proposals where id = p2) = 2, 'proposta anterior vira contraproposta; versão 2');
  perform t.throws(format($q$select public.respond_proposal(%L, true)$q$, p2), 'comprador não aceita a própria contraproposta');
  insert into t.ids values ('p2', p2);
end $$;
select t.as_user('alice');
do $$ begin
  perform public.respond_proposal(t.id('p2'), true);
  perform t.assert((select status from public.quotes where id = t.id('q1')) = 'accepted' and (select accepted_proposal_id from public.quotes where id = t.id('q1')) = t.id('p2'), 'vendedor aceita a contraproposta; orçamento aceito');
  perform t.throws(format($q$select public.submit_proposal(%L, 1000, null, null, null, now() + interval '3 days', null)$q$, t.id('q1')), 'orçamento aceito não recebe novas propostas');
  perform t.throws(format($q$select public.set_quote_status(%L, 'cancelled')$q$, t.id('q1')), 'vendedor não cancela pelo comprador');
end $$;

-- Cancelamento, validade e expiração
select t.as_user('dave');
do $$ declare q uuid; begin
  q := public.request_quote(t.id('org_a'), null, null, 'Preciso de consultoria de solo', null, null, null, '[{"description":"Análise","quantity":1}]');
  insert into t.ids values ('q2', q);
end $$;
select t.as_user('alice');
do $$ begin perform public.submit_proposal(t.id('q2'), 50000, null, null, null, now() + interval '1 hour', null); end $$;
select t.as_admin();
update public.quote_proposals set valid_until = now() - interval '1 minute' where quote_id = t.id('q2');
select t.as_user('dave');
do $$ begin perform t.throws(format($q$select public.respond_proposal((select id from public.quote_proposals where quote_id = %L), true)$q$, t.id('q2')), 'proposta vencida não pode ser aceita'); end $$;
select t.as_service();
do $$ begin
  perform t.assert(public.expire_quotes() = 1, 'job expira orçamentos com proposta vencida');
  perform t.assert((select status from public.quotes where id = t.id('q2')) = 'expired', 'orçamento marcado como expirado');
end $$;
select t.as_user('dave');
do $$ declare q uuid; begin
  perform t.throws(format($q$insert into public.messages (conversation_id, sender_id, body) select id, auth.uid(), 'oi' from public.conversations where quote_id = %L$q$, t.id('q2')), 'mensagem em negociação encerrada é bloqueada');
  q := public.request_quote(t.id('org_a'), null, null, 'Outro pedido de cotação aqui', null, null, null, '[{"description":"Item","quantity":2}]');
  perform public.set_quote_status(q, 'cancelled');
  perform t.assert((select status from public.quotes where id = q) = 'cancelled', 'comprador cancela a solicitação');
  perform t.throws(format($q$select public.set_quote_status(%L, 'requested')$q$, q), 'orçamento cancelado não retrocede');
end $$;

-- Anexos (Storage) e partes
select t.as_user('carol');
do $$ begin
  insert into storage.objects (bucket_id, name) values ('quote-files', t.id('q1')::text || '/projeto.pdf');
  perform public.add_quote_attachment(t.id('q1'), t.id('q1')::text || '/projeto.pdf', 'projeto.pdf');
  perform t.assert((select jsonb_array_length(attachments) from public.quotes where id = t.id('q1')) = 1, 'comprador anexa arquivo ao orçamento');
  perform t.throws(format($q$select public.add_quote_attachment(%L, %L, 'x')$q$, t.id('q1'), t.id('q2')::text || '/x.pdf'), 'caminho de outro orçamento é rejeitado');
end $$;
select t.as_user('alice');
do $$ begin perform t.assert((select count(*) from storage.objects where bucket_id = 'quote-files') = 1, 'vendedor da negociação lê o anexo'); end $$;
select t.as_user('bob');
do $$ begin
  perform t.assert((select count(*) from storage.objects where bucket_id = 'quote-files') = 0, 'terceiro não lê anexos');
  perform t.throws(format($q$insert into storage.objects (bucket_id, name) values ('quote-files', %L)$q$, t.id('q1')::text || '/hack.pdf'), 'terceiro não envia anexo');
end $$;

-- ===== Convites de equipe =====
select t.as_user('alice');
do $$ declare tok text; begin
  perform t.throws(format($q$select public.invite_member(%L, 'dave@teste.local', 'vendedor')$q$, t.id('org_b')), 'não convida para empresa alheia');
  tok := public.invite_member(t.id('org_a'), 'Dave@Teste.local', 'vendedor');
  insert into t.ids select 'dummy', gen_random_uuid(); delete from t.ids where k = 'dummy';
  perform set_config('t.tok', tok, false);
  perform t.assert((select count(*) from public.organization_invitations where token_hash = tok) = 0 and (select count(*) from public.organization_invitations where token_hash = encode(digest(tok,'sha256'),'hex')) = 1, 'token é guardado apenas como hash');
end $$;
select t.as_user('bob');
do $$ begin perform t.throws(format($q$select public.accept_invitation(%L)$q$, current_setting('t.tok')), 'convite emitido para outro e-mail não é aceito'); end $$;
select t.as_user('dave');
do $$ begin
  perform public.accept_invitation(current_setting('t.tok'));
  perform t.assert(app.has_org_role(t.id('org_a'), 'vendedor'), 'convidado entra com o papel definido');
  perform t.throws(format($q$select public.accept_invitation(%L)$q$, current_setting('t.tok')), 'convite só pode ser usado uma vez');
  perform t.assert(not app.org_can(t.id('org_a'), 'members.manage') and not app.org_can(t.id('org_a'), 'finance.read'), 'vendedor não gerencia equipe nem vê financeiro');
end $$;
select t.as_user('alice');
do $$ begin
  perform t.throws(format($q$delete from public.organization_members where organization_id = %L and user_id = %L$q$, t.id('org_a'), t.id('alice')), 'não remove o último administrador');
  delete from public.organization_members where organization_id = t.id('org_a') and user_id = t.id('dave');
end $$;
select t.as_admin();
do $$ begin perform t.assert((select count(*) from public.organization_members where organization_id = t.id('org_a') and user_id = t.id('dave')) = 0, 'membro removido pelo administrador'); end $$;
