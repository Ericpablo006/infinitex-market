// Modo de demonstração LOCAL: PostgreSQL real + migrations reais + dados fictícios + mini-Supabase + app em modo dev.
// Uso: npm run demo            (sobe tudo; cria/popula o banco na primeira vez)
//      npm run demo:reset      (apaga e recria o banco de demonstração)
// Nunca roda em produção/CI e só escuta em 127.0.0.1.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { makeKeys, startServer } from './server.mjs';
import { seed, DEMO_PASSWORD } from './seed.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DEMO_DIR = path.join(ROOT, '.demo');
const PG_PORT = Number(process.env.DEMO_PG_PORT ?? 54322), API_PORT = Number(process.env.DEMO_API_PORT ?? 54321), APP_PORT = Number(process.env.DEMO_APP_PORT ?? 3000);
const SECRET = 'infinitex-demo-secret-SOMENTE-DESENVOLVIMENTO-0123456789';
const DB_NAME = 'infinitex_demo';
const reset = process.argv.includes('--reset');
const noApp = process.argv.includes('--no-app');
const log = (...a) => console.log('[demo]', ...a);
const die = (m) => { console.error('[demo] ERRO:', m); process.exit(1); };

// ---------- guardas de segurança ----------
if (process.env.NODE_ENV === 'production' || process.env.VERCEL || process.env.CI) die('o modo demo é só para desenvolvimento local (NODE_ENV=production, VERCEL ou CI detectado).');

let embedded = null; const onExit = [];
async function ensurePostgres() {
  if (process.env.DEMO_DATABASE_URL) {
    const u = new URL(process.env.DEMO_DATABASE_URL);
    if (!['localhost', '127.0.0.1', '::1'].includes(u.hostname) || !u.pathname.slice(1).includes('demo')) die('DEMO_DATABASE_URL deve apontar para localhost e um banco cujo nome contenha "demo".');
    return process.env.DEMO_DATABASE_URL;
  }
  const bins = fs.readdirSync('/usr/lib/postgresql', { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort((a, b) => Number(a) - Number(b));
  const PGBIN = process.env.PGBIN ?? (bins.length ? `/usr/lib/postgresql/${bins.at(-1)}/bin` : null);
  if (!PGBIN || !fs.existsSync(path.join(PGBIN, 'initdb'))) die('PostgreSQL não encontrado. Instale o PostgreSQL 14+ (binários initdb/pg_ctl), defina PGBIN, ou use DEMO_DATABASE_URL.');
  const data = path.join(DEMO_DIR, 'pgdata'); const root = process.getuid?.() === 0;
  const run = (cmd, args, opts = {}) => spawnSync(root ? 'runuser' : cmd, root ? ['-u', 'postgres', '--', cmd, ...args] : args, { stdio: 'pipe', encoding: 'utf8', ...opts });
  fs.mkdirSync(DEMO_DIR, { recursive: true });
  if (root) { spawnSync('chown', ['-R', 'postgres', DEMO_DIR]); fs.chmodSync(DEMO_DIR, 0o755); }
  if (!fs.existsSync(path.join(data, 'PG_VERSION'))) { const r = run(path.join(PGBIN, 'initdb'), ['-D', data, '-A', 'trust', '-U', 'postgres']); if (r.status !== 0) die('initdb falhou: ' + r.stderr); }
  const st = run(path.join(PGBIN, 'pg_ctl'), ['-D', data, 'status']);
  if (st.status !== 0) { const r = run(path.join(PGBIN, 'pg_ctl'), ['-D', data, '-o', `-p ${PG_PORT} -c listen_addresses=127.0.0.1 -k /tmp`, '-l', path.join(DEMO_DIR, 'pg.log'), '-w', 'start']); if (r.status !== 0) die('não foi possível iniciar o PostgreSQL: ' + (r.stderr || r.stdout)); embedded = { PGBIN, data, run }; }
  return `postgres://postgres@127.0.0.1:${PG_PORT}/${DB_NAME}`;
}

async function prepareDb(url) {
  const adminUrl = new URL(url); adminUrl.pathname = '/postgres';
  const a = new pg.Client({ connectionString: adminUrl.toString() }); await a.connect();
  if (reset) { await a.query(`select pg_terminate_backend(pid) from pg_stat_activity where datname = '${DB_NAME}' and pid <> pg_backend_pid()`); await a.query(`drop database if exists ${DB_NAME}`); fs.rmSync(path.join(DEMO_DIR, 'storage'), { recursive: true, force: true }); log('banco de demonstração apagado.'); }
  if (!(await a.query('select 1 from pg_database where datname = $1', [DB_NAME])).rowCount) await a.query(`create database ${DB_NAME}`);
  await a.end();
  const pool = new pg.Pool({ connectionString: url, max: 6 });
  const seeded = (await pool.query(`select to_regclass('public.profiles') as t, to_regclass('public.demo_seeded') as d`)).rows[0];
  if (!seeded.d) {
    if (seeded.t) die('o banco existe mas não foi populado pelo modo demo. Rode: npm run demo:reset');
    log('aplicando shim do Supabase e as migrations…');
    await pool.query(fs.readFileSync(path.join(ROOT, 'scripts/demo/00_shim.sql'), 'utf8'));
    for (const f of fs.readdirSync(path.join(ROOT, 'supabase/migrations')).filter((x) => x.endsWith('.sql')).sort()) { process.stdout.write(`  ${f}\n`); await pool.query(fs.readFileSync(path.join(ROOT, 'supabase/migrations', f), 'utf8')); }
    log('populando dados fictícios (pode levar alguns segundos)…');
    await seed(pool, { storageDir: path.join(DEMO_DIR, 'storage'), accountsFile: path.join(DEMO_DIR, 'accounts.json'), log: (m) => console.log(m) });
    await pool.query('create table public.demo_seeded (at timestamptz default now())'); await pool.query('alter table public.demo_seeded enable row level security');
    log('dados prontos.');
  }
  await pool.end();
}

const url = await ensurePostgres();
await prepareDb(url);
const dbUrl = url.includes(`/${DB_NAME}`) || process.env.DEMO_DATABASE_URL ? url : url;
const keys = makeKeys(SECRET);
const api = await startServer({ databaseUrl: dbUrl, port: API_PORT, secret: SECRET, storageDir: path.join(DEMO_DIR, 'storage'), accountsFile: path.join(DEMO_DIR, 'accounts.json'), log });
onExit.push(() => api.close());
const accounts = JSON.parse(fs.readFileSync(path.join(DEMO_DIR, 'accounts.json'), 'utf8'));

console.log(`\n  ┌─ INFINITEX MARKET — MODO DEMONSTRAÇÃO (somente desenvolvimento)\n  │  Dados 100% fictícios · e-mails não são enviados · nenhum pagamento real\n  │  App:  http://localhost:${APP_PORT}     API demo: http://127.0.0.1:${API_PORT} (lista de contas)\n  │  Senha de todas as contas: ${DEMO_PASSWORD}\n  └─ Contas:`);
for (const a of accounts) console.log(`       ${a.email.padEnd(36)} ${a.label}`);
console.log('');

let child = null;
const env = { ...process.env, NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${API_PORT}`, NEXT_PUBLIC_SUPABASE_ANON_KEY: keys.anon, SUPABASE_SERVICE_ROLE_KEY: keys.service, NEXT_PUBLIC_SITE_URL: `http://localhost:${APP_PORT}`,
  PAYMENTS_PROVIDER: 'sandbox', PAYMENTS_WEBHOOK_SECRET: 'demo-webhook-secret-123456', CRON_SECRET: 'demo-cron-secret', NODE_ENV: 'development' };
delete env.ANTHROPIC_API_KEY; if (process.env.DEMO_KEEP_AI) env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY ?? '';
if (!noApp) child = spawn('npx', ['next', 'dev', '-p', String(APP_PORT)], { cwd: ROOT, env, stdio: 'inherit', detached: true });

let closing = false;
async function shutdown() {
  if (closing) return; closing = true; log('encerrando…');
  try { if (child) process.kill(-child.pid, 'SIGTERM'); } catch {}
  for (const f of onExit) await f().catch(() => {});
  if (embedded) embedded.run(path.join(embedded.PGBIN, 'pg_ctl'), ['-D', embedded.data, '-m', 'fast', 'stop']);
  process.exit(0);
}
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
if (child) child.on('exit', shutdown);
