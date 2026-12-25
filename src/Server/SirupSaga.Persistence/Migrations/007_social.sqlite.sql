CREATE TABLE SocialWorldState(WorldId INTEGER PRIMARY KEY, Revision INTEGER NOT NULL, StateJson TEXT NOT NULL);
INSERT INTO SocialWorldState(WorldId,Revision,StateJson) SELECT WorldId,0,'{"Revision":0,"Buddies":[],"Parties":[],"Invitations":[]}' FROM Worlds;
CREATE TABLE SocialOperations(OperationId TEXT PRIMARY KEY, CharacterId TEXT NOT NULL, RequestHash TEXT NOT NULL, ResultJson TEXT NOT NULL, CreatedAt INTEGER NOT NULL);
CREATE TABLE SocialPresence(CharacterId TEXT PRIMARY KEY, OwnerEpoch INTEGER NOT NULL, ChannelId INTEGER NOT NULL, MapId INTEGER NOT NULL, InstanceId TEXT NOT NULL, Hp INTEGER NOT NULL, MaxHp INTEGER NOT NULL, Level INTEGER NOT NULL, Job INTEGER NOT NULL);
CREATE TABLE SocialOutbox(EventId TEXT NOT NULL, RecipientId TEXT NOT NULL, WorldId INTEGER NOT NULL, Revision INTEGER NOT NULL, MessageJson TEXT NOT NULL, CreatedAt INTEGER NOT NULL, AcknowledgedAt INTEGER NULL, PRIMARY KEY(EventId,RecipientId));
CREATE INDEX IX_SocialOutbox_Recipient ON SocialOutbox(RecipientId,AcknowledgedAt,CreatedAt);
