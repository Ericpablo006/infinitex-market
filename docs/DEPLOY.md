# Publicar o INFINITEX MARKET (Supabase + Vercel)

Tempo estimado: 30 a 45 minutos. Com `PAYMENTS_PROVIDER=sandbox` ninguém é cobrado: o pagamento é simulado. Para cobrar de verdade veja `docs/ASAAS.md`.

## 1. Supabase (banco, login e arquivos)
1. Em supabase.com crie um projeto (região São Paulo, se disponível). Guarde a senha do banco.
2. **SQL Editor → New query**: cole o conteúdo de `supabase/schema.sql` (182 KB, todas as migrations) e clique em **Run**. Rode **uma única vez**. Esperado: sem erros; 53 tabelas em Table Editor e 4 buckets em Storage (`product-media`, `org-documents`, `quote-files`, `delivery-proofs`).
   - Alternativa com a CLI: `supabase link` e `supabase db push` (usa `supabase/migrations/`).
3. **Authentication → URL Configuration**: *Site URL* = o endereço do site (passo 3); em *Redirect URLs* adicione `https://SEU-ENDERECO/auth/callback`.
4. **Authentication → Providers → Email**: deixe *Confirm email* ligado.
5. **Project Settings → Auth → SMTP**: configure um SMTP próprio (o padrão do Supabase serve só para testes e limita o envio).
6. **Project Settings → API**: copie *Project URL*, a chave `anon` e a chave `service_role` (esta é secreta).

## 2. Vercel (o site)
1. Em vercel.com: **Add New → Project** → importe o repositório do GitHub (branch `claude/infinitex-market-agro-uz96nv`, ou a `main` depois de juntar). Framework: Next.js (automático).
2. Em **Settings → Environment Variables** (Production e Preview):

| Variável | Valor |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | chave anon |
| `SUPABASE_SERVICE_ROLE_KEY` | chave service_role (**nunca** com prefixo NEXT_PUBLIC) |
| `NEXT_PUBLIC_SITE_URL` | `https://SEU-ENDERECO` (sem barra no fim) |
| `PAYMENTS_PROVIDER` | `sandbox` |
| `PAYMENTS_WEBHOOK_SECRET` | texto aleatório longo (ex.: `openssl rand -hex 32`) |
| `CRON_SECRET` | outro texto aleatório longo |

3. **Deploy**. O `vercel.json` já agenda a rotina de manutenção a cada 5 minutos (reservas, orçamentos e assinaturas).
4. Volte ao passo 1.3 e confirme o endereço final nas URLs do Supabase.

## 3. Primeiro administrador
1. Abra o site, **Cadastrar** (use seu e-mail real) e confirme o e-mail.
2. No Supabase, **SQL Editor**, rode (troque o e-mail):
```sql
insert into public.platform_staff (user_id, role)
select id, 'superadmin' from auth.users where email = 'seu-email@dominio.com.br';
```
3. Recarregue o site: em **Minha conta** aparece o link de aprovações e, em `/admin`, o painel.

## 4. Conferência rápida
- `/` carrega; `/cadastro` e login funcionam; e-mail de confirmação chega.
- Crie uma empresa (Minha conta), aprove em `/admin/aprovacoes`, cadastre um produto com foto e uma opção de entrega, aprove o anúncio.
- Compre como outro usuário e use **Simular pagamento aprovado**. Roteiro completo: `docs/TESTES.md`.
- Segurança: no SQL Editor, `select tablename from pg_tables where schemaname='public' and not rowsecurity;` deve retornar **vazio**.

## 5. Domínio próprio (opcional)
Vercel → **Settings → Domains** → adicione o domínio e siga o DNS indicado. Depois atualize `NEXT_PUBLIC_SITE_URL` e as URLs do Supabase (passo 1.3) e faça um novo deploy.

## Problemas comuns
- **Login volta para a tela de login:** URLs do Supabase Auth diferentes do endereço real, ou `NEXT_PUBLIC_SITE_URL` errada.
- **“Backend não configurado”:** faltou variável na Vercel (precisa de novo deploy depois de salvar).
- **Fotos não aparecem:** confira se os buckets foram criados (o SQL só os cria se o schema `storage` existir, o que é o caso no Supabase).
- **E-mails não chegam:** configure o SMTP (passo 1.5) e veja *Authentication → Logs*.

## O que ainda depende de você antes de vender
Asaas (`docs/ASAAS.md`), revisão jurídica dos Termos e da Privacidade, backups/PITR, monitoramento e o checklist de homologação em `docs/TESTES.md`.
