import type { CollectionEvent } from "../domain/types.js";
import { getZonedDateTimeParts } from "../lib/zonedDateTime.js";
import { shiftIsoDate, startOfSundayWeek, WEEKLY_ROTATION_SOURCE } from "./collectionEventUtils.js";
import type { ScheduleProvider } from "./scheduleProvider.js";

const WEEKS_BEHIND = 8;
const WEEKS_AHEAD = 12;

/**
 * Generates fixed Sunday-to-Saturday duty weeks for a household that takes
 * garbage and organics out daily instead of following a curbside pickup
 * schedule. Each week's `date` is its Saturday, which is when the week is
 * wrapped up and approved.
 */
export class WeeklyScheduleProvider implements ScheduleProvider {
  constructor(
    private readonly timeZone: string,
    private readonly now: () => Date = () => new Date()
  ) {}

  async sync(): Promise<CollectionEvent[]> {
    const today = getZonedDateTimeParts(this.timeZone, this.now()).date;
    const currentSunday = startOfSundayWeek(today);
    const events: CollectionEvent[] = [];

    for (let offset = -WEEKS_BEHIND; offset <= WEEKS_AHEAD; offset += 1) {
      const weekStart = shiftIsoDate(currentSunday, offset * 7);
      const weekEnd = shiftIsoDate(weekStart, 6);
      events.push({
        id: `week_${weekStart.replace(/-/g, "_")}`,
        date: weekEnd,
        weekStart,
        weekEnd,
        streams: ["garbage", "organics"],
        status: "scheduled",
        source: WEEKLY_ROTATION_SOURCE
      });
    }

    return events;
  }
}
