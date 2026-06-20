import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("stripe_sessions", (table) => {
    table.uuid("_id").primary();
    table.string("session_id").notNullable().unique();
    table
      .uuid("user_id")
      .notNullable()
      .references("_id")
      .inTable("users")
      .onDelete("CASCADE");
    table.string("idempotency_key").notNullable();
    table
      .enu("status", ["pending", "completed", "expired", "failed", "cancelled"])
      .defaultTo("pending");
    table.timestamp("expires_at").notNullable();
    table.timestamps(true, true);

    table.index("session_id", "idx_stripe_sessions_session_id");
    table.index("user_id", "idx_stripe_sessions_user_id");
    table.index("status", "idx_stripe_sessions_status");
    table.index(["status", "expires_at"], "idx_stripe_sessions_status_expires");
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("stripe_sessions");
}
