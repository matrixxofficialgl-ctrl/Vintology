import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx --conditions=react-server prisma/seed.ts",
  },
  datasource: {
    // Fallback placeholder so `prisma generate` (postinstall, CI) works
    // without DATABASE_URL; it makes no connection. Real migrate/seed
    // runs must set DATABASE_URL and will fail to connect otherwise.
    url: process.env.DATABASE_URL ?? "postgresql://placeholder:placeholder@localhost:5432/placeholder",
  },
});
