import { expect, test } from "@playwright/test";

const user = { email: "demo@example.com", id: "user", name: "Demo" };
const session = (role: string) => ({ session: { id: "session", userId: user.id }, user: { ...user, role } });

for (const { body, name, screen, status } of [
	{ body: session("admin"), name: "administrators enter", screen: "Administration", status: 200 },
	{ body: session("user"), name: "other users go home", screen: "Home", status: 200 },
	{ body: null, name: "signed-out visitors go home", screen: "Home", status: 200 },
	{ body: {}, name: "expired sessions go home", screen: "Home", status: 401 },
	{ body: {}, name: "rate limits keep the route", screen: "Retry", status: 429 },
])
	test(`admin guard on a direct visit: ${name}`, async ({ baseURL, page }) => {
		await page.route("**/auth/get-session", route =>
			route.fulfill({
				headers: {
					"access-control-allow-credentials": "true",
					"access-control-allow-origin": baseURL!,
				},
				json: body,
				status,
			}),
		);
		await page.goto("/tests/browser/fixtures/admin-guard.html");
		await expect(page.getByRole("heading", { name: screen })).toBeVisible();
	});
