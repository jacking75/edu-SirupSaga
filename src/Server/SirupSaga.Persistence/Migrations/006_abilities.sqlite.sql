-- 기본 성장치와 별도로 능력 상태와 작업 영수증을 저장한다.
CREATE TABLE CharacterAbilities (
 CharacterId TEXT PRIMARY KEY REFERENCES Characters(CharacterId) ON DELETE CASCADE,
 SkillRevision INTEGER NOT NULL DEFAULT 0 CHECK(SkillRevision>=0),
 EffectRevision INTEGER NOT NULL DEFAULT 0 CHECK(EffectRevision>=0),
 LastCastSequence INTEGER NOT NULL DEFAULT 0 CHECK(LastCastSequence BETWEEN 0 AND 9000000000000)
);
INSERT INTO CharacterAbilities(CharacterId) SELECT CharacterId FROM Characters;
CREATE TABLE CharacterSkills (
 CharacterId TEXT NOT NULL REFERENCES CharacterAbilities(CharacterId) ON DELETE CASCADE,
 SkillId INTEGER NOT NULL CHECK(SkillId>0), Level INTEGER NOT NULL CHECK(Level BETWEEN 1 AND 255),
 PRIMARY KEY(CharacterId,SkillId)
);
CREATE TABLE CharacterSkillCooldowns (
 CharacterId TEXT NOT NULL REFERENCES CharacterAbilities(CharacterId) ON DELETE CASCADE,
 SkillId INTEGER NOT NULL CHECK(SkillId>0), ReadyAt INTEGER NOT NULL CHECK(ReadyAt>=0),
 OperationId TEXT NOT NULL, PRIMARY KEY(CharacterId,SkillId)
);
CREATE TABLE CharacterBuffs (
 CharacterId TEXT NOT NULL REFERENCES CharacterAbilities(CharacterId) ON DELETE CASCADE,
 InstanceId TEXT NOT NULL, SourceCharacterId TEXT NOT NULL,
 SkillId INTEGER NOT NULL CHECK(SkillId>0), Level INTEGER NOT NULL CHECK(Level BETWEEN 1 AND 255),
 StackGroup TEXT NOT NULL, StartedAt INTEGER NOT NULL CHECK(StartedAt>=0),
 ExpiresAt INTEGER NOT NULL CHECK(ExpiresAt=0 OR ExpiresAt>StartedAt),
 OperationId TEXT NOT NULL, RulesVersion TEXT NOT NULL, AppliedJson TEXT NOT NULL,
 PRIMARY KEY(CharacterId,InstanceId), UNIQUE(CharacterId,StackGroup)
);
CREATE INDEX IX_CharacterBuffs_Expiry ON CharacterBuffs(ExpiresAt,CharacterId);
CREATE TABLE AbilityOperations (
 OperationId TEXT PRIMARY KEY, CharacterId TEXT NOT NULL REFERENCES Characters(CharacterId) ON DELETE CASCADE,
 Kind TEXT NOT NULL CHECK(Kind IN('command','recovery')),
 Action INTEGER NOT NULL CHECK(Action BETWEEN 0 AND 4), RequestHash TEXT NOT NULL,
 WorkHash TEXT NOT NULL, Accepted INTEGER NOT NULL CHECK(Accepted IN(0,1)),
 ResultJson TEXT NOT NULL, WorkJson TEXT NOT NULL, CreatedAt INTEGER NOT NULL CHECK(CreatedAt>=0)
);
CREATE INDEX IX_AbilityOperations_Character ON AbilityOperations(CharacterId,CreatedAt);
