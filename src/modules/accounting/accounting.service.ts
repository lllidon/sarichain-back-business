import { BadRequestException, Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { TenantRequest } from '../../common/tenant-request';

interface JournalLine {
  accountCode: string;
  accountName: string;
  debitMinor: number;
  creditMinor: number;
  customerId?: string;
  description?: string;
}

@Injectable()
export class AccountingService {
  async postInvoiceIssue(request: TenantRequest, invoice: any, cogsMinor: number) {
    const db = request.tenantConnection.db;
    if (!db) throw new Error('Tenant database is not connected.');
    const journals = db.collection('journal_entries');
    await journals.createIndex({ sourceType: 1, sourceId: 1, sourceEvent: 1 }, { unique: true });
    const sourceId = String(invoice._id);
    const existing = await journals.findOne({ sourceType: 'sales_invoice', sourceId, sourceEvent: 'issue' });
    if (existing) return existing;

    const subtotal = this.money(invoice.subtotalMinor);
    const discount = this.money(invoice.discountMinor);
    const tax = this.money(invoice.taxMinor);
    const total = this.money(invoice.totalMinor);
    const revenue = subtotal;
    if (revenue - discount + tax !== total) {
      throw new BadRequestException('جمع فاکتور با اقلام و تخفیف و مالیات مطابقت ندارد.');
    }

    const customerId = String(invoice.customerId);
    const lines: JournalLine[] = [
      { accountCode: '1200', accountName: 'حساب‌های دریافتنی', debitMinor: total, creditMinor: 0, customerId },
      { accountCode: '4100', accountName: 'فروش کالا', debitMinor: 0, creditMinor: revenue, customerId },
    ];
    if (discount > 0) lines.push({ accountCode: '5200', accountName: 'تخفیفات فروش', debitMinor: discount, creditMinor: 0, customerId });
    if (tax > 0) lines.push({ accountCode: '2100', accountName: 'مالیات پرداختنی', debitMinor: 0, creditMinor: tax, customerId });
    if (cogsMinor > 0) {
      lines.push({ accountCode: '5100', accountName: 'بهای تمام‌شده کالای فروش‌رفته', debitMinor: cogsMinor, creditMinor: 0 });
      lines.push({ accountCode: '1300', accountName: 'موجودی کالا', debitMinor: 0, creditMinor: cogsMinor });
    }

    return this.insertBalancedJournal(request, {
      sourceType: 'sales_invoice',
      sourceId,
      sourceEvent: 'issue',
      description: 'صدور فاکتور ' + invoice.number,
      customerId,
      currencyCode: invoice.currencyCode,
      lines,
    });
  }

  async postPayment(request: TenantRequest, invoice: any, payment: any) {
    const db = request.tenantConnection.db;
    if (!db) throw new Error('Tenant database is not connected.');
    const journals = db.collection('journal_entries');
    await journals.createIndex({ sourceType: 1, sourceId: 1, sourceEvent: 1 }, { unique: true });
    const sourceId = String(invoice._id) + ':' + String(payment.idempotencyKey);
    const existing = await journals.findOne({ sourceType: 'invoice_payment', sourceId, sourceEvent: 'received' });
    if (existing) return existing;

    const amount = this.money(payment.amountMinor);
    if (amount <= 0) throw new BadRequestException('مبلغ پرداخت باید بیشتر از صفر باشد.');
    return this.insertBalancedJournal(request, {
      sourceType: 'invoice_payment',
      sourceId,
      sourceEvent: 'received',
      description: 'دریافت وجه فاکتور ' + invoice.number,
      customerId: String(invoice.customerId),
      currencyCode: invoice.currencyCode,
      lines: [
        { accountCode: '1100', accountName: 'صندوق و بانک', debitMinor: amount, creditMinor: 0, customerId: String(invoice.customerId) },
        { accountCode: '1200', accountName: 'حساب‌های دریافتنی', debitMinor: 0, creditMinor: amount, customerId: String(invoice.customerId) },
      ],
    });
  }

  async accounts(request: TenantRequest) {
    const db = request.tenantConnection.db;
    if (!db) throw new Error('Tenant database is not connected.');
    return db.collection('chart_of_accounts').find({ isActive: true }).sort({ code: 1 }).toArray();
  }

  async journals(request: TenantRequest, page = 1, limit = 50) {
    const db = request.tenantConnection.db;
    if (!db) throw new Error('Tenant database is not connected.');
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(100, Math.max(1, limit));
    const collection = db.collection('journal_entries');
    const [items, total] = await Promise.all([
      collection.find({}).sort({ createdAt: -1, _id: -1 }).skip((safePage - 1) * safeLimit).limit(safeLimit).toArray(),
      collection.countDocuments({}),
    ]);
    return { items, total, page: safePage, limit: safeLimit };
  }

  async trialBalance(request: TenantRequest) {
    const db = request.tenantConnection.db;
    if (!db) throw new Error('Tenant database is not connected.');
    const rows = await db.collection('journal_entries').aggregate([
      { $unwind: '$lines' },
      { $group: {
        _id: '$lines.accountCode',
        name: { $first: '$lines.accountName' },
        debitMinor: { $sum: '$lines.debitMinor' },
        creditMinor: { $sum: '$lines.creditMinor' },
      } },
      { $sort: { _id: 1 } },
    ]).toArray();
    const totalDebit = rows.reduce((sum, row) => sum + Number(row.debitMinor), 0);
    const totalCredit = rows.reduce((sum, row) => sum + Number(row.creditMinor), 0);
    return { items: rows, totalDebitMinor: totalDebit, totalCreditMinor: totalCredit, isBalanced: totalDebit === totalCredit };
  }

  async customerBalances(request: TenantRequest) {
    const db = request.tenantConnection.db;
    if (!db) throw new Error('Tenant database is not connected.');
    return db.collection('journal_entries').aggregate([
      { $unwind: '$lines' },
      { $match: { 'lines.accountCode': '1200', 'lines.customerId': { $exists: true } } },
      { $group: {
        _id: '$lines.customerId',
        debitMinor: { $sum: '$lines.debitMinor' },
        creditMinor: { $sum: '$lines.creditMinor' },
      } },
      { $project: {
        customerId: '$_id',
        debitMinor: 1,
        creditMinor: 1,
        balanceMinor: { $subtract: ['$debitMinor', '$creditMinor'] },
        _id: 0,
      } },
      { $sort: { balanceMinor: -1 } },
    ]).toArray();
  }

  private async insertBalancedJournal(
    request: TenantRequest,
    input: {
      sourceType: string;
      sourceId: string;
      sourceEvent: string;
      description: string;
      customerId?: string;
      currencyCode: string;
      lines: JournalLine[];
    },
  ) {
    const db = request.tenantConnection.db;
    if (!db) throw new Error('Tenant database is not connected.');
    const debit = input.lines.reduce((sum, line) => sum + this.money(line.debitMinor), 0);
    const credit = input.lines.reduce((sum, line) => sum + this.money(line.creditMinor), 0);
    if (debit !== credit) throw new BadRequestException('سند حسابداری تراز نیست.');

    const collection = db.collection('journal_entries');
    await collection.createIndex({ sourceType: 1, sourceId: 1, sourceEvent: 1 }, { unique: true });
    const existing = await collection.findOne({
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      sourceEvent: input.sourceEvent,
    });
    if (existing) return existing;

    const now = new Date();
    const entry = {
      _id: new Types.ObjectId(),
      journalNumber: 'JRN-' + new Types.ObjectId().toString().slice(-10).toUpperCase(),
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      sourceEvent: input.sourceEvent,
      description: input.description,
      customerId: input.customerId,
      currencyCode: input.currencyCode,
      lines: input.lines,
      totalDebitMinor: debit,
      totalCreditMinor: credit,
      createdBy: request.actor.id,
      createdAt: now,
      updatedAt: now,
    };
    try {
      await collection.insertOne(entry);
      return entry;
    } catch (error) {
      if (this.isDuplicateKey(error)) {
        const duplicate = await collection.findOne({
          sourceType: input.sourceType,
          sourceId: input.sourceId,
          sourceEvent: input.sourceEvent,
        });
        if (duplicate) return duplicate;
      }
      throw error;
    }
  }

  private money(value: unknown): number {
    const amount = Number(value ?? 0);
    if (!Number.isSafeInteger(amount) || amount < 0) throw new BadRequestException('مبلغ مالی باید عدد صحیح نامنفی باشد.');
    return amount;
  }

  private isDuplicateKey(error: unknown) {
    return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
  }
}
