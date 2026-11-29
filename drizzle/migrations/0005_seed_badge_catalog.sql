-- Initial badge catalog (from BADGE_CATALOG in src/domain/constants/badge.constants.ts). Nothing
-- inserted it before, so CheckBadges found no badge and none was ever awarded. From now on the
-- `badges` table is the source of truth (the super-admin will edit badges in phase 3): a row that
-- already exists is left untouched. Users who already qualify get their badge at their next
-- points-earning action (CheckBadges runs after each one).
INSERT INTO "badges" ("id", "name", "description", "iconUrl", "criteriaType", "criteriaThreshold")
VALUES
  ('badge-explorer', 'Explorer', '10 parkings ajoutés', '', 'parkings_added', 10),
  ('badge-precise', 'Precise', '90 % de votes positifs sur vos parkings', '', 'votes_positive_ratio', 90)
ON CONFLICT ("name") DO NOTHING;
