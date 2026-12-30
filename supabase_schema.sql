-- =====================================================================================
-- SUPABASE SCHEMA UPDATES FOR CODING ASSESSMENTS
-- Run this script in your Supabase SQL Editor to apply the necessary schema changes.
-- =====================================================================================

BEGIN;

-- 1. Add 'type' column to the quizzes table
ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS type text DEFAULT 'mcq';

-- 2. Add columns to results table for coding submissions
ALTER TABLE results ADD COLUMN IF NOT EXISTS submission_type text DEFAULT 'mcq';
ALTER TABLE results ADD COLUMN IF NOT EXISTS code text;
ALTER TABLE results ADD COLUMN IF NOT EXISTS language text;
ALTER TABLE results ADD COLUMN IF NOT EXISTS test_results jsonb;

-- 3. Create coding_questions table
CREATE TABLE IF NOT EXISTS coding_questions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    quiz_id uuid REFERENCES quizzes(id) ON DELETE CASCADE,
    title text NOT NULL,
    description text NOT NULL,
    language_options text[] DEFAULT '{"python3", "javascript", "c"}',
    time_limit_seconds integer DEFAULT 60,
    created_at timestamp with time zone DEFAULT now()
);

-- 4. Create test_cases table
CREATE TABLE IF NOT EXISTS test_cases (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    question_id uuid REFERENCES coding_questions(id) ON DELETE CASCADE,
    input text NOT NULL,
    expected_output text NOT NULL,
    is_public boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now()
);

-- =====================================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- =====================================================================================

-- Enable RLS
ALTER TABLE coding_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE test_cases ENABLE ROW LEVEL SECURITY;

-- Admins: the only people who can change questions or read private test cases.
-- The first run adds everyone who already has a login. Check the list afterwards:
--   SELECT a.user_id, u.email FROM admins a JOIN auth.users u ON u.id = a.user_id;
-- Add an admin:     INSERT INTO admins SELECT id FROM auth.users WHERE email = 'name@example.com';
-- Remove an admin:  DELETE FROM admins WHERE user_id = (SELECT id FROM auth.users WHERE email = 'name@example.com');
DO $$
BEGIN
  IF to_regclass('public.admins') IS NULL THEN
    CREATE TABLE public.admins (
        user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE
    );
    INSERT INTO public.admins SELECT id FROM auth.users;
  END IF;
END $$;

-- No policies on purpose: nobody can read or edit this list through the app.
ALTER TABLE public.admins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admins FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.is_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT EXISTS (SELECT 1 FROM public.admins WHERE user_id = (SELECT auth.uid())) $$;

-- Coding questions: anyone can read, only admins can change
DROP POLICY IF EXISTS "Enable full access to coding_questions" ON coding_questions;
DROP POLICY IF EXISTS "Anyone can read coding questions" ON coding_questions;
CREATE POLICY "Anyone can read coding questions"
ON coding_questions FOR SELECT USING (true);

DROP POLICY IF EXISTS "Admins manage coding questions" ON coding_questions;
CREATE POLICY "Admins manage coding questions"
ON coding_questions FOR ALL TO authenticated
USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));

-- Test cases: anyone can read the public samples, only admins see private ones or change any.
-- /api/execute grades with SUPABASE_SERVICE_ROLE_KEY, which is not limited by these rules.
DROP POLICY IF EXISTS "Enable full access to test_cases" ON test_cases;
DROP POLICY IF EXISTS "Anyone can read public test cases" ON test_cases;
CREATE POLICY "Anyone can read public test cases"
ON test_cases FOR SELECT USING (is_public IS TRUE);

DROP POLICY IF EXISTS "Admins manage test cases" ON test_cases;
CREATE POLICY "Admins manage test cases"
ON test_cases FOR ALL TO authenticated
USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));

COMMIT;
