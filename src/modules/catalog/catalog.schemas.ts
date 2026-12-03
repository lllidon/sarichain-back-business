import { Schema } from 'mongoose';

export const BusinessCategorySchema = new Schema({
  source: { type: String, enum: ['core', 'custom'], required: true },
  coreId: { type: String },
  name: { type: String, required: true, trim: true, maxlength: 160 },
  slug: { type: String, required: true, trim: true, lowercase: true, maxlength: 160 },
  code: { type: String, trim: true, match: /^\d{2}$/ },
  parentId: { type: Schema.Types.ObjectId, ref: 'BusinessCategory', default: null },
  level: { type: Number, required: true, min: 1, max: 3 },
  imageUrl: { type: String, trim: true, maxlength: 2048 },
  thumbnailUrl: { type: String, trim: true, maxlength: 2048 },
  description: { type: String, trim: true, maxlength: 3000 },
  isActive: { type: Boolean, default: true },
  archivedAt: { type: Date, default: null },
}, { collection: 'business_categories', timestamps: true, strict: 'throw', optimisticConcurrency: true });
BusinessCategorySchema.index({ source: 1, slug: 1 }, { unique: true });
BusinessCategorySchema.index({ coreId: 1 }, { unique: true, sparse: true });
BusinessCategorySchema.index({ code: 1 }, { unique: true, sparse: true });
BusinessCategorySchema.index({ parentId: 1, isActive: 1, name: 1 });


export const BusinessProductAttributeSchema = new Schema({
  code: { type: String, required: true, trim: true, lowercase: true, match: /^[a-z0-9][a-z0-9_-]*$/ },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  type: { type: String, enum: ['text', 'number', 'select', 'boolean'], required: true },
  options: { type: [String], default: [] },
  unit: { type: String, trim: true, maxlength: 30 },
  isRequired: { type: Boolean, default: false },
  isSystem: { type: Boolean, default: false },
  sort: { type: Number, default: 100 },
  isActive: { type: Boolean, default: true },
  archivedAt: { type: Date, default: null },
}, { collection: 'product_attribute_definitions', timestamps: true, strict: 'throw', optimisticConcurrency: true });
BusinessProductAttributeSchema.index({ code: 1 }, { unique: true });
BusinessProductAttributeSchema.index({ isActive: 1, sort: 1, name: 1 });

export const BusinessBrandSchema = new Schema({
  source: { type: String, enum: ['core', 'custom'], required: true },
  coreId: { type: String },
  name: { type: String, required: true, trim: true, maxlength: 160 },
  slug: { type: String, required: true, trim: true, lowercase: true, maxlength: 160 },
  imageUrl: { type: String, trim: true, maxlength: 2048 },
  thumbnailUrl: { type: String, trim: true, maxlength: 2048 },
  description: { type: String, trim: true, maxlength: 3000 },
  isActive: { type: Boolean, default: true },
  archivedAt: { type: Date, default: null },
}, { collection: 'business_brands', timestamps: true, strict: 'throw', optimisticConcurrency: true });
BusinessBrandSchema.index({ source: 1, slug: 1 }, { unique: true });
BusinessBrandSchema.index({ coreId: 1 }, { unique: true, sparse: true });

const ProductPriceSchema = new Schema({
  tierCode: { type: String, enum: ['retail', 'wholesale', 'contract'], required: true },
  amountMinor: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
}, { _id: false, strict: 'throw' });

export const BusinessProductSchema = new Schema({
  source: { type: String, enum: ['core', 'custom'], required: true },
  coreProductId: { type: String },
  coreSku: { type: String, trim: true },
  name: { type: String, required: true, trim: true, maxlength: 180 },
  sku: { type: String, required: true, trim: true, uppercase: true, maxlength: 64, match: /^[A-Z0-9][A-Z0-9._-]*$/ },
  barcode: { type: String, trim: true, maxlength: 64 },
  description: { type: String, trim: true, maxlength: 5000 },
  imageUrl: { type: String, trim: true, maxlength: 2048 },
  thumbnailUrl: { type: String, trim: true, maxlength: 2048 },
  gallery: { type: [String], default: [] },
  categoryId: { type: Schema.Types.ObjectId, ref: 'BusinessCategory', required: true },
  brandId: { type: Schema.Types.ObjectId, ref: 'BusinessBrand', default: null },
  baseUnitCode: { type: String, required: true, trim: true, lowercase: true, default: 'kg' },
  secondaryUnitCode: { type: String, trim: true, lowercase: true, default: null },
  secondaryToBaseNumerator: {
    type: Number,
    min: 1,
    validate: (value: unknown) => value == null || Number.isSafeInteger(value),
    default: null,
  },
  secondaryToBaseDenominator: {
    type: Number,
    min: 1,
    validate: (value: unknown) => value == null || Number.isSafeInteger(value),
    default: null,
  },
  purchasePriceMinor: { type: Number, min: 0, validate: Number.isSafeInteger, default: 0 },
  prices: { type: [ProductPriceSchema], default: [] },
  attributes: {
    type: [{
      code: { type: String, required: true, trim: true },
      name: { type: String, required: true, trim: true },
      type: { type: String, enum: ['text', 'number', 'select', 'boolean'], required: true },
      value: { type: Schema.Types.Mixed, required: true },
      unit: { type: String, trim: true },
    }],
    default: [],
  },
  currencyCode: { type: String, required: true, uppercase: true, match: /^[A-Z]{3}$/ },
  isActive: { type: Boolean, default: true },
  archivedAt: { type: Date, default: null },
}, { collection: 'business_products', timestamps: true, strict: 'throw', optimisticConcurrency: true });
BusinessProductSchema.index({ sku: 1 }, { unique: true });
BusinessProductSchema.index({ barcode: 1 }, { unique: true, sparse: true });
BusinessProductSchema.index({ coreProductId: 1 }, { unique: true, sparse: true });
BusinessProductSchema.index({ categoryId: 1, isActive: 1 });
BusinessProductSchema.index({ brandId: 1, isActive: 1 });
BusinessProductSchema.index({ name: 1, isActive: 1 });

BusinessProductSchema.pre('validate', function () {
  const hasSecondary = Boolean(this.secondaryUnitCode);
  if (hasSecondary && (!this.secondaryToBaseNumerator || !this.secondaryToBaseDenominator)) {
    this.invalidate('secondaryToBaseNumerator', 'ضریب تبدیل واحد دوم الزامی است.');
  }
  if (!hasSecondary && (this.secondaryToBaseNumerator != null || this.secondaryToBaseDenominator != null)) {
    this.invalidate('secondaryUnitCode', 'برای ضریب تبدیل باید واحد دوم مشخص شود.');
  }
  const tiers = (this.prices ?? []).map((price: any) => price.tierCode);
  if (new Set(tiers).size !== tiers.length || tiers.length > 3) {
    this.invalidate('prices', 'حداکثر سه سطح قیمت غیرتکراری مجاز است.');
  }
});
