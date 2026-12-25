CREATE TABLE NpcCharacterMetadata (
 CharacterId TEXT PRIMARY KEY REFERENCES Characters(CharacterId) ON DELETE CASCADE,
 AppearanceRevision INTEGER NOT NULL DEFAULT 0 CHECK(AppearanceRevision>=0),
 QuestRevision INTEGER NOT NULL DEFAULT 0 CHECK(QuestRevision>=0)
);
CREATE TABLE NpcConversations (
 ConversationId TEXT PRIMARY KEY, CharacterId TEXT NOT NULL REFERENCES Characters(CharacterId) ON DELETE CASCADE,
 NpcId INTEGER NOT NULL, StepId INTEGER NOT NULL CHECK(StepId>=1), State TEXT NOT NULL CHECK(State IN('active','closed')),
 ExpiresAt INTEGER NOT NULL, BindingJson TEXT NOT NULL, ConversationJson TEXT NOT NULL
);
CREATE INDEX IX_NpcConversations_Character ON NpcConversations(CharacterId,State);
CREATE TABLE NpcOperations (
 OperationId TEXT PRIMARY KEY, CharacterId TEXT NOT NULL REFERENCES Characters(CharacterId) ON DELETE CASCADE,
 Kind TEXT NOT NULL CHECK(Kind IN('open','use')), RequestHash TEXT NOT NULL, WorkHash TEXT NOT NULL,
 ResultJson TEXT NOT NULL, CreatedAt INTEGER NOT NULL
);
CREATE TABLE AccountStorage (
 AccountId TEXT PRIMARY KEY REFERENCES Accounts(AccountId) ON DELETE CASCADE,
 Revision INTEGER NOT NULL DEFAULT 0 CHECK(Revision>=0), Capacity INTEGER NOT NULL DEFAULT 20 CHECK(Capacity BETWEEN 1 AND 255),
 Mesos INTEGER NOT NULL DEFAULT 0 CHECK(Mesos>=0)
);
CREATE TABLE AccountStorageItems (
 InstanceId TEXT PRIMARY KEY, AccountId TEXT NOT NULL REFERENCES AccountStorage(AccountId) ON DELETE CASCADE,
 ItemId INTEGER NOT NULL, Category INTEGER NOT NULL CHECK(Category BETWEEN 1 AND 5), Slot INTEGER NOT NULL CHECK(Slot BETWEEN 1 AND 255),
 Quantity INTEGER NOT NULL CHECK(Quantity BETWEEN 1 AND 32767), Flags INTEGER NOT NULL, ExpiresAt INTEGER NOT NULL,
 UpgradeSlots INTEGER NOT NULL, ScrollLevel INTEGER NOT NULL, StatsJson TEXT NOT NULL,
 UNIQUE(AccountId,Slot)
);
CREATE TABLE CharacterQuests (
 CharacterId TEXT NOT NULL REFERENCES Characters(CharacterId) ON DELETE CASCADE, QuestId INTEGER NOT NULL,
 Status INTEGER NOT NULL CHECK(Status BETWEEN 0 AND 2), Record TEXT NOT NULL,
 Generation INTEGER NOT NULL CHECK(Generation>=1), CompletedAt INTEGER NOT NULL,
 PRIMARY KEY(CharacterId,QuestId)
);
CREATE TABLE CharacterQuestKills (
 CharacterId TEXT NOT NULL, QuestId INTEGER NOT NULL, MobId INTEGER NOT NULL, Count INTEGER NOT NULL CHECK(Count>=0),
 PRIMARY KEY(CharacterId,QuestId,MobId), FOREIGN KEY(CharacterId,QuestId) REFERENCES CharacterQuests(CharacterId,QuestId) ON DELETE CASCADE
);
CREATE TABLE QuestKillCredits (
 KillRewardId TEXT NOT NULL REFERENCES CombatKills(KillRewardId) ON DELETE CASCADE,
 CharacterId TEXT NOT NULL, QuestId INTEGER NOT NULL, Generation INTEGER NOT NULL, MobId INTEGER NOT NULL,
 PRIMARY KEY(KillRewardId,CharacterId,QuestId,MobId),
 FOREIGN KEY(CharacterId,QuestId) REFERENCES CharacterQuests(CharacterId,QuestId) ON DELETE CASCADE
);
