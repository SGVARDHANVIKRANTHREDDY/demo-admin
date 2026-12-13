import "server-only";
import { createSafeActionClient, DEFAULT_SERVER_ERROR_MESSAGE } from "next-safe-action";
import { AppError, isAppError } from "@buildx/utils";
import type { PermissionScope } from "@/types/buildx";
import { can, getAccessResult, type Access } from "./server";

export const actionClient = createSafeActionClient({
  handleServerError(error) {
    if (isAppError(error)) return error.message;
    console.error("[action error]", error);
    return DEFAULT_SERVER_ERROR_MESSAGE;
  },
});

export const authActionClient = actionClient.use(async ({ next }) => {
  const res = await getAccessResult();
  if (res.kind !== "ok") {
    throw new AppError("UNAUTHENTICATED", "Sign in to continue");
  }
  return next({ ctx: { access: res.access } });
});

export function permissionActionClient(permission: PermissionScope) {
  return authActionClient.use(async ({ ctx, next }) => {
    if (!can(ctx.access, permission)) {
      throw new AppError("FORBIDDEN", "You don't have permission to do that");
    }
    return next({ ctx });
  });
}

export function assertCan(
  access: Access,
  permission: PermissionScope,
  target?: { departmentCode?: string | null; organizationId?: string | null },
) {
  if (!can(access, permission, target)) {
    throw new AppError("FORBIDDEN", "Outside your permitted scope");
  }
}
