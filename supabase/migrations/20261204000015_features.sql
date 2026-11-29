-- Optional features per outlet (Settings → Features). Missing keys mean "on"
-- (see src/modules/features/features.ts).
alter table public.outlets
  add column features jsonb not null default '{}' check (jsonb_typeof(features) = 'object');
grant update (features) on public.outlets to authenticated;
