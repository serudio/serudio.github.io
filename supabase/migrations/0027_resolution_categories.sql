-- Categories for year resolutions: "health", "finance", as many as fit.
--
-- An array on the row rather than a table of categories: they are only
-- ever names to filter by, they come into being by being typed, and one
-- nobody uses any more should simply stop existing. The table's own
-- policy and grants (0025) already cover the column.
--
-- 0026 is taken by work on another branch.
alter table public.resolutions
  add column categories text[] not null default '{}'
  check (cardinality(categories) <= 20);
