CREATE TABLE CharacterRecoveryTimers (
 CharacterId TEXT NOT NULL REFERENCES CharacterAbilities(CharacterId) ON DELETE CASCADE,
 SkillId INTEGER NOT NULL, AppliedJson TEXT NOT NULL, PRIMARY KEY(CharacterId,SkillId)
);
CREATE TABLE AbilityPassiveRecoveryOperations (
 OperationId TEXT PRIMARY KEY, CharacterId TEXT NOT NULL, RequestHash TEXT NOT NULL,
 ResultJson TEXT NOT NULL, WorkJson TEXT NOT NULL, CreatedAt INTEGER NOT NULL
);
