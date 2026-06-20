import cron from "node-cron";

import logger from "./lib/logger/logs";
import type { IProductDB, IReservationDB } from "./lib/types/products.db.types";
import { connectDB } from "./server/db/db";

const knex = connectDB();

async function checkExpiredReservations() {
  const taskName = "checkExpiredReservations";
  logger.log({
    level: "info",
    message: `[CRON] ${taskName} started at ${new Date().toISOString()}`,
  });

  try {
    const affectedCount = await knex.transaction(async (trx) => {
      const expiredReservations = await trx("reservations")
        .select("product_id", "quantity")
        .where("status", "pending")
        .andWhere("expires_at", "<", trx.fn.now());

      if (expiredReservations.length === 0) {
        return 0;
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

      return expiredReservations.length;
    });

    logger.log({
      level: "info",
      message: `[CRON] ${taskName} completed: ${affectedCount} reservations cancelled`,
    });
  } catch (error) {
    logger.log({
      level: "error",
      message: `[CRON] ${taskName} failed`,
      error,
    });
  }
}

async function checkDiscountExpiration() {
  const taskName = "checkDiscountExpiration";
  logger.log({
    level: "info",
    message: `[CRON] ${taskName} started at ${new Date().toISOString()}`,
  });

  try {
    const affectedCount = await knex.transaction(async (trx) => {
      const expiredDiscounts = await trx<IProductDB>("products").where(
        "discount_expire",
        "<=",
        trx.fn.now()
      );

      if (expiredDiscounts.length === 0) {
        return 0;
      }

      await trx<IProductDB>("products")
        .where("discount_expire", "<=", trx.fn.now())
        .update({ discount: 0, discount_expire: null });

      return expiredDiscounts.length;
    });

    logger.log({
      level: "info",
      message: `[CRON] ${taskName} completed: ${affectedCount} discounts expired`,
    });
  } catch (error) {
    logger.log({
      level: "error",
      message: `[CRON] ${taskName} failed`,
      error,
    });
  }
}

async function checkStaleStripeSessions() {
  const taskName = "checkStaleStripeSessions";
  logger.log({
    level: "info",
    message: `[CRON] ${taskName} started at ${new Date().toISOString()}`,
  });

  try {
    const staleSessions = await knex("stripe_sessions")
      .select("session_id", "user_id", "status")
      .whereIn("status", ["pending", "failed"])
      .andWhere("expires_at", "<", knex.fn.now());

    if (staleSessions.length === 0) {
      logger.log({
        level: "info",
        message: `[CRON] ${taskName} completed: 0 stale sessions`,
      });
      return;
    }

    let cleanedCount = 0;
    for (const session of staleSessions) {
      try {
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
        } else {
          await knex("stripe_sessions")
            .where("session_id", session.session_id)
            .update({ status: "expired" });
        }
        cleanedCount++;
      } catch (sessionError) {
        logger.log({
          level: "error",
          message: `[CRON] ${taskName} failed for session ${session.session_id}`,
          error: sessionError,
        });
      }
    }

    logger.log({
      level: "info",
      message: `[CRON] ${taskName} completed: ${cleanedCount}/${staleSessions.length} sessions cleaned`,
    });
  } catch (error) {
    logger.log({
      level: "error",
      message: `[CRON] ${taskName} failed`,
      error,
    });
  }
}

cron.schedule("*/5 * * * *", () => {
  (async () => {
    await Promise.all([
      checkExpiredReservations(),
      checkDiscountExpiration(),
      checkStaleStripeSessions(),
    ]);
  })().catch((error) => {
    logger.log({
      level: "error",
      message: "[CRON] Unhandled error in cron job",
      error,
    });
  });
});
