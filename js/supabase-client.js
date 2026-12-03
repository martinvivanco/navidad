import { createClient } from './vendor/supabase-js-2.120.0.mjs';
import { config } from './config.js';

/**
 * Cliente único de Supabase.
 *
 * - flowType 'implicit': los enlaces de invitación y recuperación funcionan
 *   aunque se abran en un dispositivo distinto del que los solicitó (PKCE
 *   exigiría el mismo navegador).
 * - detectSessionInUrl false: el fragmento de la URL lo procesa auth.js de
 *   forma explícita, porque la app usa el hash para navegar (#/ruta).
 * - storageKey propio: sesión aislada de otras apps del mismo origen.
 */
export const supabase = createClient(config.supabaseUrl, config.supabasePublishableKey, {
  auth: {
    flowType: 'implicit',
    detectSessionInUrl: false,
    persistSession: true,
    autoRefreshToken: true,
    storageKey: config.authStorageKey,
  },
  global: {
    headers: { 'x-client-info': 'el-arte-de-desear/1.0' },
  },
});
