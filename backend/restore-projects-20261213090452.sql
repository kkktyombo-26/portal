-- Undo clear-projects.js, run 2026-12-13T09:06:02.643Z
-- Parents before children: the reverse of the delete order.
-- The ids are the originals, so foreign keys line up again.

START TRANSACTION;
INSERT INTO `land_assets` SELECT * FROM `zz_backup_land_assets_20261213090452`;
INSERT INTO `land_asset_documents` SELECT * FROM `zz_backup_land_asset_documents_20261213090452`;
INSERT INTO `projects` SELECT * FROM `zz_backup_projects_20261213090452`;
INSERT INTO `project_contracts` SELECT * FROM `zz_backup_project_contracts_20261213090452`;
INSERT INTO `project_photos` SELECT * FROM `zz_backup_project_photos_20261213090452`;
INSERT INTO `project_documents` SELECT * FROM `zz_backup_project_documents_20261213090452`;
INSERT INTO `project_payments` SELECT * FROM `zz_backup_project_payments_20261213090452`;
INSERT INTO `contract_variations` SELECT * FROM `zz_backup_contract_variations_20261213090452`;
COMMIT;

-- The uploaded files are NOT restored by this: they were never deleted,
-- only orphaned. See r2-orphans-20261213090452.txt for where they are.
