import { loadConfig } from "../config.js";
import { FileStore } from "../data/fileStore.js";
import { AssignmentService } from "../services/assignmentService.js";
import { ConsoleNotificationService } from "../services/consoleNotificationService.js";
import { createScheduleProvider } from "../services/scheduleProviderFactory.js";
import { RotationService } from "../services/rotationService.js";
import { TelegramNotificationService } from "../services/telegramNotificationService.js";
import { getZonedDateTimeParts } from "../lib/zonedDateTime.js";

async function main(): Promise<void> {
  const config = loadConfig();
  const store = new FileStore(config.stateFile, config.houseAddress, config.appTimezone, config.scheduleSource);
  const assignmentService = new AssignmentService(new RotationService());
  const provider = createScheduleProvider(config);

  let state = await store.load();
  const today = getZonedDateTimeParts(config.appTimezone).date;
  const events = await provider.sync();
  state = assignmentService.syncCollectionEvents(state, events);

  const assignment = assignmentService.getActiveAssignment(state, today);
  if (!assignment) {
    console.log("No active assignment found for completion check.");
    await store.save(state);
    return;
  }

  if (!assignmentService.isCompletionCheckDue(assignment, config.appTimezone, new Date(), assignmentService.getAssignmentContext(state, assignment).collectionEvent)) {
    console.log(`Completion check is not due yet for assignment ${assignment.id}.`);
    await store.save(state);
    return;
  }

  const notifier =
    config.telegramBotToken && config.telegramChatId
      ? new TelegramNotificationService(config.telegramBotToken, config.telegramChatId)
      : new ConsoleNotificationService();
  const { assignee, collectionEvent } = assignmentService.getAssignmentContext(state, assignment);

  await notifier.sendCompletionCheck({
    assignment,
    assignee,
    collectionEvent,
    address: state.config.address,
    adminUrl: `${config.appBaseUrl}/admin`
  });
  state = assignmentService.markCompletionCheckSent(state, assignment.id);
  await store.save(state);
  console.log(`Completion check sent for assignment ${assignment.id}.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
