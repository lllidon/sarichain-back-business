import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { isObjectIdOrHexString } from 'mongoose';
import { tenantModel } from '../../common/tenant-model';
import { TenantRequest } from '../../common/tenant-request';
import { CustomerSchema } from './customer.schema';
import { CustomerDto } from './customers.dto';

const safeSearch = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

@Injectable()
export class CustomersService {
  async list(request: TenantRequest, page = 1, limit = 25, search?: string, includeInactive = false) {
    const customers = tenantModel<any>(request.tenantConnection, 'BusinessCustomer', CustomerSchema, 'customers');
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(100, Math.max(1, limit));
    const pattern = search?.trim() ? new RegExp(safeSearch(search.trim()), 'iu') : undefined;
    const filter = {
      archivedAt: null,
      ...(!includeInactive && { isActive: true }),
      ...(pattern && { $or: [
        { displayName: pattern }, { customerCode: pattern }, { phone: pattern },
        { mobile: pattern }, { nationalId: pattern }, { companyName: pattern },
      ] }),
    };
    const [items, total] = await Promise.all([
      customers.find(filter).sort({ displayName: 1, _id: 1 })
        .skip((safePage - 1) * safeLimit).limit(safeLimit).lean().exec(),
      customers.countDocuments(filter).exec(),
    ]);
    return { items, total, page: safePage, limit: safeLimit };
  }

  async getOne(request: TenantRequest, id: string) {
    if (!isObjectIdOrHexString(id)) throw new NotFoundException('مشتری پیدا نشد.');
    const customers = tenantModel<any>(request.tenantConnection, 'BusinessCustomer', CustomerSchema, 'customers');
    const customer = await customers.findOne({ _id: id, archivedAt: null }).lean().exec();
    if (!customer) throw new NotFoundException('مشتری پیدا نشد.');
    return customer;
  }

  async create(request: TenantRequest, input: CustomerDto) {
    const customers = tenantModel<any>(request.tenantConnection, 'BusinessCustomer', CustomerSchema, 'customers');
    const displayName = this.displayName(input);
    await customers.init();
    try {
      return await customers.create({ ...input, displayName, isActive: true });
    } catch (error) {
      if (this.isDuplicateKey(error)) throw new ConflictException('شماره تماس یا کد مشتری تکراری است.');
      throw error;
    }
  }

  async update(request: TenantRequest, id: string, input: Partial<CustomerDto>) {
    if (!isObjectIdOrHexString(id)) throw new NotFoundException('مشتری پیدا نشد.');
    const customers = tenantModel<any>(request.tenantConnection, 'BusinessCustomer', CustomerSchema, 'customers');
    const customer = await customers.findOne({ _id: id, archivedAt: null }).exec();
    if (!customer) throw new NotFoundException('مشتری پیدا نشد.');
    const merged = { ...customer.toObject(), ...input };
    if (input.type === 'company' && !merged.companyName) throw new BadRequestException('نام شرکت الزامی است.');
    if (input.type === 'person' && !merged.firstName && !merged.lastName) throw new BadRequestException('نام یا نام خانوادگی الزامی است.');
    const changes = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined));
    customer.set({ ...changes, displayName: this.displayName(merged) });
    try {
      return await customer.save();
    } catch (error) {
      if (this.isDuplicateKey(error)) throw new ConflictException('شماره تماس یا کد مشتری تکراری است.');
      throw error;
    }
  }

  async archive(request: TenantRequest, id: string) {
    if (!isObjectIdOrHexString(id)) throw new NotFoundException('مشتری پیدا نشد.');
    const customers = tenantModel<any>(request.tenantConnection, 'BusinessCustomer', CustomerSchema, 'customers');
    const invoices = request.tenantConnection.collection('invoices');
    const customer = await customers.findOne({ _id: id, archivedAt: null }).exec();
    if (!customer) throw new NotFoundException('مشتری پیدا نشد.');
    if (await invoices.countDocuments({ customerId: customer._id, status: { $in: ['issued', 'partially_paid', 'paid', 'issuing'] } })) {
      throw new ConflictException('مشتری دارای فاکتور ثبت‌شده است؛ فقط می‌توانید او را غیرفعال کنید.');
    }
    customer.isActive = false;
    customer.archivedAt = new Date();
    await customer.save();
    return { success: true };
  }

  private displayName(input: Partial<CustomerDto> & { companyName?: string }) {
    if (input.type === 'company') {
      if (!input.companyName?.trim()) throw new BadRequestException('نام شرکت الزامی است.');
      return input.companyName.trim();
    }
    const name = [input.firstName, input.lastName].filter(Boolean).join(' ').trim();
    if (!name) throw new BadRequestException('نام یا نام خانوادگی الزامی است.');
    return name;
  }

  private isDuplicateKey(error: unknown) {
    return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
  }
}
