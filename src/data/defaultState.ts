import type { AppState, ScheduleSource } from "../domain/types.js";

export function createDefaultState(address: string, timezone: string, scheduleSource: ScheduleSource): AppState {
  return {
    config: {
      address,
      timezone,
      scheduleSource
    },
    housemates: [],
    rooms: [],
    collectionEvents: [],
    assignments: [],
    rotation: {}
  };
}
