import { initialize } from "@template/observability/sdk";
import { projectName } from "./shared/infra/service-namespace";
import { onShutdown } from "./shared/infra/shutdown";

initialize("api", projectName);
// Imported after the SDK starts, so the application modules are instrumented.
const api = import("./api");
// Without arguments `stop` takes no new connections and resolves once the requests in flight are answered.
onShutdown({ drain: async () => (await api).server.stop() });
await api;
