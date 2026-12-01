-- Spec 0022: no two live versions may share a label. The label is compared
-- trimmed and case-insensitively, and only among PUBLISHED and DRAFT rows:
-- ARCHIVED rows are history and may already contain duplicates (production
-- has two "GS 0.3"), so they are left out and this migration never touches or
-- deletes data. The server code additionally refuses a label equal to ANY
-- existing version, archived included. Prisma's schema language cannot
-- express a partial expression index, so it is declared here only.
--
-- If a database already holds two PUBLISHED/DRAFT rows with the same
-- normalized label, this statement fails with "could not create unique index
-- ... is duplicated"; rename one of them (for example in the admin panel) and
-- deploy again. Nothing is deleted automatically.
CREATE UNIQUE INDEX "InformationVersion_live_label_key"
  ON "InformationVersion" (lower(btrim("versionLabel")))
  WHERE "status" IN ('PUBLISHED', 'DRAFT');
