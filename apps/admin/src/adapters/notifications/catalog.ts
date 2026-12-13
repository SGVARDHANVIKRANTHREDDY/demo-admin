export const NOTIFICATION_EVENTS = {
  "project.status_changed": {
    label: "Project status changes",
    description: "Submitted, under review, revision required, approved, rejected",
    audience: "student",
    priority: "high",
  },
  "project.comment": {
    label: "Reviewer comments",
    description: "A reviewer commented on a project submission",
    audience: "student",
    priority: "normal",
  },
  "certificate.issued": {
    label: "Certificates",
    description: "A verified certificate was issued",
    audience: "student",
    priority: "high",
  },
  "event.reminder": {
    label: "Event reminders",
    description: "Reminders before registered events",
    audience: "everyone",
    priority: "normal",
  },
  "admin.new_submission": {
    label: "New project submissions",
    description: "A project entered the review queue",
    audience: "staff",
    priority: "normal",
  },
} as const;
