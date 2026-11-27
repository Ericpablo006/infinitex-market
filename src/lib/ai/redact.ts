// Minimização de dados: remove identificadores pessoais ANTES de enviar texto a um modelo de IA externo.
const RULES: [RegExp, string][] = [
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[e-mail]'],
  [/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, '[CNPJ]'],
  [/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[CPF]'],
  [/(?:\+?55\s?)?\(?\d{2}\)?\s?9?\d{4}[-\s]?\d{4}\b/g, '[telefone]'],
  [/\b\d{5}-?\d{3}\b/g, '[CEP]'],
  [/https?:\/\/\S+/g, '[link]'],
];
export function redactPII(text: string): string { return RULES.reduce((t, [re, to]) => t.replace(re, to), text); }

/** Torna texto não confiável seguro para ficar entre <dados>…</dados>: impede "fechar" a tag e truncar. */
export function asData(text: string, max = 6000): string {
  return redactPII(text).replace(/<\/?\s*dados\s*>/gi, '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').slice(0, max);
}
