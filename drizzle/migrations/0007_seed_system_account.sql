-- The PlaceGratos system account (SYSTEM_USER in src/domain/constants/user.constants.ts): author of
-- imported parkings, heir of the parkings of a deleted account, reporter of a parking that falls
-- to a net score of -5. No credentials and no email, so nobody can sign in to it.
-- Before this migration, each path that needed it inserted it when missing (import, account
-- deletion, system report). In production it already exists (parkings were imported): nothing
-- happens. The conflict target is the id only, on purpose: if a real account already holds the
-- username "PlaceGratos", this migration fails loudly instead of leaving no system account.
INSERT INTO "users" ("id", "username", "email", "points")
VALUES ('system-placegratos', 'PlaceGratos', NULL, 0)
ON CONFLICT ("id") DO NOTHING;
