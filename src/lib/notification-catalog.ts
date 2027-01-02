/**
 * Every notification the app can raise, with the wording shown on Settings -> Email so an
 * organization can pick which actions actually send an email (in-app notifications are
 * always created). Shared by server code and the settings UI: keep it free of server imports.
 */
export const NOTIFICATION_TYPES = [
  "LEAVE_SUBMITTED",
  "LEAVE_APPROVED",
  "LEAVE_REJECTED",
  "LEAVE_CANCELLED",
  "LEAVE_REVOKED",
  "BALANCE_ADJUSTED",
  "REGULARIZATION_SUBMITTED",
  "REGULARIZATION_APPROVED",
  "REGULARIZATION_REJECTED",
  "REMOTE_SUBMITTED",
  "REMOTE_APPROVED",
  "REMOTE_REJECTED",
  "APPROVALS_PENDING",
  "APPROVAL_ASSIGNED",
  "ATTENDANCE_AUTO_CLOSED",
  "ATTENDANCE_AUTO_LOGGED_OUT",
  "ATTENDANCE_MISSING",
  "ATTENDANCE_EDITED",
  "SHIFT_STARTING",
  "SHIFT_ENDING",
  "EVENT_REMINDER",
  "ANNOUNCEMENT_POSTED",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const NOTIFICATION_GROUPS = ["Leave", "Attendance", "Approvals", "Shifts", "Events"] as const;
export type NotificationGroup = (typeof NOTIFICATION_GROUPS)[number];

export type NotificationCatalogEntry = {
  type: NotificationType;
  group: NotificationGroup;
  label: string;
  description: string;
};

/** The actions that can send an email, in Settings order. */
export const NOTIFICATION_CATALOG: readonly NotificationCatalogEntry[] = [
  { type: "LEAVE_SUBMITTED", group: "Leave", label: "Leave request submitted", description: "Sent to the approver when an employee applies for leave." },
  { type: "LEAVE_APPROVED", group: "Leave", label: "Leave approved", description: "Sent to the employee when their leave request is approved." },
  { type: "LEAVE_REJECTED", group: "Leave", label: "Leave rejected", description: "Sent to the employee when their leave request is rejected." },
  { type: "LEAVE_CANCELLED", group: "Leave", label: "Leave withdrawn or returned early", description: "Sent to the approver when an employee withdraws leave or comes back early." },
  { type: "LEAVE_REVOKED", group: "Leave", label: "Leave revoked or cut short", description: "Sent to the employee when a manager revokes or shortens approved leave." },
  { type: "BALANCE_ADJUSTED", group: "Leave", label: "Leave balance adjusted", description: "Sent to the employee when their leave balance is credited or debited." },
  { type: "REGULARIZATION_SUBMITTED", group: "Attendance", label: "Attendance correction requested", description: "Sent to the approver when an employee asks to fix a missed punch." },
  { type: "REGULARIZATION_APPROVED", group: "Attendance", label: "Attendance correction approved", description: "Sent to the employee when their attendance correction is approved." },
  { type: "REGULARIZATION_REJECTED", group: "Attendance", label: "Attendance correction rejected", description: "Sent to the employee when their attendance correction is rejected." },
  { type: "REMOTE_SUBMITTED", group: "Attendance", label: "Remote work submitted", description: "Sent to HR when a remote check-out raises a remote-work request." },
  { type: "REMOTE_APPROVED", group: "Attendance", label: "Remote work approved", description: "Sent to the employee when their remote-work request is approved." },
  { type: "REMOTE_REJECTED", group: "Attendance", label: "Remote work rejected", description: "Sent to the employee when their remote-work request is rejected." },
  { type: "ATTENDANCE_AUTO_CLOSED", group: "Attendance", label: "Attendance auto-closed", description: "Sent to the employee when a forgotten check-out is closed by the system." },
  { type: "ATTENDANCE_AUTO_LOGGED_OUT", group: "Attendance", label: "Attendance auto-logged-out", description: "Sent when an open session is force-closed 6 hours after the shift ends." },
  { type: "ATTENDANCE_MISSING", group: "Attendance", label: "Missing attendance reminder", description: "Sent to the employee when their last working day has no attendance recorded." },
  { type: "ATTENDANCE_EDITED", group: "Attendance", label: "Attendance edited or imported", description: "Sent to the employee when an admin changes or imports their attendance." },
  { type: "APPROVALS_PENDING", group: "Approvals", label: "Pending approvals reminder", description: "Daily digest of requests waiting on the recipient's decision." },
  { type: "APPROVAL_ASSIGNED", group: "Approvals", label: "Approval assigned or escalated", description: "Sent when a request is routed or escalated to a new approver." },
  { type: "SHIFT_STARTING", group: "Shifts", label: "Shift starting reminder", description: "Sent 30 minutes before the shift starts." },
  { type: "SHIFT_ENDING", group: "Shifts", label: "Shift ending reminder", description: "Sent 30 minutes before the shift ends." },
  { type: "EVENT_REMINDER", group: "Events", label: "Today's birthdays and work anniversaries", description: "Sent to people who can post announcements, so they can celebrate today's birthdays and work anniversaries." },
  { type: "ANNOUNCEMENT_POSTED", group: "Events", label: "New announcement", description: "Sent to everyone except the author when an announcement is posted on the Events page." },
];
