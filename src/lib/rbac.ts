// Espelho no frontend do RBAC do banco (tabela role_permissions + platform_staff).
// ATENÇÃO: serve apenas para esconder/mostrar interface. A autorização real é feita pelo RLS e pelas funções SQL.
export const PLATFORM_ROLES = ['superadmin', 'diretor', 'administrador', 'financeiro', 'suporte'] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];
export const ORG_ROLES = ['admin_empresa', 'gerente', 'vendedor', 'comprador_empresarial', 'prestador'] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

export const ROLE_LABELS: Record<PlatformRole | OrgRole | 'comprador', string> = {
  superadmin: 'Superadministrador', diretor: 'Diretor', administrador: 'Administrador', financeiro: 'Financeiro', suporte: 'Suporte',
  admin_empresa: 'Administrador da empresa', gerente: 'Gerente', vendedor: 'Vendedor',
  comprador_empresarial: 'Comprador empresarial', prestador: 'Prestador de serviços', comprador: 'Comprador',
};

export type Permission =
  | 'org.manage' | 'members.manage' | 'products.write' | 'services.write' | 'orders.manage' | 'orders.read'
  | 'quotes.manage' | 'quotes.request' | 'finance.read' | 'reports.read' | 'subscription.manage' | 'shipping.manage' | 'buy';

export const ROLE_PERMISSIONS: Record<OrgRole, Permission[]> = {
  admin_empresa: ['org.manage', 'members.manage', 'products.write', 'services.write', 'orders.manage', 'orders.read', 'quotes.manage', 'finance.read', 'reports.read', 'subscription.manage', 'shipping.manage'],
  gerente: ['products.write', 'services.write', 'orders.manage', 'orders.read', 'quotes.manage', 'reports.read', 'shipping.manage', 'finance.read'],
  vendedor: ['products.write', 'quotes.manage', 'orders.read'],
  comprador_empresarial: ['buy', 'quotes.request'],
  prestador: ['services.write', 'quotes.manage'],
};

export const can = (role: OrgRole | undefined | null, perm: Permission) => !!role && ROLE_PERMISSIONS[role].includes(perm);

/** Acesso ao painel administrativo central, por área. */
export const ADMIN_AREAS = {
  dashboard: ['superadmin', 'diretor', 'administrador', 'financeiro', 'suporte'],
  empresas: ['superadmin', 'administrador'],
  financeiro: ['superadmin', 'administrador', 'financeiro', 'diretor'],
  suporte: ['superadmin', 'administrador', 'suporte'],
  auditoria: ['superadmin', 'administrador', 'diretor'],
  papeis: ['superadmin'],
} as const satisfies Record<string, readonly PlatformRole[]>;
export const canAdmin = (roles: PlatformRole[], area: keyof typeof ADMIN_AREAS) =>
  roles.some((r) => (ADMIN_AREAS[area] as readonly PlatformRole[]).includes(r));
