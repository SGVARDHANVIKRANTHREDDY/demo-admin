export const ANALYTICS_EVENTS = {
  projectSubmitted: "project_submitted",
  projectApproved: "project_approved",
  certificateIssued: "certificate_issued",
  ticketResolved: "ticket_resolved",
  eventPublished: "event_published",
} as const;

export {
  computeDashboardMetrics,
  computeDepartmentPerformance,
  computeProjectSubmissionsLast6Months,
} from "@/lib/analytics";
