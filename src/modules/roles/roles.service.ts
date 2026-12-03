import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { tenantModel } from '../../common/tenant-model';
import { TenantRequest } from '../../common/tenant-request';
import { businessPermissionCatalog, businessPermissionGroups, businessPermissionKeys } from '../auth/access';
import { BusinessRoleSchema, BusinessUserSchema } from '../auth/business-auth.schemas';
import { CreateBusinessRoleDto, UpdateBusinessRoleDto } from '../auth/auth.dto';

@Injectable()
export class BusinessRolesService {
  private roles(request: TenantRequest) {
    return tenantModel<any>(request.tenantConnection, 'BusinessRole', BusinessRoleSchema, 'business_roles');
  }

  async list(request: TenantRequest) {
    const items = await this.roles(request).find({}).sort({ isSystem: -1, name: 1 }).lean().exec();
    return {
      items: items.map(role => this.view(role)),
      permissionGroups: businessPermissionGroups,
      availablePermissions: businessPermissionCatalog,
    };
  }

  async create(request: TenantRequest, input: CreateBusinessRoleDto) {
    this.assertPermissions(request, input.permissions);
    const code = 'custom_' + randomBytes(5).toString('hex');
    const role = await this.roles(request).create({
      code,
      name: input.name.trim(),
      description: input.description?.trim(),
      permissions: [...new Set(input.permissions)].sort(),
      isSystem: false,
      isActive: true,
      createdBy: request.actor.id,
      updatedBy: request.actor.id,
    });
    return this.view(role);
  }

  async update(request: TenantRequest, code: string, input: UpdateBusinessRoleDto) {
    const role = await this.roles(request).findOne({ code: code.toLowerCase() }).exec();
    if (!role) throw new NotFoundException('نقش پیدا نشد.');
    if (role.isSystem) throw new ForbiddenException('نقش‌های سیستمی قابل ویرایش یا غیرفعال‌سازی نیستند.');
    if (input.permissions) this.assertPermissions(request, input.permissions);
    if (input.isActive === false) {
      const users = tenantModel<any>(request.tenantConnection, 'BusinessUser', BusinessUserSchema, 'business_users');
      if (await users.countDocuments({ role: role.code, isActive: true })) {
        throw new ConflictException('این نقش به کاربران فعال اختصاص دارد؛ ابتدا نقش کاربران را تغییر دهید.');
      }
    }
    if (input.name !== undefined) role.name = input.name.trim();
    if (input.description !== undefined) role.description = input.description.trim();
    if (input.permissions !== undefined) role.permissions = [...new Set(input.permissions)].sort();
    if (input.isActive !== undefined) role.isActive = input.isActive;
    role.updatedBy = request.actor.id;
    await role.save();
    return this.view(role);
  }

  async remove(request: TenantRequest, code: string) {
    const role = await this.roles(request).findOne({ code: code.toLowerCase() }).exec();
    if (!role) throw new NotFoundException('نقش پیدا نشد.');
    if (role.isSystem) throw new ForbiddenException('نقش‌های سیستمی حذف نمی‌شوند.');
    const users = tenantModel<any>(request.tenantConnection, 'BusinessUser', BusinessUserSchema, 'business_users');
    if (await users.countDocuments({ role: role.code })) {
      throw new ConflictException('این نقش به کاربران اختصاص دارد؛ ابتدا نقش کاربران را تغییر دهید.');
    }
    await role.deleteOne();
    return { success: true };
  }

  private assertPermissions(request: TenantRequest, permissions: string[]) {
    const invalid = permissions.filter(permission => !businessPermissionKeys.has(permission) || permission === '*');
    if (invalid.length) throw new BadRequestException('یک یا چند مجوز انتخاب‌شده معتبر نیست.');
    const granted = request.actor.permissions ?? [];
    if (!granted.includes('*') && permissions.some(permission => !granted.includes(permission))) {
      throw new ForbiddenException('نمی‌توانید مجوزی بالاتر از اختیارات خودتان واگذار کنید.');
    }
  }

  private view(role: any) {
    return {
      id: String(role._id),
      code: role.code,
      name: role.name,
      description: role.description ?? '',
      permissions: role.permissions ?? [],
      isSystem: Boolean(role.isSystem),
      isActive: role.isActive !== false,
      createdAt: role.createdAt,
      updatedAt: role.updatedAt,
    };
  }
}
