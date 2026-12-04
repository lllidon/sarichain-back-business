import { Schema } from 'mongoose';

const CartItemSchema = new Schema({
  productId: { type: Schema.Types.ObjectId, required: true },
  name: { type: String, required: true },
  sku: { type: String, required: true },
  imageUrl: { type: String },
  quantity: { type: Number, required: true, min: 0.000001 },
  unitCode: { type: String, required: true },
  baseUnitCode: { type: String, required: true },
  baseQuantity: { type: Number, required: true, min: 0.000001 },
  conversionNumerator: { type: Number, required: true },
  conversionDenominator: { type: Number, required: true },
  priceTierCode: { type: String, enum: ['retail', 'wholesale', 'contract'], required: true },
  unitPriceMinor: { type: Number, required: true, min: 0 },
  grossMinor: { type: Number, required: true, min: 0 },
  discountMinor: { type: Number, required: true, min: 0, default: 0 },
  taxRateBps: { type: Number, required: true, min: 0, max: 2000, default: 0 },
  taxMinor: { type: Number, required: true, min: 0, default: 0 },
  totalMinor: { type: Number, required: true, min: 0 },
  currencyCode: { type: String, required: true, uppercase: true },
}, { _id: true, strict: 'throw' });

export const CartSchema = new Schema({
  customerId: { type: Schema.Types.ObjectId, required: true, index: true },
  warehouseId: { type: Schema.Types.ObjectId, required: true },
  status: { type: String, enum: ['open', 'converted'], required: true, default: 'open' },
  taxRateBps: { type: Number, min: 0, max: 2000 },
  items: { type: [CartItemSchema], default: [] },
  subtotalMinor: { type: Number, default: 0 },
  discountMinor: { type: Number, default: 0 },
  taxMinor: { type: Number, default: 0 },
  totalMinor: { type: Number, default: 0 },
  currencyCode: { type: String, required: true, uppercase: true },
  createdBy: { type: String, required: true },
  convertedAt: { type: Date },
  invoiceId: { type: Schema.Types.ObjectId },
}, { collection: 'carts', timestamps: true, strict: 'throw', optimisticConcurrency: true });
CartSchema.index({ customerId: 1, status: 1 }, { unique: true, partialFilterExpression: { status: 'open' } });

const InvoiceItemSchema = new Schema({
  productId: { type: Schema.Types.ObjectId, required: true },
  warehouseId: { type: Schema.Types.ObjectId },
  name: { type: String, required: true },
  sku: { type: String, required: true },
  imageUrl: { type: String },
  quantity: { type: Number, required: true },
  unitCode: { type: String, required: true },
  baseUnitCode: { type: String, required: true },
  baseQuantity: { type: Number, required: true },
  conversionNumerator: { type: Number, required: true },
  conversionDenominator: { type: Number, required: true },
  priceTierCode: { type: String, enum: ['retail', 'wholesale', 'contract'], required: true },
  unitPriceMinor: { type: Number, required: true },
  grossMinor: { type: Number, required: true },
  discountMinor: { type: Number, required: true },
  taxRateBps: { type: Number, required: true, min: 0, max: 2000 },
  taxMinor: { type: Number, required: true },
  totalMinor: { type: Number, required: true },
  currencyCode: { type: String, required: true },
}, { _id: true, strict: 'throw' });

const MarketplaceInvoiceSourceSchema = new Schema({
  provider: { type: String, enum: ['dehaat'], required: true },
  orderId: { type: String, required: true, maxlength: 80 },
  orderNumber: { type: String, required: true, maxlength: 80 },
  businessId: { type: String, required: true, maxlength: 40 },
  buyerMemberId: { type: String, maxlength: 40 },
  buyerName: { type: String, maxlength: 180 },
  buyerPhone: { type: String, maxlength: 24 },
  buyerCity: { type: String, maxlength: 100 },
  buyerProvince: { type: String, maxlength: 100 },
  paymentMethod: { type: String, enum: ['karsha'], default: 'karsha' },
  paymentStatus: { type: String, enum: ['held', 'settled', 'refunded'], default: 'held' },
  settlementStatus: { type: String, enum: ['pending', 'settled', 'refunded'], default: 'pending' },
}, { _id: false, strict: 'throw' });

const InvoicePaymentSchema = new Schema({
  idempotencyKey: { type: String, required: true, maxlength: 180 },
  amountMinor: { type: Number, required: true, min: 1 },
  method: { type: String, enum: ['cash', 'bank_transfer', 'card', 'cheque', 'other'], required: true },
  reference: { type: String, maxlength: 120 },
  receivedAt: { type: Date, required: true },
  receivedBy: { type: String, required: true },
}, { _id: true, strict: 'throw' });

export const InvoiceSchema = new Schema({
  number: { type: String, required: true, unique: true },
  idempotencyKey: { type: String, sparse: true, unique: true },
  sourceCartId: { type: Schema.Types.ObjectId, sparse: true, unique: true },
  marketplaceSource: { type: MarketplaceInvoiceSourceSchema },
  customerId: { type: Schema.Types.ObjectId, required: true, index: true },
  customerSnapshot: {
    displayName: { type: String, required: true },
    phone: { type: String },
    email: { type: String },
    address: { type: String },
    nationalId: { type: String },
    economicCode: { type: String },
  },
  warehouseId: { type: Schema.Types.ObjectId, required: true },
  status: { type: String, enum: ['draft', 'issuing', 'issued', 'partially_paid', 'paid', 'void'], required: true, default: 'draft' },
  items: { type: [InvoiceItemSchema], default: [] },
  subtotalMinor: { type: Number, required: true, min: 0 },
  discountMinor: { type: Number, required: true, min: 0 },
  taxMinor: { type: Number, required: true, min: 0 },
  taxRateBps: { type: Number, min: 0, max: 2000 },
  totalMinor: { type: Number, required: true, min: 0 },
  paidMinor: { type: Number, required: true, default: 0, min: 0 },
  dueMinor: { type: Number, required: true, min: 0 },
  cogsMinor: { type: Number, default: 0, min: 0 },
  currencyCode: { type: String, required: true, uppercase: true },
  issueAttemptId: { type: String },
  createdBy: { type: String, required: true },
  issuedBy: { type: String },
  issuedAt: { type: Date },
  payments: { type: [InvoicePaymentSchema], default: [] },
  voidedAt: { type: Date },
  notes: { type: String, maxlength: 2000 },
}, { collection: 'invoices', timestamps: true, strict: 'throw', optimisticConcurrency: true });
InvoiceSchema.index({ status: 1, createdAt: -1 });
InvoiceSchema.index({ customerId: 1, createdAt: -1 });
InvoiceSchema.index({ 'marketplaceSource.orderId': 1 }, { unique: true, sparse: true });
