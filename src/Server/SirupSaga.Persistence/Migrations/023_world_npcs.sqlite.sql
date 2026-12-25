CREATE TABLE WorldNpcOperations (
 OperationId CHAR(32) PRIMARY KEY, CharacterId CHAR(32) NOT NULL, RequestHash CHAR(64) NOT NULL, ResultJson TEXT NOT NULL,
 CreatedAt BIGINT NOT NULL, FOREIGN KEY(CharacterId) REFERENCES Characters(CharacterId)
);
