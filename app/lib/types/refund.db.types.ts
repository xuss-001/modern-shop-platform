export type RefundOrderSyncStatus = "synced" | "pending" | "failed";

export interface IRefundDB {
  _id: string;
  user_id: string;
  status: "pending" | "approved" | "rejected";
  issue: string;
  reason: string;
  invoice_id: string;
  amount: number;
  order_sync_status: RefundOrderSyncStatus;
  sync_retry_count: number;
  sync_failed_at: Date | null;
  sync_error_message: string | null;
  created_at: Date;
  updated_at: Date;
}
