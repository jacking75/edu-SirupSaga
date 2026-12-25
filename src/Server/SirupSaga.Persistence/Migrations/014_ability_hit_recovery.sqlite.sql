CREATE TABLE AbilityHitRecoveryOperations (
    OperationId TEXT PRIMARY KEY,
    CastOperationId TEXT NOT NULL UNIQUE,
    CharacterId TEXT NOT NULL REFERENCES Characters(CharacterId),
    RequestHash TEXT NOT NULL,
    ResultJson TEXT NOT NULL,
    WorkJson TEXT NOT NULL,
    CreatedAt INTEGER NOT NULL
);
