-- Drops the one-off snapshot of 6 December 2026 (20261206090000), within the
-- 7 days it was kept: deleted accounts no longer live on in it. Only the
-- snapshot_20261206 schema and its copies go; nothing in public changes.

drop schema snapshot_20261206 cascade;
