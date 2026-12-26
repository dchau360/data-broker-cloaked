import { chmodSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue, type SQLOutputValue } from 'node:sqlite';
import type { BrokerCategory, OptOutMethod, RiskLevel } from '../shared/types';
import { BROKER_CATALOG, CUSTOM_REQUIRED_INFO, CUSTOM_SHARING_NOTE } from './catalog';
import { editorialDefaults } from './editorial';

const SCHEMA_VERSION = 8;
const BUSY_TIMEOUT_MS = 5000;
const SQLITE_BUSY = 5;

/** Version 1. Later versions are reached through the migrations below, for new databases too. */
const SCHEMA_V1 = `
CREATE TABLE IF NOT EXISTS profile (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  former_names TEXT NOT NULL,
  dob TEXT NOT NULL,
  addresses TEXT NOT NULL,
  phones TEXT NOT NULL,
  emails TEXT NOT NULL,
  relatives TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS brokers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  domain TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL,
  risk_level TEXT NOT NULL,
  status TEXT NOT NULL,
  opt_out_method TEXT NOT NULL,
  avg_removal_days INTEGER NOT NULL,
  exposed_fields TEXT NOT NULL,
  exposed_data_preview TEXT NOT NULL,
  action_required_reason TEXT,
  action_required_steps TEXT,
  last_scanned_at TEXT NOT NULL,
  request_sent_at TEXT,
  removed_at TEXT,
  estimated_completion_at TEXT,
  reappearance_count INTEGER NOT NULL DEFAULT 0,
  is_custom INTEGER NOT NULL DEFAULT 0,
  notes TEXT
);
CREATE INDEX IF NOT EXISTS idx_brokers_status ON brokers(status);
CREATE TABLE IF NOT EXISTS broker_events (
  id TEXT PRIMARY KEY,
  broker_id TEXT NOT NULL REFERENCES brokers(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_broker_events_broker ON broker_events(broker_id, created_at);
CREATE INDEX IF NOT EXISTS idx_broker_events_created ON broker_events(created_at);
CREATE TABLE IF NOT EXISTS aliases (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  category TEXT NOT NULL,
  website TEXT,
  email TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL,
  username TEXT NOT NULL,
  password TEXT NOT NULL,
  status TEXT NOT NULL,
  forward_email INTEGER NOT NULL,
  forward_sms INTEGER NOT NULL,
  forwarded_count INTEGER NOT NULL DEFAULT 0,
  blocked_count INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TEXT NOT NULL,
  last_used_at TEXT
);
CREATE TABLE IF NOT EXISTS breaches (
  id TEXT PRIMARY KEY,
  source_name TEXT NOT NULL,
  domain TEXT NOT NULL,
  breach_date TEXT NOT NULL,
  discovered_at TEXT NOT NULL,
  severity TEXT NOT NULL,
  exposed_identifier TEXT NOT NULL,
  exposed_data_types TEXT NOT NULL,
  status TEXT NOT NULL,
  checklist TEXT NOT NULL,
  description TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS call_guard_settings (
  id TEXT PRIMARY KEY,
  call_screening_enabled INTEGER NOT NULL,
  text_filter_enabled INTEGER NOT NULL,
  block_neighbor_spoofing INTEGER NOT NULL,
  screen_unknown_callers INTEGER NOT NULL,
  block_phishing_links INTEGER NOT NULL,
  sensitivity TEXT NOT NULL,
  screening_greeting TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS spam_events (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  from_number TEXT NOT NULL,
  caller_label TEXT NOT NULL,
  category TEXT NOT NULL,
  risk_score INTEGER NOT NULL,
  action TEXT NOT NULL,
  reason TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_spam_events_created ON spam_events(created_at);
CREATE TABLE IF NOT EXISTS number_rules (
  id TEXT PRIMARY KEY,
  pattern TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  label TEXT NOT NULL,
  hit_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS monitoring_settings (
  id TEXT PRIMARY KEY,
  auto_rescan_enabled INTEGER NOT NULL,
  frequency TEXT NOT NULL,
  auto_submit_removals INTEGER NOT NULL,
  desktop_notifications INTEGER NOT NULL,
  relist_alerts INTEGER NOT NULL,
  last_full_scan_at TEXT,
  next_scheduled_scan_at TEXT
);
`;

/** Adds profile setup state, more profile fields and broker removal tiers. */
function migrateToV2(db: DatabaseSync): void {
  db.exec(`
    ALTER TABLE profile ADD COLUMN is_configured INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE profile ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE profile ADD COLUMN employers TEXT NOT NULL DEFAULT '[]';
    ALTER TABLE profile ADD COLUMN ssn_last4 TEXT;
    ALTER TABLE profile ADD COLUMN drivers_license_state TEXT;
    ALTER TABLE profile ADD COLUMN drivers_license_last4 TEXT;
    UPDATE profile SET is_configured = 1 WHERE trim(full_name) != '';
    UPDATE profile SET is_demo = 1 WHERE full_name = 'Alex Mercer' AND emails LIKE '%alex.mercer@example.com%';

    ALTER TABLE brokers ADD COLUMN removal_tier TEXT NOT NULL DEFAULT 'basic';
    ALTER TABLE brokers ADD COLUMN required_info_to_remove TEXT NOT NULL DEFAULT '[]';
    ALTER TABLE brokers ADD COLUMN sharing_risk_note TEXT NOT NULL DEFAULT '';
  `);
  // First the defaults for brokers the user added, then the catalog's own details over them.
  db.prepare('UPDATE brokers SET required_info_to_remove = ?, sharing_risk_note = ?').run(
    JSON.stringify(CUSTOM_REQUIRED_INFO),
    CUSTOM_SHARING_NOTE.basic,
  );
  const backfill = db.prepare(
    'UPDATE brokers SET removal_tier = ?, required_info_to_remove = ?, sharing_risk_note = ? WHERE domain = ?',
  );
  for (const { domain, removalTier, requiredInfoToRemove, sharingRiskNote } of BROKER_CATALOG) {
    backfill.run(removalTier, JSON.stringify(requiredInfoToRemove), sharingRiskNote, domain);
  }
}

/** Adds the results of live checks, privacy email addresses and mail server settings. */
function migrateToV3(db: DatabaseSync): void {
  db.exec(`
    ALTER TABLE brokers ADD COLUMN privacy_email TEXT;
    ALTER TABLE brokers ADD COLUMN has_public_search INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE brokers ADD COLUMN last_check_outcome TEXT;
    ALTER TABLE brokers ADD COLUMN last_check_note TEXT;
    ALTER TABLE brokers ADD COLUMN checked_url TEXT;

    CREATE TABLE smtp_settings (
      id TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 0,
      host TEXT NOT NULL DEFAULT '',
      port INTEGER NOT NULL DEFAULT 587,
      secure INTEGER NOT NULL DEFAULT 0,
      username TEXT NOT NULL DEFAULT '',
      from_email TEXT NOT NULL DEFAULT '',
      encrypted_password_b64 TEXT
    );
  `);
  // Earlier versions made scan results up, so say so until a live check replaces them.
  db.prepare(
    `UPDATE brokers SET last_check_note = ?
     WHERE is_custom = 0 AND status IN ('exposed', 'relisted', 'removed', 'clear')`,
  ).run('Recorded by an earlier version, whose scans were simulated. Run a scan to check the live site.');
  const backfill = db.prepare('UPDATE brokers SET privacy_email = ?, has_public_search = ? WHERE domain = ?');
  for (const { domain, privacyEmail, hasPublicSearch } of BROKER_CATALOG) {
    backfill.run(privacyEmail ?? null, hasPublicSearch ? 1 : 0, domain);
  }
}

/** Adds what the GitHub broker registry knows about each broker, and the result of the last sync with it. */
function migrateToV4(db: DatabaseSync): void {
  db.exec(`
    ALTER TABLE brokers ADD COLUMN opt_out_url TEXT;
    ALTER TABLE brokers ADD COLUMN instructions_md TEXT;
    ALTER TABLE brokers ADD COLUMN requires_captcha INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE brokers ADD COLUMN requires_id INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE brokers ADD COLUMN requires_phone INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE brokers ADD COLUMN charges_fee INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE brokers ADD COLUMN last_verified_at TEXT;
    ALTER TABLE brokers ADD COLUMN registry_source TEXT;

    CREATE TABLE registry_sync_state (
      id TEXT PRIMARY KEY,
      source_repo TEXT NOT NULL,
      source_url TEXT NOT NULL,
      license TEXT NOT NULL,
      last_synced_at TEXT,
      total_brokers INTEGER NOT NULL DEFAULT 0,
      last_added INTEGER NOT NULL DEFAULT 0,
      last_updated INTEGER NOT NULL DEFAULT 0,
      used_fallback INTEGER NOT NULL DEFAULT 0
    );
  `);
}

/** Adds the anti-honeypot safety options. There is no row until the user changes one: the defaults apply. */
function migrateToV5(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE safety_settings (
      id TEXT PRIMARY KEY,
      strict_domain_match INTEGER NOT NULL DEFAULT 1,
      confirmed_listings_only INTEGER NOT NULL DEFAULT 1,
      open_homepage_first INTEGER NOT NULL DEFAULT 0,
      use_alias_for_opt_outs INTEGER NOT NULL DEFAULT 0,
      opt_out_alias_id TEXT REFERENCES aliases(id) ON DELETE SET NULL,
      preview_registry_diff INTEGER NOT NULL DEFAULT 1
    );
  `);
}

/** Adds registry priorities and dataset details, the results of link checks, and snapshots of opt-out pages. */
function migrateToV6(db: DatabaseSync): void {
  db.exec(`
    ALTER TABLE brokers ADD COLUMN priority TEXT NOT NULL DEFAULT 'standard';
    ALTER TABLE brokers ADD COLUMN automation_tier TEXT NOT NULL DEFAULT 'guided';
    ALTER TABLE brokers ADD COLUMN readd_days INTEGER NOT NULL DEFAULT 90;
    ALTER TABLE brokers ADD COLUMN ca_drop_eligible INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE brokers ADD COLUMN link_status TEXT NOT NULL DEFAULT 'unknown';
    ALTER TABLE brokers ADD COLUMN link_http_status INTEGER;
    ALTER TABLE brokers ADD COLUMN link_final_url TEXT;
    ALTER TABLE brokers ADD COLUMN link_checked_at TEXT;
    ALTER TABLE brokers ADD COLUMN link_redirect_warning TEXT;
    ALTER TABLE brokers ADD COLUMN page_changed_at TEXT;
    ALTER TABLE brokers ADD COLUMN page_change_summary TEXT;

    ALTER TABLE registry_sync_state ADD COLUMN dataset_version TEXT;
    ALTER TABLE registry_sync_state ADD COLUMN content_hash TEXT;
    ALTER TABLE registry_sync_state ADD COLUMN hash_verified INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE registry_sync_state ADD COLUMN authored_count INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE registry_sync_state ADD COLUMN backlog_count INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE registry_sync_state ADD COLUMN unverified_count INTEGER NOT NULL DEFAULT 0;

    CREATE TABLE opt_out_snapshots (
      id TEXT PRIMARY KEY,
      broker_id TEXT NOT NULL REFERENCES brokers(id) ON DELETE CASCADE,
      final_url TEXT NOT NULL,
      http_status INTEGER,
      text_hash TEXT NOT NULL,
      form_fields TEXT NOT NULL,
      has_captcha INTEGER NOT NULL DEFAULT 0,
      bot_blocked INTEGER NOT NULL DEFAULT 0,
      captured_at TEXT NOT NULL
    );
    CREATE INDEX idx_opt_out_snapshots_broker ON opt_out_snapshots(broker_id, captured_at);
  `);
  // The next registry sync replaces these with what the registry says.
  const backfill = db.prepare('UPDATE brokers SET priority = ?, automation_tier = ?, readd_days = ?, ca_drop_eligible = ? WHERE id = ?');
  for (const row of db.prepare('SELECT id, category, risk_level, opt_out_method FROM brokers').all()) {
    const { priority, automationTier, readdDays, caDropEligible } = editorialDefaults({
      category: row.category as BrokerCategory,
      riskLevel: row.risk_level as RiskLevel,
      optOutMethod: row.opt_out_method as OptOutMethod,
    });
    backfill.run(priority, automationTier, readdDays, caDropEligible ? 1 : 0, row.id!);
  }
}

/** Adds the option to fill in opt-out forms as they load. */
function migrateToV7(db: DatabaseSync): void {
  db.exec('ALTER TABLE safety_settings ADD COLUMN auto_fill_on_guided_load INTEGER NOT NULL DEFAULT 1;');
}

/** Adds which email addresses were submitted to each broker, and when. */
function migrateToV8(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS broker_email_submissions (
      broker_id TEXT NOT NULL REFERENCES brokers(id) ON DELETE CASCADE,
      email TEXT NOT NULL,
      submitted_at TEXT NOT NULL,
      method TEXT NOT NULL DEFAULT 'guided_form',
      PRIMARY KEY (broker_id, email)
    );
    CREATE INDEX IF NOT EXISTS idx_broker_email_submissions_broker ON broker_email_submissions(broker_id);
  `);
}

export type Row = Record<string, SQLOutputValue>;
export type RowInput = Record<string, SQLInputValue>;

/** Child tables first. */
const TABLES = [
  'broker_email_submissions',
  'opt_out_snapshots',
  'broker_events',
  'safety_settings',
  'brokers',
  'profile',
  'aliases',
  'breaches',
  'call_guard_settings',
  'spam_events',
  'number_rules',
  'monitoring_settings',
  'smtp_settings',
  'registry_sync_state',
] as const;
export type TableName = (typeof TABLES)[number];

/** Runs `fn` in a write transaction, waiting for any other process that holds the write lock. */
export function transaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

/**
 * Switches to WAL mode. SQLite does not apply busy_timeout to this step, so it fails at once when the
 * app and an MCP server create the database at the same moment. Retry it here instead.
 */
function enableWal(db: DatabaseSync): void {
  const deadline = Date.now() + BUSY_TIMEOUT_MS;
  for (;;) {
    try {
      db.exec('PRAGMA journal_mode = WAL;');
      return;
    } catch (error) {
      const isBusy = ((error as { errcode?: number }).errcode ?? 0) % 256 === SQLITE_BUSY;
      if (!isBusy || Date.now() > deadline) throw error;
      // Blocks this thread briefly; database access is synchronous anyway.
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
}

function schemaVersion(db: DatabaseSync): number {
  return Number(db.prepare('PRAGMA user_version').get()?.user_version ?? 0);
}

function migrate(db: DatabaseSync, path: string): void {
  const version = schemaVersion(db);
  if (version > SCHEMA_VERSION) {
    throw new Error(
      `Database ${path} uses schema version ${version}, newer than this build supports (${SCHEMA_VERSION}). Update Cloaked Desktop.`,
    );
  }
  if (version === SCHEMA_VERSION) return;
  transaction(db, () => {
    // Read again: another process may have migrated while this one waited for the write lock.
    const current = schemaVersion(db);
    if (current < 1) db.exec(SCHEMA_V1);
    if (current < 2) migrateToV2(db);
    if (current < 3) migrateToV3(db);
    if (current < 4) migrateToV4(db);
    if (current < 5) migrateToV5(db);
    if (current < 6) migrateToV6(db);
    if (current < 7) migrateToV7(db);
    if (current < 8) migrateToV8(db);
    if (current < SCHEMA_VERSION) db.exec(`PRAGMA user_version = ${SCHEMA_VERSION};`);
  });
}

export function openDatabase(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  try {
    // First, so that the statements below wait for another process instead of failing.
    db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS};`);
    enableWal(db);
    db.exec('PRAGMA foreign_keys = ON;');
    // The file holds personal details and alias passwords: keep other accounts on this machine out.
    if (path !== ':memory:' && process.platform !== 'win32') chmodSync(path, 0o600);

    migrate(db, path);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

/** Deletes every row of every table. */
export function clearAllTables(db: DatabaseSync): void {
  for (const table of TABLES) db.exec(`DELETE FROM ${table}`);
}

/** Inserts a row, or updates the existing row with the same `id`. Column names must be constants. */
export function upsert(db: DatabaseSync, table: TableName, row: RowInput): void {
  const columns = Object.keys(row);
  const updates = columns.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`);
  db.prepare(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map((c) => `:${c}`).join(', ')})
     ON CONFLICT(id) DO UPDATE SET ${updates.join(', ')}`,
  ).run(row);
}
