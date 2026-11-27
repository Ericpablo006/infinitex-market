import { describe, expect, it } from 'vitest';
import { ORG_ROLES, ROLE_PERMISSIONS, can, canAdmin } from '@/lib/rbac';

describe('RBAC (espelho da UI)', () => {
  it('vendedor não gerencia equipe nem vê financeiro', () => { expect(can('vendedor', 'members.manage')).toBe(false); expect(can('vendedor', 'finance.read')).toBe(false); expect(can('vendedor', 'products.write')).toBe(true); });
  it('admin da empresa gerencia equipe', () => expect(can('admin_empresa', 'members.manage')).toBe(true));
  it('sem papel nada é permitido', () => { expect(can(null, 'buy')).toBe(false); expect(can(undefined, 'org.manage')).toBe(false); });
  it('somente superadmin concede papéis globais', () => { expect(canAdmin(['superadmin'], 'papeis')).toBe(true); expect(canAdmin(['administrador', 'financeiro'], 'papeis')).toBe(false); });
  it('financeiro não aprova empresas', () => expect(canAdmin(['financeiro'], 'empresas')).toBe(false));
  it('todos os papéis possuem mapa de permissões', () => ORG_ROLES.forEach((r) => expect(ROLE_PERMISSIONS[r].length).toBeGreaterThan(0)));
});
