-- Persistent storage for the CareSync API server (one JSONB row holds all families' data).
-- RLS is ON with NO policies: the anon/public key can read nothing. Only the server's
-- service_role key (kept in Render env vars) can access it.
create table if not exists public.app_state (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.app_state enable row level security;
revoke all on public.app_state from anon, authenticated;
