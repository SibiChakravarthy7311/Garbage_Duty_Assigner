import { loadConfig } from "../config.js";
import { FileStore } from "../data/fileStore.js";
import { AssignmentService } from "../services/assignmentService.js";
import { createScheduleProvider } from "../services/scheduleProviderFactory.js";
import { RotationService } from "../services/rotationService.js";

async function main(): Promise<void> {
  const config = loadConfig();
  const store = new FileStore(config.stateFile, config.houseAddress, config.appTimezone, config.scheduleSource);
  const assignmentService = new AssignmentService(new RotationService());

  const provider = createScheduleProvider(config);

  const events = await provider.sync();
  const state = await store.load();
  const updatedState = assignmentService.syncCollectionEvents(state, events);
  await store.save(updatedState);

  console.log(`Synced ${events.length} collection events.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
