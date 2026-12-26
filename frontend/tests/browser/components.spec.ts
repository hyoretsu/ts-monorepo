import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
	await page.goto("/tests/browser/fixtures/components.html");
});

test("cards of one row reserve the sections their siblings show", async ({ isMobile, page }) => {
	const totals = page.getByTestId("total");
	await expect(totals).toHaveCount(3);
	const tops = await totals.evaluateAll(items =>
		items.map(item => Math.round(item.getBoundingClientRect().top)),
	);
	expect(new Set(tops).size).toBe(isMobile ? 3 : 1);
});

test("wide tables scroll inside their own area with a visible scrollbar", async ({ page }) => {
	await page.setViewportSize({ height: 800, width: 390 });
	const table = page.getByTestId("table");
	await table.hover();
	const thumb = table.locator('[data-slot="scroll-area-thumb"]');
	await expect(thumb).toBeVisible();
	expect((await thumb.boundingBox())!.height).toBeGreaterThan(4);
	await table.locator('[data-slot="scroll-area-viewport"]').evaluate(viewport => {
		viewport.scrollLeft = viewport.scrollWidth;
	});
	await expect(page.getByText("Last column").first()).toBeInViewport();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("the color picker is translated and updates the value", async ({ page }) => {
	await page.getByRole("button", { name: "Choose a custom color" }).click();
	await expect(page.getByRole("slider", { name: "Saturation and brightness" })).toBeVisible();
	await expect(page.getByRole("slider", { name: "Hue" })).toBeVisible();
	await page.getByRole("textbox", { name: "Hexadecimal color" }).fill("#336699");
	await expect(page.getByRole("button", { name: "Choose a custom color (#336699)" })).toBeVisible();
});

test("the placeholder logo uses the app initials and the theme choice persists", async ({ page }) => {
	await expect(page.getByText("TA", { exact: true })).toBeVisible();
	const root = page.locator("html");
	await expect(root).toHaveClass("dark");
	await page.getByRole("button", { name: "Use light theme" }).click();
	await expect(root).toHaveClass("light");
	await page.reload();
	await expect(root).toHaveClass("light");
	await expect(page.getByRole("button", { name: "Use dark theme" })).toBeVisible();
});
