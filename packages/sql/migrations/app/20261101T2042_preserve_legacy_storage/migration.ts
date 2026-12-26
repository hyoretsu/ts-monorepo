#!/usr/bin/env -S node
import { Migration, MigrationCLI } from "@prisma/orm-postgres/migration";
import type { Contract as Start } from "../../snapshots/1bbe738d1b346b4b364b0b265e2a280940dee2ec3b48fe40cfddf8109bd07fd5/contract";
import startContract from "../../snapshots/1bbe738d1b346b4b364b0b265e2a280940dee2ec3b48fe40cfddf8109bd07fd5/contract.json" with { type: "json" };
import type { Contract as End } from "../../snapshots/e8fc3ad702b5d8d62295108858fc36095ff511d014ed0c973acb90310f6efb4c/contract";
import endContract from "../../snapshots/e8fc3ad702b5d8d62295108858fc36095ff511d014ed0c973acb90310f6efb4c/contract.json" with { type: "json" };

export default class M extends Migration<Start, End> {
	override readonly startContractJson = startContract;
	override readonly endContractJson = endContract;

	override get operations() {
		return [
			this.dropConstraint({ constraint: "Variant_slug_key", schema: "public", table: "Variant" }),
			this.dropConstraint({ constraint: "session_token_key", schema: "public", table: "session" }),
			this.dropConstraint({ constraint: "user_email_key", schema: "public", table: "user" }),
			this.alterColumnType({
				column: "payload",
				schema: "public",
				table: "OutboxEvent",
				type: "jsonb",
				using: '"payload"::jsonb',
			}),
			this.alterColumnType({
				column: "themeColors",
				schema: "public",
				table: "Variant",
				type: "jsonb",
				using: '"themeColors"::jsonb',
			}),
			this.createIndex({
				columns: ["slug"],
				extras: { unique: true },
				index: "Variant_slug_key",
				schema: "public",
				table: "Variant",
			}),
			this.createIndex({
				columns: ["token"],
				extras: { unique: true },
				index: "session_token_key",
				schema: "public",
				table: "session",
			}),
			this.createIndex({
				columns: ["email"],
				extras: { unique: true },
				index: "user_email_key",
				schema: "public",
				table: "user",
			}),
		];
	}
}

MigrationCLI.run(import.meta.url, M);
