import { assertProductionSecrets } from "./env";
import { server } from "./server";
import { app } from "./shared/infra/elysia";

assertProductionSecrets();
server.listen(process.env.PORT || 3333);

console.log(`🦊 Elysia is running at ${app.server?.hostname}:${app.server?.port}`);

export { server };
