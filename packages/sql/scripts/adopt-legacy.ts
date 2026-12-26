import { resolve } from "node:path";
import { Client } from "pg";
import { signedHash } from "../src/migrate";

const workspace = resolve(import.meta.dir, "..");
/** The migration whose contract is the schema the historical Prisma 7 SQL (`src/migrations`) creates. */
const legacyMigration = "20261101T2042_preserve_legacy_storage";
const legacyContract = async (): Promise<string> =>
	(await Bun.file(resolve(workspace, "migrations/app", legacyMigration, "migration.json")).json()).to;

/** Deliberately no operator/shared-database mode. Authorization for that is a separate procedure. */
export function assertDisposableLegacyDatabase(url: string, namespace: string | undefined) {
	const target = new URL(url);
	if (
		!namespace ||
		!/^template_test_[a-f0-9]{32}$/.test(namespace) ||
		!/^postgres(ql)?:$/.test(target.protocol) ||
		!["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) ||
		decodeURIComponent(target.pathname.slice(1)) !== `${namespace}_legacy` ||
		target.searchParams.size !== 0
	)
		throw new Error(
			"Legacy adoption requires an explicit runner-owned disposable legacy database URL and namespace",
		);
}

export async function prismaCommand(url: string, args: string[]) {
	const child = Bun.spawn(["bunx", "--bun", "--no-install", "prisma", ...args, "--db", url], {
		cwd: workspace,
		env: { ...process.env, DATABASE_URL: url },
		stderr: "pipe",
		stdout: "pipe",
		timeout: 120000,
	});
	const [stdout, stderr, code] = await Promise.all([
		new Response(child.stdout).text(),
		new Response(child.stderr).text(),
		child.exited,
	]);
	return { code, output: `${stdout}${stderr}` };
}

/** No SQL repair, migration replay, marker spoofing, or schema normalization is performed here. */
export async function adoptLegacy(url: string, namespace: string | undefined) {
	assertDisposableLegacyDatabase(url, namespace);
	const db = new Client({ connectionString: url });
	await db.connect();
	try {
		// Serialize cooperating adopters for the whole verification/signing window.
		await db.query("SELECT pg_advisory_lock(724182091)");
		const tables = await db.query<{ tablename: string }>(
			`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`,
		);
		const names = tables.rows.map(row => row.tablename);
		for (const name of [
			"user",
			"session",
			"account",
			"verification",
			"Example",
			"OutboxEvent",
			"ProcessedMessage",
			"Variant",
		])
			if (!names.includes(name)) throw new Error(`Missing legacy table: ${name}`);
		const snapshot = async () => {
			const rows = [];
			for (const name of names) {
				const quoted = `"${name.replaceAll('"', '""')}"`;
				const result = await db.query(
					`SELECT to_jsonb(t)::text AS row FROM ${quoted} t ORDER BY to_jsonb(t)::text`,
				);
				rows.push([name, result.rows]);
			}
			return JSON.stringify(rows);
		};
		const before = await snapshot();
		// Signing an older contract again would hide the migrations applied since.
		const signed = await signedHash(url);
		if (signed && signed !== (await legacyContract()))
			throw new Error("Database already migrated past the legacy contract");
		// `db sign` verifies the live schema against that contract first and signs nothing on a mismatch.
		const result = await prismaCommand(url, ["db", "sign", "--no-advance-ref", legacyMigration]);
		if (result.code !== 0) throw new Error(`Legacy schema verification failed: ${result.output}`);
		if (before !== (await snapshot())) throw new Error("Legacy adoption changed application data");
	} finally {
		await db.end();
	}
}

if (import.meta.main) {
	const url = process.argv[2];
	if (!url) throw new Error("Usage: adopt-legacy.ts <explicit-disposable-database-url>");
	await adoptLegacy(url, process.env.TEMPLATE_DISPOSABLE_TEST_RUN);
}
