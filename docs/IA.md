# INFINITEX AGRO AI

Módulo opcional, **desativado por padrão**: só funciona com `ANTHROPIC_API_KEY` (e opcionalmente `AI_MODEL`, padrão `claude-sonnet-5-5`). Sem a chave, nenhuma tela quebra: os botões de IA somem e as sugestões determinísticas continuam.

## Funções
| Função | Dados enviados ao modelo | Quem usa | Exige consentimento |
|---|---|---|---|
| Busca inteligente | Só o texto da busca + lista pública de categorias | Qualquer visitante (limite 20/h por IP) | Não (sem dado pessoal) |
| Recomendações | **Nenhum** (cálculo local por afinidade de categoria) | Usuário logado | Não |
| Descrição de produto | Nome, categoria, marca, fabricante, unidade | Vendedor (`products.write`) | Sim |
| Sugestões/análise de vendas | Indicadores **agregados** da própria empresa (30 dias) | Vendedor com plano Profissional+ | Sim |
| Resumo de negociação / rascunho de resposta | Itens, propostas e até 30 mensagens do orçamento, **sem identificadores pessoais** | Partes do orçamento | Sim |
| Sugestões administrativas | Indicadores agregados da plataforma | Equipe da plataforma | Sim |
| Relatório semanal automático | **Nenhum** (SQL determinístico + notificação) | Empresas com “reports” | Não |

## Garantias implementadas (e testadas)
- **Somente dados autorizados:** toda consulta usa a sessão do usuário, então o RLS impede ver dados de outras empresas. O relatório vem de `seller_report`, que confere empresa, papel e plano.
- **Minimização:** CPF, CNPJ, e-mail, telefone, CEP e links são removidos antes do envio (`src/lib/ai/redact.ts`).
- **Sem ações:** o modelo não recebe ferramentas. Descrições e respostas voltam como **rascunho**; nada é salvo ou enviado automaticamente. Pagamentos, saldos, permissões e dados críticos não têm caminho de código acessível à IA.
- **Prompt injection:** todo conteúdo de terceiros fica dentro de `<dados>`; a tag não pode ser fechada por texto malicioso; o prompt de sistema trata esse conteúdo como não confiável. Saída estruturada (busca) é validada por schema e por lista de categorias.
- **Consentimento LGPD:** checkbox “Autorizo o uso do assistente de IA” (registro imutável em `consents`, revogável).
- **Limites:** 15 chamadas/hora e 100/dia por usuário.
- **Auditoria:** cada uso grava `ai_interactions` (função, resumo curto, escopo de dados); a plataforma pode revisar em `/admin/ia`. O usuário não consegue alterar ou apagar o registro.

## Limitações
- Não testado contra a API real neste ambiente (sem chave/rede): o cliente foi validado com respostas simuladas (cabeçalhos, ausência de ferramentas, erros, timeout).
- Não há streaming nem histórico de conversa; é geração pontual.
- A IA pode errar. Sempre revise. Não substitui parecer agronômico, jurídico ou fiscal.
- Dados enviados saem para o provedor de IA: formalize contrato/DPA e atualize a Política de Privacidade antes de ativar em produção.
