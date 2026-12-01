-- Additive, owner-scoped category metadata. No old journal command or posting is rewritten.
-- NOT for production until owner authorizes migration and compatibility acceptance.
BEGIN;
CREATE TABLE orbis_daily_ledger.categories (
  owner_id uuid NOT NULL,
  category_id uuid NOT NULL,
  parent_id uuid,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  revision integer NOT NULL CHECK (revision > 0),
  retired boolean NOT NULL DEFAULT false,
  PRIMARY KEY(owner_id, category_id),
  FOREIGN KEY(owner_id, parent_id) REFERENCES orbis_daily_ledger.categories(owner_id, category_id),
  CHECK (parent_id IS DISTINCT FROM category_id)
);
-- NULL roots must collide within an owner, just like siblings under the same parent.
CREATE UNIQUE INDEX daily_active_category_names ON orbis_daily_ledger.categories
  (owner_id, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name))
  WHERE NOT retired;
ALTER TABLE orbis_daily_ledger.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbis_daily_ledger.categories FORCE ROW LEVEL SECURITY;
CREATE POLICY daily_categories_select ON orbis_daily_ledger.categories FOR SELECT TO orbis_daily_ledger_gateway
  USING (owner_id = nullif(current_setting('orbis.daily_ledger.owner', true), '')::uuid);
CREATE POLICY daily_categories_insert ON orbis_daily_ledger.categories FOR INSERT TO orbis_daily_ledger_gateway
  WITH CHECK (owner_id = nullif(current_setting('orbis.daily_ledger.owner', true), '')::uuid);
CREATE POLICY daily_categories_update ON orbis_daily_ledger.categories FOR UPDATE TO orbis_daily_ledger_gateway
  USING (owner_id = nullif(current_setting('orbis.daily_ledger.owner', true), '')::uuid)
  WITH CHECK (owner_id = nullif(current_setting('orbis.daily_ledger.owner', true), '')::uuid);
REVOKE ALL ON orbis_daily_ledger.categories FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON orbis_daily_ledger.categories TO orbis_daily_ledger_gateway;
-- Stable transaction-to-category links are metadata: legacy journal v1 stays unchanged.
CREATE TABLE orbis_daily_ledger.category_assignments (
  owner_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  category_id uuid NOT NULL,
  PRIMARY KEY(owner_id, operation_id),
  FOREIGN KEY(owner_id, operation_id) REFERENCES orbis_daily_ledger.commands(owner_id, operation_id),
  FOREIGN KEY(owner_id, category_id) REFERENCES orbis_daily_ledger.categories(owner_id, category_id)
);
ALTER TABLE orbis_daily_ledger.category_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE orbis_daily_ledger.category_assignments FORCE ROW LEVEL SECURITY;
CREATE POLICY daily_category_assignments_select ON orbis_daily_ledger.category_assignments
  FOR SELECT TO orbis_daily_ledger_gateway
  USING (owner_id = nullif(current_setting('orbis.daily_ledger.owner', true), '')::uuid);
CREATE POLICY daily_category_assignments_insert ON orbis_daily_ledger.category_assignments
  FOR INSERT TO orbis_daily_ledger_gateway
  WITH CHECK (owner_id = nullif(current_setting('orbis.daily_ledger.owner', true), '')::uuid);
REVOKE ALL ON orbis_daily_ledger.category_assignments FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON orbis_daily_ledger.category_assignments TO orbis_daily_ledger_gateway;
COMMIT;
