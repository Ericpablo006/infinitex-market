import { describe, expect, it } from 'vitest';
// @ts-expect-error módulo .mjs de script
import { Schema, buildRead, condition, parseSelect, splitTop, HttpError } from '../scripts/demo/postgrest.mjs';

const schema = new Schema({
  tables: { products: new Set(['id', 'name', 'store_id', 'category_id', 'price_cents', 'status']), stores: new Set(['id', 'slug', 'organization_id']), categories: new Set(['id', 'name']), inventory: new Set(['variant_id']), product_variants: new Set(['id', 'product_id']), shipments: new Set(['seller_order_id']), seller_orders: new Set(['id']) },
  fks: [{ name: 'products_store_id_fkey', table: 'products', cols: ['store_id'], ftable: 'stores', fcols: ['id'] }, { name: 'products_category_id_fkey', table: 'products', cols: ['category_id'], ftable: 'categories', fcols: ['id'] },
    { name: 'inv_fk', table: 'inventory', cols: ['variant_id'], ftable: 'product_variants', fcols: ['id'] }, { name: 'pv_fk', table: 'product_variants', cols: ['product_id'], ftable: 'products', fcols: ['id'] },
    { name: 'sh_fk', table: 'shipments', cols: ['seller_order_id'], ftable: 'seller_orders', fcols: ['id'] }],
  uniques: [{ table: 'inventory', cols: ['variant_id'] }, { table: 'shipments', cols: ['seller_order_id'] }],
});
const sp = (s: string) => new URLSearchParams(s);

describe('demo: parser de select', () => {
  it('divide só no nível 0 e respeita parênteses', () => expect(splitTop('a,b(c,d(e)),f')).toEqual(['a', 'b(c,d(e))', 'f']));
  it('colunas, alias, embutidos, dica e !inner', () => {
    expect(parseSelect('id, n:name, stores(slug), categories!products_category_id_fkey(name), x:stores!inner(id)')).toEqual([
      { kind: 'col', name: 'id', alias: null }, { kind: 'col', name: 'name', alias: 'n' },
      { kind: 'embed', name: 'stores', alias: null, inner: false, hint: null, items: [{ kind: 'col', name: 'slug', alias: null }] },
      { kind: 'embed', name: 'categories', alias: null, inner: false, hint: 'products_category_id_fkey', items: [{ kind: 'col', name: 'name', alias: null }] },
      { kind: 'embed', name: 'stores', alias: 'x', inner: true, hint: null, items: [{ kind: 'col', name: 'id', alias: null }] }]);
  });
});
describe('demo: filtros', () => {
  it('operadores simples, negação, in e is', () => {
    const p: unknown[] = [];
    expect(condition('"t0"."a"', 'eq.5', p)).toBe('"t0"."a" = $1'); expect(condition('"t0"."a"', 'not.eq.5', p)).toBe('not ("t0"."a" = $2)');
    expect(condition('"t0"."a"', 'in.(x,"y z")', p)).toContain('in ($3::text,$4::text)'); expect(p.slice(2)).toEqual(['x', 'y z']);
    expect(condition('"t0"."a"', 'is.null', p)).toBe('"t0"."a" is null'); expect(condition('"t0"."a"', 'not.is.null', p)).toBe('"t0"."a" is not null');
  });
  it('like/ilike convertem * em %', () => { const p: unknown[] = []; condition('"t0"."a"', 'ilike.*abc*', p); expect(p).toEqual(['%abc%']); });
  it('rejeita operador desconhecido e injeção em identificadores', () => {
    expect(() => condition('x', 'drop.1', [])).toThrow(HttpError);
    expect(() => buildRead(schema, 'products', sp('name"; drop table x;--=eq.1'))).toThrow(HttpError);
    expect(() => buildRead(schema, 'products', sp('select=id&order=id;drop.asc'))).toThrow(HttpError);
  });
});
describe('demo: SQL de leitura', () => {
  it('valores sempre vão como parâmetros', () => {
    const r = buildRead(schema, 'products', sp("name=eq.x'); drop table products;--&status=in.(active,paused)&limit=5&order=price_cents.desc"));
    expect(r.sql).not.toContain('drop table'); expect(r.params).toContain("x'); drop table products;--"); expect(r.sql).toContain('limit 5'); expect(r.sql).toContain('desc');
  });
  it('or() combina condições', () => { const r = buildRead(schema, 'products', sp('or=(name.ilike.*a*,status.eq.active)')); expect(r.sql).toContain(' or '); expect(r.params).toEqual(['%a%', 'active']); });
  it('embutido para um (FK no pai) e para muitos (FK no filho)', () => {
    const one = buildRead(schema, 'products', sp('select=id,stores(slug)')).sql; expect(one).toContain('to_jsonb(x)'); expect(one).not.toContain('jsonb_agg');
    const many = buildRead(schema, 'stores', sp('select=id,products(name)')); expect(many.sql).toContain('jsonb_agg');
  });
  it('FK no filho com coluna única vira objeto (1:1), p.ex. inventory/shipments', () => {
    expect(buildRead(schema, 'product_variants', sp('select=id,inventory(variant_id)')).sql).not.toContain('jsonb_agg');
    expect(buildRead(schema, 'seller_orders', sp('select=id,shipments(seller_order_id)')).sql).not.toContain('jsonb_agg');
  });
  it('dica de constraint escolhe a relação; relação inexistente falha', () => {
    expect(() => buildRead(schema, 'products', sp('select=categories!products_category_id_fkey(name)'))).not.toThrow();
    expect(() => buildRead(schema, 'products', sp('select=categories!nao_existe(name)'))).toThrow(/Relação/);
    expect(() => buildRead(schema, 'products', sp('select=inventory(variant_id)'))).toThrow(/Relação/);
  });
  it('!inner vira exists no WHERE; coluna inexistente falha', () => {
    expect(buildRead(schema, 'products', sp('select=id,stores!inner(slug)')).sql).toContain('exists (select 1');
    expect(() => buildRead(schema, 'products', sp('select=nope'))).toThrow(/does not exist/);
  });
});
