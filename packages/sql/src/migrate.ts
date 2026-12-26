/**
 * Applies pending migrations: `bun run migrate:deploy`.
 *
 * Prisma 8 rc.26 recomputed every contract hash, so a database migrated by an older release candidate is signed with a
 * hash the migration graph no longer has. Such a database is signed again once, under the new hash of the same contract
 * (`legacy-hashes.json`), before migrating. `prisma db sign` checks the schema first and changes no application table.
 */
import { resolve } from "node:path";
import { Glob } from "bun";
import { Client } from "pg";
import legacyHashes from "./legacy-hashes.json";
import "dotenv/config";

const workspace = resolve(import.meta.dir, "..");

/** Contract hash the database is signed with, read from the current table or from the one used before rc.26. */
export async function signedHash(url: string) {
	const db = new Client({ connectionString: url });
	await db.connect();
	try {
		const { rows } = await db.query<{ current: string | null; legacy: string | null }>(
			"SELECT to_regclass('prisma.signatures')::text AS current, to_regclass('prisma_contract.marker')::text AS legacy",
		);
		const table = rows[0]?.current ?? rows[0]?.legacy;
		if (!table) return undefined;
		const signature = await db.query<{ core_hash: string }>(
			`SELECT core_hash FROM ${table} WHERE space = 'app'`,
		);
		return signature.rows[0]?.core_hash;
	} finally {
		await db.end();
	}
}

/** Directory of the migration that ends at a contract. */
async function migrationTo(hash: string) {
	for await (const path of new Glob("migrations/app/*/migration.json").scan(workspace))
		if ((await Bun.file(resolve(workspace, path)).json()).to === hash) return path.split("/")[2];
	throw new Error(`No migration ends at contract ${hash}; nothing was changed`);
}

async function prisma(url: string, ...args: string[]) {
	const child = Bun.spawn(["bunx", "--bun", "--no-install", "prisma", ...args], {
		cwd: workspace,
		env: { ...process.env, DATABASE_URL: url },
		stderr: "inherit",
		stdout: "inherit",
	});
	if ((await child.exited) !== 0) throw new Error(`prisma ${args.join(" ")} failed`);
}

export async function migrate(url: string) {
	const signed = await signedHash(url);
	const recomputed = signed && (legacyHashes as Record<string, string>)[signed];
	if (recomputed) await prisma(url, "db", "sign", "--no-advance-ref", await migrationTo(recomputed));
	// Refs are local state: a deploy must not write into the (possibly read-only) checkout.
	await prisma(url, "db", "migrate", "--to", "@contract", "--no-advance-ref");
}

if (import.meta.main) {
	if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
	await migrate(process.env.DATABASE_URL);
}
