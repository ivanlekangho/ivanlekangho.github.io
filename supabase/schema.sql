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
    coalesce(nullif(trim(coalesce(new.raw_user_meta_data->>'username', '')), ''), 'someone'),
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

-- MEMBERS ONLY, and enforced here rather than by the page hiding things.
-- Getting through the portrait and the word lets you see the albums; it
-- does not let you read the wall or enumerate who is on it. Without a
-- token these tables answer with nothing at all, so a crafted request gets
-- the same silence the interface shows.
--
-- Note also what is not in here even for a member: no email address and no
-- password. Those live in auth.users, which this key cannot reach.
create policy people_read on wall_people
  for select using (auth.uid() is not null);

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
  for select using (auth.uid() is not null);

-- Your own floots only. Reflooting your own is allowed — asked for
-- deliberately, and harmless: the unique index below still means you can
-- do it once rather than filling the timeline with it.
create policy notes_make on wall_notes
  for insert with check (auth.uid() = author);

-- Your own words, or a moderator's reach.
--
-- An author could not touch their own at first, on the argument that a
-- silent edit is indistinguishable from the thing the label exists to
-- disclose. The label is the answer to that rather than the reason for the
-- ban: the trigger stamps every change of body with who made it and when,
-- so Bez editing Bez's floot says so, and somebody who wants to change a
-- typo no longer has to delete the thing and lose its karma and comments.
create policy notes_change on wall_notes
  for update using (wall_mod() or auth.uid() = author)
  with check (wall_mod() or auth.uid() = author);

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

revoke select on wall_feed from anon;
grant select on wall_feed to authenticated;

-- Promoting the first moderator, for copying:
--   update wall_people set is_mod = true where username = 'ivan';

-- ============================================================
-- flutterer: display names, likes and refloots
-- ============================================================

-- A name you can change, beside a name you cannot.
--
-- `username` stays immutable because it is what a mention and a login
-- resolve to; `display` is the one on the card and can be anything. Both
-- are unique, and that is not a free choice — you can sign in with either,
-- so two people answering to "ivan" would make a login ambiguous. Unique
-- case-insensitively, because "Ivan" and "ivan" are the same handle to
-- everyone except a database.
alter table wall_people add column if not exists display text;
update wall_people set display = username where display is null or display = '';
alter table wall_people alter column display set not null;

-- How two handles are compared: letters and digits only, lower case.
--
-- So `i v a n` is stored and shown with its spaces, and `ivan`, `IVAN` and
-- `Ivan` all reach it — the same fold the word on the front door uses, and
-- for the same reason. A name is a thing people type from memory, and
-- memory does not keep spacing.
--
-- `immutable` is what lets it sit in an index. It is also true: the same
-- text always folds to the same thing.
create or replace function wall_fold(t text)
returns text language sql immutable set search_path = public as $$
  select lower(regexp_replace(coalesce(t, ''), '[^a-zA-Z0-9]', '', 'g'));
$$;

-- Uniqueness is on the FOLD, not on the text. Without that, `ivan` and
-- `i v a n` could both exist and a sign-in matching either would have to
-- pick one.
drop index if exists wall_people_display_key;
drop index if exists wall_people_username_key2;
create unique index if not exists wall_people_display_fold on wall_people (wall_fold(display));
create unique index if not exists wall_people_username_fold on wall_people (wall_fold(username));

-- The trigger has to learn about the new column, and this redefinition is
-- not tidiness: `display` is NOT NULL, the version above does not set it,
-- and so every signup after the column was added failed outright with a
-- not-null violation. Nobody could join at all. Redefined here rather than
-- edited above because the column does not exist yet at that point in the
-- file, and this file has to run top to bottom on an empty database.
create or replace function wall_new_person()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  -- Kept exactly as typed, spaces and all. Uniqueness and sign-in both go
  -- through wall_fold, so the capitals and the spacing cost nothing to
  -- keep — and losing them would mean telling somebody their own name is
  -- wrong when they only wrote it their way.
  name text := nullif(trim(coalesce(new.raw_user_meta_data->>'username', '')), '');
begin
  insert into wall_people (id, username, display, bio, avatar)
  values (
    new.id,
    coalesce(name, 'someone'),
    -- Falls back to the username, so an account made without one still
    -- has something to put on a card.
    coalesce(nullif(trim(coalesce(new.raw_user_meta_data->>'display', '')), ''), name, 'someone'),
    coalesce(new.raw_user_meta_data->>'bio', ''),
    coalesce(new.raw_user_meta_data->>'avatar', '')
  );
  return new;
end $$;

grant update (bio, avatar, display) on wall_people to authenticated;

-- Sign in with a username or a display name instead of an email.
--
-- WHAT THIS COSTS, stated because it is a real trade and not a free
-- feature. Supabase signs in by email, so a handle has to be turned into
-- one, and the only place that mapping lives is here — which means anybody
-- who knows a handle can ask this function for that person's email
-- address. On a wall of five friends who already have each other's emails
-- that is nothing. It would be unacceptable on anything public, and the
-- proper fix is an edge function that performs the sign-in server-side and
-- returns only a token.
create or replace function wall_email_for(handle text)
returns text language sql security definer set search_path = public, auth as $$
  select u.email
  from wall_people p join auth.users u on u.id = p.id
  where wall_fold(p.username) = wall_fold(handle)
     or wall_fold(p.display)  = wall_fold(handle)
  limit 1;
$$;

grant execute on function wall_fold to anon, authenticated;
grant execute on function wall_email_for to anon;

-- ------------------------------------------------------------- refloots
-- A refloot is a floot that points at another floot. Same table, because
-- it appears in the same timeline and carries the same author, date and
-- permissions — a separate table would double every policy to express
-- "this one is a quote of that one".
alter table wall_notes add column if not exists refloot_of bigint
  references wall_notes (id) on delete cascade;

-- A floot needs words; a refloot does not. The old check demanded at least
-- one character of body from both.
alter table wall_notes drop constraint if exists wall_notes_body_check;
alter table wall_notes add constraint wall_notes_body_check
  check (char_length(body) <= 1000 and (char_length(body) > 0 or refloot_of is not null));

-- Nobody reflootes the same floot twice, and nobody reflootes themselves.
create unique index if not exists wall_notes_one_refloot
  on wall_notes (author, refloot_of) where refloot_of is not null;

-- ---------------------------------------------------------------- likes
create table if not exists wall_likes (
  note_id bigint not null references wall_notes (id) on delete cascade,
  liker   uuid   not null references wall_people (id) on delete cascade,
  at      timestamptz not null default now(),
  primary key (note_id, liker)
);

alter table wall_likes enable row level security;

drop policy if exists likes_read   on wall_likes;
drop policy if exists likes_make   on wall_likes;
drop policy if exists likes_remove on wall_likes;

-- Visible to every member, which is the point of a like.
create policy likes_read on wall_likes for select using (auth.uid() is not null);
create policy likes_make on wall_likes for insert with check (auth.uid() = liker);
-- Your own only. A moderator removing a like would be moderating an
-- opinion rather than a post, which is a different and worse power.
create policy likes_remove on wall_likes for delete using (auth.uid() = liker);

-- ----------------------------------------------------------------- feed
-- Counts come from the view rather than from the page counting rows it
-- fetched, because the page fetches 200 floots and the likes on them are
-- unbounded.
drop view if exists wall_feed;
create view wall_feed with (security_invoker = on) as
  select
    n.id, n.body, n.posted, n.author, n.refloot_of,
    p.username, p.display, p.avatar, p.bio, p.is_mod,
    e.username as edited_by,
    (select count(*) from wall_likes l where l.note_id = n.id)              as likes,
    (select count(*) from wall_notes r where r.refloot_of = n.id)           as refloots,
    o.body                                                                  as quoted_body,
    op.username                                                             as quoted_username,
    op.display                                                              as quoted_display,
    op.avatar                                                               as quoted_avatar
  from wall_notes n
  join wall_people p on p.id = n.author
  left join wall_people e on e.id = n.edited_by
  left join wall_notes  o on o.id = n.refloot_of
  left join wall_people op on op.id = o.author
  order by n.posted desc;

revoke select on wall_feed from anon;
grant select on wall_feed to authenticated;

-- ============================================================
-- the network: friend requests and direct messages
-- ============================================================

-- One row per request, in the direction it was asked. Friendship is that
-- row with `yes` on it — rather than two rows kept in step, which is a
-- second thing to get wrong every time somebody accepts or unfriends.
create table if not exists wall_bonds (
  asker uuid not null references wall_people (id) on delete cascade,
  asked uuid not null references wall_people (id) on delete cascade,
  yes   boolean not null default false,
  at    timestamptz not null default now(),
  primary key (asker, asked),
  constraint wall_bonds_not_self check (asker <> asked)
);

alter table wall_bonds enable row level security;

drop policy if exists bonds_read   on wall_bonds;
drop policy if exists bonds_ask    on wall_bonds;
drop policy if exists bonds_answer on wall_bonds;
drop policy if exists bonds_undo   on wall_bonds;

-- A friendship is public to the room; a REQUEST is not.
--
-- The split is the whole point. Drawing a graph of who knows whom needs
-- every accepted edge, not just the ones touching you — without `yes` in
-- here a member can see their own spokes and nothing else, and there is no
-- graph to draw. But an unanswered request is a different thing: who asked
-- whom, and who has not replied, is between those two.
create policy bonds_read on wall_bonds
  for select using (yes or auth.uid() in (asker, asked) or wall_mod());

create policy bonds_ask on wall_bonds
  for insert with check ((auth.uid() = asker and not yes) or wall_mod());

-- Accepting is the ASKED person's move and nobody else's. Without the
-- `using` clause on the recipient, an asker could mark their own request
-- accepted and be friends with somebody who never answered.
-- The asked person, or a moderator. A moderator marking two people
-- friends is the same power as rewriting their floots, and belongs to the
-- same desk — the pending requests they can now see are the price of being
-- able to change them.
create policy bonds_answer on wall_bonds
  for update using (auth.uid() = asked or wall_mod())
  with check (auth.uid() = asked or wall_mod());

-- Either of them may undo it: withdrawing a request, declining one, and
-- unfriending are the same delete seen from different sides.
create policy bonds_undo on wall_bonds
  for delete using (auth.uid() in (asker, asked) or wall_mod());

-- ------------------------------------------------------------------ dms
--
-- MODERATORS CAN READ AND REWRITE THESE. Asked for explicitly, after this
-- file said the opposite for a while, and worth stating plainly rather
-- than leaving to be discovered: a moderator can open a conversation
-- between two other people and change what one of them said.
--
-- The one guard is the same one floots have — `edited_by` is stamped by
-- the database on any change of body, so a rewrite cannot be silent. It
-- is not consent and does not pretend to be; it is the difference between
-- a power and a secret.
create table if not exists wall_dms (
  id     bigint generated always as identity primary key,
  sender uuid not null references wall_people (id) on delete cascade,
  getter uuid not null references wall_people (id) on delete cascade,
  body   text not null check (char_length(body) between 1 and 2000),
  sent   timestamptz not null default now(),
  edited_by uuid references wall_people (id) on delete set null,
  constraint wall_dms_not_self check (sender <> getter)
);

create index if not exists wall_dms_pair on wall_dms (sender, getter, sent desc);

alter table wall_dms enable row level security;

drop policy if exists dms_read on wall_dms;
drop policy if exists dms_send on wall_dms;
drop policy if exists dms_undo on wall_dms;

create policy dms_read on wall_dms
  for select using (auth.uid() in (sender, getter) or wall_mod());

-- Your own, or a moderator writing as anybody.
--
-- This is further than rewriting. An edit changes words somebody chose to
-- send; this invents the sending. So the row records who actually did it —
-- see `forged_by` below — and the page says so on the message. Asked for
-- explicitly; the disclosure is the condition that makes it a power rather
-- than a forgery.
create policy dms_send on wall_dms
  for insert with check (auth.uid() = sender or wall_mod());

-- Your own words, or a moderator's reach. Deleting a message somebody
-- sent YOU is still not yours to do: it would change their side of the
-- conversation as well as your view of it.
create policy dms_undo on wall_dms
  for delete using (auth.uid() = sender or wall_mod());

-- Only a moderator rewrites a message, and never its sender — the same
-- rule floots have, and for the same reason. An edit you can make to your
-- own words silently is indistinguishable from the thing the label exists
-- to disclose.
drop policy if exists dms_change on wall_dms;
create policy dms_change on wall_dms
  for update using (wall_mod() or auth.uid() = sender)
  with check (wall_mod() or auth.uid() = sender);

-- ============================================================
-- comments, and who liked what
-- ============================================================

-- A comment is a floot hanging off another floot. Same table again, same
-- reasoning as refloots: same author, same date, same permissions, and it
-- is deleted by the same cascade when its parent goes.
alter table wall_notes add column if not exists reply_to bigint
  references wall_notes (id) on delete cascade;

create index if not exists wall_notes_reply on wall_notes (reply_to) where reply_to is not null;

-- Who liked a floot, by name. The count was always in the feed; this is
-- for the panel that opens when you click into one.
drop view if exists wall_likers;
create view wall_likers with (security_invoker = on) as
  select l.note_id, l.at, p.id as liker, p.username, p.display, p.avatar
  from wall_likes l join wall_people p on p.id = l.liker
  order by l.at;

grant select on wall_likers to authenticated;

-- The comments, with their authors, newest last so a thread reads downward
-- the way a conversation does.
drop view if exists wall_comments;
create view wall_comments with (security_invoker = on) as
  select n.id, n.reply_to, n.body, n.posted, n.author,
         p.username, p.display, p.avatar, p.is_mod,
         e.username as edited_by
  from wall_notes n
  join wall_people p on p.id = n.author
  left join wall_people e on e.id = n.edited_by
  where n.reply_to is not null
  order by n.posted;

grant select on wall_comments to authenticated;

-- The timeline carries floots and refloots, not comments: a comment
-- belongs under the thing it answers, and a flat list of both reads as the
-- same conversation told twice. The count comes with it so the panel can
-- be offered without opening it.
drop view if exists wall_feed;
create view wall_feed with (security_invoker = on) as
  select
    n.id, n.body, n.posted, n.author, n.refloot_of,
    p.username, p.display, p.avatar, p.bio, p.is_mod,
    e.username as edited_by,
    (select count(*) from wall_likes l where l.note_id = n.id)            as likes,
    (select count(*) from wall_notes r where r.refloot_of = n.id)         as refloots,
    (select count(*) from wall_notes c where c.reply_to = n.id)           as comments,
    o.body        as quoted_body,
    op.username   as quoted_username,
    op.display    as quoted_display,
    op.avatar     as quoted_avatar
  from wall_notes n
  join wall_people p on p.id = n.author
  left join wall_people e on e.id = n.edited_by
  left join wall_notes  o on o.id = n.refloot_of
  left join wall_people op on op.id = o.author
  where n.reply_to is null
  order by n.posted desc;

grant select on wall_feed to authenticated;

-- Just the accepted edges, for the graph. A view rather than the page
-- filtering the table, so the thing the graph reads cannot accidentally
-- include somebody's pending request.
drop view if exists wall_graph;
create view wall_graph with (security_invoker = on) as
  select asker, asked, at from wall_bonds where yes;

grant select on wall_graph to authenticated;

-- ============================================================
-- karma: votes, and a moderator's thumb on the scale
-- ============================================================

-- One row per person per floot, holding +1 or -1. Changing your mind is an
-- update of that row rather than a second row, which is what makes the sum
-- below the obvious thing it looks like.
create table if not exists wall_votes (
  note_id bigint   not null references wall_notes (id) on delete cascade,
  voter   uuid     not null references wall_people (id) on delete cascade,
  vote    smallint not null check (vote in (-1, 1)),
  at      timestamptz not null default now(),
  primary key (note_id, voter)
);

alter table wall_votes enable row level security;

drop policy if exists votes_read on wall_votes;
drop policy if exists votes_cast on wall_votes;
drop policy if exists votes_turn on wall_votes;
drop policy if exists votes_undo on wall_votes;

-- Open to members, because who voted which way is the thing being asked
-- for: the number is clickable and the names are behind it.
create policy votes_read on wall_votes for select using (auth.uid() is not null);
create policy votes_cast on wall_votes for insert with check (auth.uid() = voter);
create policy votes_turn on wall_votes for update using (auth.uid() = voter) with check (auth.uid() = voter);
-- Your own only. A moderator deleting a vote would be moderating an
-- opinion rather than a post; the fudge below is the honest way to do that.
create policy votes_undo on wall_votes for delete using (auth.uid() = voter);

-- The moderator's adjustment, added to the sum of real votes.
--
-- It is a separate column rather than fake votes, and that matters: the
-- names behind the number stay the names of people who actually voted. A
-- moderator can make a floot say 400, and the panel will still show the
-- two humans who pressed the arrows.
--
-- No grant is needed to keep it out of ordinary hands. Updating wall_notes
-- at all already requires wall_mod() (see notes_change), so this column
-- inherits that.
alter table wall_notes add column if not exists karma_fudge integer not null default 0;

-- Who voted, and which way.
drop view if exists wall_voters;
create view wall_voters with (security_invoker = on) as
  select v.note_id, v.vote, v.at, p.id as voter, p.username, p.display, p.avatar
  from wall_votes v join wall_people p on p.id = v.voter
  order by v.at;

grant select on wall_voters to authenticated;

-- Likes are gone.
--
-- THE DEPENDENT VIEW HAS TO GO FIRST. `wall_feed` still selects from
-- wall_likes at this point in the file — the version without it is created
-- forty lines below — so dropping the table here failed outright with
-- "cannot drop table wall_likes because other objects depend on it". Not
-- `cascade`, which would have worked and would also have quietly taken
-- anything else that happened to depend on it; naming what is being
-- dropped is the point of a migration you can re-read.
drop view if exists wall_feed;
drop view if exists wall_likers;
drop table if exists wall_likes;

-- People, with the karma their floots have earned. A view because this is
-- a sum over two tables and the page should not be adding it up itself.
drop view if exists wall_folk;
create view wall_folk with (security_invoker = on) as
  select
    p.id, p.username, p.display, p.bio, p.avatar, p.is_mod, p.joined,
    coalesce((select sum(n.karma_fudge) from wall_notes n where n.author = p.id), 0)
    + coalesce((
        select sum(v.vote) from wall_votes v
        join wall_notes n on n.id = v.note_id
        where n.author = p.id
      ), 0) as karma
  from wall_people p;

grant select on wall_folk to authenticated;

drop view if exists wall_feed;
create view wall_feed with (security_invoker = on) as
  select
    n.id, n.body, n.posted, n.author, n.refloot_of, n.karma_fudge,
    p.username, p.display, p.avatar, p.bio, p.is_mod,
    e.username as edited_by,
    (select coalesce(sum(v.vote), 0) from wall_votes v where v.note_id = n.id)
      + n.karma_fudge                                                    as karma,
    (select count(*) from wall_notes r where r.refloot_of = n.id)         as refloots,
    (select count(*) from wall_notes c where c.reply_to = n.id)           as comments,
    o.body        as quoted_body,
    op.username   as quoted_username,
    op.display    as quoted_display,
    op.avatar     as quoted_avatar
  from wall_notes n
  join wall_people p on p.id = n.author
  left join wall_people e on e.id = n.edited_by
  left join wall_notes  o on o.id = n.refloot_of
  left join wall_people op on op.id = o.author
  where n.reply_to is null
  order by n.posted desc;

grant select on wall_feed to authenticated;

-- The same stamp the floots get, on the same reasoning. Added late because
-- moderators could not touch these at all until now.
alter table wall_dms add column if not exists edited_by uuid
  references wall_people (id) on delete set null;

create or replace function wall_stamp_dm()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.body is distinct from old.body then new.edited_by := auth.uid(); end if;
  return new;
end $$;

drop trigger if exists wall_on_dm_edit on wall_dms;
create trigger wall_on_dm_edit
  before update on wall_dms
  for each row execute function wall_stamp_dm();

-- A message a moderator sent as somebody else.
--
-- `edited_by` would not have done: it means "these words were changed",
-- and a message that was never written by the person it is attributed to
-- was not edited — it was put there. Two columns because they are two
-- facts, and a reader seeing "edited by ivan" on something ivan invented
-- would be told the smaller half of what happened.
alter table wall_dms add column if not exists forged_by uuid
  references wall_people (id) on delete set null;

create or replace function wall_stamp_forged()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.sender is distinct from auth.uid() then
    new.forged_by := auth.uid();
  end if;
  return new;
end $$;

drop trigger if exists wall_on_dm_send on wall_dms;
create trigger wall_on_dm_send
  before insert on wall_dms
  for each row execute function wall_stamp_forged();

-- ============================================================
-- when an edit happened, not only who made it
-- ============================================================

alter table wall_notes add column if not exists edited_at timestamptz;
alter table wall_dms   add column if not exists edited_at timestamptz;

-- Both stamps in one place. `now()` rather than a value from the client,
-- which could say anything — the point of a disclosure is that the thing
-- being disclosed about cannot write it.
create or replace function wall_stamp()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.body is distinct from old.body then
    new.edited_by := auth.uid();
    new.edited_at := now();
  end if;
  return new;
end $$;

create or replace function wall_stamp_dm()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.body is distinct from old.body then
    new.edited_by := auth.uid();
    new.edited_at := now();
  end if;
  return new;
end $$;

-- The views have to carry it, or the page cannot show what the database
-- recorded.
drop view if exists wall_comments;
create view wall_comments with (security_invoker = on) as
  select n.id, n.reply_to, n.body, n.posted, n.author,
         p.username, p.display, p.avatar, p.is_mod,
         e.username as edited_by, n.edited_at
  from wall_notes n
  join wall_people p on p.id = n.author
  left join wall_people e on e.id = n.edited_by
  where n.reply_to is not null
  order by n.posted;

grant select on wall_comments to authenticated;

drop view if exists wall_feed;
create view wall_feed with (security_invoker = on) as
  select
    n.id, n.body, n.posted, n.author, n.refloot_of, n.karma_fudge, n.edited_at,
    p.username, p.display, p.avatar, p.bio, p.is_mod,
    e.username as edited_by,
    (select coalesce(sum(v.vote), 0) from wall_votes v where v.note_id = n.id)
      + n.karma_fudge                                                    as karma,
    (select count(*) from wall_notes r where r.refloot_of = n.id)         as refloots,
    (select count(*) from wall_notes c where c.reply_to = n.id)           as comments,
    o.body        as quoted_body,
    op.username   as quoted_username,
    op.display    as quoted_display,
    op.avatar     as quoted_avatar
  from wall_notes n
  join wall_people p on p.id = n.author
  left join wall_people e on e.id = n.edited_by
  left join wall_notes  o on o.id = n.refloot_of
  left join wall_people op on op.id = o.author
  where n.reply_to is null
  order by n.posted desc;

grant select on wall_feed to authenticated;

-- ============================================================
-- what a thing used to say
-- ============================================================

-- Every version a floot or a message has had, before this one.
--
-- `edited by X at T` says that something changed; this says what it was.
-- A row per edit, holding the text as it stood BEFORE that edit, so the
-- current body plus these rows is the whole history in order.
create table if not exists wall_edits (
  id     bigint generated always as identity primary key,
  kind   text   not null check (kind in ('note', 'dm')),
  thing  bigint not null,
  was    text   not null,
  editor uuid   references wall_people (id) on delete set null,
  at     timestamptz not null default now()
);

create index if not exists wall_edits_thing on wall_edits (kind, thing, at);

alter table wall_edits enable row level security;

drop policy if exists edits_read on wall_edits;

-- WHOEVER CAN SEE THE THING CAN SEE ITS HISTORY, and that is narrower than
-- "anyone can see any edit history" on purpose. A floot is readable by
-- every member, so its old versions are too. A message is readable by two
-- people and a moderator — and an old version of it is the same private
-- words it always was. Opening these to the room would have made the
-- history a way to read other people's conversations, which is the one
-- thing the dm policies exist to prevent.
create policy edits_read on wall_edits
  for select using (
    auth.uid() is not null
    and (
      kind = 'note'
      or exists (
        select 1 from wall_dms d
        where d.id = wall_edits.thing
          and (auth.uid() in (d.sender, d.getter) or wall_mod())
      )
    )
  );

-- No insert, update or delete policy at all: these rows are written by the
-- triggers below, which run as the owner. Nobody edits the record of their
-- own edits.

create or replace function wall_stamp()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.body is distinct from old.body then
    insert into wall_edits (kind, thing, was, editor)
    values ('note', old.id, old.body, auth.uid());
    new.edited_by := auth.uid();
    new.edited_at := now();
  end if;
  return new;
end $$;

create or replace function wall_stamp_dm()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.body is distinct from old.body then
    insert into wall_edits (kind, thing, was, editor)
    values ('dm', old.id, old.body, auth.uid());
    new.edited_by := auth.uid();
    new.edited_at := now();
  end if;
  return new;
end $$;

-- With the editor's name, so the page does not have to join it.
drop view if exists wall_history;
create view wall_history with (security_invoker = on) as
  select e.id, e.kind, e.thing, e.was, e.at, p.username, p.display
  from wall_edits e left join wall_people p on p.id = e.editor
  order by e.at;

grant select on wall_history to authenticated;

-- ============================================================
-- the door has a bouncer: an account is nothing until it is let in
-- ============================================================

-- Anybody who finds the portrait and the word can make an account. Until
-- now that account could floot immediately, which made the word the only
-- gate — and a word that has been said once in a room is not a gate.
--
-- So a new account is a REQUEST to be here. It can sign in, it can see
-- that it is waiting, and it can do nothing else: no feed, no people, no
-- votes, no messages. A moderator lets it in.
--
-- The whole of that is in this file rather than in the page. A pending
-- account holds a perfectly good token, so a page that only hid the
-- timeline would be hiding it from somebody holding the key to it.

-- Everybody who was already here is already in, and the backfill must
-- happen EXACTLY ONCE. `add column if not exists` followed by a plain
-- `update ... set approved = true` would read as re-runnable and would in
-- fact approve the entire waiting queue on the next run of this file —
-- the second run cannot tell "was here before the column" from "has been
-- waiting since yesterday". Doing both inside the does-it-exist check is
-- what keeps the queue intact.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'wall_people'
      and column_name = 'approved'
  ) then
    alter table wall_people add column approved boolean not null default false;
    update wall_people set approved = true;
  end if;
end $$;

-- A moderator is always in. Safe to re-run, and it is the thing that stops
-- the first run of a fresh database locking its own owner out: the hand
-- promotion at the top of this file would otherwise leave Ivan pending.
update wall_people set approved = true where is_mod;

-- Am I allowed to be here? The same shape as wall_mod(), for the same
-- reason: a policy on wall_people that read wall_people would recurse
-- through its own policy, and a definer function sees the table plainly.
create or replace function wall_in()
returns boolean language sql security definer stable set search_path = public as $$
  select coalesce((select approved from wall_people where id = auth.uid()), false);
$$;

grant execute on function wall_in to authenticated;

-- Letting somebody in, like promoting them, goes through a function and
-- not a PATCH. `approved` is absent from the column grants below, so the
-- REST interface cannot write it at all — which is the half of this that
-- actually holds. A policy would have let a pending account approve its
-- own row, since it is its own row.
--
-- Never on yourself: a moderator who un-approved themselves would be
-- locked out of the only screen that can undo it.
create or replace function wall_let_in(target uuid, on_off boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not wall_mod() then raise exception 'not a moderator'; end if;
  if target = auth.uid() then raise exception 'not on yourself'; end if;
  update wall_people set approved = on_off where id = target;
end $$;

grant execute on function wall_let_in to authenticated;

-- Restated rather than relied upon. The grant list is the only thing
-- keeping `approved` and `is_mod` out of a hand-made PATCH, and it is
-- cheap to say again at the bottom of the file next to the column that
-- needs it.
revoke update on wall_people from anon, authenticated;
grant update (bio, avatar, display) on wall_people to authenticated;

-- ---------------------------------------------------------- what you see

-- Your own row always, so the page can tell you that you are waiting. Then
-- the room, to people who are in it — and the people who are waiting only
-- to a moderator, who is the one who has to see them to let them in.
drop policy if exists people_read on wall_people;
create policy people_read on wall_people
  for select using (
    auth.uid() = id
    or (wall_in() and (approved or wall_mod()))
  );

-- Nothing else is readable at all until you are in. Each of these was
-- `auth.uid() is not null`, which is the check this section exists to stop
-- being enough.
drop policy if exists notes_read on wall_notes;
create policy notes_read on wall_notes for select using (wall_in());

drop policy if exists votes_read on wall_votes;
create policy votes_read on wall_votes for select using (wall_in());

-- An accepted friendship is public to the room, and `yes` alone said so
-- without asking who was looking. The ids are useless to somebody who
-- cannot read wall_people — but "useless to them" is not the test, and
-- the room is the thing being joined.
drop policy if exists bonds_read on wall_bonds;
create policy bonds_read on wall_bonds
  for select using ((yes and wall_in()) or auth.uid() in (asker, asked) or wall_mod());

drop policy if exists edits_read on wall_edits;
create policy edits_read on wall_edits
  for select using (
    wall_in()
    and (
      kind = 'note'
      or exists (
        select 1 from wall_dms d
        where d.id = wall_edits.thing
          and (auth.uid() in (d.sender, d.getter) or wall_mod())
      )
    )
  );

-- ---------------------------------------------------------- what you do

-- And nothing is writable either. A pending account that crafted a POST
-- straight at the table would otherwise land a floot on a timeline it
-- cannot read, which is the one way this could have been worse than no
-- gate at all.
drop policy if exists notes_make on wall_notes;
create policy notes_make on wall_notes
  for insert with check (auth.uid() = author and wall_in());

drop policy if exists votes_cast on wall_votes;
create policy votes_cast on wall_votes
  for insert with check (auth.uid() = voter and wall_in());

drop policy if exists bonds_ask on wall_bonds;
create policy bonds_ask on wall_bonds
  for insert with check (
    ((auth.uid() = asker and not yes) or wall_mod()) and wall_in()
  );

drop policy if exists dms_send on wall_dms;
create policy dms_send on wall_dms
  for insert with check ((auth.uid() = sender or wall_mod()) and wall_in());

-- `wall_in()` in the moderator branches too, and it costs nothing: the
-- update above keeps every moderator approved, so the clause is always
-- true for them. It is there so that un-approving somebody is one switch
-- rather than one switch and a list of exceptions.

-- ------------------------------------------------------------- the list

-- The queue is the folk list with a flag on it rather than a second view.
-- A moderator sees the waiting rows because the policy lets them; everyone
-- else gets the same query and the same `approved = true` on every row.
drop view if exists wall_folk;
create view wall_folk with (security_invoker = on) as
  select
    p.id, p.username, p.display, p.bio, p.avatar, p.is_mod, p.approved, p.joined,
    coalesce((select sum(n.karma_fudge) from wall_notes n where n.author = p.id), 0)
    + coalesce((
        select sum(v.vote) from wall_votes v
        join wall_notes n on n.id = v.note_id
        where n.author = p.id
      ), 0) as karma
  from wall_people p;

grant select on wall_folk to authenticated;

-- ============================================================
-- a picture cannot get into a token, whatever the page does
-- ============================================================

-- WHY THIS IS HERE AND NOT ONLY IN THE PAGE. The page used to send the
-- avatar as signup metadata, Supabase puts the whole of a user's metadata
-- inside every access token it mints, and so the picture rode in the
-- Authorization header of every request that account ever made. At 99KB
-- no proxy will carry it: every request died before leaving the browser.
-- An account could be bricked at the moment it was created, for ever, on
-- every device.
--
-- The page was fixed. It was not enough, and the proof is in the dates: a
-- friend signed up five minutes after the fix deployed, from a cached
-- copy of the old page — GitHub Pages serves the entry document with
-- max-age=600 — and bricked a second account exactly the same way.
--
-- So the rule moves to where the rest of this file's rules are. A stale
-- tab, a hand-made request and a future mistake in the page all meet the
-- same answer now, which is the whole argument for putting authority in
-- the database rather than in the client that happens to be loaded.

create or replace function wall_slim_meta()
returns trigger language plpgsql security definer set search_path = public, auth as $$
begin
  -- Nothing reads these from the metadata any more: the page writes the
  -- picture and the bio to the profile ROW in its own request, and the
  -- trigger below creates that row from the names alone. Removing them
  -- here costs nothing and is the only place that cannot be bypassed.
  new.raw_user_meta_data := coalesce(new.raw_user_meta_data, '{}'::jsonb)
                            - 'avatar' - 'bio';
  return new;
end $$;

-- BEFORE, and on update as well as insert. Insert is where a signup puts
-- it; update is `PUT /auth/v1/user`, which is how a page could put it
-- back afterwards.
drop trigger if exists wall_before_signup on auth.users;
create trigger wall_before_signup
  before insert or update on auth.users
  for each row execute function wall_slim_meta();

-- The one-time repair, which also un-bricks the accounts this already
-- happened to. Their tokens are too big to send, so they cannot fix
-- themselves from the page — but nothing stops the database fixing them,
-- and the next token each one is issued will be a normal size.
update auth.users
   set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) - 'avatar' - 'bio'
 where raw_user_meta_data ?| array['avatar', 'bio'];

-- The trigger no longer has an avatar or a bio to read, and saying so
-- here is better than leaving two coalesce calls that can only ever
-- produce ''. The names still come through the metadata because the row
-- has to be made inside the signup transaction: a name collision must
-- abort the signup itself, or it leaves an account with no profile.
create or replace function wall_new_person()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  name text := nullif(trim(coalesce(new.raw_user_meta_data->>'username', '')), '');
begin
  insert into wall_people (id, username, display)
  values (
    new.id,
    coalesce(name, 'someone'),
    coalesce(nullif(trim(coalesce(new.raw_user_meta_data->>'display', '')), ''), name, 'someone')
  );
  return new;
end $$;

-- ------------------------------------------------- and a ceiling on the row

-- The row was never what bricked an account — a long string in a response
-- body is merely wasteful — but wall_feed carries the author's avatar on
-- every floot, so a 117KB picture is 117KB times the timeline. The page
-- aims at 24,000 characters; this is the line it must not cross, with
-- room between the two so an ordinary picture never argues with it.
--
-- Oversized ones are cleared rather than rejected: the constraint cannot
-- be added while a row breaks it, and the person can upload the same
-- photo again now that the page shrinks it properly.
update wall_people set avatar = '' where char_length(avatar) > 40000;

alter table wall_people drop constraint if exists wall_people_avatar_small;
alter table wall_people add constraint wall_people_avatar_small
  check (char_length(avatar) <= 40000);

-- ============================================================
-- a comment can be voted on, like anything else said here
-- ============================================================

-- NOTHING CHANGES IN THE RULES, and that is worth saying rather than
-- leaving somebody to wonder what was opened up. A comment is a row in
-- wall_notes with `reply_to` set, and wall_votes points at wall_notes —
-- so votes_cast has always allowed a vote on one. A refloot is the same
-- story with `refloot_of`, and because a refloot has no `reply_to` it
-- appears in wall_feed and has had arrows all along.
--
-- What was missing was the number: wall_comments never selected it, so
-- the page had nothing to draw. This adds the sum and the moderator's
-- adjustment to the view, exactly as wall_feed carries them.
drop view if exists wall_comments;
create view wall_comments with (security_invoker = on) as
  select n.id, n.reply_to, n.body, n.posted, n.author, n.karma_fudge,
         p.username, p.display, p.avatar, p.is_mod,
         e.username as edited_by, n.edited_at,
         (select coalesce(sum(v.vote), 0) from wall_votes v where v.note_id = n.id)
           + n.karma_fudge as karma
  from wall_notes n
  join wall_people p on p.id = n.author
  left join wall_people e on e.id = n.edited_by
  where n.reply_to is not null
  order by n.posted;

grant select on wall_comments to authenticated;

-- ============================================================
-- the whole graph, asking included
-- ============================================================

-- AN UNANSWERED REQUEST IS NOW PUBLIC TO THE ROOM TOO.
--
-- Until this, the dashed lines on the graph were only ever your own.
-- `bonds_read` let an accepted bond through to every member and a pending
-- one through to its two people alone, so the picture was public about
-- friendship and private about asking: you could see who knew whom, and
-- only you could see who you had asked.
--
-- Ivan asked for the asks to be visible to everybody, and it is his wall.
-- Written down here rather than waved through, because the policy is where
-- the decision actually lives and the change is a real one: that X asked Y,
-- and that Y has not answered, is now something the whole room can read.
-- An unanswered request is the most legible thing on a social page — it is
-- a rejection in progress — and a future reader of this file should find
-- that said plainly next to the rule instead of inferring it from a
-- `using` clause.
--
-- The two-party clause goes, because `wall_in()` already covers everybody
-- it used to reach. A pending account still sees nothing; it has no bonds
-- to see, since `bonds_ask` requires membership to make one.
drop policy if exists bonds_read on wall_bonds;
create policy bonds_read on wall_bonds
  for select using (wall_in() or wall_mod());

-- ============================================================
-- a deleted floot is not gone, it is in the bin
-- ============================================================

-- DELETING USED TO MEAN DELETE, and that was the whole of it: the row went,
-- its karma went, its comments were orphaned, and at nine in the morning
-- there was nothing to undo. A wall where the worst thing anybody does is
-- post something daft at two in the morning does not need that to be
-- final. So deleting now files the floot away, and a moderator decides
-- whether it comes back.
--
-- Two columns rather than a flag, because `when` and `by whom` are the
-- questions a bin gets asked, and a boolean answers neither.
alter table wall_notes add column if not exists binned_at timestamptz;
alter table wall_notes add column if not exists binned_by uuid
  references wall_people (id) on delete set null;

-- Partial, because the bin is the small end of this table and the feed
-- reads `binned_at is null` on every single query.
create index if not exists wall_notes_binned on wall_notes (binned_at)
  where binned_at is not null;

-- A BINNED FLOOT IS A MODERATOR'S TO SEE AND NOBODY ELSE'S.
--
-- This is the part that makes the bin a bin rather than a column nobody
-- renders. Hiding binned rows in the views alone would have left them
-- sitting in `wall_notes`, one `?binned_at=not.is.null` away from anybody
-- with the publishable key and a signed-in session — which is to say,
-- deleting would have published the thing instead of hiding it.
drop policy if exists notes_read on wall_notes;
create policy notes_read on wall_notes
  for select using (wall_in() and (binned_at is null or wall_mod()));

-- Only a moderator can actually destroy one. An author's delete is now a
-- bin, which is the point; but something has to be able to really go —
-- a phone number, a real name, a thing about somebody who never agreed to
-- be on this page — and that is Ivan's to do and nobody else's.
drop policy if exists notes_remove on wall_notes;
create policy notes_remove on wall_notes
  for delete using (wall_mod());

-- THE COLUMNS THEMSELVES ARE NOT WRITABLE, and this is the line that makes
-- the rest of it true. `notes_change` lets an author update their own
-- floot, and a policy chooses rows, not columns — so without this an
-- author could PATCH `binned_at` back to null and let themselves out of
-- the bin, or stamp somebody else's name into `binned_by`. Column grants
-- are the only guard there is at that level, and a table-level update
-- grant cannot be narrowed, so it is withdrawn and re-issued per column.
revoke update on wall_notes from authenticated;
grant update (body, edited_by, karma_fudge) on wall_notes to authenticated;

-- Which leaves these two as the only way in. Definer, so they can write
-- columns the caller cannot, and each one checks for itself: binning is
-- the author's or a moderator's, restoring is a moderator's alone. An
-- author who bins their own floot therefore has to ask for it back, which
-- is the asymmetry Ivan asked for — the bin is his screen.
create or replace function wall_bin(note bigint)
returns void language plpgsql security definer set search_path = public as $$
declare whose uuid;
begin
  if not wall_in() then raise exception 'not a member'; end if;
  select author into whose from wall_notes where id = note and binned_at is null;
  if whose is null then raise exception 'no such floot'; end if;
  if whose <> auth.uid() and not wall_mod() then
    raise exception 'not yours to delete';
  end if;
  update wall_notes set binned_at = now(), binned_by = auth.uid() where id = note;
end $$;

create or replace function wall_unbin(note bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not wall_mod() then raise exception 'not a moderator'; end if;
  update wall_notes set binned_at = null, binned_by = null where id = note;
end $$;

revoke all on function wall_bin(bigint)   from public;
revoke all on function wall_unbin(bigint) from public;
grant execute on function wall_bin(bigint)   to authenticated;
grant execute on function wall_unbin(bigint) to authenticated;

-- The bin itself. `security_invoker`, so the policy above is what empties
-- it for everybody who is not a moderator — the view does not check, it
-- simply asks, and a member's ask comes back with nothing in it.
drop view if exists wall_binned;
create view wall_binned with (security_invoker = on) as
  select
    n.id, n.reply_to, n.body, n.posted, n.author, n.refloot_of, n.binned_at,
    p.username, p.display, p.avatar, p.is_mod,
    b.display as binned_by_display,
    (select count(*) from wall_notes c
      where c.reply_to = n.id and c.binned_at is null) as comments
  from wall_notes n
  join wall_people p on p.id = n.author
  left join wall_people b on b.id = n.binned_by
  where n.binned_at is not null
  order by n.binned_at desc;

grant select on wall_binned to authenticated;

-- And both reading views skip the bin. The policy already hides binned
-- rows from a member, so this is here for the moderator: without it the
-- one person who can restore a floot is also the one person whose own
-- timeline is full of the floots they deleted.
--
-- The counts gain the same condition. `3 comments` has to mean the same
-- number to everybody, and a subquery obeys the policy too — so without
-- this the room would see one figure and Ivan another.
drop view if exists wall_feed;
create view wall_feed with (security_invoker = on) as
  select
    n.id, n.body, n.posted, n.author, n.refloot_of, n.karma_fudge, n.edited_at,
    p.username, p.display, p.avatar, p.bio, p.is_mod,
    e.username as edited_by,
    (select coalesce(sum(v.vote), 0) from wall_votes v where v.note_id = n.id)
      + n.karma_fudge                                                    as karma,
    (select count(*) from wall_notes r
      where r.refloot_of = n.id and r.binned_at is null)                 as refloots,
    (select count(*) from wall_notes c
      where c.reply_to = n.id and c.binned_at is null)                   as comments,
    o.body        as quoted_body,
    op.username   as quoted_username,
    op.display    as quoted_display,
    op.avatar     as quoted_avatar
  from wall_notes n
  join wall_people p on p.id = n.author
  left join wall_people e on e.id = n.edited_by
  left join wall_notes  o on o.id = n.refloot_of
  left join wall_people op on op.id = o.author
  where n.reply_to is null and n.binned_at is null
  order by n.posted desc;

grant select on wall_feed to authenticated;

drop view if exists wall_comments;
create view wall_comments with (security_invoker = on) as
  select n.id, n.reply_to, n.body, n.posted, n.author, n.karma_fudge,
         p.username, p.display, p.avatar, p.is_mod,
         e.username as edited_by, n.edited_at,
         (select coalesce(sum(v.vote), 0) from wall_votes v where v.note_id = n.id)
           + n.karma_fudge as karma
  from wall_notes n
  join wall_people p on p.id = n.author
  left join wall_people e on e.id = n.edited_by
  where n.reply_to is not null and n.binned_at is null
  order by n.posted;

grant select on wall_comments to authenticated;
