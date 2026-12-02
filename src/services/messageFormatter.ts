import type { WeeklyDutyNotification, WasteStream } from "../domain/types.js";
import { isFixedWeekEvent, sortWasteStreams } from "./collectionEventUtils.js";

function parseIsoDate(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

function formatDate(date: string, includeWeekday: boolean): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: includeWeekday ? "long" : undefined,
    month: "long",
    day: "numeric",
    year: "numeric"
  }).format(parseIsoDate(date));
}

function titleCaseStream(stream: WasteStream): string {
  switch (stream) {
    case "garbage":
      return "Garbage";
    case "recycling":
      return "Recycling";
    case "organics":
      return "Organics";
  }
}

function joinNaturally(values: string[]): string {
  if (values.length === 1) {
    return values[0] ?? "";
  }

  if (values.length === 2) {
    return `${values[0]} and ${values[1]}`;
  }

  return `${values.slice(0, -1).join(", ")}, and ${values[values.length - 1]}`;
}

function formatStreamLabel(streams: WasteStream[]): string {
  return joinNaturally(sortWasteStreams(streams).map(titleCaseStream));
}

function buildChecklist(streams: WasteStream[]): string[] {
  const uniqueStreams = sortWasteStreams(streams);
  const bullets: string[] = ["replace liners where needed"];

  if (uniqueStreams.includes("garbage")) {
    bullets.push("collect and tie filled garbage bags from common areas");
  }

  if (uniqueStreams.includes("recycling")) {
    bullets.push("collect and sort recyclable materials properly");
  }

  if (uniqueStreams.includes("organics")) {
    bullets.push("empty and secure organics bags or bins");
  }

  bullets.push("tidy and organize the waste storage area");
  bullets.push(`place ${formatStreamLabel(uniqueStreams).toLowerCase()} out for pickup before 8:00 a.m.`);

  return bullets;
}

const DAILY_DUTY_CHECKLIST = [
  "check the garbage bin and the organics bin",
  "if either bin is more than half full, take it outside and empty it",
  "garbage, recyclables, and paper all go together in the garbage bin",
  "organics stay separate in the organics bin",
  "put a fresh liner in each bin after emptying it"
];

function formatDailyDutyWeekMessage(notification: WeeklyDutyNotification): string {
  return [
    "Garbage Duty This Week",
    "",
    `This week's garbage duty is ${notification.assignee.name}.`,
    "",
    `Duty week: ${formatDate(notification.assignment.weekStart, true)} to ${formatDate(notification.assignment.weekEnd, true)}`,
    "",
    "Every day this week, please:",
    ...DAILY_DUTY_CHECKLIST.map((item) => `- ${item}`),
    "",
    "Thanks for keeping the house clean."
  ].join("\n");
}

function formatDailyDutyWrapUpMessage(notification: WeeklyDutyNotification): string {
  const name = notification.assignee.name;
  const adminLine = notification.adminUrl ? `Review: ${notification.adminUrl}.` : undefined;

  return [
    `Week wrap-up: did ${name} keep the garbage and organics cleared every day this week`,
    `(${formatDate(notification.assignment.weekStart, false)} to ${formatDate(notification.assignment.weekEnd, false)})?`,
    "If yes, approve it as completed so the rotation moves to the next person.",
    `If not, mark it missed and ${name} will repeat next week.`,
    adminLine
  ].filter(Boolean).join(" ");
}

export function formatWeeklyDutyMessage(notification: WeeklyDutyNotification): string {
  if (isFixedWeekEvent(notification.collectionEvent)) {
    return formatDailyDutyWeekMessage(notification);
  }

  const streamLabel = formatStreamLabel(notification.collectionEvent.streams);
  const checklist = buildChecklist(notification.collectionEvent.streams);

  return [
    "Waste Duty Reminder",
    "",
    `This week's waste duty is ${notification.assignee.name}.`,
    "",
    `Duty window: ${formatDate(notification.assignment.weekStart, false)} to ${formatDate(notification.assignment.weekEnd, false)}`,
    `Collection day: ${formatDate(notification.collectionEvent.date, true)}`,
    `Pickup this week: ${streamLabel}`,
    "",
    "Please make sure the following is taken care of before collection:",
    ...checklist.map((item) => `- ${item}`),
    "",
    "If helpful, put everything out the night before so it is ready on time.",
    "",
    "Thanks for handling it."
  ].join("\n");
}

export function formatBackupReminderMessage(notification: WeeklyDutyNotification): string {
  const streamLabel = formatStreamLabel(notification.collectionEvent.streams);
  const organicsNote = notification.collectionEvent.streams.includes("organics")
    ? "Remember to empty and secure the organics bags or bins as part of tonight's set-out."
    : "If anything is not ready yet, tonight is the best time to get it out.";

  return [
    "Collection Is Tomorrow",
    "",
    `${notification.assignee.name} is on duty for this week's collection.`,
    `Collection day: ${formatDate(notification.collectionEvent.date, true)}`,
    `Set out tonight: ${streamLabel}`,
    "",
    organicsNote,
    "Please make sure everything is curbside before 8:00 a.m. tomorrow."
  ].join("\n");
}

export function formatCompletionCheckMessage(notification: WeeklyDutyNotification): string {
  if (isFixedWeekEvent(notification.collectionEvent)) {
    return formatDailyDutyWrapUpMessage(notification);
  }

  const adminLine = notification.adminUrl ? `Review: ${notification.adminUrl}.` : undefined;
  const streamLabel = formatStreamLabel(notification.collectionEvent.streams);

  return [
    `Collection check: was this week's duty completed by ${notification.assignee.name}?`,
    `Collection date: ${notification.collectionEvent.date} for ${streamLabel}.`,
    "If completed, mark it complete. If not completed, carry it over to next week.",
    adminLine
  ].filter(Boolean).join(" ");
}
