import Elysia from "elysia";
import { GlobalPlugin } from "@/shared/infra/elysia/global";
import { BrandingReturn } from "../../dtos";
import { GetBranding } from "../../useCases/GetBranding";

export const BrandingController = new Elysia({ detail: { tags: ["Branding"] }, prefix: "/branding" })
	.use(GlobalPlugin)
	.resolve(({ db }) => ({
		branding: new GetBranding(db),
	}))
	.get("/", ({ branding }) => branding.execute(), {
		response: { 200: BrandingReturn },
	});
