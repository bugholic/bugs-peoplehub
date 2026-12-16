-- Supabase exposes every table in the public schema through PostgREST, reachable with the
-- public anon/publishable key. This app only reaches Postgres through Prisma (owner role,
-- which bypasses RLS), so enable RLS with NO policies: the REST API then sees nothing.
-- Re-run this block (or add ENABLE ROW LEVEL SECURITY) in any migration that creates a table.
DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END $$;
