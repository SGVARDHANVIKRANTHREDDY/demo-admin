import "server-only";
import { appendBuildXNotificationAndAuditInSupabaseAction } from "@/lib/actions/supabase-state";
import type { AuditActionType, UserAccount } from "@/types/buildx";

export async function notify(input: {
  actorUser?: UserAccount | null;
  action?: AuditActionType;
  summary: string;
  affectedEntity: string;
  notificationTitle?: string;
  notificationHref?: string;
}) {
  return appendBuildXNotificationAndAuditInSupabaseAction(input);
}
