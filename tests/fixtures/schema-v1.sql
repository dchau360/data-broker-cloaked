-- Frozen copy of the version 1 schema, as shipped. Do not update it: it stands for databases already in use.
CREATE TABLE profile (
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
CREATE TABLE brokers (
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
CREATE INDEX idx_brokers_status ON brokers(status);
CREATE TABLE broker_events (
  id TEXT PRIMARY KEY,
  broker_id TEXT NOT NULL REFERENCES brokers(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_broker_events_broker ON broker_events(broker_id, created_at);
CREATE INDEX idx_broker_events_created ON broker_events(created_at);
CREATE TABLE aliases (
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
CREATE TABLE breaches (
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
CREATE TABLE call_guard_settings (
  id TEXT PRIMARY KEY,
  call_screening_enabled INTEGER NOT NULL,
  text_filter_enabled INTEGER NOT NULL,
  block_neighbor_spoofing INTEGER NOT NULL,
  screen_unknown_callers INTEGER NOT NULL,
  block_phishing_links INTEGER NOT NULL,
  sensitivity TEXT NOT NULL,
  screening_greeting TEXT NOT NULL
);
CREATE TABLE spam_events (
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
CREATE INDEX idx_spam_events_created ON spam_events(created_at);
CREATE TABLE number_rules (
  id TEXT PRIMARY KEY,
  pattern TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  label TEXT NOT NULL,
  hit_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE monitoring_settings (
  id TEXT PRIMARY KEY,
  auto_rescan_enabled INTEGER NOT NULL,
  frequency TEXT NOT NULL,
  auto_submit_removals INTEGER NOT NULL,
  desktop_notifications INTEGER NOT NULL,
  relist_alerts INTEGER NOT NULL,
  last_full_scan_at TEXT,
  next_scheduled_scan_at TEXT
);
PRAGMA user_version = 1;
