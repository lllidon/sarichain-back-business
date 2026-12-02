import { Schema } from 'mongoose';
import { businessRoles } from './access';

export const BusinessUserSchema = new Schema({
  coreMemberId: { type: String, trim: true },
  username: { type: String, required: true, trim: true, lowercase: true, minlength: 3, maxlength: 32, match: /^[a-z0-9][a-z0-9._-]{2,31}$/ },
  name: { type: String, required: true, trim: true, maxlength: 160 },
  phone: { type: String, trim: true, maxlength: 24 },
  email: { type: String, trim: true, lowercase: true, maxlength: 254 },
  passwordHash: { type: String, select: false },
  role: { type: String, enum: businessRoles, required: true, default: 'sales' },
  branchIds: { type: [String], default: [] },
  warehouseIds: { type: [String], default: [] },
  isActive: { type: Boolean, default: true },
  tokenVersion: { type: Number, default: 0, min: 0 },
  lastLoginAt: { type: Date },
}, { collection: 'business_users', timestamps: true, strict: 'throw', optimisticConcurrency: true });

BusinessUserSchema.index({ username: 1 }, { unique: true });
BusinessUserSchema.index({ phone: 1 }, { unique: true, sparse: true });
BusinessUserSchema.index({ coreMemberId: 1 }, { unique: true, sparse: true });

export const BusinessSessionSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, required: true, index: true },
  refreshTokenHash: { type: String, required: true, select: false },
  authMethod: { type: String, enum: ['password', 'core'], required: true },
  expiresAt: { type: Date, required: true },
  revokedAt: { type: Date, default: null },
  lastUsedAt: { type: Date },
  userAgent: { type: String, maxlength: 300 },
}, { collection: 'business_sessions', timestamps: true, strict: 'throw' });

BusinessSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
BusinessSessionSchema.index({ userId: 1, revokedAt: 1, expiresAt: 1 });
