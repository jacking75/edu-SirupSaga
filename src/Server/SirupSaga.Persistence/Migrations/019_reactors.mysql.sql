CREATE TABLE WorldReactors (
 WorldId BIGINT NOT NULL, ChannelId BIGINT NOT NULL, MapId BIGINT NOT NULL, InstanceId CHAR(32) NOT NULL, SeedId VARCHAR(120) NOT NULL,
 InstanceGeneration BIGINT NOT NULL, Revision BIGINT NOT NULL, StateJson LONGTEXT NOT NULL, UpdatedAt BIGINT NOT NULL,
 PRIMARY KEY(WorldId,ChannelId,MapId,InstanceId,SeedId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE ReactorOperations (
 OperationId CHAR(32) PRIMARY KEY, CharacterId CHAR(32) NOT NULL, RequestHash CHAR(64) NOT NULL, ResultJson LONGTEXT NOT NULL, CreatedAt BIGINT NOT NULL,
 FOREIGN KEY(CharacterId) REFERENCES Characters(CharacterId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE ReactorWorldDrops (
 DropId CHAR(32) PRIMARY KEY, SourceOperationId CHAR(32) NOT NULL, OwnerCharacterId CHAR(32) NOT NULL,
 WorldId BIGINT NOT NULL, ChannelId BIGINT NOT NULL, MapId BIGINT NOT NULL, InstanceId CHAR(32) NOT NULL,
 ItemId BIGINT NOT NULL, IsMesos BIGINT NOT NULL CHECK(IsMesos IN(0,1)), Quantity BIGINT NOT NULL CHECK(Quantity>0),
 X BIGINT NOT NULL, Y BIGINT NOT NULL, OwnerUntil BIGINT NOT NULL, ExpiresAt BIGINT NOT NULL,
 PickedBy CHAR(32) NULL, PickupOperationId CHAR(32) NULL UNIQUE, ConsumedBy CHAR(32) NULL,
 FOREIGN KEY(OwnerCharacterId) REFERENCES Characters(CharacterId), FOREIGN KEY(SourceOperationId) REFERENCES ReactorOperations(OperationId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE INDEX IX_ReactorWorldDropsMap ON ReactorWorldDrops(WorldId,ChannelId,MapId,InstanceId,ExpiresAt);
