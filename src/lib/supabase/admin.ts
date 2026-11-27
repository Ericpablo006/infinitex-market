import 'server-only';
import { createClient } from '@supabase/supabase-js';

/** Cliente com service_role. Uso EXCLUSIVO em código de servidor (webhooks, jobs). Ignora RLS. */
export function createAdminClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error('SUPABASE_SERVICE_ROLE_KEY não configurada');
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, { auth: { persistSession: false } });
}
