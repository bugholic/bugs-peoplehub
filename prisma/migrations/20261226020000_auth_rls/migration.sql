-- RLS on, no policies, for the Better Auth and OAuth tables (see 20261216010000_enable_rls, DEVLOG D-26).
-- Without it Supabase's PostgREST exposes sessions, Google tokens and signing keys to the public anon key.
DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND NOT rowsecurity LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END $$;
