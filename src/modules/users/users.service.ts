import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { isObjectIdOrHexString } from 'mongoose';
import { tenantModel } from '../../common/tenant-model';
import { TenantRequest } from '../../common/tenant-request';
import { BusinessSessionSchema, BusinessUserSchema } from '../auth/business-auth.schemas';
import { hashPassword } from '../auth/password';
import { CreateBusinessUserDto, UpdateBusinessUserDto } from '../auth/auth.dto';

@Injectable()
export class BusinessUsersService {
  async list(request: TenantRequest, page = 1, limit = 25, search?: string) {
    const users = tenantModel<any>(request.tenantConnection, 'BusinessUser', BusinessUserSchema, 'business_users');
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(100, Math.max(1, limit));
    const escaped = search?.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = escaped ? new RegExp(escaped, 'iu') : undefined;
    const filter = pattern ? { $or: [{ name: pattern }, { username: pattern }, { phone: pattern }] } : {};
    const [items, total] = await Promise.all([
      users.find(filter).select('-passwordHash').sort({ name: 1, _id: 1 })
        .skip((safePage - 1) * safeLimit).limit(safeLimit).lean().exec(),
      users.countDocuments(filter).exec(),
    ]);
    return { items, total, page: safePage, limit: safeLimit };
  }

  async create(request: TenantRequest, input: CreateBusinessUserDto) {
    const users = tenantModel<any>(request.tenantConnection, 'BusinessUser', BusinessUserSchema, 'business_users');
    const sessions = tenantModel<any>(request.tenantConnection, 'BusinessSession', BusinessSessionSchema, 'business_sessions');
    await users.init();
    const warehouseIds = input.warehouseIds ?? [];
    if (warehouseIds.length) {
      const valid = await request.tenantConnection.collection('warehouses').countDocuments({
        _id: { $in: warehouseIds.map(id => new (require('mongoose').Types.ObjectId)(id)) },
        isActive: true,
      });
      if (valid !== warehouseIds.length) throw new ConflictException('یک یا چند انبار انتخاب‌شده معتبر نیست.');
    }
    try {
      const user = await users.create({
        username: input.username.trim().toLowerCase(),
        name: input.name.trim(),
        phone: input.phone,
        email: input.email,
        passwordHash: await hashPassword(input.password),
        role: input.role,
        warehouseIds,
        isActive: true,
      });
      return this.view(user);
    } catch (error) {
      if (this.isDuplicateKey(error)) throw new ConflictException('نام کاربری یا شماره تماس قبلاً ثبت شده است.');
      throw error;
    }
  }

  async update(request: TenantRequest, id: string, input: UpdateBusinessUserDto) {
    if (!isObjectIdOrHexString(id)) throw new NotFoundException('کاربر پیدا نشد.');
    const users = tenantModel<any>(request.tenantConnection, 'BusinessUser', BusinessUserSchema, 'business_users');
    const sessions = tenantModel<any>(request.tenantConnection, 'BusinessSession', BusinessSessionSchema, 'business_sessions');
    const user = await users.findById(id).exec();
    if (!user || user.role === 'owner' || user.coreMemberId) throw new NotFoundException('کاربر داخلی پیدا نشد.');
    if (input.warehouseIds) {
      const ids = input.warehouseIds;
      const valid = await request.tenantConnection.collection('warehouses').countDocuments({
        _id: { $in: ids.map(value => new (require('mongoose').Types.ObjectId)(value)) },
        isActive: true,
      });
      if (valid !== ids.length) throw new ConflictException('یک یا چند انبار انتخاب‌شده معتبر نیست.');
    }
    if (input.name !== undefined) user.name = input.name.trim();
    if (input.role !== undefined) user.role = input.role;
    if (input.warehouseIds !== undefined) user.warehouseIds = input.warehouseIds;
    if (input.isActive !== undefined) user.isActive = input.isActive;
    user.tokenVersion = Number(user.tokenVersion ?? 0) + 1;
    try {
      await user.save();
    } catch (error) {
      if (this.isDuplicateKey(error)) throw new ConflictException('اطلاعات تکراری است.');
      throw error;
    }
    if (user.isActive === false) {
      await sessions.updateMany({ userId: user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
    }
    return this.view(user);
  }

  async deactivate(request: TenantRequest, id: string) {
    return this.update(request, id, { isActive: false });
  }

  private view(user: any) {
    return {
      id: String(user._id),
      name: user.name,
      username: user.username,
      phone: user.phone,
      email: user.email,
      role: user.role,
      warehouseIds: user.warehouseIds ?? [],
      isActive: user.isActive !== false,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  private isDuplicateKey(error: unknown): boolean {
    return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
  }
}
