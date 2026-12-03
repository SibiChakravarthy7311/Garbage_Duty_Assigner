import { loadConfig } from "../config.js";
import { FileStore } from "../data/fileStore.js";
import { createDefaultState } from "../data/defaultState.js";
import type { Housemate, Room } from "../domain/types.js";
import { getZonedDateTimeParts } from "../lib/zonedDateTime.js";
import { AssignmentService } from "../services/assignmentService.js";
import { startOfSundayWeek } from "../services/collectionEventUtils.js";
import { RotationService } from "../services/rotationService.js";
import { createScheduleProvider } from "../services/scheduleProviderFactory.js";

/**
 * Household at 5229 Tobin Street, listed in rotation order. Duty weeks run
 * Sunday to Saturday; the person on duty clears the garbage and organics bins
 * every day (whenever a bin is more than half full).
 */
const HOUSEMATES: Housemate[] = [
  { id: "housemate_7", name: "Gowri", roomNumber: "1", whatsappNumber: "+17828825663", isActive: true },
  { id: "housemate_1", name: "Venkatraman", roomNumber: "3", whatsappNumber: "+17828825419", isActive: true },
  { id: "housemate_3", name: "Sibi", roomNumber: "4", whatsappNumber: "+17828826094", isActive: true },
  { id: "housemate_2", name: "Hariesh", roomNumber: "5", whatsappNumber: "+17828826857", isActive: true },
  { id: "housemate_5", name: "Kabilesh", roomNumber: "2", whatsappNumber: "+17828828843", isActive: true }
];

/** Rotation anchor: HOUSEMATES[0] is on duty for the week starting on this Sunday. */
const ROTATION_ANCHOR_SUNDAY = "2026-11-29";

function weeksBetween(fromSunday: string, toSunday: string): number {
  const millisPerWeek = 7 * 24 * 60 * 60 * 1000;
  return Math.round((Date.parse(`${toSunday}T00:00:00Z`) - Date.parse(`${fromSunday}T00:00:00Z`)) / millisPerWeek);
}

async function main(): Promise<void> {
  const config = loadConfig();
  const store = new FileStore(config.stateFile, config.houseAddress, config.appTimezone, config.scheduleSource);
  const assignmentService = new AssignmentService(new RotationService());

  let state = createDefaultState(config.houseAddress, config.appTimezone, config.scheduleSource);
  state.housemates = HOUSEMATES.map((housemate) => ({ ...housemate }));
  state.rooms = HOUSEMATES.map<Room>((housemate) => ({
    id: `room_${housemate.roomNumber}`,
    label: `Room ${housemate.roomNumber}`,
    isActive: true,
    occupantId: housemate.id
  }));

  state = assignmentService.syncCollectionEvents(state, await createScheduleProvider(config).sync());

  const today = getZonedDateTimeParts(config.appTimezone).date;
  const offset = weeksBetween(ROTATION_ANCHOR_SUNDAY, startOfSundayWeek(today));
  const onDuty = HOUSEMATES[((offset % HOUSEMATES.length) + HOUSEMATES.length) % HOUSEMATES.length]!;

  state = assignmentService.resetCycle(state, onDuty.id, today).state;

  await store.save(state);
  console.log(`Seeded state file at ${config.stateFile}`);
  console.log(`Address: ${state.config.address}`);
  console.log(`On duty this week (${startOfSundayWeek(today)}): ${onDuty.name}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
