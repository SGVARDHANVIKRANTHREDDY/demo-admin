import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function createClient() {
  return createSupabaseServerClient();
}

export type ServerClient = Awaited<ReturnType<typeof createClient>>;
