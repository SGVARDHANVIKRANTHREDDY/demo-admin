import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { assertSupabasePublicConfig } from '@/lib/supabase/env';
import type { Database } from '@/types/database';

let browserClient: SupabaseClient<Database> | null = null;

/**
 * Returns the singleton browser Supabase client using the public URL and publishable key.
 * Safe for client components only; never uses any service-role key.
 */
export function getSupabaseBrowserClient(): SupabaseClient<Database> {
  if (browserClient) {
    return browserClient;
  }
  const { url, publishableKey } = assertSupabasePublicConfig();
  browserClient = createBrowserClient<Database>(url, publishableKey);
  return browserClient;
}
