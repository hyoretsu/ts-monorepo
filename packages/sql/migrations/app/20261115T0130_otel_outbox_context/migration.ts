#!/usr/bin/env -S node
import { col, Migration, MigrationCLI } from "@prisma/orm-postgres/migration";
import type { Contract as Start } from "../../snapshots/e8fc3ad702b5d8d62295108858fc36095ff511d014ed0c973acb90310f6efb4c/contract";
import startContract from "../../snapshots/e8fc3ad702b5d8d62295108858fc36095ff511d014ed0c973acb90310f6efb4c/contract.json" with { type: "json" };
import type { Contract as End } from "../../snapshots/f6046fa300f5bdcd6259f641fcc55b834639e3f4acd00f7a97585ba8b42a6bce/contract";
import endContract from "../../snapshots/f6046fa300f5bdcd6259f641fcc55b834639e3f4acd00f7a97585ba8b42a6bce/contract.json" with { type: "json" };

export default class M extends Migration<Start, End> {
	override readonly startContractJson = startContract;
	override readonly endContractJson = endContract;

	override get operations() {
		return [
			this.addColumn({
				column: col("telemetryContext", "jsonb", { codecRef: { codecId: "pg/jsonb@1" } }),
				schema: "public",
				table: "OutboxEvent",
			}),
		];
	}
}

MigrationCLI.run(import.meta.url, M);
