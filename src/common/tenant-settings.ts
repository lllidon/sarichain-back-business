export interface TenantBusinessSettings extends Record<string, unknown> {
  _id: string;
  businessName?: string;
  currencyCode?: string;
  currencyScale?: number;
  taxRateBps?: number;
  storeCode?: string;
  priceTiers?: Array<{
    code: string;
    name: string;
    sort: number;
  }>;
  createdAt?: Date;
}
