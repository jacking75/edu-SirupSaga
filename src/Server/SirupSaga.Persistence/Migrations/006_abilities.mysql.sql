-- 기본 성장치와 별도로 능력 상태와 작업 영수증을 저장한다.
CREATE TABLE CharacterAbilities (
 CharacterId CHAR(32) NOT NULL PRIMARY KEY,
 SkillRevision BIGINT NOT NULL DEFAULT 0 CHECK(SkillRevision>=0),
 EffectRevision BIGINT NOT NULL DEFAULT 0 CHECK(EffectRevision>=0),
 LastCastSequence BIGINT NOT NULL DEFAULT 0 CHECK(LastCastSequence BETWEEN 0 AND 9000000000000),
 FOREIGN KEY(CharacterId) REFERENCES Characters(CharacterId) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
INSERT INTO CharacterAbilities(CharacterId) SELECT CharacterId FROM Characters;
CREATE TABLE CharacterSkills (
 CharacterId CHAR(32) NOT NULL, SkillId INT NOT NULL CHECK(SkillId>0),
 Level INT NOT NULL CHECK(Level BETWEEN 1 AND 255), PRIMARY KEY(CharacterId,SkillId),
 FOREIGN KEY(CharacterId) REFERENCES CharacterAbilities(CharacterId) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE CharacterSkillCooldowns (
 CharacterId CHAR(32) NOT NULL, SkillId INT NOT NULL CHECK(SkillId>0),
 ReadyAt BIGINT NOT NULL CHECK(ReadyAt>=0), OperationId CHAR(32) NOT NULL,
 PRIMARY KEY(CharacterId,SkillId), FOREIGN KEY(CharacterId) REFERENCES CharacterAbilities(CharacterId) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE CharacterBuffs (
 CharacterId CHAR(32) NOT NULL, InstanceId CHAR(32) NOT NULL, SourceCharacterId CHAR(32) NOT NULL,
 SkillId INT NOT NULL CHECK(SkillId>0), Level INT NOT NULL CHECK(Level BETWEEN 1 AND 255),
 StackGroup VARCHAR(128) NOT NULL, StartedAt BIGINT NOT NULL CHECK(StartedAt>=0),
 ExpiresAt BIGINT NOT NULL, OperationId CHAR(32) NOT NULL,
 RulesVersion VARCHAR(128) NOT NULL, AppliedJson LONGTEXT NOT NULL,
 PRIMARY KEY(CharacterId,InstanceId), UNIQUE(CharacterId,StackGroup), CHECK(ExpiresAt=0 OR ExpiresAt>StartedAt),
 FOREIGN KEY(CharacterId) REFERENCES CharacterAbilities(CharacterId) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE INDEX IX_CharacterBuffs_Expiry ON CharacterBuffs(ExpiresAt,CharacterId);
CREATE TABLE AbilityOperations (
 OperationId CHAR(32) NOT NULL PRIMARY KEY, CharacterId CHAR(32) NOT NULL,
 Kind VARCHAR(16) NOT NULL CHECK(Kind IN('command','recovery')),
 Action INT NOT NULL CHECK(Action BETWEEN 0 AND 4), RequestHash CHAR(64) NOT NULL,
 WorkHash CHAR(64) NOT NULL, Accepted TINYINT NOT NULL CHECK(Accepted IN(0,1)),
 ResultJson LONGTEXT NOT NULL, WorkJson LONGTEXT NOT NULL, CreatedAt BIGINT NOT NULL CHECK(CreatedAt>=0),
 FOREIGN KEY(CharacterId) REFERENCES Characters(CharacterId) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE INDEX IX_AbilityOperations_Character ON AbilityOperations(CharacterId,CreatedAt);
