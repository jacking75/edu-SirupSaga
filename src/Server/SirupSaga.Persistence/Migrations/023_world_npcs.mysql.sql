CREATE TABLE WorldNpcOperations (
 OperationId CHAR(32) PRIMARY KEY, CharacterId CHAR(32) NOT NULL, RequestHash CHAR(64) NOT NULL, ResultJson LONGTEXT NOT NULL,
 CreatedAt BIGINT NOT NULL, FOREIGN KEY(CharacterId) REFERENCES Characters(CharacterId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
