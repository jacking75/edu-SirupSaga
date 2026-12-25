CREATE TABLE PartyEventSlots(EventId CHAR(32) PRIMARY KEY,LatestGeneration BIGINT NOT NULL CHECK(LatestGeneration>0)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE PartyEvents(
 EventId CHAR(32) NOT NULL,Generation BIGINT NOT NULL CHECK(Generation>0),WorldId INT NOT NULL,ChannelId INT NOT NULL,
 Revision BIGINT NOT NULL,Status VARCHAR(24) NOT NULL,CheckpointJson LONGTEXT NOT NULL,UpdatedAt BIGINT NOT NULL,
 PRIMARY KEY(EventId,Generation),FOREIGN KEY(EventId) REFERENCES PartyEventSlots(EventId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE PartyEventMembers(
 EventId CHAR(32) NOT NULL,Generation BIGINT NOT NULL,CharacterId CHAR(32) NOT NULL,
 Status VARCHAR(16) NOT NULL CHECK(Status IN('Active','ExitPending','Exited')),
 PRIMARY KEY(EventId,Generation,CharacterId),INDEX IX_PartyEventMembers_Character(CharacterId,Status),
 FOREIGN KEY(EventId,Generation) REFERENCES PartyEvents(EventId,Generation),FOREIGN KEY(CharacterId) REFERENCES Characters(CharacterId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE PartyEventOperations(
 OperationId CHAR(32) PRIMARY KEY,EventId CHAR(32) NOT NULL,Generation BIGINT NOT NULL,RequestHash CHAR(64) NOT NULL,
 ResultJson LONGTEXT NOT NULL,CreatedAt BIGINT NOT NULL,FOREIGN KEY(EventId,Generation) REFERENCES PartyEvents(EventId,Generation)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE PartyEventRewards(
 EventId CHAR(32) NOT NULL,Generation BIGINT NOT NULL,MapId INT NOT NULL,CharacterId CHAR(32) NOT NULL,
 OperationId CHAR(32) NOT NULL,Experience BIGINT NOT NULL,CreatedAt BIGINT NOT NULL,
 PRIMARY KEY(EventId,Generation,MapId,CharacterId),FOREIGN KEY(EventId,Generation) REFERENCES PartyEvents(EventId,Generation),
 FOREIGN KEY(CharacterId) REFERENCES Characters(CharacterId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE PartyEventExits(
 EventId CHAR(32) NOT NULL,Generation BIGINT NOT NULL,CharacterId CHAR(32) NOT NULL,
 WorldId INT NOT NULL,ChannelId INT NOT NULL,MapId INT NOT NULL,Acknowledged TINYINT NOT NULL DEFAULT 0,
 PRIMARY KEY(EventId,Generation,CharacterId),FOREIGN KEY(EventId,Generation) REFERENCES PartyEvents(EventId,Generation),
 FOREIGN KEY(CharacterId) REFERENCES Characters(CharacterId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE PartyEventPersonalRewards(
 EventId CHAR(32) NOT NULL,Generation BIGINT NOT NULL,CharacterId CHAR(32) NOT NULL,Kind VARCHAR(24) NOT NULL,
 OperationId CHAR(32) NOT NULL,ItemId INT NOT NULL,Quantity INT NOT NULL,DestinationMapId INT NOT NULL,CreatedAt BIGINT NOT NULL,
 PRIMARY KEY(EventId,Generation,CharacterId,Kind),FOREIGN KEY(EventId,Generation) REFERENCES PartyEvents(EventId,Generation),
 FOREIGN KEY(CharacterId) REFERENCES Characters(CharacterId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
