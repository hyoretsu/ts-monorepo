import { expect, test } from "@playwright/test";

const url = "/tests/browser/fixtures/overlay-dismissal.html";
test.beforeEach(async ({ page }) => {
	await page.goto(url, { waitUntil: "domcontentloaded" });
});

test("a dialog opened from a popover closes the popover and stays open", async ({ page }) => {
	await page.getByRole("button", { exact: true, name: "Open popover" }).click();
	await page.getByRole("button", { name: "Open record from popover" }).click();
	const dialog = page.getByRole("dialog", { name: "Record" });
	await expect(dialog).toBeVisible();
	await expect(page.getByText("Popover content")).toHaveCount(0);
	await expect(dialog).toBeVisible();
});

test("a dialog opened over a tooltip closes the tooltip", async ({ page }) => {
	await page.getByRole("button", { name: "Hinted" }).focus();
	await expect(page.getByRole("tooltip", { name: "Hint" })).toBeVisible();
	await page.keyboard.press("o");
	await expect(page.getByRole("dialog", { name: "Record" })).toBeVisible();
	await expect(page.locator('[data-slot="tooltip-content"]')).toHaveCount(0);
});

test("Back closes the dialog together with the popover open inside it", async ({ page }) => {
	await page.getByRole("button", { exact: true, name: "Open popover" }).click();
	await page.getByRole("button", { name: "Open record from popover" }).click();
	await page.getByRole("button", { name: "Record options" }).click();
	await expect(page.getByText("Record popover")).toBeVisible();
	await page.goBack();
	await expect(page.getByRole("dialog")).toHaveCount(0);
	await expect(page.getByText("Record popover")).toHaveCount(0);
});

test("popovers close when the route changes and open again after returning", async ({ page }) => {
	const navigate = page.getByRole("button", { name: "Navigate" });
	const open = page.getByRole("button", { exact: true, name: "Open popover" });
	await open.click();
	await expect(page.getByText("Popover content")).toBeVisible();
	await page.evaluate(() => history.pushState({}, "", "/other"));
	await expect(page.getByText("Popover content")).toHaveCount(0);
	await navigate.click();
	await open.click();
	await expect(page.getByText("Popover content")).toBeVisible();
});

test("the floating menu opens a dialog, groups actions and confirms destructive ones", async ({ page }) => {
	const menu = page.getByRole("button", { exact: true, name: "Screen actions" });
	await menu.click();
	await page.getByRole("button", { name: "New record" }).click();
	const dialog = page.getByRole("dialog", { name: "Record" });
	await expect(dialog).toBeVisible();
	await expect(page.getByRole("button", { name: "New record" })).toHaveCount(0);
	await expect(dialog).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(dialog).toHaveCount(0);

	await menu.click();
	await page.getByRole("button", { name: "Edit" }).click();
	await expect(page.getByRole("button", { name: "Rename" })).toBeVisible();
	await page.getByRole("button", { name: "Edit" }).click();
	await page.getByRole("button", { exact: true, name: "Remove" }).click();
	await expect(page.getByText("Remove permanently?")).toBeInViewport();
	await expect(page.getByText("Removed: 0")).toBeVisible();
	await page.getByRole("button", { name: "Remove permanently?" }).click();
	await expect(page.getByText("Removed: 1")).toBeVisible();
});

test("closing a dialog opened by a direct link lands on the page behind it", async ({ page }) => {
	await page.goto("about:blank");
	await page.goto(`${url}?item=1&tab=notes&filter=open`);
	const dialog = page.getByRole("dialog", { name: "Item" });
	await expect(dialog).toBeVisible();
	await dialog.getByRole("button", { name: "Close" }).click();
	await expect(dialog).toHaveCount(0);
	await expect(page).toHaveURL(/overlay-dismissal\.html\?filter=open$/);

	await page.goto(`${url}?item=1`);
	await expect(dialog).toBeVisible();
	await page.goBack();
	await expect(dialog).toHaveCount(0);
	await expect(page).toHaveURL(/overlay-dismissal\.html$/);
});

test("a dialog kept in the URL survives a reload and still closes in one step", async ({ page }) => {
	const dialog = page.getByRole("dialog", { name: "Item" });
	await page.getByRole("button", { name: "Open item" }).click();
	await expect(dialog).toBeVisible();
	await expect(page).toHaveURL(/\?item=1$/);
	await page.reload();
	await expect(dialog).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(dialog).toHaveCount(0);
	await expect(page).toHaveURL(/overlay-dismissal\.html$/);
	await page.goForward();
	await expect(page.getByRole("heading", { name: "Overlay dismissal" })).toBeVisible();
	await page.goBack();
	await expect(dialog).toHaveCount(0);
});
