import path from "node:path";
import { config } from "dotenv";
import { defineConfig } from "prisma/config";

// Single .env lives at the repo root, shared by web and api.
config({ path: path.resolve(import.meta.dirname, "../../.env") });

export default defineConfig({
  schema: "prisma/schema.prisma",
});
