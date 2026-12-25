CREATE TABLE NpcSocialStates(
    CharacterId CHAR(32) PRIMARY KEY,
    BuddyCapacity INT NOT NULL DEFAULT 20 CHECK(BuddyCapacity BETWEEN 20 AND 255),
    Revision BIGINT NOT NULL DEFAULT 0 CHECK(Revision>=0),
    FOREIGN KEY(CharacterId) REFERENCES Characters(CharacterId) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- Preserve every existing relation when replacing the old global limit.
INSERT INTO NpcSocialStates(CharacterId,BuddyCapacity)
SELECT c.CharacterId,GREATEST(20,(SELECT COUNT(*) FROM SocialWorldState w,
    JSON_TABLE(w.StateJson,'$.Buddies[*]' COLUMNS(A CHAR(36) PATH '$.A',B CHAR(36) PATH '$.B')) buddy
    WHERE w.WorldId=c.WorldId AND (LOWER(REPLACE(buddy.A,'-',''))=c.CharacterId
        OR LOWER(REPLACE(buddy.B,'-',''))=c.CharacterId))) FROM Characters c;
