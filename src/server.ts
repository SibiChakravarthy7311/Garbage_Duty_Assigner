import { buildApp } from "./app.js";

const { app, config } = await buildApp();

let scheduleSyncInterval: NodeJS.Timeout | undefined;

async function syncSchedule(reason: string): Promise<void> {
  if (config.scheduleSource === "file") {
    return;
  }

  try {
    const response = await app.inject({
      method: "POST",
      url: "/api/jobs/sync-schedule"
    });

    if (response.statusCode >= 400) {
      app.log.error({ reason, body: response.body }, "Automatic schedule sync failed");
      return;
    }

    app.log.info({ reason }, "Automatic schedule sync completed");
  } catch (error) {
    app.log.error({ reason, error }, "Automatic schedule sync threw an error");
  }
}

try {
  await app.listen({ port: config.port, host: "0.0.0.0" });
  if (config.scheduleSource !== "file") {
    void syncSchedule("startup");
    scheduleSyncInterval = setInterval(() => {
      void syncSchedule("daily");
    }, 24 * 60 * 60 * 1000);
  }
} catch (error) {
  app.log.error(error);
  process.exit(1);
}

process.on("SIGINT", async () => {
  if (scheduleSyncInterval) {
    clearInterval(scheduleSyncInterval);
  }
  await app.close();
  process.exit(0);
});

process.on("SIGTERM", async () => {
  if (scheduleSyncInterval) {
    clearInterval(scheduleSyncInterval);
  }
  await app.close();
  process.exit(0);
});
