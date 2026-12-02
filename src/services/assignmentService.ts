import { createId } from "../lib/id.js";
import { nowIso, todayIsoDate } from "../lib/time.js";
import { getZonedDateTimeParts } from "../lib/zonedDateTime.js";
import type { AppState, Assignment, CollectionEvent, Housemate, Room } from "../domain/types.js";
import { isFixedWeekEvent, normalizeCollectionEvents, shiftIsoDate } from "./collectionEventUtils.js";
import { RotationService } from "./rotationService.js";

export interface NextAssignmentPreview {
  assigneeId: string;
  collectionEventId: string;
  weekStart: string;
  weekEnd: string;
}

export interface RotationForecastEntry {
  assigneeId: string;
  collectionEventId: string;
  weekStart: string;
  weekEnd: string;
  isCurrentWeek: boolean;
  isAssigned: boolean;
}

/** Hour (local time) on a fixed duty week's Saturday when the wrap-up check is sent and approval opens. */
export const WEEKLY_WRAP_UP_HOUR = 18;
/** Hour (local time) on a pickup-schedule collection day when approval opens. */
const PICKUP_APPROVAL_HOUR = 8;
/** Hour (local time) on a pickup-schedule collection day when the completion check is sent. */
const PICKUP_COMPLETION_CHECK_HOUR = 11;

export interface UpdateAssignmentInput {
  assigneeId?: string;
  actualPerformerId?: string | null;
  weekStart?: string;
  weekEnd?: string;
  status?: Assignment["status"];
  completionStatus?: Assignment["completionStatus"];
  primaryReminderSentAt?: string | null;
  backupReminderSentAt?: string | null;
  completionCheckSentAt?: string | null;
  completionConfirmedAt?: string | null;
  reassignedToNextPerson?: boolean;
  carryOverToNextWeek?: boolean;
}

function hasReachedLocalTime(targetDate: string, targetHour: number, timeZone: string, now: Date): boolean {
  const zonedNow = getZonedDateTimeParts(timeZone, now);
  if (zonedNow.date !== targetDate) {
    return zonedNow.date > targetDate;
  }

  return zonedNow.hour >= targetHour;
}

function isIsoDate(value: string | undefined): value is string {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value));
}

function normalizeOptionalTimestamp(value: string | null | undefined, fallback: string | undefined): string | undefined {
  if (value === undefined) {
    return fallback;
  }

  if (value === null || value.trim() === "") {
    return undefined;
  }

  return value.trim();
}

export class AssignmentService {
  constructor(private readonly rotationService: RotationService) {}

  private assertApprovalWindowReached(state: AppState, assignment: Assignment, timeZone: string, now = new Date()): void {
    const collectionEvent = state.collectionEvents.find((event) => event.id === assignment.collectionEventId);

    if (isFixedWeekEvent(collectionEvent)) {
      if (!hasReachedLocalTime(assignment.weekEnd, WEEKLY_WRAP_UP_HOUR, timeZone, now)) {
        throw new Error(`Approval is available only after 6:00 p.m. on ${assignment.weekEnd}, the last day of the duty week.`);
      }
      return;
    }

    const approvalDate = collectionEvent?.date ?? assignment.weekEnd;
    if (!hasReachedLocalTime(approvalDate, PICKUP_APPROVAL_HOUR, timeZone, now)) {
      throw new Error(`Approval is available only after 8:00 a.m. on ${approvalDate}.`);
    }
  }

  private isHousemateEligible(housemate: Housemate, rooms: Room[]): boolean {
    if (!housemate.isActive) {
      return false;
    }

    const room = rooms.find((entry) => entry.occupantId === housemate.id);
    if (!room) {
      return true;
    }

    return room.isActive;
  }

  syncCollectionEvents(state: AppState, events: CollectionEvent[]): AppState {
    return {
      ...state,
      collectionEvents: normalizeCollectionEvents(events)
    };
  }

  getActiveAssignment(state: AppState, today = todayIsoDate()): Assignment | undefined {
    return state.assignments.find((assignment) => assignment.weekStart <= today && assignment.weekEnd >= today);
  }

  getAssignmentById(state: AppState, assignmentId: string): Assignment | undefined {
    return state.assignments.find((assignment) => assignment.id === assignmentId);
  }

  private isAssignmentResolved(assignment: Assignment): boolean {
    return assignment.completionStatus === "completed" || assignment.completionStatus === "not_completed";
  }

  getPendingApprovalAssignment(state: AppState, today = todayIsoDate()): Assignment | undefined {
    return state.assignments
      .slice()
      .sort((left, right) => right.weekEnd.localeCompare(left.weekEnd))
      .find((assignment) => assignment.weekEnd < today && !this.isAssignmentResolved(assignment));
  }

  getAssignmentAwaitingDecision(state: AppState, today = todayIsoDate()): Assignment | undefined {
    const activeAssignment = this.getActiveAssignment(state, today);
    if (activeAssignment && !this.isAssignmentResolved(activeAssignment)) {
      return activeAssignment;
    }

    return this.getPendingApprovalAssignment(state, today);
  }

  previewNextAssignment(state: AppState, today = todayIsoDate()): NextAssignmentPreview | undefined {
    const eligibleHousemates = state.housemates.filter((housemate) => this.isHousemateEligible(housemate, state.rooms));
    if (eligibleHousemates.length === 0) {
      return undefined;
    }

    const activeAssignment = this.getActiveAssignment(state, today);
    if (this.getAssignmentAwaitingDecision(state, today)) {
      return undefined;
    }

    const nextEvent = activeAssignment
      ? state.collectionEvents.find(
          (event) => event.status !== "cancelled" && event.weekStart > activeAssignment.weekStart
        )
      : state.collectionEvents.find(
          (event) => event.status !== "cancelled" && event.weekStart <= today && event.weekEnd >= today
        ) ??
        state.collectionEvents.find((event) => event.status !== "cancelled" && event.weekStart > today);
    if (!nextEvent) {
      return undefined;
    }

    const rotationResult = this.rotationService.getNextAssignee(
      eligibleHousemates,
      activeAssignment?.assigneeId ?? state.rotation.lastAssignedHousemateId
    );

    return {
      assigneeId: rotationResult.assignee.id,
      collectionEventId: nextEvent.id,
      weekStart: nextEvent.weekStart,
      weekEnd: nextEvent.weekEnd
    };
  }

  /**
   * Predicts who covers the current week and the following weeks, assuming
   * every upcoming week is approved as completed. Weeks that already have an
   * assignment use the real assignee.
   */
  forecastRotation(state: AppState, today = todayIsoDate(), weeks = 5): RotationForecastEntry[] {
    const eligibleHousemates = state.housemates.filter((housemate) => this.isHousemateEligible(housemate, state.rooms));
    if (eligibleHousemates.length === 0) {
      return [];
    }

    const upcomingEvents = state.collectionEvents
      .filter((event) => event.status !== "cancelled" && event.weekEnd >= today)
      .sort((left, right) => left.weekStart.localeCompare(right.weekStart))
      .slice(0, weeks);

    const forecast: RotationForecastEntry[] = [];
    let previousAssigneeId = state.rotation.lastAssignedHousemateId;

    for (const event of upcomingEvents) {
      const existing = state.assignments.find(
        (assignment) => assignment.collectionEventId === event.id || assignment.weekStart === event.weekStart
      );
      const assigneeId =
        existing?.assigneeId ?? this.rotationService.getNextAssignee(eligibleHousemates, previousAssigneeId).assignee.id;

      forecast.push({
        assigneeId,
        collectionEventId: event.id,
        weekStart: event.weekStart,
        weekEnd: event.weekEnd,
        isCurrentWeek: event.weekStart <= today && event.weekEnd >= today,
        isAssigned: Boolean(existing)
      });

      // A missed week does not advance the rotation: the same person repeats.
      if (existing?.completionStatus !== "not_completed") {
        previousAssigneeId = assigneeId;
      }
    }

    return forecast;
  }

  assignCurrentWeek(state: AppState, today = todayIsoDate()): { state: AppState; assignment?: Assignment; blockedByPendingApproval?: boolean } {
    const existing = this.getActiveAssignment(state, today);
    if (existing) {
      return { state, assignment: existing };
    }

    if (this.getPendingApprovalAssignment(state, today)) {
      return { state, blockedByPendingApproval: true };
    }

    const currentEvent = state.collectionEvents.find(
      (event) => event.status !== "cancelled" && event.weekStart <= today && event.weekEnd >= today
    );
    if (!currentEvent) {
      return { state };
    }

    const eligibleHousemates = state.housemates.filter((housemate) => this.isHousemateEligible(housemate, state.rooms));
    const rotationResult = this.rotationService.getNextAssignee(
      eligibleHousemates,
      state.rotation.lastAssignedHousemateId
    );
    const assignee = rotationResult.assignee;
    if (!assignee) {
      throw new Error("Unable to resolve next assignee.");
    }
    const assignment: Assignment = {
      id: createId("assignment"),
      collectionEventId: currentEvent.id,
      assigneeId: assignee.id,
      weekStart: currentEvent.weekStart,
      weekEnd: currentEvent.weekEnd,
      status: "assigned",
      createdAt: nowIso()
    };

    return {
      assignment,
      state: {
        ...state,
        assignments: [...state.assignments, assignment]
      }
    };
  }

  resetCycle(state: AppState, startHousemateId: string, today = todayIsoDate()): { state: AppState; assignment?: Assignment } {
    const startHousemate = state.housemates.find((housemate) => housemate.id === startHousemateId);
    if (!startHousemate) {
      throw new Error(`Housemate ${startHousemateId} not found.`);
    }

    const eligibleHousemates = state.housemates.filter((housemate) => this.isHousemateEligible(housemate, state.rooms));
    const startIndex = eligibleHousemates.findIndex((housemate) => housemate.id === startHousemateId);
    if (startIndex === -1) {
      throw new Error("The selected housemate must be active to start a new cycle.");
    }

    // Point the rotation at the housemate just before the chosen one so the
    // next natural assignment lands on the person the admin picked.
    const predecessor = eligibleHousemates[(startIndex - 1 + eligibleHousemates.length) % eligibleHousemates.length];

    const resetState: AppState = {
      ...state,
      assignments: [],
      rotation: {
        ...state.rotation,
        lastAssignedHousemateId: predecessor.id
      }
    };

    // If a collection week is already in progress, start the fresh cycle right
    // away by assigning the current week to the chosen housemate.
    const currentEvent = state.collectionEvents.find(
      (event) => event.status !== "cancelled" && event.weekStart <= today && event.weekEnd >= today
    );

    if (!currentEvent) {
      return { state: resetState };
    }

    const assignment: Assignment = {
      id: createId("assignment"),
      collectionEventId: currentEvent.id,
      assigneeId: startHousemateId,
      weekStart: currentEvent.weekStart,
      weekEnd: currentEvent.weekEnd,
      status: "assigned",
      createdAt: nowIso()
    };

    return {
      assignment,
      state: {
        ...resetState,
        assignments: [assignment]
      }
    };
  }

  getAssignmentContext(state: AppState, assignment: Assignment): { assignee: Housemate; collectionEvent: CollectionEvent } {
    const assignee = state.housemates.find((housemate) => housemate.id === assignment.assigneeId);
    if (!assignee) {
      throw new Error(`Housemate ${assignment.assigneeId} not found.`);
    }

    const collectionEvent = state.collectionEvents.find((event) => event.id === assignment.collectionEventId);
    if (!collectionEvent) {
      throw new Error(`Collection event ${assignment.collectionEventId} not found.`);
    }

    return { assignee, collectionEvent };
  }

  markPrimaryReminderSent(state: AppState, assignmentId: string, sentAt = nowIso()): AppState {
    return {
      ...state,
      assignments: state.assignments.map((assignment) =>
        assignment.id === assignmentId ? { ...assignment, primaryReminderSentAt: sentAt } : assignment
      )
    };
  }

  markBackupReminderSent(state: AppState, assignmentId: string, sentAt = nowIso()): AppState {
    return {
      ...state,
      assignments: state.assignments.map((assignment) =>
        assignment.id === assignmentId ? { ...assignment, backupReminderSentAt: sentAt } : assignment
      )
    };
  }

  reassignCurrentWeekToNextPerson(state: AppState, today = todayIsoDate()): AppState {
    throw new Error("Reassigning to the next housemate is disabled.");
  }

  confirmCurrentWeekCompleted(state: AppState, timeZone: string, today = todayIsoDate(), now = new Date()): AppState {
    const assignment = this.getAssignmentAwaitingDecision(state, today);
    if (!assignment) {
      throw new Error("No assignment is awaiting admin approval.");
    }
    this.assertApprovalWindowReached(state, assignment, timeZone, now);

    const completedById = assignment.actualPerformerId ?? assignment.assigneeId;

    return {
      ...state,
      assignments: state.assignments.map((entry) =>
        entry.id === assignment.id
          ? {
              ...entry,
              actualPerformerId: entry.actualPerformerId ?? entry.assigneeId,
              completionStatus: "completed",
              completionConfirmedAt: nowIso(),
              carryOverToNextWeek: false,
              status: "completed"
            }
          : entry
      ),
      rotation: {
        ...state.rotation,
        lastAssignedHousemateId: completedById
      }
    };
  }

  carryCurrentWeekToNext(state: AppState, timeZone: string, today = todayIsoDate(), now = new Date()): AppState {
    const assignment = this.getAssignmentAwaitingDecision(state, today);
    if (!assignment) {
      throw new Error("No assignment is awaiting admin approval.");
    }
    this.assertApprovalWindowReached(state, assignment, timeZone, now);

    return {
      ...state,
      assignments: state.assignments.map((entry) =>
        entry.id === assignment.id
          ? {
              ...entry,
              completionStatus: "not_completed",
              completionConfirmedAt: nowIso(),
              carryOverToNextWeek: true,
              status: "missed"
            }
          : entry
      ),
      rotation: {
        ...state.rotation
      }
    };
  }

  isPrimaryReminderDue(assignment: Assignment, timeZone: string, now = new Date()): boolean {
    if (assignment.primaryReminderSentAt) {
      return false;
    }

    const zonedNow = getZonedDateTimeParts(timeZone, now);
    if (zonedNow.date < assignment.weekStart) {
      return false;
    }

    if (zonedNow.date > assignment.weekStart) {
      return true;
    }

    return zonedNow.hour > 12 || (zonedNow.hour === 12 && zonedNow.minute >= 0);
  }

  isBackupReminderDue(assignment: Assignment, collectionEvent: CollectionEvent, timeZone: string, now = new Date()): boolean {
    if (assignment.backupReminderSentAt || assignment.completionStatus === "completed") {
      return false;
    }

    // Fixed duty weeks have no curbside pickup, so there is no day-before reminder.
    if (isFixedWeekEvent(collectionEvent)) {
      return false;
    }

    const reminderDate = shiftIsoDate(collectionEvent.date, -1);
    const zonedNow = getZonedDateTimeParts(timeZone, now);
    if (zonedNow.date !== reminderDate) {
      return false;
    }

    return zonedNow.hour > 18 || (zonedNow.hour === 18 && zonedNow.minute >= 0);
  }

  isCompletionCheckDue(assignment: Assignment, timeZone: string, now = new Date(), collectionEvent?: CollectionEvent): boolean {
    if (assignment.completionCheckSentAt || assignment.completionStatus === "completed") {
      return false;
    }

    const checkHour = isFixedWeekEvent(collectionEvent) ? WEEKLY_WRAP_UP_HOUR : PICKUP_COMPLETION_CHECK_HOUR;
    return hasReachedLocalTime(assignment.weekEnd, checkHour, timeZone, now);
  }

  markCompletionCheckSent(state: AppState, assignmentId: string, sentAt = nowIso()): AppState {
    return {
      ...state,
      assignments: state.assignments.map((assignment) =>
        assignment.id === assignmentId ? { ...assignment, completionCheckSentAt: sentAt, completionStatus: assignment.completionStatus ?? "pending" } : assignment
      )
    };
  }

  updateAssignment(state: AppState, assignmentId: string, input: UpdateAssignmentInput): { state: AppState; assignment: Assignment } {
    const existing = this.getAssignmentById(state, assignmentId);
    if (!existing) {
      throw new Error(`Assignment ${assignmentId} not found.`);
    }

    if (input.weekStart !== undefined && !isIsoDate(input.weekStart)) {
      throw new Error("weekStart must use YYYY-MM-DD format.");
    }

    if (input.weekEnd !== undefined && !isIsoDate(input.weekEnd)) {
      throw new Error("weekEnd must use YYYY-MM-DD format.");
    }

    if (input.assigneeId && !state.housemates.some((housemate) => housemate.id === input.assigneeId)) {
      throw new Error(`Housemate ${input.assigneeId} not found.`);
    }

    const actualPerformerId =
      input.actualPerformerId === null
        ? undefined
        : input.actualPerformerId === undefined
          ? existing.actualPerformerId
          : input.actualPerformerId;

    if (actualPerformerId && !state.housemates.some((housemate) => housemate.id === actualPerformerId)) {
      throw new Error(`Housemate ${actualPerformerId} not found.`);
    }

    const updated: Assignment = {
      ...existing,
      assigneeId: input.assigneeId ?? existing.assigneeId,
      actualPerformerId,
      weekStart: input.weekStart ?? existing.weekStart,
      weekEnd: input.weekEnd ?? existing.weekEnd,
      status: input.status ?? existing.status,
      completionStatus: input.completionStatus ?? existing.completionStatus,
      primaryReminderSentAt: normalizeOptionalTimestamp(input.primaryReminderSentAt, existing.primaryReminderSentAt),
      backupReminderSentAt: normalizeOptionalTimestamp(input.backupReminderSentAt, existing.backupReminderSentAt),
      completionCheckSentAt: normalizeOptionalTimestamp(input.completionCheckSentAt, existing.completionCheckSentAt),
      completionConfirmedAt: normalizeOptionalTimestamp(input.completionConfirmedAt, existing.completionConfirmedAt),
      reassignedToNextPerson: input.reassignedToNextPerson ?? existing.reassignedToNextPerson,
      carryOverToNextWeek: input.carryOverToNextWeek ?? existing.carryOverToNextWeek
    };

    if (updated.weekStart > updated.weekEnd) {
      throw new Error("weekStart cannot be after weekEnd.");
    }

    return {
      assignment: updated,
      state: {
        ...state,
        assignments: state.assignments.map((assignment) => (assignment.id === assignmentId ? updated : assignment))
      }
    };
  }
}
