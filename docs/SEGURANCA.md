# Segurança e LGPD — INFINITEX MARKET

## Implementado e testado
- **RLS em todas as tabelas** `public`; sem política = sem acesso. Visitantes (`anon`) não têm acesso às tabelas cadastrais, de pedidos e financeiras (REVOKE) e usam apenas views públicas (`public_organizations`, `product_availability`).
- **Autorização no banco**, nunca só na UI: `app.org_can`, `app.is_platform_staff`, triggers de guarda (aprovação de anúncio/empresa só pela plataforma, último admin da empresa, transições de orçamento).
- **Escrita financeira bloqueada ao cliente**; razão imutável; auditoria imutável; webhooks idempotentes; confirmação de pagamento só por `service_role`.
- **Sessão:** middleware usa `auth.getUser()` (valida o JWT no Supabase). Rotas `/conta`, `/vendedor`, `/admin`, `/checkout`, `/carrinho` exigem login; sem backend configurado, nunca liberam.
- **Entradas validadas no servidor** (zod) e no banco (CHECK, CPF/CNPJ com dígito verificador). Consultas via cliente Supabase (parametrizadas) — sem SQL concatenado; busca textual sanitiza caracteres de filtro.
- **XSS:** React escapa por padrão; JSON-LD é serializado com `<` escapado. **CSRF:** Server Actions do Next.js verificam origem; cookies de sessão `SameSite=Lax`.
- **Cabeçalhos:** HSTS, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy.
- **Anti-enumeração:** cadastro e recuperação respondem de forma idêntica para e-mails existentes e novos.
- **Chaves:** `service_role` apenas em `src/lib/supabase/admin.ts` (`server-only`).

## Limitações conhecidas / a fazer
- **Rate limiting** atual é em memória (por instância). Em produção na Vercel, usar também Upstash/Redis ou rate limit de borda; o Supabase Auth já limita e-mails/tentativas.
- **CSP** (Content-Security-Policy) ainda não definida — fazer na Etapa 6 com nonces.
- **Verificação de telefone** (SMS/OTP): colunas existem; fluxo depende de provedor SMS (Supabase Phone Auth + Twilio etc.).
- **Convites de funcionários:** funções SQL (`invite_member`, `accept_invitation`, token com hash SHA-256) prontas; envio de e-mail e telas pendentes.
- **Gestão de sessões** (listar/encerrar dispositivos): usar `auth.signOut({scope})`; tela pendente.
- **LGPD:** tabelas `consents` e `data_requests` e políticas prontas; telas e rotina de anonimização/exclusão pendentes. Textos de Termos/Privacidade são modelo preliminar e exigem revisão jurídica.
- **Backups/monitoramento:** configurar no Supabase (PITR) e na Vercel (logs/alertas); não automatizável pelo repositório.
- **Retenção:** definir prazos com jurídico (fiscal ≥ 5 anos para dados de pedido) e implementar job de expurgo.
