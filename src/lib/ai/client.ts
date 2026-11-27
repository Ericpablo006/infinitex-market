// Cliente mínimo da API de Mensagens da Anthropic (sem dependência extra). O módulo fica DESATIVADO sem ANTHROPIC_API_KEY.
// O modelo NÃO recebe ferramentas: só gera texto. Nenhuma saída altera dados; tudo passa por revisão humana.
export const aiEnabled = () => !!process.env.ANTHROPIC_API_KEY;
export class AiError extends Error { constructor(public code: 'disabled' | 'upstream' | 'timeout' | 'invalid', msg: string) { super(msg); } }

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;
export async function askModel(opts: { system: string; user: string; maxTokens?: number; fetchImpl?: FetchLike; apiKey?: string; model?: string }): Promise<string> {
  const key = opts.apiKey ?? process.env.ANTHROPIC_API_KEY;
  if (!key) throw new AiError('disabled', 'IA desativada: ANTHROPIC_API_KEY não configurada');
  const f = opts.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await f('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal: AbortSignal.timeout(30_000),
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: opts.model ?? process.env.AI_MODEL ?? 'claude-sonnet-5-5', max_tokens: opts.maxTokens ?? 800, system: opts.system, messages: [{ role: 'user', content: opts.user }] }),
    });
  } catch (e) { throw new AiError((e as Error).name === 'TimeoutError' ? 'timeout' : 'upstream', 'Falha ao contatar o serviço de IA'); }
  if (!res.ok) throw new AiError('upstream', `Serviço de IA respondeu ${res.status}`);
  const j = (await res.json()) as { content?: { type: string; text?: string }[] };
  const text = (j.content ?? []).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('').trim();
  if (!text) throw new AiError('invalid', 'Resposta vazia do serviço de IA');
  return text;
}
