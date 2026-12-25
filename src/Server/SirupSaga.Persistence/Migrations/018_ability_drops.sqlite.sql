CREATE TABLE AbilityDropHitOperations (
 OperationId TEXT PRIMARY KEY, SourceOperationId TEXT NOT NULL UNIQUE, CharacterId TEXT NOT NULL,
 RequestHash TEXT NOT NULL, ResultJson TEXT NOT NULL, WorkJson TEXT NOT NULL, CreatedAt INTEGER NOT NULL,
 FOREIGN KEY(CharacterId) REFERENCES Characters(CharacterId)
);
ALTER TABLE CombatDrops ADD COLUMN ConsumedBy TEXT NULL;
ALTER TABLE InventoryWorldDrops ADD COLUMN ConsumedBy TEXT NULL;
CREATE TABLE AbilityWorldDrops (
 DropId TEXT PRIMARY KEY, SourceOperationId TEXT NOT NULL, OwnerCharacterId TEXT NOT NULL,
 WorldId INTEGER NOT NULL, ChannelId INTEGER NOT NULL, MapId INTEGER NOT NULL, InstanceId TEXT NOT NULL,
 ItemId INTEGER NOT NULL DEFAULT 0, IsMesos INTEGER NOT NULL CHECK(IsMesos=1), Quantity INTEGER NOT NULL CHECK(Quantity>0),
 X INTEGER NOT NULL, Y INTEGER NOT NULL, OwnerUntil INTEGER NOT NULL, ExpiresAt INTEGER NOT NULL,
 PickedBy TEXT NULL, PickupOperationId TEXT NULL UNIQUE, ConsumedBy TEXT NULL,
 FOREIGN KEY(OwnerCharacterId) REFERENCES Characters(CharacterId)
);
CREATE INDEX IX_AbilityWorldDropsMap ON AbilityWorldDrops(WorldId,ChannelId,MapId,InstanceId,ExpiresAt);
CREATE TABLE AbilityStolenMobs (
 MobKey TEXT PRIMARY KEY, SourceOperationId TEXT NOT NULL, CharacterId TEXT NOT NULL, CreatedAt INTEGER NOT NULL,
 FOREIGN KEY(CharacterId) REFERENCES Characters(CharacterId)
);
