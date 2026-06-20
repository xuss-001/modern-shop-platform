import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable("refunds", (table) => {
    table
      .enu("order_sync_status", ["synced", "pending", "failed"])
      .defaultTo("synced")
      .notNullable();
    table.integer("sync_retry_count").defaultTo(0).notNullable();
    table.timestamp("sync_failed_at").nullable();
    table.string("sync_error_message").nullable();
  });

  await knex.raw(`
    CREATE INDEX idx_refunds_order_sync_status ON refunds (order_sync_status)
    WHERE order_sync_status = 'failed'
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(
    `DROP INDEX IF EXISTS idx_refunds_order_sync_status`
  );

  await knex.schema.alterTable("refunds", (table) => {
    table.dropColumn("order_sync_status");
    table.dropColumn("sync_retry_count");
    table.dropColumn("sync_failed_at");
    table.dropColumn("sync_error_message");
  });
}
