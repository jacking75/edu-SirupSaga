CREATE TABLE BoatPassengers (
 CharacterId TEXT PRIMARY KEY REFERENCES Characters(CharacterId), BoardOperationId TEXT NOT NULL UNIQUE,
 WorldId INTEGER NOT NULL, ChannelId INTEGER NOT NULL, RouteId TEXT NOT NULL, RouteJson TEXT NOT NULL,
 CycleMilliseconds INTEGER NOT NULL, DepartureCycle INTEGER NOT NULL, DepartureAt INTEGER NOT NULL, ArrivalAt INTEGER NOT NULL,
 Status TEXT NOT NULL CHECK(Status IN('Boarded','Flying','Arrived')), Revision INTEGER NOT NULL CHECK(Revision>0), UpdatedAt INTEGER NOT NULL
);
CREATE TABLE BoatOperations (
 OperationId TEXT PRIMARY KEY, CharacterId TEXT NOT NULL REFERENCES Characters(CharacterId), RequestHash TEXT NOT NULL,
 ResultJson TEXT NOT NULL, CreatedAt INTEGER NOT NULL
);
CREATE TABLE WorldBoatCycles (
 WorldId INTEGER NOT NULL, ChannelId INTEGER NOT NULL, CycleId INTEGER NOT NULL, CycleMilliseconds INTEGER NOT NULL,
 Invasion INTEGER NOT NULL CHECK(Invasion IN(0,1)), CreatedAt INTEGER NOT NULL,
 PRIMARY KEY(WorldId,ChannelId,CycleId,CycleMilliseconds)
);
CREATE TABLE WorldBoatInvasions (
 WorldId INTEGER NOT NULL, ChannelId INTEGER NOT NULL, MapId INTEGER NOT NULL, CycleId INTEGER NOT NULL, CycleMilliseconds INTEGER NOT NULL,
 OwnerNodeId TEXT NOT NULL, MapOwnerEpoch INTEGER NOT NULL, CreatedAt INTEGER NOT NULL,
 PRIMARY KEY(WorldId,ChannelId,MapId,CycleId,CycleMilliseconds)
);
