CREATE TABLE AbilityContactOperations (
 OperationId TEXT PRIMARY KEY, CharacterId TEXT NOT NULL, RequestHash TEXT NOT NULL,
 ResultJson TEXT NOT NULL, WorkJson TEXT NOT NULL, CreatedAt INTEGER NOT NULL
);
