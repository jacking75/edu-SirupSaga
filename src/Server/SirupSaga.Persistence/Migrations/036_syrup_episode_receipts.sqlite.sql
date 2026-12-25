CREATE TABLE IF NOT EXISTS SyrupEpisodeOperations (
    OperationId TEXT PRIMARY KEY,
    PayloadHash TEXT NOT NULL,
    ResultJson TEXT NOT NULL,
    CreatedAt INTEGER NOT NULL
);
