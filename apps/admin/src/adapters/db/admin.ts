import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export function createAdminClient() {
  return createSupabaseAdminClient();
}

export type AdminClient = ReturnType<typeof createAdminClient>;
