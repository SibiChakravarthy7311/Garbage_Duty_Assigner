import fs from "node:fs";
import path from "node:path";
import type { ScheduleSource } from "./domain/types.js";

function loadEnvFile(): void {
  const envFile = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envFile)) {
    return;
  }

  const content = fs.readFileSync(envFile, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }

    const separatorIndex = line.indexOf("=");
    if (separatorIndex === -1) {
      continue;
    }

    const key = line.slice(0, separatorIndex).trim();
    const value = line.slice(separatorIndex + 1).trim();

    if (!key || process.env[key] !== undefined) {
      continue;
    }

    process.env[key] = value;
  }
}

export interface RuntimeConfig {
  port: number;
  stateFile: string;
  appTimezone: string;
  houseAddress: string;
  appBaseUrl: string;
  scheduleSource: ScheduleSource;
  adminUsername: string;
  adminPassword: string;
  telegramBotToken?: string;
  telegramChatId?: string;
  halifaxImportFile?: string;
  halifaxPlaceId?: string;
}

export function parseScheduleSource(value: string | undefined): ScheduleSource {
  if (value === "halifax" || value === "file") {
    return value;
  }

  return "weekly";
}

export function loadConfig(): RuntimeConfig {
  loadEnvFile();
  const scheduleSource = parseScheduleSource(process.env.SCHEDULE_SOURCE);
  const port = Number(process.env.PORT ?? process.env.APP_PORT ?? "3000");
  const appBaseUrl = process.env.APP_BASE_URL ?? process.env.RENDER_EXTERNAL_URL ?? `http://localhost:${port}`;

  return {
    port,
    stateFile: path.resolve(process.cwd(), process.env.STATE_FILE ?? "./data/state.json"),
    appTimezone: process.env.APP_TIMEZONE ?? "America/Halifax",
    houseAddress: process.env.HOUSE_ADDRESS ?? "Halifax, NS",
    appBaseUrl,
    scheduleSource,
    adminUsername: process.env.ADMIN_USERNAME ?? "admin",
    adminPassword: process.env.ADMIN_PASSWORD ?? "changeme",
    telegramBotToken: process.env.TELEGRAM_BOT_TOKEN,
    telegramChatId: process.env.TELEGRAM_CHAT_ID,
    halifaxImportFile: process.env.HALIFAX_IMPORT_FILE,
    halifaxPlaceId: process.env.HALIFAX_PLACE_ID
  };
}
