import cron from "node-cron";

import Stripe from "stripe";

import logger from "./lib/logger/logs";
import type { IProductDB, IReservationDB } from "./lib/types/products.db.types";
import { connectDB } from "./server/db/db";

const knex = connectDB();
const stripe = new Stripe(process.env.STRIPE_SECRET!, {
  maxNetworkRetries: 2,
  timeout: 10_000,
  typescript: true,
});

// Define the async function to handle expired reservations
async function checkExpiredReservations() {
  logger.log({
    level: "info",
    message: `[CRON] Checking expired reservations at ${new Date().toISOString()}`,
  });

  try {
    await knex.transaction(async (trx) => {
      // Find expired reservations
      const expiredReservations = await trx("reservations")
        .select("product_id", "quantity")
        .where("status", "pending")
        .andWhere("expires_at", "<", trx.fn.now());

      if (expiredReservations.length === 0) {
        return;
      }

      // Restore stock for each expired reservation
      for (const { product_id, quantity } of expiredReservations) {
        await trx("products")
          .where("_id", product_id)
          .update({
            stock: trx.raw("stock + ?", [quantity]),
            reserved: trx.raw("reserved - ?", [quantity]),
          });
      }

      // Cancel expired reservations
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
      // Find expired discounts
      const expiredDiscounts = await trx<IProductDB>("products").where(
        "discount_expire",
        "<=",
        trx.fn.now()
      );

      if (expiredDiscounts.length === 0) {
        return;
      }

      // Update status of expired discounts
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
async function checkStaleStripeSessions() {
  logger.log({
    level: "info",
    message: `[CRON] Checking stale Stripe sessions at ${new Date().toISOString()}`,
  });

  try {
    const staleSessions = await knex("stripe_sessions")
      .select("session_id", "user_id", "status")
      .whereIn("status", ["pending", "failed"])
      .andWhere("expires_at", "<", knex.fn.now());

    if (staleSessions.length === 0) {
      return;
    }

    for (const session of staleSessions) {
      try {
        try {
          await stripe.checkout.sessions.expire(session.session_id);
          logger.log({
            level: "info",
            message: `[CRON] Expired Stripe session ${session.session_id}`,
          });
        } catch (expireError: any) {
          if (expireError?.statusCode !== 404) {
            logger.error(
              `[CRON] Failed to expire Stripe session ${session.session_id}:`,
              expireError
            );
          }
        }

        if (session.status === "pending") {
          await knex.transaction(async (trx) => {
            const pendingReservations = await trx<IReservationDB>("reservations")
              .select("product_id", "quantity")
              .where("user_id", session.user_id)
              .andWhere("status", "pending");

            if (pendingReservations.length > 0) {
              for (const { product_id, quantity } of pendingReservations) {
                await trx("products")
                  .where("_id", product_id)
                  .update({
                    stock: trx.raw("stock + ?", [quantity]),
                    reserved: trx.raw("reserved - ?", [quantity]),
                  });
              }
              await trx("reservations")
                .where("user_id", session.user_id)
                .andWhere("status", "pending")
                .update({ status: "cancelled" });
            }

            await trx("stripe_sessions")
              .where("session_id", session.session_id)
              .update({ status: "expired" });
          });

          logger.log({
            level: "info",
            message: `[CRON] Cleaned up stale Stripe session ${session.session_id} for user ${session.user_id}`,
          });
        } else {
          await knex("stripe_sessions")
            .where("session_id", session.session_id)
            .update({ status: "expired" });
        }
      } catch (sessionError) {
        logger.error(
          `[CRON ERROR] Failed to clean session ${session.session_id}:`,
          sessionError
        );
      }
    }
  } catch (error) {
    logger.error("[CRON ERROR] Failed to check stale Stripe sessions:", error);
  }
}
// Schedule the cron job
cron.schedule("*/5 * * * *", () => {
  (async () => {
    await Promise.all([
      checkExpiredReservations(),
      checkDiscountExpiration(),
      checkStaleStripeSessions(),
    ]);
  })().catch((error) => {
    logger.error("[CRON ERROR] Unhandled error in cron job:", error);
  });
});
