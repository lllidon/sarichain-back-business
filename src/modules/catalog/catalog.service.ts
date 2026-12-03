import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isObjectIdOrHexString } from 'mongoose';
import { tenantModel } from '../../common/tenant-model';
import type { TenantBusinessSettings } from '../../common/tenant-settings';
import { TenantRequest } from '../../common/tenant-request';
import { CoreIntegrationService, CoreCatalogCollection } from '../core-integration/core-integration.service';
import { BusinessBrandSchema, BusinessCategorySchema, BusinessProductSchema } from './catalog.schemas';
import { BrandDto, CategoryDto, ProductDto } from './catalog.dto';

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const tiers = ['retail', 'wholesale', 'contract'];
const packageConvertibleDimensions = ['count', 'mass', 'volume', 'length', 'area'];
const areUnitDimensionsCompatible = (baseDimension: string, secondaryDimension: string) =>
  baseDimension === secondaryDimension ||
  (baseDimension === 'package' && packageConvertibleDimensions.includes(secondaryDimension)) ||
  (secondaryDimension === 'package' && packageConvertibleDimensions.includes(baseDimension));

@Injectable()
export class CatalogService {
  constructor(
    private readonly core: CoreIntegrationService,
    private readonly config: ConfigService,
  ) {}

  async listCore(collection: string, page = 1, limit = 25, search?: string) {
    if (!['products', 'categories', 'brands'].includes(collection)) throw new BadRequestException('نوع کاتالوگ معتبر نیست.');
    return this.core.listCoreCatalog(collection as CoreCatalogCollection, Math.max(1, page), Math.min(100, Math.max(1, limit)), search);
  }

  async listCategories(request: TenantRequest, page = 1, limit = 100, search?: string) {
    const categories = tenantModel<any>(request.tenantConnection, 'BusinessCategory', BusinessCategorySchema, 'business_categories');
    const safeLimit = Math.min(100, Math.max(1, limit));
    const pattern = search?.trim() ? new RegExp(escapeRegex(search.trim()), 'iu') : undefined;
    const filter = { archivedAt: null, ...(pattern && { name: pattern }) };
    const [items, total] = await Promise.all([
      categories.find(filter).sort({ level: 1, name: 1 }).skip((Math.max(1, page) - 1) * safeLimit).limit(safeLimit).lean().exec(),
      categories.countDocuments(filter).exec(),
    ]);
    return { items, total, page: Math.max(1, page), limit: safeLimit };
  }

  async createCategory(request: TenantRequest, input: CategoryDto) {
    const categories = tenantModel<any>(request.tenantConnection, 'BusinessCategory', BusinessCategorySchema, 'business_categories');
    let parent: any = null;
    if (input.parentId) {
      parent = await categories.findOne({ _id: input.parentId, archivedAt: null, isActive: true }).lean().exec();
      if (!parent) throw new BadRequestException('دسته‌بندی والد پیدا نشد.');
    }
    const level = parent ? Number(parent.level) + 1 : 1;
    if (level > 3) throw new BadRequestException('دسته‌بندی اختصاصی حداکثر دو لایه فرزند می‌تواند داشته باشد.');
    try {
      return await categories.create({ ...input, source: 'custom', parentId: parent?._id ?? null, level });
    } catch (error) {
      if (this.isDuplicateKey(error)) throw new ConflictException('نامک این دسته‌بندی قبلاً استفاده شده است.');
      throw error;
    }
  }

  async importCoreCategory(request: TenantRequest, id: string, depth = 0): Promise<any> {
    if (!isObjectIdOrHexString(id) || depth > 2) throw new BadRequestException('شناسه یا عمق دسته‌بندی معتبر نیست.');
    const categories = tenantModel<any>(request.tenantConnection, 'BusinessCategory', BusinessCategorySchema, 'business_categories');
    const existing = await categories.findOne({ coreId: id }).lean().exec();
    if (existing) return existing;
    const item = await this.core.getCoreCatalogItem('categories', id) as any;
    let parentId: unknown = null;
    if (item.parentId) {
      const parent = await this.importCoreCategory(request, String(item.parentId), depth + 1);
      parentId = parent._id;
    }
    try {
      return await categories.create({
        source: 'core',
        coreId: id,
        name: item.name,
        slug: item.slug,
        parentId,
        level: Number(item.level ?? 1),
        imageUrl: item.imageUrl,
        thumbnailUrl: item.thumbnailUrl,
        description: item.description,
        isActive: true,
      });
    } catch (error) {
      if (this.isDuplicateKey(error)) {
        const duplicate = await categories.findOne({ coreId: id }).lean().exec();
        if (duplicate) return duplicate;
        throw new ConflictException('نامک دسته‌بندی مرکزی با یک رکورد محلی تداخل دارد.');
      }
      throw error;
    }
  }

  async updateCategory(request: TenantRequest, id: string, input: Partial<CategoryDto>) {
    const categories = tenantModel<any>(request.tenantConnection, 'BusinessCategory', BusinessCategorySchema, 'business_categories');
    const category = await categories.findOne({ _id: id, archivedAt: null }).exec();
    if (!category) throw new NotFoundException('دسته‌بندی پیدا نشد.');
    if (category.source === 'core') throw new ConflictException('دسته‌بندی مرکزی دهات فقط از هسته به‌روزرسانی می‌شود.');
    if (input.parentId !== undefined && String(input.parentId ?? '') !== String(category.parentId ?? '')) {
      throw new BadRequestException('انتقال دسته‌بندی پس از ایجاد، برای حفظ ساختار درختی مجاز نیست.');
    }
    category.set(Object.fromEntries(Object.entries(input).filter(([key, value]) => key !== 'parentId' && value !== undefined)));
    try {
      return await category.save();
    } catch (error) {
      if (this.isDuplicateKey(error)) throw new ConflictException('نامک دسته‌بندی تکراری است.');
      throw error;
    }
  }

  async archiveCategory(request: TenantRequest, id: string) {
    const categories = tenantModel<any>(request.tenantConnection, 'BusinessCategory', BusinessCategorySchema, 'business_categories');
    const products = tenantModel<any>(request.tenantConnection, 'BusinessProduct', BusinessProductSchema, 'business_products');
    const category = await categories.findOne({ _id: id, archivedAt: null }).exec();
    if (!category) throw new NotFoundException('دسته‌بندی پیدا نشد.');
    if (await categories.exists({ parentId: category._id, archivedAt: null })) throw new ConflictException('ابتدا زیر‌دسته‌ها را غیرفعال کنید.');
    if (await products.exists({ categoryId: category._id, archivedAt: null })) throw new ConflictException('این دسته‌بندی به محصول متصل است.');
    category.isActive = false;
    category.archivedAt = new Date();
    await category.save();
    return { success: true };
  }

  async listBrands(request: TenantRequest, page = 1, limit = 100, search?: string) {
    const brands = tenantModel<any>(request.tenantConnection, 'BusinessBrand', BusinessBrandSchema, 'business_brands');
    const safeLimit = Math.min(100, Math.max(1, limit));
    const pattern = search?.trim() ? new RegExp(escapeRegex(search.trim()), 'iu') : undefined;
    const filter = { archivedAt: null, ...(pattern && { name: pattern }) };
    const [items, total] = await Promise.all([
      brands.find(filter).sort({ name: 1 }).skip((Math.max(1, page) - 1) * safeLimit).limit(safeLimit).lean().exec(),
      brands.countDocuments(filter).exec(),
    ]);
    return { items, total, page: Math.max(1, page), limit: safeLimit };
  }

  async createBrand(request: TenantRequest, input: BrandDto) {
    const brands = tenantModel<any>(request.tenantConnection, 'BusinessBrand', BusinessBrandSchema, 'business_brands');
    try {
      return await brands.create({ ...input, source: 'custom' });
    } catch (error) {
      if (this.isDuplicateKey(error)) throw new ConflictException('نامک برند تکراری است.');
      throw error;
    }
  }

  async importCoreBrand(request: TenantRequest, id: string) {
    if (!isObjectIdOrHexString(id)) throw new BadRequestException('شناسه برند معتبر نیست.');
    const brands = tenantModel<any>(request.tenantConnection, 'BusinessBrand', BusinessBrandSchema, 'business_brands');
    const existing = await brands.findOne({ coreId: id }).lean().exec();
    if (existing) return existing;
    const item = await this.core.getCoreCatalogItem('brands', id) as any;
    try {
      return await brands.create({
        source: 'core', coreId: id, name: item.name, slug: item.slug,
        imageUrl: item.imageUrl, thumbnailUrl: item.thumbnailUrl,
        description: item.description, isActive: true,
      });
    } catch (error) {
      if (this.isDuplicateKey(error)) throw new ConflictException('نامک برند مرکزی با یک برند محلی تداخل دارد.');
      throw error;
    }
  }

  async updateBrand(request: TenantRequest, id: string, input: Partial<BrandDto>) {
    const brands = tenantModel<any>(request.tenantConnection, 'BusinessBrand', BusinessBrandSchema, 'business_brands');
    const brand = await brands.findOne({ _id: id, archivedAt: null }).exec();
    if (!brand) throw new NotFoundException('برند پیدا نشد.');
    if (brand.source === 'core') throw new ConflictException('برند مرکزی دهات فقط از هسته به‌روزرسانی می‌شود.');
    brand.set(Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)));
    try {
      return await brand.save();
    } catch (error) {
      if (this.isDuplicateKey(error)) throw new ConflictException('نامک برند تکراری است.');
      throw error;
    }
  }

  async archiveBrand(request: TenantRequest, id: string) {
    const brands = tenantModel<any>(request.tenantConnection, 'BusinessBrand', BusinessBrandSchema, 'business_brands');
    const products = tenantModel<any>(request.tenantConnection, 'BusinessProduct', BusinessProductSchema, 'business_products');
    const brand = await brands.findOne({ _id: id, archivedAt: null }).exec();
    if (!brand) throw new NotFoundException('برند پیدا نشد.');
    if (await products.exists({ brandId: brand._id, archivedAt: null })) throw new ConflictException('این برند به محصول متصل است.');
    brand.isActive = false;
    brand.archivedAt = new Date();
    await brand.save();
    return { success: true };
  }

  async listProducts(request: TenantRequest, page = 1, limit = 25, search?: string, categoryId?: string, brandId?: string) {
    const products = tenantModel<any>(request.tenantConnection, 'BusinessProduct', BusinessProductSchema, 'business_products');
    tenantModel<any>(request.tenantConnection, 'BusinessCategory', BusinessCategorySchema, 'business_categories');
    tenantModel<any>(request.tenantConnection, 'BusinessBrand', BusinessBrandSchema, 'business_brands');
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(100, Math.max(1, limit));
    const pattern = search?.trim() ? new RegExp(escapeRegex(search.trim()), 'iu') : undefined;
    const filter = {
      archivedAt: null,
      isActive: true,
      ...(categoryId && { categoryId }),
      ...(brandId && { brandId }),
      ...(pattern && { $or: [{ name: pattern }, { sku: pattern }, { barcode: pattern }] }),
    };
    const [items, total] = await Promise.all([
      products.find(filter).populate('categoryId', 'name slug source').populate('brandId', 'name slug source')
        .sort({ name: 1, _id: 1 }).skip((safePage - 1) * safeLimit).limit(safeLimit).lean().exec(),
      products.countDocuments(filter).exec(),
    ]);
    return { items, total, page: safePage, limit: safeLimit };
  }

  async createProduct(request: TenantRequest, input: ProductDto) {
    return this.saveProduct(request, input, 'custom');
  }

  async importCoreProduct(request: TenantRequest, id: string, overrides: Partial<ProductDto> = {}) {
    if (!isObjectIdOrHexString(id)) throw new BadRequestException('شناسه محصول دهات معتبر نیست.');
    const products = tenantModel<any>(request.tenantConnection, 'BusinessProduct', BusinessProductSchema, 'business_products');
    const existing = await products.findOne({ coreProductId: id }).lean().exec();
    if (existing) return existing;
    const item = await this.core.getCoreCatalogItem('products', id) as any;
    const categoryCoreId = String(item.categoryId?._id ?? item.categoryId ?? '');
    if (!categoryCoreId) throw new BadRequestException('محصول مرکزی دسته‌بندی معتبر ندارد.');
    const category = await this.importCoreCategory(request, categoryCoreId);
    let brandId: string | undefined;
    const brandCoreId = item.brandId?._id ?? item.brandId;
    if (brandCoreId) {
      const brand = await this.importCoreBrand(request, String(brandCoreId));
      brandId = String(brand._id);
    }
    const settings = await request.tenantConnection.collection<TenantBusinessSettings>('business_settings').findOne({ _id: 'default' });
    const data: ProductDto = {
      name: overrides.name ?? item.name,
      sku: overrides.sku ?? item.sku,
      categoryId: String(category._id),
      brandId: overrides.brandId ?? brandId,
      baseUnitCode: overrides.baseUnitCode ?? item.saleUnit ?? 'piece',
      secondaryUnitCode: overrides.secondaryUnitCode,
      secondaryToBaseNumerator: overrides.secondaryToBaseNumerator,
      secondaryToBaseDenominator: overrides.secondaryToBaseDenominator,
      barcode: overrides.barcode,
      description: overrides.description ?? item.description ?? item.shortDescription,
      imageUrl: overrides.imageUrl ?? item.imageUrl ?? item.thumbnailUrl,
      gallery: overrides.gallery ?? item.gallery ?? [],
      purchasePriceMinor: overrides.purchasePriceMinor ?? 0,
      prices: overrides.prices ?? [],
    };
    const result = await this.saveProduct(request, data, 'core', id, String(item.sku ?? ''));
    return { ...result.toObject(), importedFrom: 'دهات', currencyCode: settings?.currencyCode ?? 'IRR' };
  }

  async updateProduct(request: TenantRequest, id: string, input: Partial<ProductDto>) {
    if (!isObjectIdOrHexString(id)) throw new NotFoundException('محصول پیدا نشد.');
    const products = tenantModel<any>(request.tenantConnection, 'BusinessProduct', BusinessProductSchema, 'business_products');
    const product = await products.findOne({ _id: id, archivedAt: null }).exec();
    if (!product) throw new NotFoundException('محصول پیدا نشد.');
    const merged = { ...product.toObject(), ...input };
    await this.validateProductReferences(request, merged);
    product.set(Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)));
    try {
      return await product.save();
    } catch (error) {
      if (this.isDuplicateKey(error)) throw new ConflictException('SKU یا بارکد تکراری است.');
      throw error;
    }
  }

  async archiveProduct(request: TenantRequest, id: string) {
    const products = tenantModel<any>(request.tenantConnection, 'BusinessProduct', BusinessProductSchema, 'business_products');
    const product = await products.findOne({ _id: id, archivedAt: null }).exec();
    if (!product) throw new NotFoundException('محصول پیدا نشد.');
    const carts = request.tenantConnection.collection('carts');
    const invoices = request.tenantConnection.collection('invoices');
    const usedInCart = await carts.countDocuments({ 'items.productId': product._id, status: 'open' });
    if (usedInCart) throw new ConflictException('محصول در سبد خرید باز استفاده شده است.');
    if (await invoices.countDocuments({ 'items.productId': product._id, status: { $in: ['issued', 'partially_paid', 'paid', 'issuing'] } })) {
      product.isActive = false;
      product.archivedAt = new Date();
      await product.save();
      return { success: true, archived: true };
    }
    product.isActive = false;
    product.archivedAt = new Date();
    await product.save();
    return { success: true, archived: true };
  }

  private async saveProduct(request: TenantRequest, input: ProductDto, source: 'core' | 'custom', coreProductId?: string, coreSku?: string) {
    const products = tenantModel<any>(request.tenantConnection, 'BusinessProduct', BusinessProductSchema, 'business_products');
    const settings = await request.tenantConnection.collection<TenantBusinessSettings>('business_settings').findOne({ _id: 'default' });
    await this.validateProductReferences(request, input);
    if (input.prices && (input.prices.length > 3 || new Set(input.prices.map(price => price.tierCode)).size !== input.prices.length)) {
      throw new BadRequestException('حداکثر سه سطح قیمت غیرتکراری مجاز است.');
    }
    const payload: Record<string, unknown> = {
      ...input,
      source,
      currencyCode: settings?.currencyCode ?? this.config.get<string>('BUSINESS_DEFAULT_CURRENCY', 'IRR'),
      prices: input.prices ?? [],
      purchasePriceMinor: input.purchasePriceMinor ?? 0,
    };
    if (coreProductId) {
      payload.coreProductId = coreProductId;
      payload.coreSku = coreSku;
    }
    try {
      return await products.create(payload);
    } catch (error) {
      if (this.isDuplicateKey(error)) throw new ConflictException('SKU، بارکد یا محصول مرکزی قبلاً ثبت شده است.');
      throw error;
    }
  }

  private async validateProductReferences(request: TenantRequest, input: any) {
    const categories = tenantModel<any>(request.tenantConnection, 'BusinessCategory', BusinessCategorySchema, 'business_categories');
    const brands = tenantModel<any>(request.tenantConnection, 'BusinessBrand', BusinessBrandSchema, 'business_brands');
    const category = await categories.findOne({ _id: input.categoryId, isActive: true, archivedAt: null }).lean().exec();
    if (!category) throw new BadRequestException('دسته‌بندی محصول معتبر نیست.');
    if (input.brandId) {
      const brand = await brands.findOne({ _id: input.brandId, isActive: true, archivedAt: null }).lean().exec();
      if (!brand) throw new BadRequestException('برند محصول معتبر نیست.');
    }
    const unitCodes = [input.baseUnitCode, input.secondaryUnitCode].filter(Boolean);
    const units = await request.tenantConnection.collection('units').find({ code: { $in: unitCodes }, isActive: true }).toArray();
    if (units.length !== unitCodes.length) throw new BadRequestException('واحد کالا معتبر نیست.');
    if (input.secondaryUnitCode) {
      if (input.secondaryUnitCode === input.baseUnitCode) throw new BadRequestException('واحد اصلی و واحد دوم باید متفاوت باشند.');
      const base = units.find(unit => unit.code === input.baseUnitCode);
      const secondary = units.find(unit => unit.code === input.secondaryUnitCode);
      if (!base || !secondary || !areUnitDimensionsCompatible(base.dimension, secondary.dimension)) {
        throw new BadRequestException('واحدهای انتخاب‌شده قابل تبدیل به یکدیگر نیستند. واحدهای هم‌بُعد یا واحد بسته‌بندی با نسبت مخصوص همان محصول قابل استفاده‌اند.');
      }
      if (!Number.isSafeInteger(input.secondaryToBaseNumerator) || input.secondaryToBaseNumerator < 1 ||
          !Number.isSafeInteger(input.secondaryToBaseDenominator) || input.secondaryToBaseDenominator < 1) {
        throw new BadRequestException('نسبت تبدیل واحد دوم معتبر نیست.');
      }
    }
  }

  private isDuplicateKey(error: unknown) {
    return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
  }
}
