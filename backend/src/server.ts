import { mkdir } from "node:fs/promises";
import { BrandingController } from "./modules/branding/infra/elysia/BrandingController";
import { ExampleController } from "./modules/example/infra";
import { VariantController } from "./modules/variants/infra/elysia/VariantController";
import { app } from "./shared/infra/elysia";

await mkdir(process.env.STATIC_DIR!, { recursive: true });

export const server = app.use([ExampleController, VariantController, BrandingController]);
