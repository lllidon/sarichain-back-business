import { Schema } from 'mongoose';

export const CustomerSchema = new Schema({
  customerCode: { type: String, trim: true, maxlength: 32, unique: true, sparse: true },
  type: { type: String, enum: ['person', 'company'], required: true, default: 'person' },
  displayName: { type: String, required: true, trim: true, maxlength: 180 },
  firstName: { type: String, trim: true, maxlength: 80 },
  lastName: { type: String, trim: true, maxlength: 100 },
  companyName: { type: String, trim: true, maxlength: 180 },
  phone: { type: String, trim: true, maxlength: 24 },
  mobile: { type: String, trim: true, maxlength: 24 },
  email: { type: String, trim: true, lowercase: true, maxlength: 254 },
  nationalId: { type: String, trim: true, maxlength: 20 },
  economicCode: { type: String, trim: true, maxlength: 32 },
  registrationNo: { type: String, trim: true, maxlength: 32 },
  province: { type: String, trim: true, maxlength: 100 },
  city: { type: String, trim: true, maxlength: 100 },
  address: { type: String, trim: true, maxlength: 1000 },
  postalCode: { type: String, trim: true, maxlength: 20 },
  creditLimitMinor: { type: Number, min: 0, default: 0 },
  openingBalanceMinor: { type: Number, default: 0 },
  notes: { type: String, trim: true, maxlength: 3000 },
  isActive: { type: Boolean, default: true },
  archivedAt: { type: Date, default: null },
}, { collection: 'customers', timestamps: true, strict: 'throw', optimisticConcurrency: true });

CustomerSchema.index({ phone: 1 }, { unique: true, sparse: true });
CustomerSchema.index({ mobile: 1 }, { sparse: true });
CustomerSchema.index({ displayName: 1, isActive: 1 });
CustomerSchema.index({ nationalId: 1 }, { sparse: true });
