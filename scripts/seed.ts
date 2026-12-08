import { getDb, runMigrations } from "../src/lib/db";
import { seedDatabase } from "../src/lib/seed";

async function main() {
  // Prefer direct non-pooled Postgres URL when applying DDL migrations
  const direct = process.env.DATABASE_URL_DIRECT?.trim();
  if (direct) {
    process.env.DATABASE_URL = direct;
  }

  const db = await getDb();
  console.log(`[db:seed] Connected to dialect=${db.dialect}`);
  await runMigrations(db);
  await seedDatabase(db);
  console.log("[db:seed] Migrations applied and seed completed idempotently.");
  await db.close();
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("[db:seed] Failed:", err);
    process.exit(1);
  });
