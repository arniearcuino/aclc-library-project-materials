// Public runtime config (safe to commit: Supabase anon key is public by design, protected by RLS).
// Leave API_BASE_URL empty on static hosting; set it to the Python server URL to enable /scan sync.
window.__ENV__ = Object.assign(
  {
    SUPABASE_URL: '',
    SUPABASE_ANON_KEY: '',
    API_BASE_URL: ''
  },
  window.__ENV__ || {}
);
