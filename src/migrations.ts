import type { PluginMigration } from "@openrin/plugin-kernel/server";

export const REACTIONS_OWNED_TABLES = [
  "entry_reactions",
  "entry_reaction_votes",
] as const;

export const REACTIONS_MIGRATIONS: readonly PluginMigration[] = [
  {
    name: "0001_init_reactions",
    ownedTables: REACTIONS_OWNED_TABLES,
    sql: `CREATE TABLE IF NOT EXISTS entry_reactions (
  entry_id INTEGER NOT NULL,
  reaction_key TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (entry_id, reaction_key)
);
CREATE INDEX IF NOT EXISTS idx_entry_reactions_count
  ON entry_reactions (count DESC);
CREATE TABLE IF NOT EXISTS entry_reaction_votes (
  entry_id INTEGER NOT NULL,
  reaction_key TEXT NOT NULL,
  voter_hash TEXT NOT NULL,
  day_bucket TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (entry_id, reaction_key, voter_hash, day_bucket)
);
CREATE INDEX IF NOT EXISTS idx_entry_reaction_votes_day_bucket
  ON entry_reaction_votes (day_bucket);`,
  },
];

export default REACTIONS_MIGRATIONS;
