// PostgreSQL data layer.
// Live site: Supabase (set DATABASE_URL). Local development and tests: an embedded Postgres (PGlite)
// stored in DATA_DIR, so no database server is needed on your computer.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { AsyncLocalStorage } = require('async_hooks');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const NOW = "to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')";

// ---------- driver ----------
let driver; // { query(sql, params) -> { rows, rowCount }, transaction(fn), close() }

function pgDriver(url) {
  const pg = require('pg');
  pg.types.setTypeParser(20, (v) => Number(v)); // COUNT(*), bigint → number
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  const pool = new pg.Pool({
    connectionString: url,
    max: Number(process.env.DB_POOL_MAX) || 5,
    ssl: local ? false : { rejectUnauthorized: false },
    idleTimeoutMillis: 10000,
  });
  return {
    async query(sql, params) { const r = await pool.query(sql, params); return { rows: r.rows, rowCount: r.rowCount }; },
    async execScript(sql) { await pool.query(sql); }, // no parameters: several statements allowed
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const out = await fn({ async query(sql, params) { const r = await client.query(sql, params); return { rows: r.rows, rowCount: r.rowCount }; } });
        await client.query('COMMIT');
        return out;
      } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
    },
    close: () => pool.end(),
  };
}

function pgliteDriver(dir) {
  const { PGlite } = require('@electric-sql/pglite');
  fs.mkdirSync(dir, { recursive: true });
  const db = new PGlite(dir, { parsers: { 20: (v) => Number(v) } });
  const wrap = (q) => async (sql, params) => { const r = await q.query(sql, params); return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length }; };
  return {
    query: wrap(db),
    execScript: (sql) => db.exec(sql),
    transaction: (fn) => db.transaction((tx) => fn({ query: wrap(tx) })),
    close: () => db.close(),
  };
}

// ---------- SQL translation (keeps the queries readable: ? placeholders, datetime('now')) ----------
const cache = new Map();
function translate(sql) {
  if (cache.has(sql)) return cache.get(sql);
  let out = ''; let n = 0; let inQuote = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") inQuote = !inQuote;
    if (ch === '?' && !inQuote) { out += `$${++n}`; continue; }
    out += ch;
  }
  out = out.replace(/datetime\('now'\)/g, NOW)
    .replace(/GROUP_CONCAT\(/g, 'string_agg(')
    .replace(/ LIKE /g, ' ILIKE ');
  if (/^\s*INSERT OR IGNORE INTO/i.test(out)) out = out.replace(/INSERT OR IGNORE INTO/i, 'INSERT INTO') + ' ON CONFLICT DO NOTHING';
  cache.set(sql, out);
  return out;
}
const norm = (v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);

// Queries inside tx() automatically run on the transaction's connection.
const als = new AsyncLocalStorage();
const runner = () => als.getStore() || driver;

const db = {
  prepare(sql) {
    const text = translate(sql);
    return {
      async get(...params) { return (await runner().query(text, params.map(norm))).rows[0]; },
      async all(...params) { return (await runner().query(text, params.map(norm))).rows; },
      async run(...params) {
        const isInsert = /^\s*INSERT/i.test(text) && !/RETURNING/i.test(text);
        const r = await runner().query(isInsert ? `${text} RETURNING *` : text, params.map(norm));
        return { changes: r.rowCount, lastInsertRowid: isInsert && r.rows[0] ? r.rows[0].id : undefined };
      },
    };
  },
  async exec(sql) { return runner().query(sql); },
};

async function tx(fn) {
  if (als.getStore()) return fn(); // already inside a transaction
  return driver.transaction((client) => als.run(client, fn));
}

// ---------- start-up ----------
let readyPromise = null;
function ready() {
  if (!readyPromise) {
    readyPromise = (async () => {
      driver = process.env.DATABASE_URL ? pgDriver(process.env.DATABASE_URL) : pgliteDriver(path.join(DATA_DIR, 'pgdata'));
      // Create the tables on a new, empty database. On Supabase they already exist, and the website's own
      // database login (which can read and write data but not change tables) can't run the schema script.
      const existing = (await driver.query("SELECT to_regclass('public.uploads') AS t")).rows[0];
      if (!existing || !existing.t) await driver.execScript(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
    })();
  }
  return readyPromise;
}
async function close() { if (driver) await driver.close(); readyPromise = null; driver = null; }

// ---------- helpers ----------
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${crypto.scryptSync(String(password), salt, 64).toString('hex')}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, hash] = stored.split(':');
  const test = crypto.scryptSync(String(password), salt, 64);
  const known = Buffer.from(hash, 'hex');
  return known.length === test.length && crypto.timingSafeEqual(known, test);
}

async function getSetting(key, fallback = null) {
  const row = await db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

async function setSetting(key, value) {
  await db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value ?? ''));
}

module.exports = { db, tx, ready, close, hashPassword, verifyPassword, getSetting, setSetting, DATA_DIR, translate };
