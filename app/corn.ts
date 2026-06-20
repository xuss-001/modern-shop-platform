import cron from "node-cron";

import logger from "./lib/logger/logs";
import type { IProductDB } from "./lib/types/products.db.types";
import { connectDB } from "./server/db/db";
import { RefundService } from "./server/services/refund.service";

const knex = connectDB();

async function checkExpiredReservations() {
  logger.log({
    level: "info",
    message: `[CRON] Checking expired reservations at ${new Date().toISOString()}`,
  });

  try {
    await knex.transaction(async (trx) => {
      const expiredReservations = await trx("reservations")
        .select("product_id", "quantity")
        .where("status", "pending")
        .andWhere("expires_at", "<", trx.fn.now());

      if (expiredReservations.length === 0) {
        return;
      }

      for (const { product_id, quantity } of expiredReservations) {
        await trx("products")
          .where("_id", product_id)
          .update({
            stock: trx.raw("stock + ?", [quantity]),
            reserved: trx.raw("reserved - ?", [quantity]),
          });
      }

      await trx("reservations")
        .where("status", "pending")
        .andWhere("expires_at", "<", trx.fn.now())
        .update({ status: "cancelled" });

      logger.log({
        level: "info",
        message: `[CRON] Restored and cancelled ${expiredReservations.length} reservations`,
      });
    });
  } catch (error) {
    logger.error("[CRON ERROR] Failed to restore reservations:", error);
  }
}

async function checkDiscountExpiration() {
  logger.log({
    level: "info",
    message: `[CRON] Checking expired discounts at ${new Date().toISOString()}`,
  });

  try {
    await knex.transaction(async (trx) => {
      const expiredDiscounts = await trx<IProductDB>("products").where(
        "discount_expire",
        "<=",
        trx.fn.now()
      );

      if (expiredDiscounts.length === 0) {
        return;
      }

      await trx<IProductDB>("products")
        .where("discount_expire", "<=", trx.fn.now())

        .update({ discount: 0, discount_expire: null });

      logger.log({
        level: "info",
        message: `[CRON] Updated ${expiredDiscounts.length} discounts to expired`,
      });
    });
  } catch (error) {
    logger.error("[CRON ERROR] Failed to update discounts:", error);
  }
}

async function retryFailedRefundSyncs() {
  logger.log({
    level: "info",
    message: `[CRON] Checking failed refund-order syncs at ${new Date().toISOString()}`,
  });

  try {
    const refundService = new RefundService();
    const successCount = await refundService.retryFailedSyncs();

    if (successCount > 0) {
      logger.log({
        level: "info",
        message: `[CRON] Successfully retried ${successCount} refund-order syncs`,
      });
    }
  } catch (error) {
    logger.error("[CRON ERROR] Failed to retry refund-order syncs:", error);
  }
}

cron.schedule("*/5 * * * *", () => {
  (async () => {
    await Promise.all([checkExpiredReservations(), checkDiscountExpiration()]);
  })().catch((error) => {
    logger.error("[CRON ERROR] Unhandled error in cron job:", error);
  });
});

cron.schedule("*/10 * * * *", () => {
  (async () => {
    await retryFailedRefundSyncs();
  })().catch((error) => {
    logger.error("[CRON ERROR] Unhandled error in refund sync cron job:", error);
  });
});
