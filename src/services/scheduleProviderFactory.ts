import path from "node:path";
import type { RuntimeConfig } from "../config.js";
import { FileScheduleProvider } from "./fileScheduleProvider.js";
import { HalifaxScheduleProvider } from "./halifaxScheduleProvider.js";
import type { ScheduleProvider } from "./scheduleProvider.js";
import { WeeklyScheduleProvider } from "./weeklyScheduleProvider.js";

export function createScheduleProvider(config: RuntimeConfig): ScheduleProvider {
  switch (config.scheduleSource) {
    case "weekly":
      return new WeeklyScheduleProvider(config.appTimezone);
    case "halifax":
      return new HalifaxScheduleProvider(config.houseAddress, config.halifaxImportFile, config.halifaxPlaceId);
    case "file":
      return new FileScheduleProvider(path.resolve(process.cwd(), "./data/sampleSchedule.json"));
  }
}
