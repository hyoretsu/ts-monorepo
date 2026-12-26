import { initialize } from "@template/observability/sdk";
import { brokerQueues } from "./shared/infra/broker/queues";
import { projectName } from "./shared/infra/service-namespace";

initialize("worker", projectName, Object.keys(brokerQueues));
await import("./worker-app");
