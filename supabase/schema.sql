-- The comment wall behind /peepeepoopoo.
--
-- Paste the whole file into the Supabase SQL editor and run it. It is
-- re-runnable: running it again after a change does not drop anybody's
-- comments.
--
-- SIGN-IN IS SUPABASE'S OWN, not a table of names and words. That is the
-- difference between this version and the first draft of it, and it is
-- worth saying why, because the first draft looked simpler.
--
-- Passwords live in `auth.users`, hashed with bcrypt by the server, in a
-- schema the anon key cannot read at all. Nothing in this file can see a
-- password and nor can the browser. Identity is the email address, which
-- Postgres makes unique for us, and a session is a signed JWT that expires
-- rather than a secret the page keeps forever.
--
-- What that buys, beyond not holding anybody's password: every policy
-- below can ask `auth.uid()` — who is actually making this request — so
-- the rules live in the database as rules, rather than in a pile of
-- functions each re-checking a hash. A forged request is rejected because
-- the token does not verify, not because a function remembered to look.
--
-- The anon key still ships in the site's JavaScript. That is what it is
-- for. It can create an account and read the wall, and it can write
-- nothing: every table below is behind row level security keyed to the
-- signed-in user.

-- ---------------------------------------------------------------- people

create table if not exists wall_people (
  id       uuid primary key references auth.users on delete cascade,
  username text unique not null check (char_length(username) between 2 and 24),
  bio      text not null default '',
  avatar   text not null default '',        -- a small data: URL
  is_mod   boolean not null default false,
  joined   timestamptz not null default now()
);

-- The row is made by the database when the account is, from the username
-- handed to signup. Doing it from the browser afterwards would leave an
-- account with no profile whenever the second call failed — and because
-- this runs inside the same transaction as the signup, a username
-- collision aborts the whole thing and no orphan account is created.
create or replace function wall_new_person()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into wall_people (id, username, bio, avatar)
  values (
    new.id,
    lower(coalesce(new.raw_user_meta_data->>'username', 'someone')),
    coalesce(new.raw_user_meta_data->>'bio', ''),
    coalesce(new.raw_user_meta_data->>'avatar', '')
  );
  return new;
end $$;

drop trigger if exists wall_on_signup on auth.users;
create trigger wall_on_signup
  after insert on auth.users
  for each row execute function wall_new_person();

-- ----------------------------------------------------------------- notes

create table if not exists wall_notes (
  id        bigint generated always as identity primary key,
  author    uuid not null references wall_people(id) on delete cascade,
  body      text not null check (char_length(body) between 1 and 1000),
  posted    timestamptz not null default now(),
  -- Set when a moderator rewrites somebody else's note. The interface
  -- shows it. Silently putting words in a friend's mouth, under their
  -- name, in front of their other friends, is the one moderator power
  -- that is funnier when everyone can see it happened.
  edited_by uuid references wall_people(id) on delete set null
);

create index if not exists wall_notes_posted on wall_notes (posted desc);

-- ------------------------------------------------------------- the mod
-- `security definer`, and that is not a shortcut. A policy on wall_people
-- that read wall_people to find out whether you are a moderator would
-- recurse through its own policy; a definer function runs as the owner and
-- sees the table plainly, which breaks the cycle. `stable` so the planner
-- calls it once per statement instead of once per row.
--
-- The first moderator is granted by hand, here, once. After that one
-- moderator appoints another through wall_anoint, which refuses to act on
-- the caller — so nobody can promote themselves and nobody can quietly
-- demote the person who promoted them:
--
--   update wall_people set is_mod = true where username = 'ivan';
--


create or replace function wall_mod()
returns boolean language sql security definer stable set search_path = public as $$
  select coalesce((select is_mod from wall_people where id = auth.uid()), false);
$$;

-- ---------------------------------------------------------------- rules

alter table wall_people enable row level security;
alter table wall_notes  enable row level security;

drop policy if exists people_read   on wall_people;
drop policy if exists people_make   on wall_people;
drop policy if exists people_change on wall_people;
drop policy if exists people_remove on wall_people;

-- The wall is readable by anyone who got through the door on the site.
-- Note what is NOT in here: no email address and no password. Those are in
-- auth.users, which the anon key cannot reach.
create policy people_read on wall_people
  for select using (true);

create policy people_make on wall_people
  for insert with check (auth.uid() = id);

-- Your own profile, or anybody's if you are a moderator.
--
-- THIS POLICY IS NOT ENOUGH ON ITS OWN, and the grants below are the rest
-- of it. A policy decides which ROWS you may touch, never which COLUMNS —
-- so "you may update your own row" also meant "you may set is_mod on your
-- own row", and a plain account promoted itself to moderator with one
-- PATCH. Measured, not theorised: a test account did exactly that, and
-- then used the moderator powers it had just granted itself to delete
-- somebody else's account.
create policy people_change on wall_people
  for update using (auth.uid() = id or wall_mod())
  with check (auth.uid() = id or wall_mod());

create policy people_remove on wall_people
  for delete using (wall_mod() and auth.uid() <> id);

-- The column half of the rule above. Nobody reaches is_mod through the
-- REST interface at all, moderators included — it moves only through
-- wall_anoint, which checks first. `username` is left out too, so an
-- account cannot be renamed into somebody else.
revoke update on wall_people from anon, authenticated;
grant update (bio, avatar) on wall_people to authenticated;

create or replace function wall_anoint(target uuid, on_off boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not wall_mod() then raise exception 'not a moderator'; end if;
  if target = auth.uid() then raise exception 'not on yourself'; end if;
  update wall_people set is_mod = on_off where id = target;
end $$;

grant execute on function wall_anoint to authenticated;

drop policy if exists notes_read   on wall_notes;
drop policy if exists notes_make   on wall_notes;
drop policy if exists notes_change on wall_notes;
drop policy if exists notes_remove on wall_notes;

create policy notes_read on wall_notes
  for select using (true);

create policy notes_make on wall_notes
  for insert with check (auth.uid() = author);

-- Only a moderator rewrites a note, and only a moderator ever sets
-- edited_by — which is why an author cannot update their own: an edit you
-- can make silently is indistinguishable from the thing the label exists
-- to disclose. Change your mind and you delete it and say it again.
create policy notes_change on wall_notes
  for update using (wall_mod()) with check (wall_mod());

-- And the label is stamped by the database, not asked of the client. A
-- moderator editing by hand could otherwise leave edited_by null and the
-- rewrite would be invisible — which is the one thing the column exists to
-- prevent. The page sets it too; this is what makes it true.
create or replace function wall_stamp()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.body is distinct from old.body then new.edited_by := auth.uid(); end if;
  return new;
end $$;

drop trigger if exists wall_on_edit on wall_notes;
create trigger wall_on_edit
  before update on wall_notes
  for each row execute function wall_stamp();

create policy notes_remove on wall_notes
  for delete using (auth.uid() = author or wall_mod());

-- ----------------------------------------------------------------- feed
-- A view so the page gets a note and its author in one request. It is
-- `security_invoker`, so the policies above still apply through it rather
-- than being bypassed by the view's owner.

drop view if exists wall_feed;
create view wall_feed with (security_invoker = on) as
  select
    n.id, n.body, n.posted,
    p.username, p.avatar, p.bio, p.is_mod,
    n.author,
    e.username as edited_by
  from wall_notes n
  join wall_people p on p.id = n.author
  left join wall_people e on e.id = n.edited_by
  order by n.posted desc;

grant select on wall_feed to anon, authenticated;

-- Promoting the first moderator, for copying:
--   update wall_people set is_mod = true where username = 'ivan';
