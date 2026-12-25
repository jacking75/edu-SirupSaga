CREATE TABLE NpcCharacterMetadata (
 CharacterId CHAR(32) PRIMARY KEY, AppearanceRevision BIGINT NOT NULL DEFAULT 0 CHECK(AppearanceRevision>=0),
 QuestRevision BIGINT NOT NULL DEFAULT 0 CHECK(QuestRevision>=0),
 FOREIGN KEY(CharacterId) REFERENCES Characters(CharacterId) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE NpcConversations (
 ConversationId CHAR(32) PRIMARY KEY, CharacterId CHAR(32) NOT NULL, NpcId INT NOT NULL,
 StepId BIGINT NOT NULL CHECK(StepId>=1), State VARCHAR(12) NOT NULL CHECK(State IN('active','closed')),
 ExpiresAt BIGINT NOT NULL, BindingJson TEXT NOT NULL, ConversationJson LONGTEXT NOT NULL,
 INDEX IX_NpcConversations_Character(CharacterId,State),
 FOREIGN KEY(CharacterId) REFERENCES Characters(CharacterId) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE NpcOperations (
 OperationId CHAR(32) PRIMARY KEY, CharacterId CHAR(32) NOT NULL, Kind VARCHAR(8) NOT NULL CHECK(Kind IN('open','use')),
 RequestHash CHAR(64) NOT NULL, WorkHash CHAR(64) NOT NULL, ResultJson LONGTEXT NOT NULL, CreatedAt BIGINT NOT NULL,
 FOREIGN KEY(CharacterId) REFERENCES Characters(CharacterId) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE AccountStorage (
 AccountId CHAR(32) PRIMARY KEY, Revision BIGINT NOT NULL DEFAULT 0 CHECK(Revision>=0),
 Capacity INT NOT NULL DEFAULT 20 CHECK(Capacity BETWEEN 1 AND 255), Mesos BIGINT NOT NULL DEFAULT 0 CHECK(Mesos>=0),
 FOREIGN KEY(AccountId) REFERENCES Accounts(AccountId) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE AccountStorageItems (
 InstanceId CHAR(32) PRIMARY KEY, AccountId CHAR(32) NOT NULL, ItemId INT NOT NULL,
 Category INT NOT NULL CHECK(Category BETWEEN 1 AND 5), Slot INT NOT NULL CHECK(Slot BETWEEN 1 AND 255),
 Quantity INT NOT NULL CHECK(Quantity BETWEEN 1 AND 32767), Flags INT NOT NULL, ExpiresAt BIGINT NOT NULL,
 UpgradeSlots INT NOT NULL, ScrollLevel INT NOT NULL, StatsJson TEXT NOT NULL, UNIQUE(AccountId,Slot),
 FOREIGN KEY(AccountId) REFERENCES AccountStorage(AccountId) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE CharacterQuests (
 CharacterId CHAR(32) NOT NULL, QuestId INT NOT NULL, Status INT NOT NULL CHECK(Status BETWEEN 0 AND 2),
 Record TEXT NOT NULL, Generation BIGINT NOT NULL CHECK(Generation>=1), CompletedAt BIGINT NOT NULL,
 PRIMARY KEY(CharacterId,QuestId), FOREIGN KEY(CharacterId) REFERENCES Characters(CharacterId) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE CharacterQuestKills (
 CharacterId CHAR(32) NOT NULL, QuestId INT NOT NULL, MobId INT NOT NULL, Count INT NOT NULL CHECK(Count>=0),
 PRIMARY KEY(CharacterId,QuestId,MobId), FOREIGN KEY(CharacterId,QuestId) REFERENCES CharacterQuests(CharacterId,QuestId) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE QuestKillCredits (
 KillRewardId CHAR(32) NOT NULL, CharacterId CHAR(32) NOT NULL, QuestId INT NOT NULL,
 Generation BIGINT NOT NULL, MobId INT NOT NULL, PRIMARY KEY(KillRewardId,CharacterId,QuestId,MobId),
 FOREIGN KEY(KillRewardId) REFERENCES CombatKills(KillRewardId) ON DELETE CASCADE,
 FOREIGN KEY(CharacterId,QuestId) REFERENCES CharacterQuests(CharacterId,QuestId) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
