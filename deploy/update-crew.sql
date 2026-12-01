-- AOMI update: AOMI Crew (separate /crew login, crew IDs, founder, tick-box permissions).
-- Paste into Supabase → SQL Editor → New query → Run (once).
-- Your current AOMI Admin login (super admin) becomes the founder.

-- ===== 20261213000024_crew.sql =====
-- AOMI Crew: the AOMI team logs in at /crew (not the café login). The founder
-- has full access and creates crew logins (crew ID + temporary password),
-- choosing exactly what each crew member may do. Server only (service role).

alter table public.platform_admins
  add column is_founder boolean not null default false,
  -- Tick boxes: view, plans, features, suspend, notes, audit, pricing. The founder has everything.
  add column permissions text[] not null default '{view}',
  add column display_name text check (char_length(display_name) <= 60),
  -- Short login name, e.g. "ali" (crew created by the founder). Null for logins that use an email.
  add column crew_id text unique check (crew_id ~ '^[a-z0-9][a-z0-9._-]{2,29}$'),
  add column disabled_at timestamptz,
  add column must_change_password boolean not null default false,
  add column failed_logins integer not null default 0,
  add column locked_until timestamptz,
  add column last_login_at timestamptz;

alter table public.platform_admins add constraint platform_admins_permissions_check
  check (permissions <@ array['view', 'plans', 'features', 'suspend', 'notes', 'audit', 'pricing']::text[]);

-- Existing team: super admins become founders (full access); support and viewer keep what they could do.
update public.platform_admins set is_founder = true, permissions = array['view', 'plans', 'features', 'suspend', 'notes', 'audit', 'pricing'] where role = 'super';
update public.platform_admins set permissions = array['view', 'plans', 'features', 'suspend', 'notes', 'audit'] where role = 'support';
update public.platform_admins set permissions = array['view'] where role = 'viewer';

-- The old role column is kept for history but no longer decides access.
alter table public.platform_admins alter column role set default 'viewer';
