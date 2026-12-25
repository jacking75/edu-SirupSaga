CREATE TABLE PartyEventSlots(EventId TEXT PRIMARY KEY,LatestGeneration INTEGER NOT NULL CHECK(LatestGeneration>0));
CREATE TABLE PartyEvents(
 EventId TEXT NOT NULL REFERENCES PartyEventSlots(EventId),Generation INTEGER NOT NULL CHECK(Generation>0),
 WorldId INTEGER NOT NULL,ChannelId INTEGER NOT NULL,Revision INTEGER NOT NULL,Status TEXT NOT NULL,
 CheckpointJson TEXT NOT NULL,UpdatedAt INTEGER NOT NULL,PRIMARY KEY(EventId,Generation)
);
CREATE TABLE PartyEventMembers(
 EventId TEXT NOT NULL,Generation INTEGER NOT NULL,CharacterId TEXT NOT NULL REFERENCES Characters(CharacterId),
 Status TEXT NOT NULL CHECK(Status IN('Active','ExitPending','Exited')),
 PRIMARY KEY(EventId,Generation,CharacterId),FOREIGN KEY(EventId,Generation) REFERENCES PartyEvents(EventId,Generation)
);
CREATE INDEX IX_PartyEventMembers_Character ON PartyEventMembers(CharacterId,Status);
CREATE TABLE PartyEventOperations(
 OperationId TEXT PRIMARY KEY,EventId TEXT NOT NULL,Generation INTEGER NOT NULL,RequestHash TEXT NOT NULL,
 ResultJson TEXT NOT NULL,CreatedAt INTEGER NOT NULL,FOREIGN KEY(EventId,Generation) REFERENCES PartyEvents(EventId,Generation)
);
CREATE TABLE PartyEventRewards(
 EventId TEXT NOT NULL,Generation INTEGER NOT NULL,MapId INTEGER NOT NULL,CharacterId TEXT NOT NULL REFERENCES Characters(CharacterId),
 OperationId TEXT NOT NULL,Experience INTEGER NOT NULL,CreatedAt INTEGER NOT NULL,
 PRIMARY KEY(EventId,Generation,MapId,CharacterId),FOREIGN KEY(EventId,Generation) REFERENCES PartyEvents(EventId,Generation)
);
CREATE TABLE PartyEventExits(
 EventId TEXT NOT NULL,Generation INTEGER NOT NULL,CharacterId TEXT NOT NULL REFERENCES Characters(CharacterId),
 WorldId INTEGER NOT NULL,ChannelId INTEGER NOT NULL,MapId INTEGER NOT NULL,Acknowledged INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(EventId,Generation,CharacterId),FOREIGN KEY(EventId,Generation) REFERENCES PartyEvents(EventId,Generation)
);
CREATE TABLE PartyEventPersonalRewards(
 EventId TEXT NOT NULL,Generation INTEGER NOT NULL,CharacterId TEXT NOT NULL REFERENCES Characters(CharacterId),Kind TEXT NOT NULL,
 OperationId TEXT NOT NULL,ItemId INTEGER NOT NULL,Quantity INTEGER NOT NULL,DestinationMapId INTEGER NOT NULL,CreatedAt INTEGER NOT NULL,
 PRIMARY KEY(EventId,Generation,CharacterId,Kind),FOREIGN KEY(EventId,Generation) REFERENCES PartyEvents(EventId,Generation)
);
