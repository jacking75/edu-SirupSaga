CREATE TABLE CharacterAilments (
 CharacterId TEXT NOT NULL REFERENCES CharacterAbilities(CharacterId) ON DELETE CASCADE,
 MobSkillId INTEGER NOT NULL, AppliedJson TEXT NOT NULL, PRIMARY KEY(CharacterId,MobSkillId)
);
CREATE TABLE AbilityPoisonOperations (
 OperationId TEXT PRIMARY KEY, CharacterId TEXT NOT NULL, RequestHash TEXT NOT NULL,
 ResultJson TEXT NOT NULL, WorkJson TEXT NOT NULL, CreatedAt INTEGER NOT NULL
);
