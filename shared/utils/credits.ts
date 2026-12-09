import type { PurchaseStatus } from "../types/credits";

export const CREDIT_BUNDLES = [100, 500, 1000, 5000, 10000, 50000] as const;

export const PURCHASE_STATUS_LABELS: Record<PurchaseStatus, string> = {
  creating: "Preparing checkout",
  pending: "Awaiting payment",
  confirming: "Confirming payment",
  paid: "Paid",
  expired: "Checkout expired",
  canceled: "Checkout canceled",
  failed: "Checkout unavailable",
  review: "Payment needs review",
};
