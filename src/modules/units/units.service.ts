import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { tenantModel } from '../../common/tenant-model';
import { TenantRequest } from '../../common/tenant-request';
import { BusinessUnitSchema } from './units.schema';
import { UnitDto } from './units.dto';

@Injectable()
export class UnitsService {
  async list(request: TenantRequest) {
    const units = tenantModel<any>(request.tenantConnection, 'BusinessUnit', BusinessUnitSchema, 'units');
    return units.find({ isActive: true }).sort({ dimension: 1, name: 1 }).lean().exec();
  }

  async create(request: TenantRequest, input: UnitDto) {
    const units = tenantModel<any>(request.tenantConnection, 'BusinessUnit', BusinessUnitSchema, 'units');
    await units.init();
    try {
      return await units.create({ ...input, code: input.code.trim().toLowerCase(), isSystem: false, isActive: true });
    } catch (error) {
      if (this.isDuplicateKey(error)) throw new ConflictException('کد این واحد قبلاً تعریف شده است.');
      throw error;
    }
  }

  async update(request: TenantRequest, code: string, input: Partial<UnitDto>) {
    const units = tenantModel<any>(request.tenantConnection, 'BusinessUnit', BusinessUnitSchema, 'units');
    const unit = await units.findOne({ code, isActive: true }).exec();
    if (!unit) throw new NotFoundException('واحد کالا پیدا نشد.');
    if (unit.isSystem && input.dimension && input.dimension !== unit.dimension) {
      throw new ConflictException('بُعد واحدهای استاندارد قابل تغییر نیست.');
    }
    unit.set(Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)));
    try {
      return await unit.save();
    } catch (error) {
      if (this.isDuplicateKey(error)) throw new ConflictException('کد واحد تکراری است.');
      throw error;
    }
  }

  async deactivate(request: TenantRequest, code: string) {
    const units = tenantModel<any>(request.tenantConnection, 'BusinessUnit', BusinessUnitSchema, 'units');
    const unit = await units.findOne({ code, isActive: true }).exec();
    if (!unit) throw new NotFoundException('واحد کالا پیدا نشد.');
    if (unit.isSystem) throw new ConflictException('واحد استاندارد قابل حذف نیست.');
    const products = request.tenantConnection.collection('business_products');
    if (await products.countDocuments({ $or: [{ baseUnitCode: code }, { secondaryUnitCode: code }], archivedAt: null })) {
      throw new ConflictException('این واحد در تعریف یک یا چند محصول استفاده شده است.');
    }
    unit.isActive = false;
    await unit.save();
    return { success: true };
  }

  private isDuplicateKey(error: unknown) {
    return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
  }
}
