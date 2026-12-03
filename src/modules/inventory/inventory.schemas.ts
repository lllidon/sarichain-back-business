import { Schema } from 'mongoose';

const WarehouseLocationSchema = new Schema({
  type: { type: String, enum: ['Point'], required: true, default: 'Point' },
  coordinates: {
    type: [Number],
    required: true,
    validate: {
      validator: (value: number[]) =>
        Array.isArray(value) && value.length === 2 &&
        Number.isFinite(value[0]) && value[0] >= -180 && value[0] <= 180 &&
        Number.isFinite(value[1]) && value[1] >= -90 && value[1] <= 90,
      message: 'مختصات جغرافیایی انبار معتبر نیست.',
    },
  },
}, { _id: false, strict: 'throw' });

export const WarehouseSchema = new Schema({
  code: { type: String, required: true, trim: true, uppercase: true, maxlength: 24, match: /^[A-Z0-9][A-Z0-9_-]*$/ },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  address: { type: String, trim: true, maxlength: 1000 },
  province: { type: String, trim: true, maxlength: 100 },
  provinceCode: { type: String, trim: true, maxlength: 10, match: /^\\d{1,10}$/ },
  city: { type: String, trim: true, maxlength: 100 },
  cityCode: { type: String, trim: true, maxlength: 10, match: /^\\d{1,10}$/ },
  location: { type: WarehouseLocationSchema, default: undefined },
  description: { type: String, trim: true, maxlength: 1000 },
  isDefault: { type: Boolean, default: false },
  isActive: { type: Boolean, default: true },
  archivedAt: { type: Date, default: null },
}, { collection: 'warehouses', timestamps: true, strict: 'throw', optimisticConcurrency: true });
WarehouseSchema.index({ code: 1 }, { unique: true });
WarehouseSchema.index({ location: '2dsphere' });

export const InventoryBalanceSchema = new Schema({
  productId: { type: Schema.Types.ObjectId, required: true },
  warehouseId: { type: Schema.Types.ObjectId, required: true },
  quantityBase: { type: Number, required: true, default: 0 },
  averageCostMinor: { type: Number, required: true, default: 0 },
  version: { type: Number, required: true, default: 0 },
  lockToken: { type: String },
  lockExpiresAt: { type: Date },
}, { collection: 'inventory_balances', timestamps: true, strict: 'throw' });
InventoryBalanceSchema.index({ productId: 1, warehouseId: 1 }, { unique: true });
InventoryBalanceSchema.index({ warehouseId: 1, quantityBase: 1 });

export const InventoryMovementSchema = new Schema({
  productId: { type: Schema.Types.ObjectId, required: true, index: true },
  warehouseId: { type: Schema.Types.ObjectId, required: true, index: true },
  type: { type: String, enum: ['opening', 'receipt', 'adjustment', 'sale', 'return', 'transfer_in', 'transfer_out', 'reversal'], required: true },
  quantityDeltaBase: { type: Number, required: true },
  unitCostMinor: { type: Number, min: 0, default: 0 },
  idempotencyKey: { type: String, required: true, maxlength: 180 },
  beforeVersion: { type: Number, required: true },
  afterVersion: { type: Number, required: true },
  status: { type: String, enum: ['pending', 'applied'], default: 'pending', required: true },
  referenceType: { type: String, maxlength: 40 },
  referenceId: { type: String, maxlength: 80 },
  actorId: { type: String, required: true },
  reason: { type: String, trim: true, maxlength: 500 },
}, { collection: 'inventory_movements', timestamps: true, strict: 'throw' });
InventoryMovementSchema.index({ idempotencyKey: 1 }, { unique: true });
InventoryMovementSchema.index({ productId: 1, warehouseId: 1, createdAt: -1 });
