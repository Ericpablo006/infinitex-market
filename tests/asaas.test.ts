import { describe, expect, it } from 'vitest';
import { createAsaasProvider } from '@/lib/payments/asaas';
import { ProviderError } from '@/lib/payments/types';

type Call = { url: string; method: string; headers: Record<string, string>; body: any };
function mock(routes: Record<string, (c: Call) => { status?: number; json?: unknown }>) {
  const calls: Call[] = [];
  const fetchImpl = async (url: string, init: RequestInit) => {
    const c: Call = { url, method: String(init.method), headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(init.body as string) : undefined }; calls.push(c);
    const key = Object.keys(routes).find((k) => `${c.method} ${url.replace(/^https:\/\/api[-a-z]*\.asaas\.com\/v3/, '')}`.startsWith(k));
    const r = key ? routes[key](c) : { status: 404, json: { errors: [{ description: 'rota não mockada' }] } };
    return new Response(JSON.stringify(r.json ?? {}), { status: r.status ?? 200 });
  };
  return { calls, fetchImpl: fetchImpl as unknown as typeof fetch };
}
const mkProv = (routes: Parameters<typeof mock>[0], env: 'sandbox' | 'production' = 'sandbox') => { const m = mock(routes); return { ...m, p: createAsaasProvider({ apiKey: 'KEY', env, webhookToken: 'w'.repeat(40), fetchImpl: m.fetchImpl as any }) }; };

describe('Asaas: requisições', () => {
  it('usa a base certa por ambiente e envia access_token e User-Agent', async () => {
    const s = mkProv({ 'POST /customers': () => ({ json: { id: 'cus_1' } }) }); await s.p.ensureCustomer!({ externalReference: 'u1', name: 'Ana', email: 'a@b.co', document: '529.982.247-25', phone: '(34) 99999-0000' });
    expect(s.calls[0].url).toBe('https://api-sandbox.asaas.com/v3/customers'); expect(s.calls[0].headers.access_token).toBe('KEY'); expect(s.calls[0].headers['User-Agent']).toBeTruthy();
    expect(s.calls[0].body).toMatchObject({ name: 'Ana', cpfCnpj: '52998224725', mobilePhone: '34999990000', externalReference: 'u1' });
    const pr = mkProv({ 'POST /customers': () => ({ json: { id: 'x' } }) }, 'production'); await pr.p.ensureCustomer!({ externalReference: 'u', name: 'A', email: 'a@b.co', document: '52998224725' });
    expect(pr.calls[0].url).toBe('https://api.asaas.com/v3/customers'); expect(pr.p.sandbox).toBe(false);
  });

  it('cobrança Pix: valor em reais, referência, split com walletId/fixedValue e busca QR Code', async () => {
    const s = mkProv({ 'GET /payments?externalReference': () => ({ json: { data: [] } }), 'POST /payments': () => ({ json: { id: 'pay_1', invoiceUrl: 'https://x/i/1' } }), 'GET /payments/pay_1/pixQrCode': () => ({ json: { payload: '000201PIX', expirationDate: '2026-11-28 23:59:59' } }) });
    const r = await s.p.createCharge({ paymentId: 'loc-1', orderNumber: 42, amountCents: 61000, method: 'pix', dueDate: '2026-11-28', customerId: 'cus_1', splits: [{ walletId: 'w-a', amountCents: 48000, reference: 'so-a' }, { walletId: 'w-b', amountCents: 7200, reference: 'so-b' }] });
    const post = s.calls.find((c) => c.method === 'POST')!;
    expect(post.body).toMatchObject({ customer: 'cus_1', billingType: 'PIX', value: 610, dueDate: '2026-11-28', externalReference: 'loc-1' });
    expect(post.body.split).toEqual([{ walletId: 'w-a', fixedValue: 480, externalReference: 'so-a', description: expect.any(String) }, { walletId: 'w-b', fixedValue: 72, externalReference: 'so-b', description: expect.any(String) }]);
    expect(r.providerPaymentId).toBe('pay_1'); expect(r.pix?.copyPaste).toBe('000201PIX'); expect(r.pix?.expiresAt?.toISOString()).toBe('2026-11-29T02:59:59.000Z');
  });

  it('cartão: sem dados de cartão no corpo; devolve invoiceUrl (Fatura do Asaas)', async () => {
    const s = mkProv({ 'GET /payments?': () => ({ json: { data: [] } }), 'POST /payments': () => ({ json: { id: 'pay_2', invoiceUrl: 'https://sandbox.asaas.com/i/2' } }) });
    const r = await s.p.createCharge({ paymentId: 'l2', orderNumber: 1, amountCents: 1999, method: 'credit_card', dueDate: '2026-11-28', customerId: 'c', splits: [] });
    const post = s.calls.find((c) => c.method === 'POST')!;
    expect(post.body.billingType).toBe('CREDIT_CARD'); expect(JSON.stringify(post.body)).not.toMatch(/creditCard|cardNumber|ccv|holderName/i); expect(post.body.value).toBe(19.99); expect(post.body.split).toBeUndefined();
    expect(r.invoiceUrl).toBe('https://sandbox.asaas.com/i/2'); expect(r.pix).toBeUndefined();
  });

  it('idempotência: reutiliza a cobrança já criada com a mesma externalReference', async () => {
    const s = mkProv({ 'GET /payments?externalReference=loc-9': () => ({ json: { data: [{ id: 'pay_existing', invoiceUrl: 'https://x' }] } }) });
    const r = await s.p.createCharge({ paymentId: 'loc-9', orderNumber: 9, amountCents: 100, method: 'credit_card', dueDate: '2026-11-28', customerId: 'c', splits: [] });
    expect(r.providerPaymentId).toBe('pay_existing'); expect(s.calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('recusa split inválido ou maior que a cobrança, sem chamar a API', async () => {
    const s = mkProv({});
    await expect(s.p.createCharge({ paymentId: 'x', orderNumber: 1, amountCents: 1000, method: 'pix', dueDate: '2026-01-01', customerId: 'c', splits: [{ walletId: 'w', amountCents: 1001, reference: 'r' }] })).rejects.toMatchObject({ code: 'invalid' });
    await expect(s.p.createCharge({ paymentId: 'x', orderNumber: 1, amountCents: 1000, method: 'pix', dueDate: '2026-01-01', customerId: 'c', splits: [{ walletId: '', amountCents: 10, reference: 'r' }] })).rejects.toMatchObject({ code: 'invalid' });
    expect(s.calls.length).toBe(0);
  });

  it('cancelar, estornar e consultar cobrança', async () => {
    const s = mkProv({ 'DELETE /payments/pay_1': () => ({ json: { deleted: true } }), 'POST /payments/pay_1/refund': () => ({ json: {} }),
      'GET /payments/pay_1': () => ({ json: { status: 'RECEIVED', value: 610, externalReference: 'loc-1', billingType: 'PIX', split: [{ externalReference: 'so-a', status: 'DONE' }, { status: 'PENDING' }] } }) });
    await s.p.cancelCharge!('pay_1'); await s.p.refund!('pay_1', 61000, 'Pedido devolvido');
    expect(s.calls[0].method).toBe('DELETE'); expect(s.calls[1].body).toEqual({ value: 610, description: 'Pedido devolvido' });
    expect(await s.p.fetchPayment!('pay_1')).toEqual({ status: 'RECEIVED', valueCents: 61000, externalReference: 'loc-1', billingType: 'PIX', splits: [{ externalReference: 'so-a', status: 'DONE' }, { externalReference: null, status: 'PENDING' }] });
  });

  it('mapeia erros: 401, 429, 5xx, rede e recusa com a descrição do provedor', async () => {
    const run = (status: number, json: unknown = {}) => mkProv({ 'POST /customers': () => ({ status, json }) }).p.ensureCustomer!({ externalReference: 'u', name: 'A', email: 'a@b.co', document: '52998224725' });
    await expect(run(401)).rejects.toMatchObject({ code: 'auth' }); await expect(run(429)).rejects.toMatchObject({ code: 'rate_limited' }); await expect(run(503)).rejects.toMatchObject({ code: 'unavailable' });
    await expect(run(400, { errors: [{ code: 'invalid_action', description: 'CPF inválido' }] })).rejects.toMatchObject({ code: 'rejected', message: 'CPF inválido' });
    const down = createAsaasProvider({ apiKey: 'k', env: 'sandbox', webhookToken: 'w'.repeat(40), fetchImpl: (async () => { throw new Error('ECONNRESET'); }) as any });
    await expect(down.ensureCustomer!({ externalReference: 'u', name: 'A', email: 'a@b.co', document: '1' })).rejects.toBeInstanceOf(ProviderError);
  });

  it('subconta: envia webhook de situação da conta e DESCARTA a apiKey devolvida', async () => {
    const s = mkProv({ 'POST /accounts': () => ({ json: { id: 'acc_1', walletId: 'wal_1', accessToken: { apiKey: 'SECRET-SUBKEY' }, apiKey: 'SECRET-SUBKEY' } }) });
    const r = await s.p.createSellerAccount!({ name: 'Alfa', email: 'a@b.co', document: '11.222.333/0001-81', mobilePhone: '(34) 99999-0000', incomeCents: 1500000, postalCode: '38400-000', address: 'Av. Rural', addressNumber: '10', province: 'Centro', companyType: 'LIMITED', webhookUrl: 'https://m.exemplo.com/api/webhooks/payments', alertEmail: 'ops@x.com' });
    expect(r).toEqual({ accountId: 'acc_1', walletId: 'wal_1' }); expect(JSON.stringify(r)).not.toContain('SECRET-SUBKEY');
    const b = s.calls[0].body; expect(b).toMatchObject({ cpfCnpj: '11222333000181', incomeValue: 15000, mobilePhone: '34999990000', companyType: 'LIMITED' });
    expect(b.webhooks[0]).toMatchObject({ url: 'https://m.exemplo.com/api/webhooks/payments', enabled: true, sendType: 'SEQUENTIALLY', apiVersion: 3 }); expect(b.webhooks[0].authToken).toHaveLength(40); expect(b.webhooks[0].events).toContain('ACCOUNT_STATUS_GENERAL_APPROVAL_APPROVED');
  });
});

describe('Asaas: webhook', () => {
  const prov = createAsaasProvider({ apiKey: 'k', env: 'sandbox', webhookToken: 'tok-'.padEnd(40, 'x') });
  const hd = (t: string | null) => ({ get: (n: string) => (n === 'asaas-access-token' ? t : null) });
  const TOK = 'tok-'.padEnd(40, 'x');
  const pay = (event: string, extra: object = {}) => JSON.stringify({ id: 'evt_05b708&368', event, dateCreated: '2024-06-12 16:45:03', payment: { object: 'payment', id: 'pay_1', value: 610.5, billingType: 'PIX', ...extra } });
  it('autentica pelo header asaas-access-token (comparação em tempo constante)', () => {
    expect(prov.parseWebhook(pay('PAYMENT_RECEIVED'), hd(TOK)).ok).toBe(true);
    expect(prov.parseWebhook(pay('PAYMENT_RECEIVED'), hd(TOK + 'x'))).toEqual({ ok: false, reason: 'invalid_signature' });
    expect(prov.parseWebhook(pay('PAYMENT_RECEIVED'), hd(null))).toEqual({ ok: false, reason: 'invalid_signature' });
    expect(prov.parseWebhook(pay('PAYMENT_RECEIVED'), hd('outro-token-com-tamanho-diferente'))).toEqual({ ok: false, reason: 'invalid_signature' });
  });
  it('sem token configurado falha fechado', () => expect(createAsaasProvider({ apiKey: 'k', env: 'sandbox', webhookToken: undefined }).parseWebhook(pay('PAYMENT_RECEIVED'), hd(TOK))).toEqual({ ok: false, reason: 'not_configured' }));
  it('converte eventos de cobrança e valor para centavos', () => {
    const m = (ev: string) => { const r = prov.parseWebhook(pay(ev), hd(TOK)); return r.ok && r.event.kind === 'payment' ? r.event : null; };
    expect(m('PAYMENT_RECEIVED')).toMatchObject({ type: 'payment.paid', providerPaymentId: 'pay_1', amountCents: 61050, billingType: 'PIX', eventId: 'evt_05b708&368' });
    for (const [a, b] of [['PAYMENT_CONFIRMED', 'payment.confirmed'], ['PAYMENT_REFUNDED', 'payment.refunded'], ['PAYMENT_OVERDUE', 'payment.expired'], ['PAYMENT_DELETED', 'payment.cancelled'], ['PAYMENT_CREDIT_CARD_CAPTURE_REFUSED', 'payment.failed'], ['PAYMENT_CHARGEBACK_REQUESTED', 'payment.chargeback'], ['PAYMENT_SPLIT_DONE', 'payment.split_done'], ['PAYMENT_SPLIT_DIVERGENCE_BLOCK', 'payment.split_problem']]) expect(m(a)?.type).toBe(b);
  });
  it('eventos não tratados são aceitos como ignorados', () => { const r = prov.parseWebhook(pay('PAYMENT_CREATED'), hd(TOK)); expect(r.ok && r.event.kind).toBe('ignored'); });
  it('eventos de situação da conta mapeiam o status geral', () => {
    const b = JSON.stringify({ id: 'evt_a', event: 'ACCOUNT_STATUS_GENERAL_APPROVAL_APPROVED', account: { id: 'acc_1' }, accountStatus: { general: 'APPROVED' } });
    const r = prov.parseWebhook(b, hd(TOK)); expect(r.ok && r.event).toMatchObject({ kind: 'account', providerAccountId: 'acc_1', general: 'approved' });
    expect((prov.parseWebhook(b.replace('APPROVAL_APPROVED', 'APPROVAL_REJECTED'), hd(TOK)) as any).event.general).toBe('rejected');
  });
  it('payload malformado é rejeitado', () => {
    expect(prov.parseWebhook('não é json', hd(TOK))).toEqual({ ok: false, reason: 'malformed' });
    expect(prov.parseWebhook(JSON.stringify({ event: 'PAYMENT_RECEIVED' }), hd(TOK))).toEqual({ ok: false, reason: 'malformed' });
    expect(prov.parseWebhook(JSON.stringify({ id: 'e', event: 'PAYMENT_RECEIVED', payment: {} }), hd(TOK))).toEqual({ ok: false, reason: 'malformed' });
  });
});
