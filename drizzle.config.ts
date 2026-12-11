import { defineConfig } from "drizzle-kit";

// Migrasi dihasilkan ke migrations/ lalu diterapkan Wrangler ke D1
// (lokal: `pnpm db:migrate:local`, remote: `pnpm db:migrate:remote`).
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/lib/db/schema.ts",
  out: "./migrations",
});
