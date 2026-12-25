CREATE TABLE IF NOT EXISTS SyrupEpisodeOperations (
    OperationId CHAR(32) PRIMARY KEY,
    PayloadHash CHAR(64) NOT NULL,
    ResultJson LONGTEXT NOT NULL,
    CreatedAt BIGINT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
