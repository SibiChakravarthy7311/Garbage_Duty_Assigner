import assert from "node:assert/strict";
import test from "node:test";
import worker from "../dist/worker.js";
import { FakeD1Database } from "./helpers/fakeD1.mjs";
import { AssignmentService } from "../dist/services/assignmentService.js";
import { normalizeCollectionEvents } from "../dist/services/collectionEventUtils.js";
import { formatCompletionCheckMessage, formatWeeklyDutyMessage } from "../dist/services/messageFormatter.js";
import { RotationService } from "../dist/services/rotationService.js";
import { WeeklyScheduleProvider } from "../dist/services/weeklyScheduleProvider.js";

const TZ = "America/Halifax";
// Halifax is UTC-4 (AST) in late November.
const THURSDAY_NOON = new Date("2026-11-26T16:00:00Z");
const SATURDAY_5_59PM = new Date("2026-11-28T21:59:00Z");
const SATURDAY_6PM = new Date("2026-11-28T22:00:00Z");

const HOUSEMATES = [
  { id: "housemate_7", name: "Gowri", roomNumber: "1", isActive: true },
  { id: "housemate_1", name: "Venkatraman", roomNumber: "3", isActive: true },
  { id: "housemate_3", name: "Sibi", roomNumber: "4", isActive: true },
  { id: "housemate_2", name: "Hariesh", roomNumber: "5", isActive: true },
  { id: "housemate_5", name: "Kabilesh", roomNumber: "2", isActive: true }
];

async function createWeeklyState(now = THURSDAY_NOON) {
  const events = await new WeeklyScheduleProvider(TZ, () => now).sync();
  return {
    config: { address: "5229 Tobin Street, Halifax, NS", timezone: TZ, scheduleSource: "weekly" },
    housemates: HOUSEMATES.map((housemate) => ({ ...housemate })),
    rooms: [],
    collectionEvents: normalizeCollectionEvents(events),
    assignments: [],
    rotation: {}
  };
}

function names(state, forecast) {
  return forecast.map((entry) => state.housemates.find((housemate) => housemate.id === entry.assigneeId).name);
}

test("weekly provider generates fixed Sunday-to-Saturday weeks that survive normalization", async () => {
  const events = normalizeCollectionEvents(await new WeeklyScheduleProvider(TZ, () => THURSDAY_NOON).sync());
  const current = events.find((event) => event.weekStart <= "2026-11-26" && event.weekEnd >= "2026-11-26");

  assert.ok(current);
  assert.equal(current.weekStart, "2026-11-22");
  assert.equal(current.weekEnd, "2026-11-28");
  assert.equal(current.date, "2026-11-28");
  assert.deepEqual(current.streams, ["garbage", "organics"]);

  for (const event of events) {
    assert.equal(new Date(`${event.weekStart}T00:00:00Z`).getUTCDay(), 0, `${event.weekStart} should be a Sunday`);
    assert.equal(new Date(`${event.weekEnd}T00:00:00Z`).getUTCDay(), 6, `${event.weekEnd} should be a Saturday`);
  }

  for (let index = 1; index < events.length; index += 1) {
    assert.ok(events[index].weekStart > events[index - 1].weekEnd, "weeks must not overlap");
  }
});

test("rotation runs Gowri, Venkatraman, Sibi, Hariesh, Kabilesh and missed weeks repeat the same person", async () => {
  const service = new AssignmentService(new RotationService());
  let state = await createWeeklyState();

  state = service.resetCycle(state, "housemate_7", "2026-11-26").state;
  assert.equal(service.getActiveAssignment(state, "2026-11-26").assigneeId, "housemate_7");
  assert.deepEqual(names(state, service.forecastRotation(state, "2026-11-26")), [
    "Gowri",
    "Venkatraman",
    "Sibi",
    "Hariesh",
    "Kabilesh"
  ]);

  // Approval only opens Saturday at 6 PM.
  assert.throws(() => service.confirmCurrentWeekCompleted(state, TZ, "2026-11-28", SATURDAY_5_59PM), /6:00 p\.m\./);
  state = service.confirmCurrentWeekCompleted(state, TZ, "2026-11-28", SATURDAY_6PM);

  const venkatramanWeek = service.assignCurrentWeek(state, "2026-11-29");
  assert.equal(venkatramanWeek.assignment.assigneeId, "housemate_1");
  assert.equal(venkatramanWeek.assignment.weekStart, "2026-11-29");
  assert.equal(venkatramanWeek.assignment.weekEnd, "2026-12-05");
  state = venkatramanWeek.state;

  // Venkatraman misses the week: he repeats the following week.
  state = service.carryCurrentWeekToNext(state, TZ, "2026-12-05", new Date("2026-12-05T22:00:00Z"));
  assert.deepEqual(names(state, service.forecastRotation(state, "2026-12-05", 3)), ["Venkatraman", "Venkatraman", "Sibi"]);

  const repeatWeek = service.assignCurrentWeek(state, "2026-12-06");
  assert.equal(repeatWeek.assignment.assigneeId, "housemate_1");
  assert.equal(repeatWeek.assignment.weekStart, "2026-12-06");
});

test("weekly mode sends the Sunday start message and Saturday 6 PM wrap-up, never a day-before reminder", async () => {
  const service = new AssignmentService(new RotationService());
  let state = await createWeeklyState();
  state = service.resetCycle(state, "housemate_7", "2026-11-26").state;
  const assignment = service.getActiveAssignment(state, "2026-11-26");
  const { collectionEvent } = service.getAssignmentContext(state, assignment);

  assert.equal(service.isPrimaryReminderDue(assignment, TZ, new Date("2026-11-22T15:59:00Z")), false);
  assert.equal(service.isPrimaryReminderDue(assignment, TZ, new Date("2026-11-22T16:00:00Z")), true);

  for (const day of ["2026-11-22", "2026-11-25", "2026-11-27", "2026-11-28"]) {
    assert.equal(service.isBackupReminderDue(assignment, collectionEvent, TZ, new Date(`${day}T23:30:00Z`)), false);
  }

  assert.equal(service.isCompletionCheckDue(assignment, TZ, SATURDAY_5_59PM, collectionEvent), false);
  assert.equal(service.isCompletionCheckDue(assignment, TZ, SATURDAY_6PM, collectionEvent), true);
});

test("weekly duty messages describe daily garbage and organics duty instead of pickup", async () => {
  const service = new AssignmentService(new RotationService());
  let state = await createWeeklyState();
  state = service.resetCycle(state, "housemate_7", "2026-11-26").state;
  const assignment = service.getActiveAssignment(state, "2026-11-26");
  const context = service.getAssignmentContext(state, assignment);
  const notification = { assignment, ...context, address: state.config.address, adminUrl: "https://example.test/admin" };

  assert.equal(
    formatWeeklyDutyMessage(notification),
    [
      "Garbage Duty This Week",
      "",
      "This week's garbage duty is Gowri.",
      "",
      "Duty week: Sunday, November 22, 2026 to Saturday, November 28, 2026",
      "",
      "Every day this week, please:",
      "- check the garbage bin and the organics bin",
      "- if either bin is more than half full, take it outside and empty it",
      "- garbage, recyclables, and paper all go together in the garbage bin",
      "- organics stay separate in the organics bin",
      "- put a fresh liner in each bin after emptying it",
      "",
      "Thanks for keeping the house clean."
    ].join("\n")
  );

  const wrapUp = formatCompletionCheckMessage(notification);
  assert.match(wrapUp, /^Week wrap-up: did Gowri keep the garbage and organics cleared every day this week/);
  assert.match(wrapUp, /November 22, 2026 to November 28, 2026/);
  assert.match(wrapUp, /mark it missed and Gowri will repeat next week/);
  assert.match(wrapUp, /Review: https:\/\/example\.test\/admin\./);
  assert.doesNotMatch(wrapUp, /pickup|curb|Collection date/i);
});

test("worker defaults to weekly mode and exposes the upcoming rotation on the dashboard", async () => {
  const env = {
    DB: new FakeD1Database(),
    APP_TIMEZONE: TZ,
    HOUSE_ADDRESS: "5229 Tobin Street, Halifax, NS",
    APP_BASE_URL: "https://example.workers.dev",
    ADMIN_USERNAME: "admin",
    ADMIN_PASSWORD: "changeme"
  };
  const ctx = { waitUntil() {} };

  const login = await worker.fetch(
    new Request("https://example.workers.dev/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "changeme" })
    }),
    env,
    ctx
  );
  const cookie = login.headers.get("set-cookie");

  const ids = [];
  for (const housemate of HOUSEMATES) {
    const response = await worker.fetch(
      new Request("https://example.workers.dev/api/housemates", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({ name: housemate.name, roomNumber: housemate.roomNumber })
      }),
      env,
      ctx
    );
    ids.push((await response.json()).id);
  }

  const sync = await worker.fetch(new Request("https://example.workers.dev/api/jobs/sync-schedule", { method: "POST" }), env, ctx);
  assert.equal(sync.status, 200);

  const reset = await worker.fetch(
    new Request("https://example.workers.dev/api/admin/reset-cycle", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ startHousemateId: ids[0] })
    }),
    env,
    ctx
  );
  assert.equal(reset.status, 200);
  const { assignment } = await reset.json();
  assert.equal(assignment.assigneeId, ids[0]);
  assert.equal(new Date(`${assignment.weekStart}T00:00:00Z`).getUTCDay(), 0);
  assert.equal(new Date(`${assignment.weekEnd}T00:00:00Z`).getUTCDay(), 6);

  const dashboard = await (await worker.fetch(new Request("https://example.workers.dev/api/dashboard"), env, ctx)).json();
  assert.equal(dashboard.scheduleSource, "weekly");
  assert.equal(dashboard.upcomingRotation.length, 5);
  assert.deepEqual(
    dashboard.upcomingRotation.map((entry) => entry.assigneeId),
    ids
  );
  assert.equal(dashboard.upcomingRotation[0].isCurrentWeek, true);
});
