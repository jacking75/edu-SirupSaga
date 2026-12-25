CREATE TABLE CharacterRecoveryTimers (
 CharacterId CHAR(32) NOT NULL, SkillId INT NOT NULL, AppliedJson LONGTEXT NOT NULL,
 PRIMARY KEY(CharacterId,SkillId), FOREIGN KEY(CharacterId) REFERENCES CharacterAbilities(CharacterId) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE AbilityPassiveRecoveryOperations (
 OperationId CHAR(32) PRIMARY KEY, CharacterId CHAR(32) NOT NULL, RequestHash CHAR(64) NOT NULL,
 ResultJson LONGTEXT NOT NULL, WorkJson LONGTEXT NOT NULL, CreatedAt BIGINT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
