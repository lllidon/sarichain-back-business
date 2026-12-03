import { SetMetadata } from '@nestjs/common';

export const businessRoles = ['owner', 'management', 'sales', 'inventory', 'finance', 'procurement', 'cashier'] as const;
export type BusinessRole = typeof businessRoles[number];
export const businessPermissionKey = 'businessPermissions';

export interface BusinessPermissionDefinition { key: string; label: string; }
export interface BusinessPermissionGroup { key: string; label: string; permissions: BusinessPermissionDefinition[]; }

export const businessPermissionGroups: BusinessPermissionGroup[] = [
  { key: 'dashboard', label: 'داشبورد', permissions: [{ key: 'dashboard.read', label: 'مشاهده داشبورد' }] },
  { key: 'customers', label: 'مشتریان', permissions: [
    { key: 'customers.read', label: 'مشاهده مشتریان' }, { key: 'customers.write', label: 'ایجاد و ویرایش مشتریان' },
  ] },
  { key: 'catalog', label: 'کالا و قیمت‌گذاری', permissions: [
    { key: 'catalog.read', label: 'مشاهده کاتالوگ' }, { key: 'products.read', label: 'مشاهده محصولات' },
    { key: 'catalog.write', label: 'ایجاد و ویرایش محصولات' }, { key: 'pricing.read', label: 'مشاهده قیمت‌ها' },
    { key: 'pricing.manage', label: 'مدیریت قیمت‌گذاری' },
  ] },
  { key: 'sales', label: 'فروش و دریافت', permissions: [
    { key: 'carts.manage', label: 'مدیریت سبد خرید' }, { key: 'invoices.read', label: 'مشاهده فاکتورها' },
    { key: 'invoices.create', label: 'ایجاد فاکتور' }, { key: 'invoices.issue', label: 'صدور و نهایی‌سازی فاکتور' },
    { key: 'payments.create', label: 'ثبت دریافت وجه' },
  ] },
  { key: 'inventory', label: 'انبارداری', permissions: [
    { key: 'warehouses.read', label: 'مشاهده انبارها' }, { key: 'warehouses.manage', label: 'مدیریت انبارها' },
    { key: 'inventory.read', label: 'مشاهده موجودی' }, { key: 'inventory.write', label: 'ثبت گردش و اصلاح موجودی' },
  ] },
  { key: 'accounting', label: 'حسابداری و گزارش', permissions: [
    { key: 'accounting.read', label: 'مشاهده حسابداری' }, { key: 'accounting.write', label: 'ثبت عملیات حسابداری' },
    { key: 'reports.read', label: 'مشاهده گزارش‌ها' },
  ] },
  { key: 'procurement', label: 'تدارکات', permissions: [
    { key: 'procurement.manage', label: 'مدیریت تدارکات' }, { key: 'suppliers.read', label: 'مشاهده تأمین‌کنندگان' },
    { key: 'suppliers.write', label: 'مدیریت تأمین‌کنندگان' },
  ] },
  { key: 'administration', label: 'مدیریت سامانه', permissions: [
    { key: 'users.manage', label: 'مدیریت کارکنان' }, { key: 'roles.manage', label: 'مدیریت نقش‌ها و دسترسی‌ها' },
    { key: 'settings.manage', label: 'مدیریت تنظیمات' },
  ] },
];

export const businessPermissionCatalog: BusinessPermissionDefinition[] =
  businessPermissionGroups.flatMap(group => group.permissions);
export const businessPermissionKeys = new Set<string>(businessPermissionCatalog.map(permission => permission.key));

export const systemRoleDefinitions: Array<{ code: BusinessRole; name: string; description: string; permissions: readonly string[] }> = [
  { code: 'owner', name: 'مالک کسب‌وکار', description: 'دسترسی کامل و غیرقابل واگذاری مالک', permissions: ['*'] },
  { code: 'management', name: 'مدیریت', description: 'مدیریت کامل عملیات کسب‌وکار', permissions: ['*'] },
  { code: 'sales', name: 'فروش', description: 'مدیریت مشتری، سبد خرید و فاکتور', permissions: ['customers.read','customers.write','catalog.read','pricing.read','carts.manage','invoices.read','invoices.create','invoices.issue','payments.create','warehouses.read','inventory.read','reports.read'] },
  { code: 'inventory', name: 'انبارداری', description: 'مدیریت انبار و گردش موجودی', permissions: ['catalog.read','products.read','warehouses.read','warehouses.manage','inventory.read','inventory.write','reports.read'] },
  { code: 'finance', name: 'مالی', description: 'دسترسی به دریافت‌ها و حسابداری', permissions: ['customers.read','invoices.read','payments.create','accounting.read','accounting.write','pricing.read','reports.read'] },
  { code: 'procurement', name: 'تدارکات', description: 'مدیریت خرید و تأمین کالا', permissions: ['catalog.read','products.read','warehouses.read','inventory.read','inventory.write','procurement.manage','suppliers.read','suppliers.write','reports.read'] },
  { code: 'cashier', name: 'صندوق‌دار', description: 'ثبت فروش و دریافت وجه', permissions: ['customers.read','customers.write','catalog.read','pricing.read','carts.manage','invoices.read','invoices.create','invoices.issue','payments.create','warehouses.read','inventory.read'] },
];

const rolePermissions: Record<BusinessRole, readonly string[]> = Object.fromEntries(
  systemRoleDefinitions.map(role => [role.code, role.permissions]),
) as Record<BusinessRole, readonly string[]>;

export function permissionsForRole(role: BusinessRole | string): readonly string[] {
  return rolePermissions[role as BusinessRole] ?? [];
}
export const RequirePermissions = (...permissions: string[]) => SetMetadata(businessPermissionKey, permissions);
