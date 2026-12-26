/**
 * Copia este archivo como config.js y pega tus datos de Supabase.
 * (Supabase > Project Settings > API)
 *
 * La anon key es pública por diseño (la seguridad la dan las políticas RLS).
 * NO pongas aquí la service_role key.
 */
window.APP_CONFIG = {
  SUPABASE_URL: "https://TU-PROYECTO.supabase.co",
  SUPABASE_ANON_KEY: "TU_SUPABASE_ANON_KEY",
  ADMIN_EMAIL: "admin@mediavault.local",
  // Opcional: URL del Worker de Cloudflare para videos grandes (ver README).
  R2_URL: "",
  // ID de cliente OAuth de Google para guardar videos y libros en tu Drive (ver README).
  GOOGLE_CLIENT_ID: ""
};
