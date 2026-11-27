// Mini-Supabase LOCAL para o modo de demonstração: Auth (e-mail+senha), REST (subconjunto do PostgREST) e Storage,
// sobre um PostgreSQL REAL com as migrations reais e RLS ativo (cada requisição roda como anon/authenticated/service_role).
// NÃO é seguro nem completo: escuta só em 127.0.0.1, usa segredo fixo de desenvolvimento e jamais deve ir para produção.
import http from 'node:http';
import { createHmac, randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { HttpError, Schema, buildRead, buildWhere, parseSelect, selectList, q } from './postgrest.mjs';

const scrypt = promisify(scryptCb);
const b64 = (b) => Buffer.from(b).toString('base64url');
export function signJwt(secret, payload) { const h = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' })), p = b64(JSON.stringify(payload)); return `${h}.${p}.${createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url')}`; }
export function verifyJwt(secret, token) {
  const [h, p, s] = String(token ?? '').split('.'); if (!h || !p || !s) return null;
  const want = createHmac('sha256', secret).update(`${h}.${p}`).digest(); let got; try { got = Buffer.from(s, 'base64url'); } catch { return null; }
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try { const j = JSON.parse(Buffer.from(p, 'base64url').toString()); return j.exp && j.exp < Date.now() / 1000 ? null : j; } catch { return null; }
}
export function makeKeys(secret) { const iat = Math.floor(Date.now() / 1000), exp = iat + 10 * 365 * 86400; return { anon: signJwt(secret, { iss: 'infinitex-demo', role: 'anon', iat, exp }), service: signJwt(secret, { iss: 'infinitex-demo', role: 'service_role', iat, exp }) }; }
export async function hashPassword(pw) { const salt = randomBytes(16); const h = await scrypt(pw, salt, 32); return `scrypt$${salt.toString('hex')}$${h.toString('hex')}`; }
async function checkPassword(pw, stored) { const [, salt, hash] = String(stored ?? '').split('$'); if (!salt) return false; const h = await scrypt(pw, Buffer.from(salt, 'hex'), 32); const w = Buffer.from(hash, 'hex'); return h.length === w.length && timingSafeEqual(h, w); }

const MIME = { svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', pdf: 'application/pdf' };
const ROLE_OK = new Set(['anon', 'authenticated', 'service_role']);

export async function startServer({ databaseUrl, port = 54321, secret, storageDir, accountsFile, log = console.log }) {
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 10 });
  fs.mkdirSync(storageDir, { recursive: true });

  // ---------- introspecção do esquema ----------
  async function loadSchema() {
    const cols = await pool.query(`select table_name, column_name from information_schema.columns where table_schema = 'public'`);
    const tables = {}; for (const r of cols.rows) (tables[r.table_name] ??= new Set()).add(r.column_name);
    const fks = (await pool.query(`select c.conname as name, c.conrelid::regclass::text as "table", c.confrelid::regclass::text as ftable,
        array(select a.attname::text from unnest(c.conkey) k join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k) as cols,
        array(select a.attname::text from unnest(c.confkey) k join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k) as fcols
      from pg_constraint c where c.contype = 'f' and c.connamespace = 'public'::regnamespace`)).rows.filter((f) => !f.ftable.includes('.') && !f.table.includes('.'));
    const uniques = (await pool.query(`select i.indrelid::regclass::text as "table", array(select a.attname::text from unnest(i.indkey) k join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k) as cols
      from pg_index i where i.indisunique and i.indpred is null and i.indrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace)`)).rows;
    return new Schema({ tables, fks, uniques });
  }
  let schema = await loadSchema();
  const fnCache = new Map();
  async function fnInfo(name) {
    if (fnCache.has(name)) return fnCache.get(name);
    const r = await pool.query(`select p.proargnames as names, array(select format_type(t, null) from unnest(p.proargtypes::oid[]) t) as types, format_type(p.prorettype, null) as ret
      from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = $1`, [name]);
    const info = r.rows[0] ?? null; fnCache.set(name, info); return info;
  }

  // ---------- transações por papel (RLS real) ----------
  async function withRole(principal, fn) {
    const c = await pool.connect();
    try {
      await c.query('begin');
      await c.query(`set local role ${principal.role}`);
      await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.role', $2, true), set_config('request.jwt.claims', $3, true)`, [principal.sub ?? '', principal.role, JSON.stringify(principal.claims ?? {})]);
      const out = await fn(c); await c.query('commit'); return out;
    } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
  }

  // ---------- util HTTP ----------
  const send = (res, status, body, headers = {}) => {
    const raw = Buffer.isBuffer(body) || (typeof body === 'string' && 'content-type' in headers);   // texto/arquivo; o resto é JSON (inclusive strings, p.ex. uuid)
    const payload = body === undefined || status === 204 ? '' : raw ? body : JSON.stringify(body ?? null);
    res.writeHead(status, { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'content-range', ...(raw ? {} : { 'content-type': 'application/json' }), ...headers }); res.end(payload);
  };
  const readBody = (req) => new Promise((resolve, reject) => { const ch = []; let n = 0; req.on('data', (d) => { n += d.length; if (n > 60e6) { reject(new HttpError(413, 'too_large', 'corpo grande demais')); req.destroy(); } else ch.push(d); }); req.on('end', () => resolve(Buffer.concat(ch))); req.on('error', reject); });
  const readJson = async (req) => { const b = await readBody(req); if (!b.length) return {}; try { return JSON.parse(b.toString()); } catch { throw new HttpError(400, 'bad_json', 'JSON inválido'); } };
  function pgStatus(e) { const c = e.code; if (c === '23505' || c === '23503') return 409; if (c === '42501') return 403; if (c === '42P01') return 404; if (c === '28000') return 401; return 400; }
  const sendError = (res, e) => {
    if (e instanceof HttpError) return send(res, e.status, { code: e.code, message: e.message, details: e.details, hint: e.hint });
    if (e?.code && /^[0-9A-Z]{5}$/.test(e.code)) return send(res, pgStatus(e), { code: e.code, message: e.message, details: e.detail ?? null, hint: e.hint ?? null });
    log('[demo] erro interno:', e?.stack ?? e); return send(res, 500, { code: 'internal', message: 'erro interno do servidor demo' });
  };

  function principalOf(req) {
    const bearer = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, ''); const apikey = req.headers.apikey;
    const tok = verifyJwt(secret, bearer || apikey);
    if (!tok || !ROLE_OK.has(tok.role)) throw new HttpError(401, 'invalid_jwt', 'JWT inválido ou expirado');
    return { role: tok.role, sub: tok.role === 'authenticated' ? tok.sub : null, claims: tok, session: tok.session_id ?? null };
  }

  // ---------- AUTH ----------
  const userJson = (u) => ({ id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: u.email_confirmed_at, phone: u.phone ?? '', confirmed_at: u.email_confirmed_at, last_sign_in_at: u.last_sign_in_at, app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: u.raw_user_meta_data ?? {}, identities: [], created_at: u.created_at, updated_at: u.updated_at ?? u.created_at, is_anonymous: false });
  const authErr = (status, error_code, msg) => new HttpError(status, error_code, msg);
  async function issueSession(user) {
    const sid = randomUUID(); await pool.query('insert into auth.sessions (id, user_id) values ($1,$2)', [sid, user.id]);
    const rt = randomBytes(18).toString('base64url'); await pool.query('insert into auth.refresh_tokens (token, session_id, user_id) values ($1,$2,$3)', [rt, sid, user.id]);
    return tokenResponse(user, sid, rt);
  }
  function tokenResponse(user, sid, rt) {
    const iat = Math.floor(Date.now() / 1000), exp = iat + 3600;
    const access_token = signJwt(secret, { iss: 'infinitex-demo', aud: 'authenticated', sub: user.id, role: 'authenticated', email: user.email, session_id: sid, iat, exp, app_metadata: { provider: 'email' }, user_metadata: user.raw_user_meta_data ?? {} });
    return { access_token, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: rt, user: userJson(user) };
  }
  async function auth(req, res, url) {
    const route = url.pathname.replace('/auth/v1', ''); const m = req.method;
    if (route === '/token' && m === 'POST') {
      const gt = url.searchParams.get('grant_type'); const body = await readJson(req);
      if (gt === 'password') {
        const u = (await pool.query('select * from auth.users where lower(email) = lower($1)', [String(body.email ?? '')])).rows[0];
        if (!u || !(await checkPassword(String(body.password ?? ''), u.encrypted_password))) throw authErr(400, 'invalid_credentials', 'Invalid login credentials');
        if (!u.email_confirmed_at) throw authErr(400, 'email_not_confirmed', 'Email not confirmed');
        await pool.query('update auth.users set last_sign_in_at = now() where id = $1', [u.id]); return send(res, 200, await issueSession(u));
      }
      if (gt === 'refresh_token') {
        const rt = (await pool.query('update auth.refresh_tokens set revoked = true where token = $1 and not revoked returning session_id, user_id', [String(body.refresh_token ?? '')])).rows[0];
        if (!rt || !(await pool.query('select 1 from auth.sessions where id = $1', [rt.session_id])).rowCount) throw authErr(400, 'refresh_token_not_found', 'Invalid Refresh Token: Refresh Token Not Found');
        const u = (await pool.query('select * from auth.users where id = $1', [rt.user_id])).rows[0]; const nt = randomBytes(18).toString('base64url');
        await pool.query('insert into auth.refresh_tokens (token, session_id, user_id) values ($1,$2,$3)', [nt, rt.session_id, rt.user_id]); return send(res, 200, tokenResponse(u, rt.session_id, nt));
      }
      throw authErr(400, 'unsupported_grant_type', 'grant_type não suportado no modo demo');
    }
    if (route === '/signup' && m === 'POST') {
      const b = await readJson(req); const email = String(b.email ?? '').trim().toLowerCase(); const pw = String(b.password ?? '');
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || pw.length < 8) throw authErr(422, 'validation_failed', 'E-mail ou senha inválidos');
      const exists = (await pool.query('select 1 from auth.users where lower(email) = $1', [email])).rowCount;
      if (exists) return send(res, 200, userJson({ id: randomUUID(), email, created_at: new Date().toISOString(), raw_user_meta_data: b.data ?? {} }));   // não revela se o e-mail já existe
      const u = (await pool.query(`insert into auth.users (email, encrypted_password, raw_user_meta_data, email_confirmed_at) values ($1,$2,$3, now()) returning *`, [email, await hashPassword(pw), b.data ?? {}])).rows[0];
      log(`[demo] cadastro: ${email} (e-mail confirmado automaticamente; entre direto)`); return send(res, 200, userJson(u));
    }
    if (route === '/recover' && m === 'POST') { const b = await readJson(req); log(`[demo] recuperação de senha solicitada para ${b.email} — nenhum e-mail é enviado no modo demo`); return send(res, 200, {}); }
    const p = principalOf(req);
    if (route === '/user') {
      if (p.role !== 'authenticated') throw authErr(401, 'no_authorization', 'Sessão ausente');
      if (p.session && !(await pool.query('select 1 from auth.sessions where id = $1', [p.session])).rowCount) throw authErr(403, 'session_not_found', 'Session from session_id claim in JWT does not exist');
      let u = (await pool.query('select * from auth.users where id = $1', [p.sub])).rows[0]; if (!u) throw authErr(403, 'user_not_found', 'User from sub claim in JWT does not exist');
      if (m === 'PUT') {
        const b = await readJson(req);
        if (b.password) { if (String(b.password).length < 8) throw authErr(422, 'weak_password', 'Senha fraca'); await pool.query('update auth.users set encrypted_password = $2, updated_at = now() where id = $1', [u.id, await hashPassword(String(b.password))]); }
        if (b.data) await pool.query('update auth.users set raw_user_meta_data = raw_user_meta_data || $2::jsonb where id = $1', [u.id, b.data]);
        u = (await pool.query('select * from auth.users where id = $1', [p.sub])).rows[0];
      }
      return send(res, 200, userJson(u));
    }
    if (route === '/logout' && m === 'POST') {
      const scope = url.searchParams.get('scope') ?? 'global';
      if (p.role === 'authenticated') {
        if (scope === 'others') await pool.query('delete from auth.sessions where user_id = $1 and id <> $2', [p.sub, p.session]);
        else if (scope === 'local') await pool.query('delete from auth.sessions where id = $1', [p.session]); else await pool.query('delete from auth.sessions where user_id = $1', [p.sub]);
      }
      return send(res, 204);
    }
    throw new HttpError(404, 'not_found', `Endpoint de auth não suportado no modo demo: ${m} ${route}`);
  }

  // ---------- REST ----------
  const wants = (req, s) => String(req.headers.prefer ?? '').includes(s);
  const wantsObject = (req) => String(req.headers.accept ?? '').includes('application/vnd.pgrst.object+json');
  async function rest(req, res, url) {
    const principal = principalOf(req); const seg = url.pathname.split('/').filter(Boolean); const name = seg[2]; const m = req.method;
    if (!name) return send(res, 200, { info: 'INFINITEX demo REST' });
    if (name === 'rpc') return rpc(req, res, principal, seg[3], m);
    if (!schema.has(name)) throw new HttpError(404, '42P01', `relation "public.${name}" does not exist`);
    if (m === 'GET' || m === 'HEAD') {
      const { sql, countSql, params } = buildRead(schema, name, url.searchParams);
      const { rows, total } = await withRole(principal, async (c) => ({ rows: (m === 'HEAD' && wants(req, 'count') ? [] : (await c.query(sql, params)).rows.map((r) => r.r)), total: wants(req, 'count') ? (await c.query(countSql, params)).rows[0].n : null }));
      const off = parseInt(url.searchParams.get('offset') ?? '0', 10) || 0; const range = rows.length ? `${off}-${off + rows.length - 1}/${total ?? '*'}` : `*/${total ?? '*'}`;
      if (wantsObject(req)) { if (rows.length !== 1) throw new HttpError(406, 'PGRST116', 'JSON object requested, multiple (or no) rows returned', `The result contains ${rows.length} rows`); return send(res, 200, rows[0], { 'content-range': range }); }
      return send(res, m === 'HEAD' ? 200 : 200, m === 'HEAD' ? undefined : rows, { 'content-range': range });
    }
    if (m === 'POST' || m === 'PATCH' || m === 'DELETE') return mutate(req, res, url, principal, name, m);
    throw new HttpError(405, 'PGRST000', 'método não suportado');
  }
  async function mutate(req, res, url, principal, table, m) {
    const rep = wants(req, 'return=representation'); const items = parseSelect(url.searchParams.get('select') || '*'); const cols = schema.tables[table];
    const project = (cte) => `select to_jsonb(r) as r from (select ${selectList(schema, table, 't0', items)} from ${cte} t0) r`;
    const results = await withRole(principal, async (c) => {
      const out = [];
      const run = async (sql, params) => { if (rep) out.push(...(await c.query(`with m as (${sql} returning ${m === 'POST' ? '*' : 't0.*'}) ${project('m')}`, params)).rows.map((r) => r.r)); else await c.query(sql, params); };
      if (m === 'POST') {
        const body = await readJson(req); const rows = Array.isArray(body) ? body : [body]; const onConflict = url.searchParams.get('on_conflict');
        for (const row of rows) {
          const keys = Object.keys(row); for (const k of keys) if (!cols.has(k)) throw new HttpError(400, 'PGRST204', `Could not find the '${k}' column of '${table}'`);
          let sql = keys.length ? `insert into ${q(table)} (${keys.map(q).join(',')}) select ${keys.map(q).join(',')} from jsonb_populate_record(null::${q(table)}, $1::jsonb)` : `insert into ${q(table)} default values`;
          if (wants(req, 'resolution=merge-duplicates') && onConflict) sql += ` on conflict (${onConflict.split(',').map(q).join(',')}) do update set ${keys.filter((k) => !onConflict.split(',').includes(k)).map((k) => `${q(k)} = excluded.${q(k)}`).join(', ') || `${q(onConflict.split(',')[0])} = excluded.${q(onConflict.split(',')[0])}`}`;
          else if (wants(req, 'resolution=ignore-duplicates')) sql += ' on conflict do nothing';
          await run(sql, keys.length ? [JSON.stringify(row)] : []);
        }
      } else {
        const params = []; let body = null; if (m === 'PATCH') { body = await readJson(req); params.push(JSON.stringify(body)); }
        const sp = new URLSearchParams(url.searchParams); sp.delete('select'); const conds = buildWhere(sp, 't0', params); const where = conds.length ? ` where ${conds.join(' and ')}` : '';
        if (m === 'PATCH') {
          const keys = Object.keys(body); if (!keys.length) throw new HttpError(400, 'PGRST102', 'corpo vazio'); for (const k of keys) if (!cols.has(k)) throw new HttpError(400, 'PGRST204', `Could not find the '${k}' column of '${table}'`);
          await run(`update ${q(table)} as t0 set ${keys.map((k) => `${q(k)} = r.${q(k)}`).join(', ')} from (select * from jsonb_populate_record(null::${q(table)}, $1::jsonb)) r${where}`, params);
        } else await run(`delete from ${q(table)} as t0${where}`, params);
      }
      return out;
    });
    if (wantsObject(req)) { if (results.length !== 1) throw new HttpError(406, 'PGRST116', 'JSON object requested, multiple (or no) rows returned', `The result contains ${results.length} rows`); return send(res, m === 'POST' ? 201 : 200, results[0]); }
    return send(res, rep ? (m === 'POST' ? 201 : 200) : (m === 'POST' ? 201 : 204), rep ? results : undefined);
  }

  async function rpc(req, res, principal, fn, m) {
    if (m !== 'POST' && m !== 'GET') throw new HttpError(405, 'PGRST000', 'método não suportado');
    const info = await fnInfo(fn); if (!info) throw new HttpError(404, 'PGRST202', `Could not find the function public.${fn} in the schema cache`);
    const body = m === 'POST' ? await readJson(req) : Object.fromEntries(new URL(req.url, 'http://x').searchParams);
    const names = info.names ?? []; const args = [];
    for (const k of Object.keys(body)) { const i = names.indexOf(k); if (i < 0) throw new HttpError(404, 'PGRST202', `Could not find the function public.${fn}(${Object.keys(body).join(', ')}) in the schema cache`); const t = info.types[i]; args.push(`${q(k)} := ${t === 'jsonb' ? `($1::jsonb->'${k}')` : t === 'text' ? `($1::jsonb->>'${k}')` : `(($1::jsonb->>'${k}')::${t})`}`); }
    const call = `public.${q(fn)}(${args.join(', ')})`;
    const rows = await withRole(principal, (c) => c.query(info.ret === 'void' ? `select ${call}` : `select to_jsonb(${call}) as r`, args.length ? [JSON.stringify(body)] : []));
    if (info.ret === 'void') return send(res, 204); return send(res, 200, rows.rows[0]?.r ?? null);
  }

  // ---------- STORAGE ----------
  const safePath = (bucket, p) => { const full = path.resolve(storageDir, bucket, p); if (!/^[a-z0-9_-]+$/i.test(bucket) || !full.startsWith(path.resolve(storageDir, bucket) + path.sep)) throw new HttpError(400, 'invalid_path', 'caminho inválido'); return full; };
  const signToken = (bucket, p, exp) => createHmac('sha256', secret).update(`${bucket}/${p}/${exp}`).digest('base64url');
  async function storage(req, res, url) {
    const seg = url.pathname.split('/').filter(Boolean).slice(2).map(decodeURIComponent); const m = req.method; const kind = seg[0];
    if (kind === 'object' && seg[1] === 'public' && m === 'GET') {
      const [, , bucket, ...rest] = seg; const b = (await pool.query('select public from storage.buckets where id = $1', [bucket])).rows[0];
      if (!b?.public) throw new HttpError(404, 'not_found', 'Bucket não público ou inexistente'); return serve(res, safePath(bucket, rest.join('/')));
    }
    if (kind === 'object' && seg[1] === 'sign' && m === 'GET') {
      const [, , bucket, ...rest] = seg; const p = rest.join('/'); const t = url.searchParams.get('token') ?? ''; const [exp, sig] = t.split('.');
      if (!exp || +exp < Date.now() / 1000 || sig !== signToken(bucket, p, exp)) throw new HttpError(400, 'invalid_token', 'Token inválido ou expirado'); return serve(res, safePath(bucket, p));
    }
    const principal = principalOf(req);
    if (kind === 'object' && seg[1] === 'sign' && m === 'POST') {
      const [, , bucket, ...rest] = seg; const p = rest.join('/'); const { expiresIn = 60 } = await readJson(req);
      const ok = await withRole(principal, async (c) => (await c.query('select 1 from storage.objects where bucket_id = $1 and name = $2', [bucket, p])).rowCount);
      if (!ok) throw new HttpError(404, 'not_found', 'Object not found'); const exp = Math.floor(Date.now() / 1000) + Math.min(+expiresIn || 60, 3600);
      return send(res, 200, { signedURL: `/object/sign/${bucket}/${p}?token=${exp}.${signToken(bucket, p, exp)}` });
    }
    if (kind === 'object' && (m === 'POST' || m === 'PUT') && seg.length >= 3) {
      const [, bucket, ...rest] = seg; const p = rest.join('/'); const full = safePath(bucket, p);
      const body = await readBody(req); const fd = await new Response(body, { headers: { 'content-type': req.headers['content-type'] ?? '' } }).formData().catch(() => null);
      const file = fd ? [...fd.values()].find((v) => typeof v === 'object' && v && 'arrayBuffer' in v) : null;
      const bytes = file ? Buffer.from(await file.arrayBuffer()) : body; if (!bytes.length) throw new HttpError(400, 'empty', 'arquivo vazio');
      await withRole(principal, async (c) => {
        try { await c.query('insert into storage.objects (bucket_id, name, owner) values ($1,$2,$3)', [bucket, p, principal.sub]); }
        catch (e) { if (e.code === '23505' && req.headers['x-upsert'] === 'true') await c.query('update storage.objects set owner = $3 where bucket_id = $1 and name = $2', [bucket, p, principal.sub]); else if (e.code === '42501') throw new HttpError(403, 'Unauthorized', 'new row violates row-level security policy'); else throw e; }
      });
      fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, bytes); return send(res, 200, { Id: randomUUID(), Key: `${bucket}/${p}` });
    }
    if (kind === 'object' && m === 'DELETE' && seg.length === 2) {
      const bucket = seg[1]; const { prefixes = [] } = await readJson(req); const removed = [];
      await withRole(principal, async (c) => { for (const p of prefixes) { const r = await c.query('delete from storage.objects where bucket_id = $1 and name = $2 returning name', [bucket, p]); if (r.rowCount) { removed.push({ name: p, bucket_id: bucket }); fs.rmSync(safePath(bucket, p), { force: true }); } } });
      return send(res, 200, removed);
    }
    throw new HttpError(404, 'not_found', `Endpoint de storage não suportado no modo demo: ${m} ${url.pathname}`);
  }
  function serve(res, file) { if (!fs.existsSync(file)) throw new HttpError(404, 'not_found', 'Object not found'); return send(res, 200, fs.readFileSync(file), { 'content-type': MIME[path.extname(file).slice(1).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-store' }); }

  // ---------- página inicial com as contas de demonstração ----------
  function home(res) {
    let accounts = []; try { accounts = JSON.parse(fs.readFileSync(accountsFile, 'utf8')); } catch {}
    const rows = accounts.map((a) => `<tr><td>${a.label}</td><td><code>${a.email}</code></td><td>${a.roles}</td></tr>`).join('');
    return send(res, 200, `<!doctype html><meta charset=utf-8><title>INFINITEX MARKET — demo</title><body style="font:15px system-ui;max-width:860px;margin:2rem auto;padding:0 1rem"><h1>INFINITEX MARKET — modo demonstração</h1><p>Servidor local (mini-Supabase) — <strong>apenas desenvolvimento</strong>. Abra <a href="http://localhost:3000">http://localhost:3000</a>. Senha de todas as contas: <code>${accounts[0]?.password ?? ''}</code></p><table border=1 cellpadding=6 style="border-collapse:collapse"><tr><th>Perfil</th><th>E-mail</th><th>Papéis</th></tr>${rows}</table></body>`, { 'content-type': 'text/html; charset=utf-8' });
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    try {
      if (req.method === 'OPTIONS') return send(res, 204);
      if (url.pathname === '/') return home(res);
      if (url.pathname.startsWith('/auth/v1/')) return await auth(req, res, url);
      if (url.pathname.startsWith('/rest/v1')) return await rest(req, res, url);
      if (url.pathname.startsWith('/storage/v1/')) return await storage(req, res, url);
      throw new HttpError(404, 'not_found', 'rota inexistente');
    } catch (e) { sendError(res, e); }
  });
  await new Promise((r, j) => { server.once('error', j); server.listen(port, '127.0.0.1', r); });
  return { server, pool, port, reloadSchema: async () => { schema = await loadSchema(); fnCache.clear(); }, close: async () => { await new Promise((r) => server.close(r)); await pool.end(); } };
}
