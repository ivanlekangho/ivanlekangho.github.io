/**
 * Where the comment wall lives.
 *
 * BOTH OF THESE ARE MEANT TO BE PUBLIC. A publishable key identifies the
 * project and is designed to sit in browser code; every protection that
 * matters is in the database (see supabase/schema.sql, where row level
 * security decides what a request may do based on who signed in, not on
 * which key asked). So they are committed rather than threaded through
 * build secrets, which on a static site would be theatre — the bundle is
 * public either way, and the machinery only makes the build harder to run.
 *
 * WHAT MUST NEVER GO HERE is the secret key — `sb_secret_…`, shown on the
 * same settings page a few centimetres away, and called `service_role` in
 * older projects. It bypasses row level security completely. In a web page
 * it hands every table, including every account, to anybody who opens
 * devtools. There is no use for it in this repository at all: the schema
 * is applied from the Supabase SQL editor, which is already authenticated.
 *
 * If one is ever pasted into a file here by mistake, changing the file is
 * not the fix. The key has to be rotated in the dashboard, because
 * anything that has seen it keeps working until it is.
 */

/* Widened to `string`, because with the literal types TypeScript knows
   these are not empty and calls the emptiness check below unreachable. The
   check is for whoever clones this with the constants blanked out. */
export const WALL_URL: string = 'https://ahwktogqpjxwomkcgvyk.supabase.co'
export const WALL_KEY: string = 'sb_publishable__TQ2SAKU2SZtaVTyMChwpg_lj4rYXMv'

export const wallReady = WALL_URL !== '' && WALL_KEY !== ''
