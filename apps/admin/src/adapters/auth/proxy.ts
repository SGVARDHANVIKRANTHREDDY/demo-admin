import type { NextRequest } from "next/server";
import { updateSupabaseSession } from "@/lib/supabase/middleware";

export async function updateSession(request: NextRequest) {
  return updateSupabaseSession(request);
}
