/**
 * Demo data seed: fills every table with realistic, connected data so the app has
 * something to show and missing features are easy to spot.
 *
 *   npm run seed                       fill (refuses if seed data is already there)
 *   npm run seed -- --reset            remove the previous seed data, then fill again
 *   npm run seed -- --reset-only       only remove the seed data
 *   npm run seed -- --dry-run          do everything inside a transaction, then roll back
 *   npm run seed -- --share-existing   also switch ~70% of existing private memories to 'friends'
 *   npm run seed -- --existing-new=8   new memories to add to each existing user (default 8)
 *
 * Reads only DB_HOST, DB_PORT, DB_USERNAME, DB_PASSWORD, DB_NAME (and optional DB_SSL=false
 * for a local MySQL without TLS) from .env, so it needs no Cloudinary or JWT settings.
 *
 * What it does to EXISTING data (never deletes or overwrites a value):
 *   - users: fills display_name, bio, photo and email_verified_at where they are NULL
 *   - memories: fills description, time, timezone, place and Spotify track where NULL,
 *     adds photos (and sometimes a voice note) to memories without media, adds tags to
 *     memories without tags, and stars ~20% when the user has no favourites
 *   - adds tags, new memories, collections, saved places, reminders, notifications and
 *     friendships with the demo users to every existing account
 *
 * Every row the seed creates has an id starting with "5eed", which is how --reset finds
 * them. Filled-in columns on existing rows are not undone by --reset.
 *
 * Images point at picsum.photos / i.pravatar.cc and audio at soundhelix.com; their
 * storage keys start with "seed/", so deleting them through the API only asks Cloudinary
 * to delete an image that does not exist (treated as already deleted).
 */
import "dotenv/config";
import { createHash, randomBytes } from "node:crypto";
import mysql from "mysql2/promise";
import { hashPassword } from "../../utils/security/hash";
import {
  AUDIO_URLS,
  COMMENTS,
  DEMO_PASSWORD,
  DEMO_USERS,
  DESCRIPTION_POOLS,
  DEVICES,
  FEEDBACK_TEXTS,
  GENERIC_LINES,
  PHOTO_CAPTIONS,
  PLACES,
  SAVED_PLACE_NOTES,
  STORIES,
  TAGS,
  avatarUrl,
  photoUrl,
  type Story,
} from "./data";

// ---------------------------------------------------------------- helpers

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const option = (name: string, fallback: number) => {
  const found = args.find((a) => a.startsWith(`--${name}=`));
  return found ? Number(found.split("=")[1]) : fallback;
};

const SEED_PREFIX = "5eed";
const LIKE_SEED = `${SEED_PREFIX}%`;

/** A valid v4 UUID whose first 4 hex digits are "5eed". */
const sid = (): string => {
  const h = randomBytes(16).toString("hex");
  const variant = "89ab"[parseInt(h[16]!, 16) % 4];
  return `${SEED_PREFIX}${h.slice(4, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

// Deterministic choices (ids stay random) so two runs produce the same shape of data.
let rngState = 20261214;
const rand = (): number => {
  rngState |= 0;
  rngState = (rngState + 0x6d2b79f5) | 0;
  let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
const chance = (p: number) => rand() < p;
const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;
const shuffle = <T>(list: readonly T[]): T[] => {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
};
const sample = <T>(list: readonly T[], n: number): T[] => shuffle(list).slice(0, Math.max(0, n));

const NOW = new Date();
const DAY = 86_400_000;
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const dt = (d: Date) => `${ymd(d)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
const addMs = (d: Date, ms: number) => new Date(d.getTime() + ms);
const minDate = (a: Date, b: Date) => (a < b ? a : b);
/** A moment between `from` and `to` (never after now). */
const between = (from: Date, to: Date = NOW) => {
  const end = minDate(to, NOW).getTime();
  const start = Math.min(from.getTime(), end);
  return new Date(start + rand() * (end - start));
};
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const randomTokenHash = () => sha256(randomBytes(32).toString("hex"));
const fromDb = (value: Date | string) => (value instanceof Date ? value : new Date(`${value}`.replace(" ", "T") + "Z"));

const titleCase = (username: string) =>
  username
    .split(/[._\-\s]+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join(" ");

type Row = Record<string, unknown>;

/** Bulk insert in chunks. Every row must have the same keys. */
const insert = async (conn: mysql.Connection, table: string, rows: Row[]) => {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]!);
  for (let i = 0; i < rows.length; i += 400) {
    const chunk = rows.slice(i, i + 400).map((r) =>
      cols.map((c) => {
        const v = r[c];
        if (v instanceof Date) return dt(v);
        if (v !== null && typeof v === "object") return JSON.stringify(v);
        return v === undefined ? null : v;
      }),
    );
    await conn.query(`INSERT INTO \`${table}\` (${cols.map((c) => `\`${c}\``).join(", ")}) VALUES ?`, [chunk]);
  }
  counts[table] = (counts[table] ?? 0) + rows.length;
};
const counts: Record<string, number> = {};
const updated: Record<string, number> = {};

// ---------------------------------------------------------------- reset

const resetSeed = async (conn: mysql.Connection) => {
  const s = mysql.escape(LIKE_SEED);
  const statements = [
    `DELETE FROM media_comparisons WHERE id LIKE ${s} OR user_id LIKE ${s} OR left_media_asset_id LIKE ${s} OR right_media_asset_id LIKE ${s}`,
    `DELETE FROM recommendation_feedback WHERE id LIKE ${s} OR user_id LIKE ${s}`,
    `DELETE FROM activity_logs WHERE id LIKE ${s} OR user_id LIKE ${s}`,
    `UPDATE activity_logs SET memory_id = NULL WHERE memory_id LIKE ${s}`,
    `UPDATE activity_logs SET collection_id = NULL WHERE collection_id LIKE ${s}`,
    `DELETE FROM notifications WHERE id LIKE ${s} OR user_id LIKE ${s}`,
    `DELETE FROM reminders WHERE id LIKE ${s} OR user_id LIKE ${s} OR memory_id LIKE ${s} OR saved_place_id LIKE ${s}`,
    `DELETE FROM reactions WHERE user_id LIKE ${s} OR memory_id LIKE ${s}`,
    `DELETE FROM comments WHERE id LIKE ${s} OR user_id LIKE ${s} OR memory_id LIKE ${s}`,
    `DELETE FROM collection_invitations WHERE id LIKE ${s} OR collection_id LIKE ${s} OR invited_by_user_id LIKE ${s} OR invitee_user_id LIKE ${s}`,
    `DELETE FROM collection_members WHERE collection_id LIKE ${s} OR user_id LIKE ${s}`,
    `DELETE FROM collection_memories WHERE collection_id LIKE ${s} OR memory_id LIKE ${s}`,
    `UPDATE collection_memories SET added_by = NULL WHERE added_by LIKE ${s}`,
    `UPDATE collections SET cover_media_id = NULL WHERE cover_media_id LIKE ${s}`,
    `DELETE FROM collections WHERE id LIKE ${s} OR user_id LIKE ${s}`,
    `UPDATE saved_places SET cover_media_id = NULL WHERE cover_media_id LIKE ${s}`,
    `DELETE FROM saved_places WHERE id LIKE ${s} OR user_id LIKE ${s}`,
    `DELETE FROM memory_tags WHERE memory_id LIKE ${s} OR tag_id LIKE ${s}`,
    `DELETE FROM media_assets WHERE id LIKE ${s} OR user_id LIKE ${s} OR memory_id LIKE ${s}`,
    `DELETE FROM memories WHERE id LIKE ${s} OR user_id LIKE ${s}`,
    `DELETE FROM tags WHERE id LIKE ${s} OR user_id LIKE ${s}`,
    `DELETE FROM friendships WHERE id LIKE ${s} OR requester_id LIKE ${s} OR addressee_id LIKE ${s}`,
    `DELETE FROM auth_sessions WHERE id LIKE ${s} OR user_id LIKE ${s}`,
    `DELETE FROM password_reset_tokens WHERE id LIKE ${s} OR user_id LIKE ${s}`,
    `DELETE FROM users WHERE id LIKE ${s}`,
    // Seed places are kept: existing memories may point at them now, and the next run reuses them.
  ];
  for (const sql of statements) {
    const [result] = await conn.query<mysql.ResultSetHeader>(sql);
    const table = sql.split(/\s+/)[sql.startsWith("UPDATE") ? 1 : 2]!;
    if (result.affectedRows && sql.startsWith("DELETE")) {
      console.log(`  removed ${result.affectedRows} from ${table}`);
    }
  }
};

// ---------------------------------------------------------------- model kept in memory

interface U {
  id: string;
  username: string;
  email: string;
  existing: boolean;
  active: boolean;
  createdAt: Date;
}
interface M {
  id: string;
  userId: string;
  placeId: string | null;
  placeSlug: string | null;
  title: string;
  date: Date; // memory date + time, UTC
  createdAt: Date;
  visibility: "private" | "friends";
  deleted: boolean;
  tags: string[];
  story?: Story;
  isNew: boolean;
}
interface Photo {
  id: string;
  memoryId: string;
  userId: string;
  url: string;
  placeId: string | null;
  createdAt: Date;
}

const main = async () => {
  const dryRun = flag("dry-run");
  const reset = flag("reset") || flag("reset-only");
  const resetOnly = flag("reset-only");
  const shareExisting = flag("share-existing");
  const existingNew = option("existing-new", 8);

  for (const key of ["DB_HOST", "DB_USERNAME", "DB_NAME"]) {
    if (!process.env[key]) throw new Error(`Missing ${key} in .env`);
  }
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT ?? 3306),
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD ?? "",
    database: process.env.DB_NAME,
    charset: "utf8mb4_unicode_ci",
    timezone: "Z",
    dateStrings: true,
    ssl: process.env.DB_SSL === "false" ? undefined : { minVersion: "TLSv1.2", rejectUnauthorized: true },
  });
  await conn.query("SET time_zone = '+00:00'");
  console.log(`Connected to ${process.env.DB_HOST}/${process.env.DB_NAME}${dryRun ? " (dry run)" : ""}`);

  await conn.beginTransaction();
  try {
    if (reset) {
      console.log("Removing previous seed data...");
      await resetSeed(conn);
    }
    if (!resetOnly) {
      const [already] = await conn.query<mysql.RowDataPacket[]>("SELECT COUNT(*) AS n FROM users WHERE id LIKE ?", [
        LIKE_SEED,
      ]);
      if (Number(already[0]!.n) > 0) {
        throw new Error("Seed data is already in this database. Run with --reset to replace it.");
      }
      await fill(conn, { shareExisting, existingNew });
    }
    if (dryRun) {
      await conn.rollback();
      console.log("Dry run: rolled back, nothing was saved.");
    } else {
      await conn.commit();
    }
    console.log("\nInserted:", counts);
    console.log("Filled in on existing rows:", updated);
    if (!resetOnly) console.log(`\nDemo users log in with their email and the password "${DEMO_PASSWORD}".`);
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    await conn.end();
  }
};

// ---------------------------------------------------------------- fill

const fill = async (conn: mysql.Connection, opts: { shareExisting: boolean; existingNew: number }) => {
  const q = async <T = mysql.RowDataPacket>(sql: string, params: unknown[] = []) =>
    (await conn.query<mysql.RowDataPacket[]>(sql, params))[0] as unknown as T[];

  // ---------- places (find-or-create by provider = 'seed')
  const placeIdBySlug = new Map<string, string>();
  const slugByPlaceId = new Map<string, string>();
  for (const row of await q<{ id: string; provider_place_id: string }>(
    "SELECT id, provider_place_id FROM places WHERE provider = 'seed'",
  )) {
    placeIdBySlug.set(row.provider_place_id, row.id);
  }
  const placeRows: Row[] = [];
  for (const p of PLACES) {
    if (placeIdBySlug.has(p.slug)) continue;
    const id = sid();
    placeIdBySlug.set(p.slug, id);
    placeRows.push({
      id, name: p.name, address: p.address, latitude: p.lat, longitude: p.lng,
      provider: "seed", provider_place_id: p.slug, created_at: addMs(NOW, -400 * DAY),
    });
  }
  await insert(conn, "places", placeRows);
  for (const [slug, id] of placeIdBySlug) slugByPlaceId.set(id, slug);
  const placeBySlug = new Map(PLACES.map((p) => [p.slug, p]));

  // ---------- users
  const users: U[] = [];
  const userRows: Row[] = [];
  for (const [i, du] of DEMO_USERS.entries()) {
    const id = sid();
    const createdAt = addMs(NOW, -int(300, 700) * DAY);
    const email = `${du.username}@example.com`;
    users.push({ id, username: du.username, email, existing: false, active: du.status !== "disabled", createdAt });
    userRows.push({
      id, username: du.username, email,
      password_hash: await hashPassword(DEMO_PASSWORD),
      display_name: du.displayName, bio: du.bio,
      photo_public_id: du.unverified ? null : `seed/avatars/${du.username}`,
      photo_url: du.unverified ? null : avatarUrl(du.username),
      status: du.status ?? "active",
      email_verified_at: du.unverified ? null : addMs(createdAt, 10 * 60_000),
      last_login_at: du.status === "disabled" ? addMs(NOW, -120 * DAY) : addMs(NOW, -int(0, 72) * 3_600_000),
      created_at: createdAt, updated_at: createdAt, deleted_at: null,
    });
    if (i === 0) console.log("Creating demo users (password hashing takes a moment)...");
  }
  await insert(conn, "users", userRows);

  const existingUsers = await q<{ id: string; username: string; email: string; display_name: string | null; bio: string | null; photo_url: string | null; email_verified_at: string | null; created_at: string; status: string }>(
    "SELECT id, username, email, display_name, bio, photo_url, email_verified_at, created_at, status FROM users WHERE id NOT LIKE ? AND deleted_at IS NULL",
    [LIKE_SEED],
  );
  for (const eu of existingUsers) {
    users.push({ id: eu.id, username: eu.username, email: eu.email, existing: true, active: eu.status === "active", createdAt: fromDb(eu.created_at) });
    const [res] = await conn.query<mysql.ResultSetHeader>(
      `UPDATE users SET
         display_name = COALESCE(display_name, ?),
         bio = COALESCE(bio, ?),
         photo_public_id = IF(photo_url IS NULL, ?, photo_public_id),
         photo_url = COALESCE(photo_url, ?),
         email_verified_at = COALESCE(email_verified_at, created_at)
       WHERE id = ?`,
      [titleCase(eu.username), pick(DEMO_USERS.slice(0, 7)).bio, `seed/avatars/${eu.username}`, avatarUrl(eu.username), eu.id],
    );
    if (res.changedRows) updated.users = (updated.users ?? 0) + 1;
  }
  const demo = users.filter((u) => !u.existing);
  const mainDemo = demo.slice(0, 7); // active and verified
  const ziad = demo[7]!;
  const laila = demo[8]!;
  const existing = users.filter((u) => u.existing);
  const userById = new Map(users.map((u) => [u.id, u]));

  // ---------- friendships
  const pairKey = (a: string, b: string) => [a, b].sort().join("|");
  const taken = new Set(
    (await q<{ requester_id: string; addressee_id: string }>("SELECT requester_id, addressee_id FROM friendships")).map(
      (r) => pairKey(r.requester_id, r.addressee_id),
    ),
  );
  const friends = new Map<string, Set<string>>();
  const friendOf = (id: string) => friends.get(id) ?? new Set<string>();
  const friendshipRows: Row[] = [];
  const pendingRequests: { id: string; from: string; to: string; at: Date }[] = [];
  const accepted: { id: string; requester: string; addressee: string; at: Date }[] = [];
  const befriend = (a: U, b: U, status: "accepted" | "pending") => {
    if (a.id === b.id || taken.has(pairKey(a.id, b.id))) return;
    taken.add(pairKey(a.id, b.id));
    const id = sid();
    // Pending requests are recent (still waiting), accepted ones can be old.
    const createdAt =
      status === "pending"
        ? between(addMs(NOW, -10 * DAY))
        : between(new Date(Math.max(a.createdAt.getTime(), b.createdAt.getTime())));
    const respondedAt = status === "accepted" ? between(createdAt, addMs(createdAt, 3 * DAY)) : null;
    friendshipRows.push({ id, requester_id: a.id, addressee_id: b.id, status, created_at: createdAt, responded_at: respondedAt });
    if (status === "accepted") {
      for (const [x, y] of [[a.id, b.id], [b.id, a.id]] as const) {
        if (!friends.has(x)) friends.set(x, new Set());
        friends.get(x)!.add(y);
      }
      accepted.push({ id, requester: a.id, addressee: b.id, at: respondedAt! });
    } else {
      pendingRequests.push({ id, from: a.id, to: b.id, at: createdAt });
    }
  };
  for (let i = 0; i < mainDemo.length; i++) {
    for (let j = i + 1; j < mainDemo.length; j++) {
      befriend(mainDemo[i]!, mainDemo[j]!, chance(0.8) ? "accepted" : "pending");
    }
  }
  befriend(ziad, mainDemo[0]!, "pending");
  befriend(mainDemo[3]!, ziad, "pending");
  befriend(laila, mainDemo[2]!, "accepted");
  for (const eu of existing) {
    for (const du of mainDemo.slice(0, 6)) befriend(du, eu, "accepted");
    befriend(mainDemo[6]!, eu, "pending"); // incoming request waiting for the existing user
    befriend(eu, ziad, "pending"); // outgoing request from the existing user
  }
  await insert(conn, "friendships", friendshipRows);

  // ---------- tags
  const tagIds = new Map<string, Map<string, string>>(); // userId -> lower(name) -> tagId
  for (const t of await q<{ id: string; user_id: string; name: string }>("SELECT id, user_id, name FROM tags")) {
    if (!tagIds.has(t.user_id)) tagIds.set(t.user_id, new Map());
    tagIds.get(t.user_id)!.set(t.name.toLowerCase(), t.id);
  }
  const tagRows: Row[] = [];
  for (const u of users) {
    if (!tagIds.has(u.id)) tagIds.set(u.id, new Map());
    const mine = tagIds.get(u.id)!;
    const wanted = u.existing || mainDemo.includes(u) ? TAGS : TAGS.slice(0, 4);
    for (const t of wanted) {
      if (mine.has(t.name.toLowerCase())) continue;
      const id = sid();
      mine.set(t.name.toLowerCase(), id);
      tagRows.push({ id, user_id: u.id, name: t.name, color: t.color, created_at: between(u.createdAt, addMs(u.createdAt, 20 * DAY)) });
    }
  }
  await insert(conn, "tags", tagRows);

  // ---------- memories
  const memories: M[] = [];
  const memoryRows: Row[] = [];
  const todayMonth = NOW.getUTCMonth();
  const todayDay = NOW.getUTCDate();

  const storyDate = (story: Story, owner: U, onThisDayYearsAgo?: number): Date => {
    const [hh, mm] = (story.time ?? `${pad(int(8, 22))}:${pad(int(0, 59))}`).split(":").map(Number) as [number, number];
    let d: Date;
    if (onThisDayYearsAgo) {
      d = new Date(Date.UTC(NOW.getUTCFullYear() - onThisDayYearsAgo, todayMonth, todayDay));
    } else {
      for (let tries = 0; ; tries++) {
        const year = NOW.getUTCFullYear() - int(0, 3);
        const month = story.month && tries < 5 ? story.month - 1 : int(0, 11);
        d = new Date(Date.UTC(year, month, int(1, 28)));
        if (d < addMs(NOW, -2 * DAY) || tries > 20) break;
      }
      if (d > NOW) d = addMs(NOW, -int(3, 60) * DAY);
    }
    // Times in the stories are Cairo local time (UTC+2 in winter, close enough for demo data).
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hh, mm) - 2 * 3_600_000);
  };

  const addStoryMemory = (owner: U, story: Story, extra: { onThisDay?: number; visibility?: "private" | "friends"; deleted?: boolean } = {}) => {
    const id = sid();
    const date = storyDate(story, owner, extra.onThisDay);
    const createdAt = minDate(addMs(date, int(1, 72) * 3_600_000), NOW);
    const edited = chance(0.2) ? between(createdAt) : createdAt;
    const place = placeBySlug.get(story.place)!;
    const visibility = extra.visibility ?? (chance(0.8) ? "friends" : "private");
    const localDate = new Date(date.getTime() + 2 * 3_600_000);
    const m: M = {
      id, userId: owner.id, placeId: placeIdBySlug.get(story.place)!, placeSlug: story.place, title: story.title,
      date, createdAt, visibility, deleted: !!extra.deleted, tags: story.tags, story, isNew: true,
    };
    memories.push(m);
    memoryRows.push({
      id, user_id: owner.id, place_id: m.placeId, title: story.title, description: story.description,
      memory_date: ymd(localDate), memory_time: story.time ? `${story.time}:00` : `${pad(localDate.getUTCHours())}:${pad(localDate.getUTCMinutes())}:00`,
      timezone: place.tz ?? "Africa/Cairo",
      spotify_track_uri: story.song ? `spotify:search:${encodeURIComponent(story.song.replace(" - ", " "))}` : null,
      spotify_track_name: story.song ?? null,
      is_favourite: chance(0.25) ? 1 : 0, visibility,
      created_at: createdAt, updated_at: edited, deleted_at: extra.deleted ? between(edited) : null,
    });
  };

  for (const [i, u] of mainDemo.entries()) {
    const stories = sample(STORIES, int(14, 18));
    stories.forEach((story, k) => {
      addStoryMemory(u, story, {
        onThisDay: k < 2 ? k + 1 + (i % 2) : undefined, // "on this day" 1-3 years ago
        deleted: k === stories.length - 1 && i % 3 === 0,
      });
    });
  }
  for (const story of sample(STORIES, 2)) addStoryMemory(ziad, story, { visibility: "private" });
  for (const story of sample(STORIES, 3)) addStoryMemory(laila, story, { visibility: "friends" });
  for (const u of existing) {
    sample(STORIES, opts.existingNew).forEach((story, k) =>
      addStoryMemory(u, story, { onThisDay: k < 2 ? k + 1 : undefined, visibility: chance(0.6) ? "friends" : "private" }),
    );
  }
  await insert(conn, "memories", memoryRows);

  // ---------- existing memories: fill the gaps
  const existingMemories = await q<{
    id: string; user_id: string; title: string; description: string | null; memory_date: string; memory_time: string | null;
    place_id: string | null; visibility: "private" | "friends"; created_at: string;
  }>(
    `SELECT id, user_id, title, description, memory_date, memory_time, place_id, visibility, created_at
       FROM memories WHERE id NOT LIKE ? AND deleted_at IS NULL`,
    [LIKE_SEED],
  );
  const usersWithFavourites = new Set(
    (await q<{ user_id: string }>("SELECT DISTINCT user_id FROM memories WHERE is_favourite = 1 AND id NOT LIKE ?", [LIKE_SEED])).map(
      (r) => r.user_id,
    ),
  );
  const keywordPlace: [RegExp, string][] = [
    [/beach|sahel|coast|swim|sea|marassi/i, "marassi"], [/dahab|dive|snorkel/i, "blue-hole"], [/alex/i, "stanley-bridge"],
    [/pyramid|giza/i, "giza-pyramids"], [/museum/i, "grand-egyptian-museum"], [/luxor|temple/i, "karnak"], [/aswan|nubian/i, "philae"],
    [/uni|college|exam|graduat|class|lecture/i, "cairo-university"], [/koshary|lunch|dinner|food|breakfast/i, "abou-tarek"],
    [/cafe|coffee|tea/i, "el-fishawy"], [/concert|music|gig/i, "el-sawy"], [/book/i, "diwan-zamalek"], [/hike|mountain|sinai/i, "mount-sinai"],
    [/park|picnic/i, "al-azhar-park"], [/mall|shopping|birthday/i, "cairo-festival-city"], [/nile|felucca|corniche/i, "maadi-corniche"],
  ];
  const songs = [...new Set(STORIES.map((s) => s.song).filter(Boolean))] as string[];
  for (const em of existingMemories) {
    const pool = DESCRIPTION_POOLS.find((p) => p.keywords.some((k) => em.title.toLowerCase().includes(k)));
    const lines = sample(pool ? pool.lines : GENERIC_LINES, 2);
    const description = `${lines.join(" ")} ${pick(GENERIC_LINES)}`;
    const slug = keywordPlace.find(([re]) => re.test(em.title))?.[1] ?? pick(PLACES.slice(0, 16)).slug;
    const song = chance(0.4) ? pick(songs) : null;
    const time = `${pad(int(8, 22))}:${pad(pick([0, 15, 30, 45]))}:00`;
    const makeFavourite = !usersWithFavourites.has(em.user_id) && chance(0.2);
    const makeFriends = opts.shareExisting && em.visibility === "private" && chance(0.7);
    const [res] = await conn.query<mysql.ResultSetHeader>(
      `UPDATE memories SET
         description = IF(description IS NULL OR TRIM(description) = '', ?, description),
         memory_time = COALESCE(memory_time, ?),
         timezone = COALESCE(timezone, 'Africa/Cairo'),
         place_id = COALESCE(place_id, ?),
         spotify_track_uri = IF(spotify_track_uri IS NULL AND ? IS NOT NULL, ?, spotify_track_uri),
         spotify_track_name = IF(spotify_track_name IS NULL AND ? IS NOT NULL, ?, spotify_track_name),
         is_favourite = IF(?, 1, is_favourite),
         visibility = IF(?, 'friends', visibility)
       WHERE id = ?`,
      [
        description, time, placeIdBySlug.get(slug)!,
        song, song ? `spotify:search:${encodeURIComponent(song.replace(" - ", " "))}` : null, song, song,
        makeFavourite, makeFriends, em.id,
      ],
    );
    if (res.changedRows) updated.memories = (updated.memories ?? 0) + 1;
    const placeId = em.place_id ?? placeIdBySlug.get(slug)!;
    const createdAt = fromDb(em.created_at);
    const [hh, mm] = (em.memory_time ?? time).split(":").map(Number) as [number, number];
    memories.push({
      id: em.id, userId: em.user_id, placeId, placeSlug: slugByPlaceId.get(placeId) ?? null, title: em.title,
      date: new Date(`${em.memory_date.slice(0, 10)}T${pad(hh)}:${pad(mm)}:00Z`), createdAt,
      visibility: makeFriends ? "friends" : em.visibility, deleted: false, tags: [], isNew: false,
    });
  }

  // ---------- media
  const mediaCount = new Map(
    (await q<{ memory_id: string; n: number }>(
      "SELECT memory_id, COUNT(*) AS n FROM media_assets WHERE deleted_at IS NULL GROUP BY memory_id",
    )).map((r) => [r.memory_id, Number(r.n)]),
  );
  const photos: Photo[] = [];
  const mediaRows: Row[] = [];
  const shapes = [[1600, 1200], [1200, 1600], [1600, 900], [1080, 1080], [1600, 1067]] as const;
  for (const m of memories) {
    if (mediaCount.get(m.id)) continue;
    const n = pick([1, 1, 2, 3, 3, 4, 5, 6]);
    const coverIndex = chance(0.7) ? (chance(0.6) ? 0 : int(0, n - 1)) : -1; // -1: no explicit cover
    const captions = m.story?.captions ?? [];
    const stamp = new Date(m.date.getTime() + 2 * 3_600_000);
    for (let k = 0; k < n; k++) {
      const id = sid();
      const [w, h] = pick(shapes);
      const png = chance(0.08);
      const url = photoUrl(`dawenha-${id.slice(0, 13)}`, w, h);
      const takenAt = addMs(stamp, k * int(1, 25) * 60_000);
      const createdAt = minDate(addMs(m.createdAt, k * 1000), NOW);
      photos.push({ id, memoryId: m.id, userId: m.userId, url, placeId: m.placeId, createdAt });
      mediaRows.push({
        id, memory_id: m.id, user_id: m.userId, storage_key: `seed/memories/${m.id}/${id}`, secure_url: url,
        original_filename: png
          ? `Screenshot_${ymd(takenAt).replace(/-/g, "")}.png`
          : `${pick(["IMG", "PXL"])}_${ymd(takenAt).replace(/-/g, "")}_${pad(takenAt.getUTCHours())}${pad(takenAt.getUTCMinutes())}${pad(k * 7)}.jpg`,
        media_type: "photo", mime_type: png ? "image/png" : "image/jpeg",
        file_size_bytes: int(600_000, 4_800_000), width_px: w, height_px: h, duration_seconds: null,
        checksum_sha256: sha256(url), processing_status: "ready",
        caption: captions[k] ?? (chance(0.3) ? pick(PHOTO_CAPTIONS) : null),
        sort_order: k, is_cover: k === coverIndex ? 1 : 0, created_at: createdAt, deleted_at: null,
      });
    }
    if (chance(0.2)) {
      const id = sid();
      mediaRows.push({
        id, memory_id: m.id, user_id: m.userId, storage_key: `seed/audio/${m.id}/${id}`, secure_url: pick(AUDIO_URLS),
        original_filename: `Voice note ${ymd(stamp)}.mp3`, media_type: "audio", mime_type: "audio/mpeg",
        file_size_bytes: int(150_000, 3_500_000), width_px: null, height_px: null,
        duration_seconds: (int(1200, 24000) / 100).toFixed(2), checksum_sha256: sha256(id), processing_status: "ready",
        caption: pick(["Voice note", "The sound of the waves", "Everyone singing", "Grandma telling the story", null]),
        sort_order: n, is_cover: 0, created_at: minDate(addMs(m.createdAt, n * 1000), NOW), deleted_at: null,
      });
    }
    if (chance(0.06)) {
      // A photo that was removed later (soft delete), to exercise deleted_at.
      const id = sid();
      const url = photoUrl(`dawenha-${id.slice(0, 13)}`, 1600, 1200);
      mediaRows.push({
        id, memory_id: m.id, user_id: m.userId, storage_key: `seed/memories/${m.id}/${id}`, secure_url: url,
        original_filename: "IMG_blurry.jpg", media_type: "photo", mime_type: "image/jpeg", file_size_bytes: int(600_000, 2_000_000),
        width_px: 1600, height_px: 1200, duration_seconds: null, checksum_sha256: sha256(url), processing_status: "ready",
        caption: "Blurry, deleted", sort_order: n + 1, is_cover: 0, created_at: m.createdAt, deleted_at: between(m.createdAt),
      });
    }
  }
  await insert(conn, "media_assets", mediaRows);
  const photosByMemory = new Map<string, Photo[]>();
  for (const p of photos) {
    if (!photosByMemory.has(p.memoryId)) photosByMemory.set(p.memoryId, []);
    photosByMemory.get(p.memoryId)!.push(p);
  }

  // ---------- memory tags
  const taggedMemories = new Set(
    (await q<{ memory_id: string }>("SELECT DISTINCT memory_id FROM memory_tags")).map((r) => r.memory_id),
  );
  const memoryTagRows: Row[] = [];
  const tagKeywords: [RegExp, string][] = [
    [/beach|sea|swim|sahel|coast/i, "Beach"], [/birthday|bday|cake/i, "Birthday"], [/food|dinner|lunch|breakfast|koshary|cafe|coffee/i, "Food"],
    [/trip|travel|flight|visit|tour/i, "Travel"], [/uni|college|exam|graduat|class/i, "University"], [/family|mum|mom|dad|grand|sister|brother|baby/i, "Family"],
    [/friend|squad|gang|party/i, "Friends"], [/concert|music|song/i, "Music"], [/ramadan|iftar|suhoor/i, "Ramadan"], [/first/i, "Firsts"],
  ];
  for (const m of memories) {
    if (taggedMemories.has(m.id)) continue;
    let names = m.tags;
    if (!names.length) {
      names = tagKeywords.filter(([re]) => re.test(m.title)).map(([, t]) => t);
      if (!names.length) names = sample(["Friends", "Family", "Travel", "Food", "Nature"], int(1, 2));
      m.tags = names;
    }
    const mine = tagIds.get(m.userId);
    for (const name of new Set(names)) {
      const tagId = mine?.get(name.toLowerCase());
      if (tagId) memoryTagRows.push({ memory_id: m.id, tag_id: tagId });
    }
  }
  await insert(conn, "memory_tags", memoryTagRows);

  // ---------- collections, members, invitations
  const liveMemoriesOf = (userId: string) => memories.filter((m) => m.userId === userId && !m.deleted);
  const collectionRows: Row[] = [];
  const collectionMemoryRows: Row[] = [];
  const memberRows: Row[] = [];
  const invitationRows: Row[] = [];
  const readersViaCollections = new Map<string, Set<string>>(); // memoryId -> users who can read it via a collection
  const collectionEvents: { type: string; userId: string; collectionId: string; memoryId?: string; at: Date; meta: Row }[] = [];
  const invitesFor: { userId: string; invitationId: string; collectionId: string; byUserId: string; at: Date }[] = [];
  const memberAcceptances: { ownerId: string; memberId: string; collectionId: string; invitationId: string; at: Date }[] = [];

  const templates = [
    { name: "Summer by the sea", tag: "Beach", description: "Every beach day worth remembering, from Sahel to Dahab." },
    { name: "Family", tag: "Family", description: "Birthdays, Eid mornings and everything in between." },
    { name: "Trips around Egypt", tag: "Travel", description: "Road trips, overnight trains and early flights." },
    { name: "Good food, good people", tag: "Food", description: "The meals we still talk about." },
    { name: "Uni years", tag: "University", description: "Lectures we skipped, exams we survived." },
    { name: "Ramadan nights", tag: "Ramadan", description: "Iftars, suhoors and fanous-lit streets." },
  ];

  const makeCollection = (owner: U, t: (typeof templates)[number], members: { user: U; role: "viewer" | "contributor" }[], deleted = false) => {
    const own = liveMemoriesOf(owner.id);
    let chosen = own.filter((m) => m.tags.includes(t.tag));
    if (chosen.length < 3) chosen = [...chosen, ...sample(own.filter((m) => !chosen.includes(m)), 3 - chosen.length)];
    if (!chosen.length) return;
    const id = sid();
    const createdAt = between(owner.createdAt);
    const coverCandidates = chosen.flatMap((m) => photosByMemory.get(m.id) ?? []);
    const cover = coverCandidates.length && chance(0.85) ? pick(coverCandidates) : null;
    collectionRows.push({
      id, user_id: owner.id, name: t.name, description: chance(0.85) ? t.description : null,
      cover_media_id: cover?.id ?? null, created_at: createdAt, updated_at: between(createdAt),
      deleted_at: deleted ? between(createdAt) : null,
    });
    collectionEvents.push({ type: "collection.created", userId: owner.id, collectionId: id, at: createdAt, meta: { name: t.name } });
    const inCollection: M[] = [];
    for (const m of chosen) {
      const at = between(createdAt);
      collectionMemoryRows.push({ collection_id: id, memory_id: m.id, added_by: owner.id, added_at: at });
      collectionEvents.push({ type: "collection.memory_added", userId: owner.id, collectionId: id, memoryId: m.id, at, meta: { title: m.title } });
      inCollection.push(m);
    }
    for (const { user, role } of members) {
      const invitationId = sid();
      const invitedAt = between(createdAt);
      const joinedAt = between(invitedAt, addMs(invitedAt, 2 * DAY));
      memberRows.push({ collection_id: id, user_id: user.id, role, joined_at: joinedAt });
      invitationRows.push({
        id: invitationId, collection_id: id, invited_by_user_id: owner.id, invitee_user_id: user.id, invitee_email: user.email,
        role, token_hash: randomTokenHash(), status: "accepted", expires_at: addMs(invitedAt, 7 * DAY),
        responded_at: joinedAt, created_at: invitedAt,
      });
      memberAcceptances.push({ ownerId: owner.id, memberId: user.id, collectionId: id, invitationId, at: joinedAt });
      collectionEvents.push({ type: "collection.member_joined", userId: user.id, collectionId: id, at: joinedAt, meta: { role } });
      if (role === "contributor") {
        for (const m of sample(liveMemoriesOf(user.id), int(1, 2))) {
          const at = between(joinedAt);
          collectionMemoryRows.push({ collection_id: id, memory_id: m.id, added_by: user.id, added_at: at });
          collectionEvents.push({ type: "collection.memory_added", userId: user.id, collectionId: id, memoryId: m.id, at, meta: { title: m.title } });
          inCollection.push(m);
        }
      }
    }
    if (!deleted) {
      const readers = [owner.id, ...members.map((x) => x.user.id)];
      for (const m of inCollection) {
        if (!readersViaCollections.has(m.id)) readersViaCollections.set(m.id, new Set());
        for (const r of readers) readersViaCollections.get(m.id)!.add(r);
      }
    }
    // Invitations in every other state.
    const memberIds = new Set([owner.id, ...members.map((x) => x.user.id)]);
    const outsiders = shuffle([...friendOf(owner.id)].map((uid) => userById.get(uid)!).filter((u) => !memberIds.has(u.id) && u.active));
    const states: ("pending" | "declined" | "revoked" | "expired")[] = ["pending", "declined", "revoked", "expired"];
    for (const status of sample(states, int(1, 3))) {
      const invitee = outsiders.shift();
      const createdInv = status === "pending" ? between(addMs(NOW, -4 * DAY)) : between(createdAt);
      const invitationId = sid();
      invitationRows.push({
        id: invitationId, collection_id: id, invited_by_user_id: owner.id,
        invitee_user_id: invitee?.id ?? null, invitee_email: invitee?.email ?? `guest.${id.slice(4, 8)}@example.com`,
        role: chance(0.5) ? "viewer" : "contributor", token_hash: randomTokenHash(), status,
        expires_at: status === "expired" ? addMs(createdInv, 7 * DAY) : addMs(createdInv, 7 * DAY),
        responded_at: status === "declined" || status === "revoked" ? between(createdInv, addMs(createdInv, 3 * DAY)) : null,
        created_at: status === "expired" ? addMs(NOW, -int(15, 60) * DAY) : createdInv,
      });
      if (status === "pending" && invitee) invitesFor.push({ userId: invitee.id, invitationId, collectionId: id, byUserId: owner.id, at: createdInv });
    }
    // An email-only invitation for someone who has no account yet.
    if (chance(0.4) && !deleted) {
      invitationRows.push({
        id: sid(), collection_id: id, invited_by_user_id: owner.id, invitee_user_id: null,
        invitee_email: `${pick(["aunt.samia", "teta.fatma", "coach.tarek", "dina.r"])}.${id.slice(4, 8)}@example.com`,
        role: "viewer", token_hash: randomTokenHash(), status: "pending",
        expires_at: addMs(NOW, int(2, 6) * DAY), responded_at: null, created_at: addMs(NOW, -int(0, 2) * DAY),
      });
    }
  };

  for (const [i, owner] of mainDemo.entries()) {
    const ownFriends = [...friendOf(owner.id)].map((uid) => userById.get(uid)!).filter((u) => u.active);
    const ts = sample(templates, int(1, 3));
    ts.forEach((t, k) => {
      const members = sample(ownFriends.filter((u) => !u.existing), int(1, 3)).map((user) => ({
        user, role: (chance(0.5) ? "contributor" : "viewer") as "viewer" | "contributor",
      }));
      // The first collection of the first two demo users is shared with every existing account.
      if (k === 0 && i < 2) for (const eu of existing) members.push({ user: eu, role: i === 0 ? "viewer" : "contributor" });
      makeCollection(owner, t, members, k === 2 && i === 1);
    });
  }
  for (const eu of existing) {
    for (const t of sample(templates.slice(0, 4), 2)) {
      makeCollection(eu, t, sample(mainDemo.slice(0, 6), 2).map((user, k) => ({ user, role: k === 0 ? "contributor" : "viewer" })));
    }
  }
  await insert(conn, "collections", collectionRows);
  await insert(conn, "collection_memories", collectionMemoryRows);
  await insert(conn, "collection_members", memberRows);
  await insert(conn, "collection_invitations", invitationRows);

  // ---------- comments and reactions
  const readersOf = (m: M): string[] => {
    const set = new Set<string>(readersViaCollections.get(m.id) ?? []);
    if (m.visibility === "friends") for (const f of friendOf(m.userId)) set.add(f);
    set.delete(m.userId);
    return [...set].filter((uid) => userById.get(uid)?.active);
  };
  const commentRows: Row[] = [];
  const reactionRows: Row[] = [];
  const commentEvents: { memory: M; commentId: string; by: string; at: Date }[] = [];
  const reactionEvents: { memory: M; by: string; type: string; at: Date }[] = [];
  const existingReactions = new Set(
    (await q<{ memory_id: string; user_id: string }>("SELECT memory_id, user_id FROM reactions")).map((r) => `${r.memory_id}|${r.user_id}`),
  );
  for (const m of memories) {
    if (m.deleted) continue;
    const readers = readersOf(m);
    if (!readers.length) continue;
    const owner = userById.get(m.userId);
    for (const by of sample(readers, int(0, Math.min(4, readers.length)))) {
      const id = sid();
      const at = between(m.createdAt, addMs(m.createdAt, 20 * DAY));
      const edited = chance(0.1);
      const removed = chance(0.05);
      commentRows.push({
        id, memory_id: m.id, user_id: by, body: pick(COMMENTS), created_at: at,
        updated_at: edited ? between(at) : at, deleted_at: removed ? between(at) : null,
      });
      if (!removed) commentEvents.push({ memory: m, commentId: id, by, at });
      if (owner && owner.active && chance(0.35)) {
        const replyAt = between(at, addMs(at, 2 * DAY));
        commentRows.push({
          id: sid(), memory_id: m.id, user_id: m.userId,
          body: pick(["Haha yes!", "Next time for sure 🙏", "I'll send them tonight", "Miss you guys", "Right?! Best day."]),
          created_at: replyAt, updated_at: replyAt, deleted_at: null,
        });
      }
    }
    for (const by of sample(readers, int(0, Math.min(6, readers.length)))) {
      if (existingReactions.has(`${m.id}|${by}`)) continue;
      const type = pick(["love", "love", "like", "like", "wow", "laugh", "sad"]);
      const at = between(m.createdAt, addMs(m.createdAt, 30 * DAY));
      reactionRows.push({ memory_id: m.id, user_id: by, reaction_type: type, created_at: at });
      reactionEvents.push({ memory: m, by, type, at });
    }
  }
  await insert(conn, "comments", commentRows);
  await insert(conn, "reactions", reactionRows);

  // ---------- saved places
  const savedTaken = new Set(
    (await q<{ user_id: string; place_id: string }>("SELECT user_id, place_id FROM saved_places")).map((r) => `${r.user_id}|${r.place_id}`),
  );
  const savedRows: Row[] = [];
  const savedPlaces: { id: string; userId: string; placeId: string; status: string; targetDate: Date | null; name: string }[] = [];
  for (const u of users.filter((x) => x.active)) {
    const visitedSlugs = [...new Set(liveMemoriesOf(u.id).map((m) => m.placeSlug).filter(Boolean))] as string[];
    const picks = [...sample(visitedSlugs, 2), ...sample(PLACES.map((p) => p.slug).filter((s) => !visitedSlugs.includes(s)), int(3, 5))];
    for (const slug of picks) {
      const placeId = placeIdBySlug.get(slug)!;
      if (savedTaken.has(`${u.id}|${placeId}`)) continue;
      savedTaken.add(`${u.id}|${placeId}`);
      const place = placeBySlug.get(slug)!;
      const visited = visitedSlugs.includes(slug);
      const id = sid();
      const createdAt = between(u.createdAt);
      const target = visited ? null : chance(0.75) ? addMs(NOW, int(-20, 150) * DAY) : null;
      const ownPhotos = liveMemoriesOf(u.id).filter((m) => m.placeSlug === slug).flatMap((m) => photosByMemory.get(m.id) ?? []);
      const useMedia = ownPhotos.length > 0 && chance(0.8);
      const useUpload = !useMedia && chance(0.5);
      savedRows.push({
        id, user_id: u.id, place_id: placeId, notes: chance(0.8) ? pick(SAVED_PLACE_NOTES) : null,
        target_date: target ? ymd(target) : null, status: visited ? "visited" : "planned", is_favourite: chance(0.3) ? 1 : 0,
        area: place.area, cover_media_id: useMedia ? pick(ownPhotos).id : null,
        cover_public_id: useUpload ? `dawenha/places/${placeId}/seed-${id.slice(4, 12)}` : null,
        cover_url: useUpload ? photoUrl(`dawenha-place-${slug}`, 1600, 1000) : null,
        created_at: createdAt, updated_at: between(createdAt),
      });
      savedPlaces.push({ id, userId: u.id, placeId, status: visited ? "visited" : "planned", targetDate: target, name: place.name });
    }
  }
  await insert(conn, "saved_places", savedRows);

  // ---------- reminders
  const reminderRows: Row[] = [];
  const sentReminders: { userId: string; reminderId: string; title: string; at: Date; memoryId: string | null }[] = [];
  for (const u of users.filter((x) => x.active)) {
    const own = liveMemoriesOf(u.id);
    for (const m of sample(own, 2)) {
      const next = new Date(Date.UTC(NOW.getUTCFullYear(), m.date.getUTCMonth(), m.date.getUTCDate(), 7));
      if (next < NOW) next.setUTCFullYear(next.getUTCFullYear() + 1);
      reminderRows.push({
        id: sid(), user_id: u.id, memory_id: m.id, saved_place_id: null, title: `Anniversary: ${m.title}`.slice(0, 200),
        message: "One more year since this day. Open it and see how it felt.", remind_at: next, status: "pending",
        sent_at: null, created_at: between(m.createdAt),
      });
    }
    const planned = savedPlaces.filter((s) => s.userId === u.id && s.status === "planned" && s.targetDate);
    for (const s of planned.slice(0, 2)) {
      const remindAt = addMs(s.targetDate!, -3 * DAY);
      const past = remindAt < NOW;
      const id = sid();
      reminderRows.push({
        id, user_id: u.id, memory_id: null, saved_place_id: s.id, title: `Trip to ${s.name}`.slice(0, 200),
        message: "Check the weather, book the stay and charge the camera.", remind_at: remindAt,
        status: past ? "sent" : "pending", sent_at: past ? remindAt : null, created_at: addMs(NOW, -int(20, 90) * DAY),
      });
      if (past) sentReminders.push({ userId: u.id, reminderId: id, title: `Trip to ${s.name}`, at: remindAt, memoryId: null });
    }
    if (own.length) {
      const m = pick(own);
      const id = sid();
      const at = addMs(NOW, -int(5, 40) * DAY);
      reminderRows.push({
        id, user_id: u.id, memory_id: m.id, saved_place_id: null, title: "Print the photos for the album",
        message: `Pick the best ones from "${m.title}"`.slice(0, 1000), remind_at: at, status: "sent", sent_at: at, created_at: addMs(at, -10 * DAY),
      });
      sentReminders.push({ userId: u.id, reminderId: id, title: "Print the photos for the album", at, memoryId: m.id });
      reminderRows.push({
        id: sid(), user_id: u.id, memory_id: null, saved_place_id: null, title: "Call grandma about the old album",
        message: null, remind_at: addMs(NOW, int(-10, 10) * DAY), status: "cancelled", sent_at: null, created_at: addMs(NOW, -30 * DAY),
      });
    }
  }
  await insert(conn, "reminders", reminderRows);

  // ---------- notifications (from the events above)
  const notificationRows: Row[] = [];
  const notify = (userId: string, type: string, payload: Row, at: Date) => {
    if (!userById.get(userId)?.active) return;
    const old = NOW.getTime() - at.getTime() > 3 * DAY;
    notificationRows.push({ id: sid(), user_id: userId, notification_type: type, payload, read_at: old && chance(0.85) ? between(at) : null, created_at: at });
  };
  const nameOf = (id: string) => userById.get(id)!.username;
  for (const r of pendingRequests) notify(r.to, "friend.requested", { friendshipId: r.id, byUserId: r.from, byUsername: nameOf(r.from) }, r.at);
  for (const a of accepted) notify(a.requester, "friend.accepted", { friendshipId: a.id, byUserId: a.addressee, byUsername: nameOf(a.addressee) }, a.at);
  for (const c of commentEvents) {
    notify(c.memory.userId, "comment.created", { memoryId: c.memory.id, commentId: c.commentId, byUserId: c.by, memoryTitle: c.memory.title }, c.at);
  }
  for (const r of reactionEvents) {
    notify(r.memory.userId, "reaction.created", { memoryId: r.memory.id, reactionType: r.type, byUserId: r.by, memoryTitle: r.memory.title }, r.at);
  }
  for (const inv of invitesFor) {
    notify(inv.userId, "collection.invited", { invitationId: inv.invitationId, collectionId: inv.collectionId, byUserId: inv.byUserId }, inv.at);
  }
  for (const a of memberAcceptances) {
    notify(a.ownerId, "invitation.accepted", { invitationId: a.invitationId, collectionId: a.collectionId, byUserId: a.memberId }, a.at);
  }
  for (const r of sentReminders) notify(r.userId, "reminder.due", { reminderId: r.reminderId, title: r.title, memoryId: r.memoryId }, r.at);
  for (const u of users.filter((x) => x.active)) {
    const otd = liveMemoriesOf(u.id).filter((m) => m.date.getUTCMonth() === todayMonth && Math.abs(m.date.getUTCDate() - todayDay) <= 1);
    if (otd.length) {
      notify(u.id, "memory.on_this_day", { memoryIds: otd.map((m) => m.id), count: otd.length }, new Date(Date.UTC(NOW.getUTCFullYear(), todayMonth, todayDay, 6)) < NOW ? new Date(Date.UTC(NOW.getUTCFullYear(), todayMonth, todayDay, 6)) : NOW);
    }
  }
  await insert(conn, "notifications", notificationRows);

  // ---------- activity logs
  const logRows: Row[] = [];
  const log = (userId: string | null, actionType: string, at: Date, refs: { memoryId?: string | null; collectionId?: string | null }, metadata: Row) =>
    logRows.push({ id: sid(), user_id: userId, action_type: actionType, memory_id: refs.memoryId ?? null, collection_id: refs.collectionId ?? null, metadata, created_at: at });
  for (const m of memories.filter((x) => x.isNew)) {
    log(m.userId, "memory.created", m.createdAt, { memoryId: m.id }, { title: m.title, visibility: m.visibility });
    const n = photosByMemory.get(m.id)?.length ?? 0;
    if (n) log(m.userId, "media.added", addMs(m.createdAt, 2000), { memoryId: m.id }, { count: n });
    if (m.deleted) log(m.userId, "memory.deleted", between(m.createdAt), { memoryId: m.id }, { title: m.title });
  }
  for (const e of collectionEvents) log(e.userId, e.type, e.at, { collectionId: e.collectionId, memoryId: e.memoryId }, e.meta);
  for (const c of commentEvents) log(c.by, "comment.created", c.at, { memoryId: c.memory.id }, { commentId: c.commentId });
  for (const a of accepted) log(a.addressee, "friend.accepted", a.at, {}, { friendshipId: a.id, userId: a.requester });
  await insert(conn, "activity_logs", logRows);

  // ---------- recommendation feedback
  const feedbackRows: Row[] = [];
  for (const u of users.filter((x) => x.active)) {
    for (const slug of sample(PLACES.map((p) => p.slug), int(2, 5))) {
      const rating = chance(0.85) ? int(1, 5) : null;
      feedbackRows.push({
        id: sid(), user_id: u.id, provider_place_id: slug, rating,
        feedback_text: rating === null || chance(0.7) ? pick(FEEDBACK_TEXTS) : null, created_at: between(addMs(NOW, -90 * DAY)),
      });
    }
  }
  await insert(conn, "recommendation_feedback", feedbackRows);

  // ---------- media comparisons ("then and now")
  const comparisonRows: Row[] = [];
  for (const u of users.filter((x) => x.active)) {
    const own = liveMemoriesOf(u.id);
    const bySlug = new Map<string, Photo[]>();
    for (const m of own) for (const p of photosByMemory.get(m.id) ?? []) {
      const key = m.placeSlug ?? "none";
      if (!bySlug.has(key)) bySlug.set(key, []);
      bySlug.get(key)!.push(p);
    }
    const pairs: [Photo, Photo, string][] = [];
    for (const [slug, list] of bySlug) {
      const memoriesHere = new Set(list.map((p) => p.memoryId));
      if (memoriesHere.size >= 2) {
        const [a, b] = [list.find((p) => p.memoryId === [...memoriesHere][0])!, list.find((p) => p.memoryId === [...memoriesHere][1])!];
        pairs.push([a, b, `Then and now: ${placeBySlug.get(slug)?.name ?? "same place"}`]);
      }
    }
    const multi = own.map((m) => photosByMemory.get(m.id) ?? []).filter((l) => l.length >= 2);
    for (const list of sample(multi, 2)) pairs.push([list[0]!, list[1]!, pick(["Which one is better?", "Before and after the sunset", "Same spot, five minutes apart"])]);
    for (const [left, right, label] of pairs.slice(0, 3)) {
      comparisonRows.push({
        id: sid(), user_id: u.id, left_media_asset_id: left.id, right_media_asset_id: right.id,
        label: chance(0.85) ? label.slice(0, 120) : null, created_at: between(right.createdAt),
      });
    }
  }
  await insert(conn, "media_comparisons", comparisonRows);

  // ---------- auth sessions and password reset tokens (demo users only; real accounts keep theirs)
  const sessionRows: Row[] = [];
  const tokenRows: Row[] = [];
  for (const [i, u] of demo.entries()) {
    for (const [k, device] of sample(DEVICES, int(1, 3)).entries()) {
      const id = sid();
      const createdAt = addMs(NOW, -int(1, 20) * DAY);
      const state = k === 1 ? "revoked" : k === 2 ? "expired" : "active";
      sessionRows.push({
        id, user_id: u.id, refresh_token_hash: state === "revoked" ? `revoked:${id}` : randomTokenHash(),
        device_name: device.name, ip_address: `${pick(["197.48.", "41.33.", "156.205."])}${int(1, 254)}.${int(1, 254)}`,
        user_agent: device.ua, expires_at: state === "expired" ? addMs(NOW, -int(1, 5) * DAY) : addMs(createdAt, 7 * DAY),
        revoked_at: state === "revoked" ? between(createdAt) : null, created_at: createdAt,
      });
    }
    if (i < 3) {
      const at = addMs(NOW, -int(10, 60) * DAY);
      tokenRows.push({ id: sid(), user_id: u.id, token_hash: randomTokenHash(), expires_at: addMs(at, 3_600_000), used_at: i === 0 ? addMs(at, 600_000) : null, created_at: at });
    }
  }
  await insert(conn, "auth_sessions", sessionRows);
  await insert(conn, "password_reset_tokens", tokenRows);

  console.log(`\nExisting accounts enriched: ${existing.map((u) => u.username).join(", ") || "none"}`);
  console.log(`Demo accounts: ${demo.map((u) => `${u.email}${u.active ? "" : " (disabled)"}`).join(", ")}`);
};

main().catch((err) => {
  console.error("\nSeed failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
