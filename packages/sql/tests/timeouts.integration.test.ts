import "../../../backend/tests/setup";
import { expect, test } from "bun:test";

test("a query past DATABASE_STATEMENT_TIMEOUT_MS is cancelled and the pool stays usable", async () => {
	const child = Bun.spawn(
		[
			"bun",
			"-e",
			`const { closeDatabase, queryRaw } = await import("./src");
			const error = await queryRaw("select pg_sleep(5)").then(() => "finished", error => error.message);
			const [row] = await queryRaw("select 1 as ok");
			console.log(JSON.stringify({ error, ok: row.ok }));
			await closeDatabase();`,
		],
		{
			cwd: `${import.meta.dir}/..`,
			env: { ...process.env, DATABASE_STATEMENT_TIMEOUT_MS: "200" },
			stderr: "inherit",
			stdout: "pipe",
		},
	);
	const result = JSON.parse((await new Response(child.stdout).text()).trim().split("\n").at(-1)!);
	expect(result).toEqual({ error: "canceling statement due to statement timeout", ok: 1 });
});
