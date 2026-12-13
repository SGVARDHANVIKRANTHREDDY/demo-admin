import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { resolveCurrentSession } from "@/lib/auth";
import { roleIdToAuditRole } from "@/lib/permissions";
import { appendBuildXNotificationAndAuditInSupabaseAction } from "@/lib/actions/supabase-state";
import type { AuditActionType, PermissionScope } from "@/types/buildx";
import {
  buildAccessFromUser,
  can,
  isStaffRole,
  type Access,
  type AccessResult,
} from "./index";

export { buildAccessFromUser, can, isStaffRole };
export type { Access, AccessResult };

export const getUser = cache(async () => {
  const session = await resolveCurrentSession();
  return session.user;
});

export const getAccessResult = cache(async (): Promise<AccessResult> => {
  const session = await resolveCurrentSession();
  if (session.user && !session.signedOut) {
    return { kind: "ok", access: buildAccessFromUser(session.user) };
  }
  if (session.authState === "missing_profile") {
    return { kind: "no_profile", email: session.authEmail };
  }
  if (session.authState === "inactive_profile") {
    return { kind: "inactive_profile", email: session.authEmail };
  }
  return { kind: "unauthenticated" };
});

export const getAccess = cache(async (): Promise<Access | null> => {
  const res = await getAccessResult();
  return res.kind === "ok" ? res.access : null;
});

export async function requireAccess(): Promise<Access> {
  const res = await getAccessResult();
  if (res.kind !== "ok") {
    redirect("/login");
  }
  return res.access;
}

export async function requireStaff(): Promise<Access> {
  const access = await requireAccess();
  if (!isStaffRole(access.role)) {
    redirect("/forbidden");
  }
  return access;
}

export async function requirePermission(
  permission: PermissionScope,
  ctx?: { departmentCode?: string | null; organizationId?: string | null },
): Promise<Access> {
  const access = await requireStaff();
  if (!can(access, permission, ctx)) {
    redirect("/forbidden");
  }
  return access;
}

export async function audit(input: {
  action?: AuditActionType;
  summary: string;
  targetType?: string;
  targetId?: string;
  metadata?: Record<string, unknown>;
  access?: Access;
}) {
  const actor = input.access?.user ?? (await getUser());
  if (!actor) return;
  await appendBuildXNotificationAndAuditInSupabaseAction({
    actorUser: actor,
    action: input.action ?? "Settings Updated",
    summary: input.summary,
    affectedEntity: input.targetId ?? input.targetType ?? "Platform",
  });
  void roleIdToAuditRole(actor.role);
}
