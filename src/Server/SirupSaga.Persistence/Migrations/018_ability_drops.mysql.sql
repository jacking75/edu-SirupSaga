CREATE TABLE AbilityDropHitOperations (
 OperationId CHAR(32) PRIMARY KEY, SourceOperationId CHAR(32) NOT NULL UNIQUE, CharacterId CHAR(32) NOT NULL,
 RequestHash CHAR(64) NOT NULL, ResultJson LONGTEXT NOT NULL, WorkJson LONGTEXT NOT NULL, CreatedAt BIGINT NOT NULL,
 FOREIGN KEY(CharacterId) REFERENCES Characters(CharacterId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
ALTER TABLE CombatDrops ADD COLUMN ConsumedBy CHAR(32) NULL;
ALTER TABLE InventoryWorldDrops ADD COLUMN ConsumedBy CHAR(32) NULL;
CREATE TABLE AbilityWorldDrops (
 DropId CHAR(32) PRIMARY KEY, SourceOperationId CHAR(32) NOT NULL, OwnerCharacterId CHAR(32) NOT NULL,
 WorldId BIGINT NOT NULL, ChannelId BIGINT NOT NULL, MapId BIGINT NOT NULL, InstanceId CHAR(32) NOT NULL,
 ItemId BIGINT NOT NULL DEFAULT 0, IsMesos BIGINT NOT NULL CHECK(IsMesos=1), Quantity BIGINT NOT NULL CHECK(Quantity>0),
 X BIGINT NOT NULL, Y BIGINT NOT NULL, OwnerUntil BIGINT NOT NULL, ExpiresAt BIGINT NOT NULL,
 PickedBy CHAR(32) NULL, PickupOperationId CHAR(32) NULL UNIQUE, ConsumedBy CHAR(32) NULL,
 FOREIGN KEY(OwnerCharacterId) REFERENCES Characters(CharacterId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE INDEX IX_AbilityWorldDropsMap ON AbilityWorldDrops(WorldId,ChannelId,MapId,InstanceId,ExpiresAt);
CREATE TABLE AbilityStolenMobs (
 MobKey CHAR(64) PRIMARY KEY, SourceOperationId CHAR(32) NOT NULL, CharacterId CHAR(32) NOT NULL, CreatedAt BIGINT NOT NULL,
 FOREIGN KEY(CharacterId) REFERENCES Characters(CharacterId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
