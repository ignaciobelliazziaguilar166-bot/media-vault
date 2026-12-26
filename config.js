/**
 * Configuración de Supabase.
 * Rellena estos valores con los de tu proyecto (Project Settings > API).
 * La anon key es pública por diseño; la seguridad la aplican las políticas RLS.
 */
window.APP_CONFIG = {
  SUPABASE_URL: "https://vfqzjktslchnbqeemmya.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable__1JRuqq9aBB1LDxjhmdcOQ_S2-8oP_B",
  // Cuando el admin escribe "admin" como usuario, se usa este email en Supabase Auth.
  ADMIN_EMAIL: "admin@mediavault.local",
  // Opcional: URL del Worker de Cloudflare para videos grandes (ver README).
  R2_URL: "",
  // ID de cliente OAuth de Google para guardar videos y libros en tu Drive (ver README).
  GOOGLE_CLIENT_ID: "13665565019-2p3jtid8qjlaklrnvnmh6tg0jqigmj6g.apps.googleusercontent.com"
};
