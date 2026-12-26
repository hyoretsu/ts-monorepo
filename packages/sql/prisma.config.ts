import "dotenv/config";
import { defineConfig as postgres, postgres16, postgresDriver } from "@prisma/orm-postgres/config";
import { definePrismaConfig } from "prisma/config";

export default definePrismaConfig({
	orm: postgres({
		contract: {
			path: "./src/contract.prisma",
			// The oldest PostgreSQL the template supports, which is also the one the test runner starts.
			requiredCapabilities: [...postgres16, ...postgresDriver],
		},
		db: { connection: process.env.DATABASE_URL },
		migrations: { dir: "./migrations" },
		output: "./out/prisma",
	}),
});
