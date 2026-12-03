import { SetMetadata } from '@nestjs/common';

export const businessRoles = [
  'owner',
  'management',
  'sales',
  'inventory',
  'finance',
  'procurement',
  'cashier',
] as const;

export type BusinessRole = typeof businessRoles[number];
export const businessPermissionKey = 'businessPermissions';

const rolePermissions: Record<BusinessRole, readonly string[]> = {
  owner: ['*'],
  management: ['*'],
  sales: [
    'customers.read', 'customers.write', 'catalog.read', 'pricing.read',
    'carts.manage', 'invoices.read', 'invoices.create', 'invoices.issue',
    'payments.create', 'warehouses.read', 'inventory.read', 'reports.read',
  ],
  inventory: [
    'catalog.read', 'products.read', 'warehouses.read', 'warehouses.manage',
    'inventory.read', 'inventory.write', 'reports.read',
  ],
  finance: [
    'customers.read', 'invoices.read', 'payments.create', 'accounting.read',
    'accounting.write', 'pricing.read', 'reports.read',
  ],
  procurement: [
    'catalog.read', 'products.read', 'warehouses.read', 'inventory.read',
    'inventory.write', 'procurement.manage', 'reports.read',
  ],
  cashier: [
    'customers.read', 'customers.write', 'catalog.read', 'pricing.read',
    'carts.manage', 'invoices.read', 'invoices.create', 'invoices.issue',
    'payments.create', 'warehouses.read', 'inventory.read',
  ],
};

export function permissionsForRole(role: BusinessRole): readonly string[] {
  return rolePermissions[role] ?? [];
}

export const RequirePermissions = (...permissions: string[]) =>
  SetMetadata(businessPermissionKey, permissions);
