import type { DatabaseSync } from 'node:sqlite';
import type { DataBroker, RegistrySyncStatus } from '../../shared/types';

const V6_COLUMNS: Record<string, string[]> = {
  brokers: [
    'priority', 'automation_tier', 'readd_days', 'ca_drop_eligible', 'link_status', 'link_http_status', 'link_final_url',
    'link_checked_at', 'link_redirect_warning', 'page_changed_at', 'page_change_summary',
  ],
  registry_sync_state: ['dataset_version', 'content_hash', 'hash_verified', 'authored_count', 'backlog_count', 'unverified_count'],
};

/** Takes away what version 8 added, which leaves what version 7 left behind. */
export function removeV8(db: DatabaseSync): void {
  db.exec('DROP TABLE broker_email_submissions; PRAGMA user_version = 7;');
}

/** Takes away what versions 7 and 8 added, which leaves what version 6 left behind. */
export function removeV7(db: DatabaseSync): void {
  removeV8(db);
  db.exec('ALTER TABLE safety_settings DROP COLUMN auto_fill_on_guided_load; PRAGMA user_version = 6;');
}

/** Takes away what versions 6 to 8 added, which leaves what version 5 left behind. */
export function removeV6(db: DatabaseSync): void {
  removeV7(db);
  db.exec('DROP TABLE opt_out_snapshots;');
  for (const [table, columns] of Object.entries(V6_COLUMNS)) {
    for (const column of columns) db.exec(`ALTER TABLE ${table} DROP COLUMN ${column};`);
  }
  db.exec('PRAGMA user_version = 5;');
}

/** What an upgrade can only fill in with defaults, because older versions did not save it. */
export const withoutV6 = ({
  priority: _1, automationTier: _2, readdDays: _3, nextRecheckDueAt: _4, caDropEligible: _5, linkStatus: _6, ...rest
}: DataBroker) => rest;
export const statusWithoutV6 = ({
  datasetVersion: _1, contentHash: _2, hashVerified: _3, authoredCount: _4, backlogCount: _5, unverifiedCount: _6, ...rest
}: RegistrySyncStatus) => rest;
