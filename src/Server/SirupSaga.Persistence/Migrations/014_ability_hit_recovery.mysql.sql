CREATE TABLE AbilityHitRecoveryOperations (
    OperationId CHAR(32) NOT NULL PRIMARY KEY,
    CastOperationId CHAR(32) NOT NULL UNIQUE,
    CharacterId CHAR(32) NOT NULL,
    RequestHash CHAR(64) NOT NULL,
    ResultJson LONGTEXT NOT NULL,
    WorkJson LONGTEXT NOT NULL,
    CreatedAt BIGINT NOT NULL,
    FOREIGN KEY (CharacterId) REFERENCES Characters(CharacterId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
