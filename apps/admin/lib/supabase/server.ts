import 'server-only';

import { createServerClient } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import {
  assertSupabaseAdminConfig,
  assertSupabasePublicConfig,
} from '@/lib/supabase/env';
import type { Database } from '@/types/database';

/**
 * Creates a cookie-bound Supabase client scoped to the current authenticated user
 * so PostgreSQL Row Level Security policies enforce access controls.
 */
export async function createSupabaseServerClient(): Promise<SupabaseClient<Database>> {
  const { url, publishableKey } = assertSupabasePublicConfig();
  const cookieStore = await cookies();

  return createServerClient<Database>(url, publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Server Components cannot mutate response cookies directly;
          // middleware handles transparent token refreshes on every request.
        }
      },
    },
  });
}

/**
 * Creates a privileged server-only Supabase admin client using SUPABASE_SERVICE_ROLE_KEY.
 * Use ONLY for controlled administrative tasks (e.g., Auth account invitations, CLI data migration)
 * where RLS bypass is strictly required and already authorized by server code.
 */
export function createSupabaseAdminClient(): SupabaseClient<Database> {
  const { url, serviceRoleKey } = assertSupabaseAdminConfig();
  return createClient<Database>(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
