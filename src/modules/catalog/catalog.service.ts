import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { isObjectIdOrHexString } from 'mongoose';
import { tenantModel } from '../../common/tenant-model';
import type { TenantBusinessSettings } from '../../common/tenant-settings';
import { TenantRequest } from '../../common/tenant-request';
import { CoreIntegrationService, CoreCatalogCollection } from '../core-integration/core-integration.service';
import { BusinessBrandSchema, BusinessCategorySchema, BusinessProductAttributeSchema, BusinessProductSchema } from './catalog.schemas';
import { BrandDto, CategoryDto, ProductAttributeDefinitionDto, ProductDto } from './catalog.dto';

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
    const codedItems = await Promise.all(items.map((item: any) => this.ensureCategoryCode(request, item)));
    return { items: codedItems, total, page: Math.max(1, page), limit: safeLimit };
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
      const created = await categories.create({ ...input, source: 'custom', parentId: parent?._id ?? null, level });
      return this.ensureCategoryCode(request, created.toObject());
    } catch (error) {
      if (this.isDuplicateKey(error)) throw new ConflictException('نامک این دسته‌بندی قبلاً استفاده شده است.');
      throw error;
    }
  }

  async importCoreCategory(request: TenantRequest, id: string, depth = 0): Promise<any> {
    if (!isObjectIdOrHexString(id) || depth > 2) throw new BadRequestException('شناسه یا عمق دسته‌بندی معتبر نیست.');
    const categories = tenantModel<any>(request.tenantConnection, 'BusinessCategory', BusinessCategorySchema, 'business_categories');
    const existing = await categories.findOne({ coreId: id }).lean().exec();
    if (existing) return this.ensureCategoryCode(request, existing);
    const item = await this.core.getCoreCatalogItem('categories', id) as any;
    let parentId: unknown = null;
    if (item.parentId) {
      const parent = await this.importCoreCategory(request, String(item.parentId), depth + 1);
      parentId = parent._id;
    }
    try {
      const created = await categories.create({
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
      return this.ensureCategoryCode(request, created.toObject());
    } catch (error) {
      if (this.isDuplicateKey(error)) {
        const duplicate = await categories.findOne({ coreId: id }).lean().exec();
        if (duplicate) return this.ensureCategoryCode(request, duplicate);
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


  async listAttributes(request: TenantRequest) {
    const attributes = tenantModel<any>(request.tenantConnection, 'BusinessProductAttribute', BusinessProductAttributeSchema, 'product_attribute_definitions');
    return attributes.find({ archivedAt: null }).sort({ sort: 1, name: 1 }).lean().exec();
  }

  async createAttribute(request: TenantRequest, input: ProductAttributeDefinitionDto) {
    const attributes = tenantModel<any>(request.tenantConnection, 'BusinessProductAttribute', BusinessProductAttributeSchema, 'product_attribute_definitions');
    this.assertAttributeDefinition(input);
    const code = 'attr_' + randomUUID().replace(/-/g, '').slice(0, 12);
    return attributes.create({ ...input, code, options: input.options ?? [], isSystem: false, isActive: true });
  }

  async updateAttribute(request: TenantRequest, id: string, input: Partial<ProductAttributeDefinitionDto>) {
    const attributes = tenantModel<any>(request.tenantConnection, 'BusinessProductAttribute', BusinessProductAttributeSchema, 'product_attribute_definitions');
    const attribute = await attributes.findOne({ _id: id, archivedAt: null }).exec();
    if (!attribute) throw new NotFoundException('ویژگی محصول پیدا نشد.');
    const merged = { ...attribute.toObject(), ...input };
    this.assertAttributeDefinition(merged);
    attribute.set(Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)));
    try {
      return await attribute.save();
    } catch (error) {
      if (this.isDuplicateKey(error)) throw new ConflictException('کد ویژگی تکراری است.');
      throw error;
    }
  }

  async archiveAttribute(request: TenantRequest, id: string) {
    const attributes = tenantModel<any>(request.tenantConnection, 'BusinessProductAttribute', BusinessProductAttributeSchema, 'product_attribute_definitions');
    const attribute = await attributes.findOne({ _id: id, archivedAt: null }).exec();
    if (!attribute) throw new NotFoundException('ویژگی محصول پیدا نشد.');
    attribute.isActive = false;
    attribute.archivedAt = new Date();
    await attribute.save();
    return { success: true };
  }

  private assertAttributeDefinition(input: any) {
    if (input.type === 'select' && (!Array.isArray(input.options) || !input.options.length)) {
      throw new BadRequestException('برای ویژگی از نوع انتخابی حداقل یک گزینه تعریف کنید.');
    }
    if (input.type !== 'select' && Array.isArray(input.options) && input.options.length) {
      throw new BadRequestException('گزینه‌ها فقط برای ویژگی از نوع انتخابی قابل تعریف هستند.');
    }
    if (Array.isArray(input.options)) {
      const normalized = input.options.map((value: unknown) => String(value).trim()).filter(Boolean);
      if (normalized.length !== input.options.length || new Set(normalized).size !== normalized.length) {
        throw new BadRequestException('گزینه‌های ویژگی نباید خالی یا تکراری باشند.');
      }
      input.options = normalized;
    }
  }

  private async normalizeProductAttributes(request: TenantRequest, values: any[] | undefined) {
    if (values === undefined) return undefined;
    if (!Array.isArray(values) || values.length > 50) throw new BadRequestException('حداکثر ۵۰ ویژگی برای هر محصول مجاز است.');
    const attributes = tenantModel<any>(request.tenantConnection, 'BusinessProductAttribute', BusinessProductAttributeSchema, 'product_attribute_definitions');
    const definitions = await attributes.find({ isActive: true, archivedAt: null }).lean().exec();
    const byCode = new Map(definitions.map((item: any) => [item.code, item]));
    const seen = new Set<string>();
    const normalized: any[] = [];
    for (const entry of values) {
      const code = String(entry?.code ?? '');
      if (seen.has(code)) throw new BadRequestException('یک ویژگی در مشخصات محصول تکرار شده است.');
      seen.add(code);
      const definition: any = byCode.get(code);
      if (!definition) throw new BadRequestException('یکی از ویژگی‌های انتخاب‌شده معتبر یا فعال نیست.');
      const value = entry?.value;
      if (value === undefined || value === null || value === '') continue;
      if (definition.type === 'text' && (typeof value !== 'string' || value.length > 500)) {
        throw new BadRequestException('مقدار ویژگی «' + definition.name + '» باید متن حداکثر ۵۰۰ کاراکتری باشد.');
      }
      if (definition.type === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) {
        throw new BadRequestException('مقدار ویژگی «' + definition.name + '» باید عدد معتبر باشد.');
      }
      if (definition.type === 'select' && (typeof value !== 'string' || !(definition.options ?? []).includes(value))) {
        throw new BadRequestException('مقدار ویژگی «' + definition.name + '» باید از گزینه‌های تعریف‌شده انتخاب شود.');
      }
      if (definition.type === 'boolean' && typeof value !== 'boolean') {
        throw new BadRequestException('مقدار ویژگی «' + definition.name + '» باید روشن یا خاموش باشد.');
      }
      normalized.push({ code, name: definition.name, type: definition.type, value, unit: definition.unit });
    }
    for (const definition of definitions as any[]) {
      if (definition.isRequired && !normalized.some(item => item.code === definition.code)) {
        throw new BadRequestException('تکمیل ویژگی «' + definition.name + '» الزامی است.');
      }
    }
    return normalized;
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
    await this.ensureKilogramUnit(request);
    await products.updateMany(
      { baseUnitCode: { $in: ['', null] } },
      { $set: { baseUnitCode: 'kg', updatedAt: new Date() } },
    ).exec();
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
    if (existing) {
      if (!String(existing.baseUnitCode ?? '').trim()) {
        await this.ensureKilogramUnit(request);
        await products.updateOne({ _id: existing._id }, { $set: { baseUnitCode: 'kg', updatedAt: new Date() } }).exec();
        return { ...existing, baseUnitCode: 'kg' };
      }
      return existing;
    }
    const item = await this.core.getCoreCatalogItem('products', id) as any;
    let category: any;
    if (overrides.categoryId) {
      if (!isObjectIdOrHexString(overrides.categoryId)) {
        throw new BadRequestException('شناسه دسته‌بندی انتخاب‌شده معتبر نیست.');
      }
      const categories = tenantModel<any>(request.tenantConnection, 'BusinessCategory', BusinessCategorySchema, 'business_categories');
      category = await categories.findOne({
        _id: overrides.categoryId,
        isActive: true,
        archivedAt: null,
      }).lean().exec();
      if (!category) throw new BadRequestException('دسته‌بندی انتخاب‌شده در کاتالوگ کسب‌وکار معتبر نیست.');
    } else {
      const categoryCoreId = this.referenceId(item.categoryId)
        || this.referenceId(item.category)
        || this.referenceId(item.category_id);
      if (!isObjectIdOrHexString(categoryCoreId)) {
        throw new BadRequestException('محصول مرکزی دسته‌بندی معتبر ندارد؛ یک دسته‌بندی کسب‌وکار انتخاب کنید.');
      }
      try {
        category = await this.importCoreCategory(request, categoryCoreId);
      } catch (error) {
        const status = typeof error === 'object' && error !== null && 'getStatus' in error &&
          typeof (error as { getStatus?: unknown }).getStatus === 'function'
          ? (error as { getStatus(): number }).getStatus()
          : undefined;
        if (status === 400 || status === 403 || status === 404) {
          throw new BadRequestException('دسته‌بندی مرکزی این محصول در دهات موجود نیست یا قابل استفاده نیست؛ یک دسته‌بندی کسب‌وکار انتخاب کنید.');
        }
        throw error;
      }
    }
    let brandId: string | undefined;
    const brandCoreId = this.referenceId(item.brandId) || this.referenceId(item.brand);
    if (brandCoreId && isObjectIdOrHexString(brandCoreId)) {
      const brand = await this.importCoreBrand(request, brandCoreId);
      brandId = String(brand._id);
    }
    const settings = await request.tenantConnection.collection<TenantBusinessSettings>('business_settings').findOne({ _id: 'default' });
    const data: ProductDto = {
      name: overrides.name ?? item.name,
      categoryId: String(category._id),
      brandId: overrides.brandId ?? brandId,
      baseUnitCode: overrides.baseUnitCode ?? 'kg',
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
    if (input.categoryId && String(input.categoryId) !== String(product.categoryId)) {
      throw new BadRequestException('دسته‌بندی محصول پس از ایجاد قابل تغییر نیست تا شناسه اختصاصی آن معتبر بماند.');
    }
    const normalizedInput: Partial<ProductDto> = {
      ...input,
      baseUnitCode: this.normalizeBaseUnitCode(input.baseUnitCode ?? product.baseUnitCode),
    };
    if (normalizedInput.baseUnitCode === 'kg') await this.ensureKilogramUnit(request);
    const merged = { ...product.toObject(), ...normalizedInput };
    await this.validateProductReferences(request, merged);
    const normalizedAttributes = normalizedInput.attributes === undefined
      ? undefined
      : await this.normalizeProductAttributes(request, normalizedInput.attributes);
    const updatePayload = {
      ...normalizedInput,
      ...(normalizedAttributes !== undefined ? { attributes: normalizedAttributes } : {}),
    };
    product.set(Object.fromEntries(Object.entries(updatePayload).filter(([, value]) => value !== undefined)));
    try {
      const updated = await product.save();

      return updated;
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
    const normalizedInput: ProductDto = {
      ...input,
      baseUnitCode: this.normalizeBaseUnitCode(input.baseUnitCode),
    };
    if (normalizedInput.baseUnitCode === 'kg') await this.ensureKilogramUnit(request);
    await this.validateProductReferences(request, normalizedInput);
    if (normalizedInput.prices && (normalizedInput.prices.length > 3 || new Set(normalizedInput.prices.map(price => price.tierCode)).size !== normalizedInput.prices.length)) {
      throw new BadRequestException('حداکثر سه سطح قیمت غیرتکراری مجاز است.');
    }
    const categories = tenantModel<any>(request.tenantConnection, 'BusinessCategory', BusinessCategorySchema, 'business_categories');
    const selectedCategory = await categories.findOne({ _id: normalizedInput.categoryId, isActive: true, archivedAt: null }).lean().exec();
    if (!selectedCategory) throw new BadRequestException('دسته‌بندی محصول معتبر نیست.');
    const codedCategory = await this.ensureCategoryCode(request, selectedCategory);
    const sku = await this.generateProductSku(request, codedCategory);
    const attributes = await this.normalizeProductAttributes(request, normalizedInput.attributes ?? []);
    const payload: Record<string, unknown> = {
      ...normalizedInput,
      sku,
      attributes: attributes ?? [],
      source,
      currencyCode: settings?.currencyCode ?? this.config.get<string>('BUSINESS_DEFAULT_CURRENCY', 'IRR'),
      prices: normalizedInput.prices ?? [],
      purchasePriceMinor: normalizedInput.purchasePriceMinor ?? 0,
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

  private referenceId(value: unknown): string {
    if (typeof value === 'string') return value.trim();
    if (!value || typeof value !== 'object') return '';
    const reference = value as Record<string, unknown>;
    const candidate = reference._id ?? reference.id ?? reference.$oid;
    if (typeof candidate === 'string') return candidate.trim();
    if (candidate && typeof candidate === 'object' && 'toHexString' in candidate &&
        typeof (candidate as { toHexString?: unknown }).toHexString === 'function') {
      return (candidate as { toHexString(): string }).toHexString();
    }
    if (candidate && typeof candidate === 'object' && 'toString' in candidate &&
        typeof (candidate as { toString?: unknown }).toString === 'function') {
      const result = String(candidate);
      if (result !== '[object Object]') return result;
    }
    if ('toHexString' in reference && typeof reference.toHexString === 'function') {
      return (reference.toHexString as () => string)();
    }
    const result = String(value);
    return result !== '[object Object]' ? result : '';
  }

  private normalizeBaseUnitCode(value?: unknown): string {
    return String(value ?? '').trim().toLowerCase() || 'kg';
  }

  private async ensureKilogramUnit(request: TenantRequest) {
    await request.tenantConnection.collection('units').updateOne(
      { code: 'kg' },
      {
        $set: { name: 'کیلوگرم', dimension: 'mass', isSystem: true, isActive: true },
        $setOnInsert: { code: 'kg', createdAt: new Date() },
      },
      { upsert: true },
    );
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


  private async nextSequence(request: TenantRequest, key: string, initialValue = 0): Promise<number> {
    const db = request.tenantConnection.db;
    if (!db) throw new Error('Tenant database is not connected.');
    const collection = db.collection<{ _id: string; value: number; updatedAt?: Date }>('business_sequences');
    await collection.updateOne({ _id: key }, { $max: { value: initialValue } }, { upsert: true });
    const result: any = await collection.findOneAndUpdate(
      { _id: key },
      { $inc: { value: 1 }, $set: { updatedAt: new Date() } },
      { returnDocument: 'after' },
    );
    const document = result && typeof result === 'object' && result.value && typeof result.value === 'object'
      ? result.value
      : result;
    const value = Number(document?.value);
    if (!Number.isSafeInteger(value) || value < 1) throw new BadRequestException('تولید شمارنده یکتا ناموفق بود.');
    return value;
  }

  private async ensureCategoryCode(request: TenantRequest, category: any) {
    if (/^\d{2}$/.test(String(category.code ?? ''))) return category;
    const categories = tenantModel<any>(request.tenantConnection, 'BusinessCategory', BusinessCategorySchema, 'business_categories');
    const last = await categories.findOne({ code: /^\d{2}$/ }).sort({ code: -1 }).lean().exec();
    const next = await this.nextSequence(request, 'category-code', Number(last?.code ?? 0));
    if (next > 99) throw new BadRequestException('ظرفیت کدهای دو رقمی دسته‌بندی تکمیل شده است.');
    const code = String(next).padStart(2, '0');
    await categories.collection.updateOne(
      { _id: category._id, $or: [{ code: { $exists: false } }, { code: null }] },
      { $set: { code, updatedAt: new Date() } },
    );
    const updated = await categories.findById(category._id).lean().exec();
    if (!updated?.code) throw new ConflictException('تخصیص کد دسته‌بندی هم‌زمان انجام شده است؛ دوباره تلاش کنید.');
    return updated;
  }

  private async generateProductSku(request: TenantRequest, category: any): Promise<string> {
    const products = tenantModel<any>(request.tenantConnection, 'BusinessProduct', BusinessProductSchema, 'business_products');
    const code = String(category.code ?? '');
    if (!/^\d{2}$/.test(code)) throw new BadRequestException('کد دسته‌بندی محصول معتبر نیست.');
    const pattern = new RegExp('^' + code + '\\d{4}$');
    const last = await products.findOne({ categoryId: category._id, sku: pattern }).sort({ sku: -1 }).lean().exec();
    const key = 'product:' + String(category._id);
    let next = await this.nextSequence(request, key, Number(String(last?.sku ?? '').slice(2)) || 0);
    for (let attempt = 0; attempt < 10000; attempt += 1) {
      if (next > 9999) throw new BadRequestException('ظرفیت شناسه چهاررقمی این دسته‌بندی تکمیل شده است.');
      const sku = code + String(next).padStart(4, '0');
      if (!await products.exists({ sku })) return sku;
      next = await this.nextSequence(request, key, next);
    }
    throw new ConflictException('تولید شناسه یکتای محصول ناموفق بود.');
  }

  private isDuplicateKey(error: unknown) {
    return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
  }
}
