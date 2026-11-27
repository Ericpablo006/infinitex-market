// Tradutor mínimo de requisições estilo PostgREST (o que o supabase-js envia) para SQL parametrizado.
// SOMENTE para o modo de demonstração local (scripts/demo). Não é o PostgREST real; cobre o subconjunto usado pelo app.
const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
export const q = (id) => { if (!IDENT.test(id)) throw new HttpError(400, 'PGRST100', `identificador inválido: ${id}`); return `"${id}"`; };
export class HttpError extends Error { constructor(status, code, message, details = null, hint = null) { super(message); this.status = status; this.code = code; this.details = details; this.hint = hint; } }

/** Divide por `sep` apenas no nível 0 de parênteses e fora de aspas. */
export function splitTop(s, sep = ',') {
  const out = []; let depth = 0, inQ = false, cur = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '"' ) { inQ = !inQ; cur += ch; continue; }
    if (!inQ && ch === '(') depth++; if (!inQ && ch === ')') depth--;
    if (!inQ && depth === 0 && ch === sep) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim() !== '') out.push(cur); return out.map((x) => x.trim());
}

/** select=a,b:alias,rel(c,d),alias:rel!hint!inner(*) → AST */
export function parseSelect(str) {
  const items = [];
  for (const raw of splitTop(str || '*')) {
    if (raw === '*') { items.push({ kind: 'star' }); continue; }
    const paren = raw.indexOf('(');
    if (paren === -1) { const [alias, name] = raw.includes(':') && !raw.includes('::') ? raw.split(':') : [null, raw]; items.push({ kind: 'col', name: (name ?? raw).trim(), alias: alias?.trim() || null }); continue; }
    if (!raw.endsWith(')')) throw new HttpError(400, 'PGRST100', `select inválido: ${raw}`);
    let head = raw.slice(0, paren), inner = raw.slice(paren + 1, -1), alias = null;
    if (head.includes(':')) [alias, head] = head.split(':');
    const [name, ...mods] = head.split('!');
    items.push({ kind: 'embed', name: name.trim(), alias: alias?.trim() || null, inner: mods.includes('inner'), hint: mods.find((m) => m !== 'inner' && m !== 'left') ?? null, items: parseSelect(inner) });
  }
  return items;
}

const OPS = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=', like: 'like', ilike: 'ilike', cs: '@>', cd: '<@', ov: '&&' };
function unquote(v) { return v.length > 1 && v.startsWith('"') && v.endsWith('"') ? v.slice(1, -1).replace(/\\"/g, '"') : v; }

/** Condição única "op.valor" (com `not.` opcional). */
export function condition(colSql, spec, params) {
  let neg = false; let s = spec;
  if (s.startsWith('not.')) { neg = true; s = s.slice(4); }
  const dot = s.indexOf('.'); if (dot === -1) throw new HttpError(400, 'PGRST100', `filtro inválido: ${spec}`);
  const op = s.slice(0, dot), val = s.slice(dot + 1); let sql;
  const p = (v) => { params.push(v); return `$${params.length}`; };
  if (op === 'is') { const v = val.toLowerCase(); if (!['null', 'true', 'false', 'unknown'].includes(v)) throw new HttpError(400, 'PGRST100', 'is inválido'); sql = `${colSql} is ${neg ? 'not ' : ''}${v}`; return sql; }
  if (op === 'in') {
    const m = /^\((.*)\)$/s.exec(val); if (!m) throw new HttpError(400, 'PGRST100', 'in inválido');
    const items = splitTop(m[1]).map(unquote); sql = items.length ? `${colSql}::text in (${items.map((v) => `${p(String(v))}::text`).join(',')})` : 'false';
  } else if (op === 'like' || op === 'ilike') sql = `${colSql}::text ${op} ${p(val.replace(/\*/g, '%'))}`;
  else if (OPS[op]) sql = `${colSql} ${OPS[op]} ${p(unquote(val))}`;
  else throw new HttpError(400, 'PGRST100', `operador não suportado: ${op}`);
  return neg ? `not (${sql})` : sql;
}

/** or=(a.eq.1,b.ilike.*x*) / and=(...) */
export function logical(kind, inner, alias, params) {
  const m = /^\((.*)\)$/s.exec(inner); if (!m) throw new HttpError(400, 'PGRST100', `${kind} inválido`);
  const parts = splitTop(m[1]).map((part) => {
    const nested = /^(and|or)(\(.*\))$/s.exec(part); if (nested) return logical(nested[1], nested[2], alias, params);
    const d = part.indexOf('.'); return condition(`${alias}.${q(part.slice(0, d))}`, part.slice(d + 1), params);
  });
  return `(${parts.join(kind === 'or' ? ' or ' : ' and ')})`;
}

const RESERVED = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns']);
export function buildWhere(searchParams, alias, params) {
  const conds = [];
  for (const [k, v] of searchParams.entries()) {
    if (RESERVED.has(k)) continue;
    if (k === 'or' || k === 'and') { conds.push(logical(k, v, alias, params)); continue; }
    if (k.includes('.')) throw new HttpError(400, 'PGRST100', 'Filtros em recursos embutidos não são suportados no modo demo');
    conds.push(condition(`${alias}.${q(k)}`, v, params));
  }
  return conds;
}

export function buildOrder(order, alias) {
  if (!order) return '';
  return ' order by ' + splitTop(order).map((o) => { const [col, ...mods] = o.split('.'); return `${alias}.${q(col)} ${mods.includes('desc') ? 'desc' : 'asc'}${mods.includes('nullsfirst') ? ' nulls first' : mods.includes('nullslast') ? ' nulls last' : ''}`; }).join(', ');
}

/** Esquema introspectado: tables {name: Set(cols)}, fks [{name,table,cols,ftable,fcols}], uniques [{table, cols}] */
export class Schema {
  constructor({ tables, fks, uniques }) { this.tables = tables; this.fks = fks; this.uniques = uniques; }
  has(t) { return this.tables[t] !== undefined; }
  isUnique(table, cols) { return this.uniques.some((u) => u.table === table && u.cols.length === cols.length && u.cols.every((c) => cols.includes(c))); }
  /** Resolve `target` embutido em `parent`. Retorna {many, join:(pa,ca)=>sql} */
  resolve(parent, target, hint) {
    const cands = [];
    for (const fk of this.fks) {
      if (fk.table === parent && fk.ftable === target) cands.push({ fk, many: false, side: 'parent' });
      if (fk.table === target && fk.ftable === parent) cands.push({ fk, many: !this.isUnique(target, fk.cols), side: 'child' });
    }
    let c = hint ? cands.filter((x) => x.fk.name === hint || x.fk.cols.includes(hint)) : cands;
    if (!c.length) throw new HttpError(400, 'PGRST200', `Relação não encontrada entre ${parent} e ${target}${hint ? ` (dica: ${hint})` : ''}`);
    const { fk, many, side } = c[0];
    const join = (pa, ca) => (side === 'parent' ? fk.cols.map((col, i) => `${ca}.${q(fk.fcols[i])} = ${pa}.${q(col)}`) : fk.cols.map((col, i) => `${ca}.${q(col)} = ${pa}.${q(fk.fcols[i])}`)).join(' and ');
    return { many, join };
  }
}

let aliasN = 0;
/** SELECT <itens> FROM <from> <alias> (sem WHERE/ORDER): usado no topo e em embutidos. */
export function selectList(schema, table, alias, items, depth = 0) {
  const cols = [];
  for (const it of items) {
    if (it.kind === 'star') cols.push(`${alias}.*`);
    else if (it.kind === 'col') { if (schema.has(table) && !schema.tables[table].has(it.name)) throw new HttpError(400, '42703', `column ${table}.${it.name} does not exist`); cols.push(`${alias}.${q(it.name)}${it.alias ? ` as ${q(it.alias)}` : ''}`); }
    else {
      if (!schema.has(it.name)) throw new HttpError(400, 'PGRST200', `Relação desconhecida: ${it.name}`);
      const r = schema.resolve(table, it.name, it.hint); const ca = `e${++aliasN}`;
      const sub = `select ${selectList(schema, it.name, ca, it.items, depth + 1)} from ${q(it.name)} ${ca} where ${r.join(alias, ca)}`;
      cols.push(r.many ? `(select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (${sub}) x) as ${q(it.alias ?? it.name)}` : `(select to_jsonb(x) from (${sub} limit 1) x) as ${q(it.alias ?? it.name)}`);
    }
  }
  return cols.join(', ');
}
/** Condições `!inner` do nível raiz. */
export function innerConds(schema, table, alias, items) {
  return items.filter((i) => i.kind === 'embed' && i.inner).map((i) => { const r = schema.resolve(table, i.name, i.hint); const ca = `i${++aliasN}`; return `exists (select 1 from ${q(i.name)} ${ca} where ${r.join(alias, ca)})`; });
}

/** Monta a consulta de leitura completa. Retorna {sql, countSql, params, countParams}. */
export function buildRead(schema, table, searchParams, { from } = {}) {
  if (!schema.has(table)) throw new HttpError(404, '42P01', `relation "public.${table}" does not exist`);
  const params = []; const t = 't0'; const items = parseSelect(searchParams.get('select') || '*');
  const conds = [...buildWhere(searchParams, t, params), ...innerConds(schema, table, t, items)];
  const where = conds.length ? ` where ${conds.join(' and ')}` : '';
  const lim = searchParams.get('limit'), off = searchParams.get('offset');
  const limit = lim !== null ? ` limit ${Math.max(0, parseInt(lim, 10) || 0)}` : ''; const offset = off !== null ? ` offset ${Math.max(0, parseInt(off, 10) || 0)}` : '';
  const src = from ?? q(table);
  const sql = `select to_jsonb(r) as r from (select ${selectList(schema, table, t, items)} from ${src} ${t}${where}${buildOrder(searchParams.get('order'), t)}${limit}${offset}) r`;
  const countSql = `select count(*)::int as n from ${src} ${t}${where}`;
  return { sql, countSql, params };
}
export { aliasN };
