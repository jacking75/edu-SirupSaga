CREATE TABLE BoatPassengers (
 CharacterId CHAR(32) PRIMARY KEY, BoardOperationId CHAR(32) NOT NULL UNIQUE,
 WorldId BIGINT NOT NULL, ChannelId BIGINT NOT NULL, RouteId VARCHAR(64) NOT NULL, RouteJson LONGTEXT NOT NULL,
 CycleMilliseconds BIGINT NOT NULL, DepartureCycle BIGINT NOT NULL, DepartureAt BIGINT NOT NULL, ArrivalAt BIGINT NOT NULL,
 Status VARCHAR(16) NOT NULL CHECK(Status IN('Boarded','Flying','Arrived')), Revision BIGINT NOT NULL CHECK(Revision>0), UpdatedAt BIGINT NOT NULL,
 FOREIGN KEY(CharacterId) REFERENCES Characters(CharacterId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE BoatOperations (
 OperationId CHAR(32) PRIMARY KEY, CharacterId CHAR(32) NOT NULL, RequestHash CHAR(64) NOT NULL,
 ResultJson LONGTEXT NOT NULL, CreatedAt BIGINT NOT NULL,
 FOREIGN KEY(CharacterId) REFERENCES Characters(CharacterId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE WorldBoatCycles (
 WorldId BIGINT NOT NULL, ChannelId BIGINT NOT NULL, CycleId BIGINT NOT NULL, CycleMilliseconds BIGINT NOT NULL,
 Invasion BIGINT NOT NULL CHECK(Invasion IN(0,1)), CreatedAt BIGINT NOT NULL,
 PRIMARY KEY(WorldId,ChannelId,CycleId,CycleMilliseconds)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE WorldBoatInvasions (
 WorldId BIGINT NOT NULL, ChannelId BIGINT NOT NULL, MapId BIGINT NOT NULL, CycleId BIGINT NOT NULL, CycleMilliseconds BIGINT NOT NULL,
 OwnerNodeId VARCHAR(80) NOT NULL, MapOwnerEpoch BIGINT NOT NULL, CreatedAt BIGINT NOT NULL,
 PRIMARY KEY(WorldId,ChannelId,MapId,CycleId,CycleMilliseconds)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
