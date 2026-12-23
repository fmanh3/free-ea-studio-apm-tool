import { createFleetControlApp } from "./app";
import { createFleetRuntimeFromEnv } from "./runtimeFactory";

async function startFleetControlServer(): Promise<void> {
  const runtime = await createFleetRuntimeFromEnv();
  const port = Number(process.env.PORT || 8090);

  const { app } = createFleetControlApp({
    sqlDb: runtime.sqlDb,
    repo: runtime.repo,
    engine: runtime.engine,
    oidcVerifier: runtime.oidcVerifier,
    adminEmails: runtime.adminEmails,
    brokerPrivateKey: runtime.brokerPrivateKey,
    brokerIssuer: process.env.AUTH_BROKER_ISSUER,
    reaperBearerToken: runtime.reaperBearerToken,
    defaultReleaseSha: runtime.defaultReleaseSha,
    dbDriver: runtime.dbDriver,
    nodeEnv: process.env.NODE_ENV
  });

  const server = app.listen(port, () => {
    console.log(
      `[FLEET CONTROL] free-apm-control listening on port ${port} (db=${runtime.sqlDb ? "connected" : "missing"}, driver=${runtime.dbDriver})`
    );
  });

  const shutdown = async (signal: string) => {
    console.log(`[FLEET CONTROL] Received ${signal}, shutting down cleanly...`);
    server.close(async () => {
      if (runtime.sqlDb) {
        await runtime.sqlDb.close().catch(() => {});
      }
      process.exit(0);
    });
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

if (require.main === module) {
  void startFleetControlServer();
}
