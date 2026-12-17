export { EAObjectType, EANode, EAEdge, GraphStoreAdapter } from "./types/coreTypes";
export { createApp, createAppBundle, type AppBundle, type CreateAppOptions } from "./app";
export { startServer, type StartedServer, type StartServerOptions } from "./server";
import { startServer } from "./server";

if (require.main === module) {
  startServer().catch((err) => {
    console.error("[STARTUP FATAL]", err);
    process.exit(1);
  });
}
