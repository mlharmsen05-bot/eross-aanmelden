import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const dataDir = process.env.DATA_DIR || path.join(process.cwd(), 'data');
fs.mkdirSync(dataDir, { recursive: true });

export const db = new DatabaseSync(path.join(dataDir, 'aanmeldingen.db'));

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    location TEXT NOT NULL DEFAULT '',
    starts_at TEXT NOT NULL DEFAULT '',
    deadline TEXT NOT NULL DEFAULT '',
    max_participants INTEGER,
    fields TEXT NOT NULL DEFAULT '[]',
    published INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS registrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    first_name TEXT NOT NULL,
    last_name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '',
    answers TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_reg_event ON registrations(event_id);
`);

// Kolommen die later zijn toegevoegd: bestaande databases bijwerken.
function addColumn(table, column, def) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
  if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${def}`);
}
addColumn('events', 'waitlist_enabled', 'INTEGER NOT NULL DEFAULT 1');
addColumn('events', 'email_text', "TEXT NOT NULL DEFAULT ''");
addColumn('registrations', 'status', "TEXT NOT NULL DEFAULT 'confirmed'"); // confirmed | waitlist | cancelled
addColumn('registrations', 'token', 'TEXT');
addColumn('registrations', 'cancelled_at', 'TEXT');
addColumn('registrations', 'promoted_at', 'TEXT');
for (const r of db.prepare('SELECT id FROM registrations WHERE token IS NULL').all()) {
  db.prepare('UPDATE registrations SET token = ? WHERE id = ?').run(newToken(), r.id);
}
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_reg_token ON registrations(token)');

function newToken() {
  return crypto.randomBytes(18).toString('base64url');
}

function parseEvent(row) {
  if (!row) return null;
  return {
    ...row,
    fields: JSON.parse(row.fields || '[]'),
    published: !!row.published,
    waitlist_enabled: !!row.waitlist_enabled,
  };
}

function parseReg(r) {
  return r ? { ...r, answers: JSON.parse(r.answers || '{}') } : null;
}

export const Events = {
  all() {
    return db.prepare(`
      SELECT e.*,
        (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.status = 'confirmed') AS reg_count,
        (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.status = 'waitlist') AS wait_count
      FROM events e ORDER BY e.starts_at DESC, e.id DESC`).all().map(parseEvent);
  },
  published() {
    return db.prepare(`SELECT * FROM events WHERE published = 1 ORDER BY starts_at ASC, id ASC`)
      .all().map(parseEvent);
  },
  byId(id) {
    return parseEvent(db.prepare('SELECT * FROM events WHERE id = ?').get(id));
  },
  bySlug(slug) {
    return parseEvent(db.prepare('SELECT * FROM events WHERE slug = ?').get(slug));
  },
  slugExists(slug, exceptId = 0) {
    return !!db.prepare('SELECT 1 FROM events WHERE slug = ? AND id != ?').get(slug, exceptId);
  },
  create(e) {
    const r = db.prepare(`INSERT INTO events
      (slug, title, description, location, starts_at, deadline, max_participants, fields, published,
       waitlist_enabled, email_text)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      e.slug, e.title, e.description, e.location, e.starts_at, e.deadline,
      e.max_participants, JSON.stringify(e.fields), e.published ? 1 : 0,
      e.waitlist_enabled ? 1 : 0, e.email_text);
    return Number(r.lastInsertRowid);
  },
  update(id, e) {
    db.prepare(`UPDATE events SET slug = ?, title = ?, description = ?, location = ?, starts_at = ?,
      deadline = ?, max_participants = ?, fields = ?, published = ?, waitlist_enabled = ?, email_text = ?
      WHERE id = ?`).run(
      e.slug, e.title, e.description, e.location, e.starts_at, e.deadline,
      e.max_participants, JSON.stringify(e.fields), e.published ? 1 : 0,
      e.waitlist_enabled ? 1 : 0, e.email_text, id);
  },
  setPublished(id, published) {
    db.prepare('UPDATE events SET published = ? WHERE id = ?').run(published ? 1 : 0, id);
  },
  remove(id) {
    db.prepare('DELETE FROM events WHERE id = ?').run(id);
  },
};

export const Registrations = {
  forEvent(eventId) {
    return db.prepare('SELECT * FROM registrations WHERE event_id = ? ORDER BY created_at ASC, id ASC')
      .all(eventId).map(parseReg);
  },
  byId(id, eventId) {
    return parseReg(db.prepare('SELECT * FROM registrations WHERE id = ? AND event_id = ?').get(id, eventId));
  },
  byToken(token) {
    return parseReg(db.prepare('SELECT * FROM registrations WHERE token = ?').get(String(token)));
  },
  count(eventId) {
    return db.prepare("SELECT COUNT(*) AS n FROM registrations WHERE event_id = ? AND status = 'confirmed'")
      .get(eventId).n;
  },
  waitlistCount(eventId) {
    return db.prepare("SELECT COUNT(*) AS n FROM registrations WHERE event_id = ? AND status = 'waitlist'")
      .get(eventId).n;
  },
  // Positie op de wachtlijst (1 = eerstvolgende).
  waitlistPosition(reg) {
    return db.prepare(`SELECT COUNT(*) AS n FROM registrations
      WHERE event_id = ? AND status = 'waitlist' AND (created_at < ? OR (created_at = ? AND id <= ?))`)
      .get(reg.event_id, reg.created_at, reg.created_at, reg.id).n;
  },
  emailExists(eventId, email) {
    return !!db.prepare(`SELECT 1 FROM registrations
      WHERE event_id = ? AND lower(email) = lower(?) AND status != 'cancelled'`).get(eventId, email);
  },
  create(eventId, r, status) {
    const token = newToken();
    const res = db.prepare(`INSERT INTO registrations
      (event_id, first_name, last_name, email, phone, answers, status, token)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(eventId, r.first_name, r.last_name, r.email, r.phone,
      JSON.stringify(r.answers), status, token);
    return this.byId(Number(res.lastInsertRowid), eventId);
  },
  cancel(id) {
    db.prepare("UPDATE registrations SET status = 'cancelled', cancelled_at = datetime('now') WHERE id = ?").run(id);
  },
  promote(id) {
    db.prepare("UPDATE registrations SET status = 'confirmed', promoted_at = datetime('now') WHERE id = ? AND status = 'waitlist'").run(id);
  },
  nextOnWaitlist(eventId) {
    return parseReg(db.prepare(`SELECT * FROM registrations WHERE event_id = ? AND status = 'waitlist'
      ORDER BY created_at ASC, id ASC LIMIT 1`).get(eventId));
  },
  remove(id, eventId) {
    db.prepare('DELETE FROM registrations WHERE id = ? AND event_id = ?').run(id, eventId);
  },
};
