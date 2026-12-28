CREATE TABLE IF NOT EXISTS host_keys (
  id TEXT PRIMARY KEY,
  handle TEXT UNIQUE NOT NULL,
  label TEXT NOT NULL,
  owner INTEGER NOT NULL,
  public_key BLOB NOT NULL,
  counter INTEGER NOT NULL,
  created INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TABLE IF NOT EXISTS host_sessions (
  digest TEXT PRIMARY KEY,
  key_id TEXT NOT NULL REFERENCES host_keys(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS host_links (
  digest TEXT PRIMARY KEY,
  owner INTEGER NOT NULL,
  created INTEGER NOT NULL DEFAULT (unixepoch()),
  expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS host_challenges (
  challenge TEXT PRIMARY KEY,
  link TEXT REFERENCES host_links(digest) ON DELETE CASCADE,
  handle TEXT,
  expires INTEGER NOT NULL
);
