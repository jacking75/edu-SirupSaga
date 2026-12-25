CREATE TABLE AbilityComboHitOperations (
    OperationId TEXT PRIMARY KEY,
    SourceOperationId TEXT NOT NULL UNIQUE,
    CharacterId TEXT NOT NULL REFERENCES Characters(CharacterId),
    RequestHash TEXT NOT NULL,
    ResultJson TEXT NOT NULL,
    WorkJson TEXT NOT NULL,
    CreatedAt INTEGER NOT NULL
);
