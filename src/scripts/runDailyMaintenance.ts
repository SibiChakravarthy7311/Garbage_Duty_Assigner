import { loadConfig } from "../config.js";
import { FileStore } from "../data/fileStore.js";
import { AssignmentService } from "../services/assignmentService.js";
import { ConsoleNotificationService } from "../services/consoleNotificationService.js";
import { createScheduleProvider } from "../services/scheduleProviderFactory.js";
import { runDailyMaintenance } from "../services/maintenanceService.js";
import { RotationService } from "../services/rotationService.js";
import { TelegramNotificationService } from "../services/telegramNotificationService.js";
import { getZonedDateTimeParts } from "../lib/zonedDateTime.js";

async function main(): Promise<void> {
  const config = loadConfig();
  const store = new FileStore(config.stateFile, config.houseAddress, config.appTimezone, config.scheduleSource);
  const assignmentService = new AssignmentService(new RotationService());
  const scheduleProvider = createScheduleProvider(config);
  const notificationService =
    config.telegramBotToken && config.telegramChatId
      ? new TelegramNotificationService(config.telegramBotToken, config.telegramChatId)
      : new ConsoleNotificationService();

  const state = await store.load();
  const today = getZonedDateTimeParts(config.appTimezone).date;
  const result = await runDailyMaintenance({
    state,
    today,
    timeZone: config.appTimezone,
    appBaseUrl: config.appBaseUrl,
    scheduleProvider,
    assignmentService,
    notificationService
  });

  await store.save(result.state);
  console.log(JSON.stringify({
    syncedEvents: result.syncedEvents,
    assignmentCreated: result.assignmentCreated,
    weeklyReminderSent: result.weeklyReminderSent,
    dayBeforeReminderSent: result.dayBeforeReminderSent,
    completionCheckSent: result.completionCheckSent,
    assignmentId: result.assignment?.id ?? null
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
