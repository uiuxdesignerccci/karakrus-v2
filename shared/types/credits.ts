export type PaymentMode = "test" | "live";

export interface CreditBundle {
  id: string;
  credits: number;
  price: number;
  fee: number | null;
  total: number | null;
  available: boolean;
  quote: string;
}

export interface CreditCatalogue {
  mode: PaymentMode;
  enabled: boolean;
  message: string;
  bundles: CreditBundle[];
}

export type PurchaseStatus =
  | "creating"
  | "pending"
  | "confirming"
  | "paid"
  | "expired"
  | "canceled"
  | "failed"
  | "review";

export interface CreditPurchase {
  id: string;
  bundleId: string;
  mode: PaymentMode;
  credits: number;
  price: number;
  fee: number;
  total: number;
  status: PurchaseStatus;
  checkoutUrl: string | null;
  created: number;
  expires: number | null;
  creditedAt: number | null;
}

export interface CreditPurchaseHistoryItem extends Omit<
  CreditPurchase,
  "checkoutUrl"
> {
  player?: { id: number; name: string; email: string };
}

export interface CreditPurchaseHistory {
  purchases: CreditPurchaseHistoryItem[];
  page: number;
  pageSize: number;
  total: number;
}
