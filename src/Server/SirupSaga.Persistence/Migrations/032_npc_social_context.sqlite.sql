CREATE TABLE NpcSocialStates(
    CharacterId TEXT PRIMARY KEY REFERENCES Characters(CharacterId) ON DELETE CASCADE,
    BuddyCapacity INTEGER NOT NULL DEFAULT 20 CHECK(BuddyCapacity BETWEEN 20 AND 255),
    Revision INTEGER NOT NULL DEFAULT 0 CHECK(Revision>=0)
);
-- Preserve every existing relation when replacing the old global limit.
INSERT INTO NpcSocialStates(CharacterId,BuddyCapacity)
SELECT c.CharacterId,MAX(20,(SELECT COUNT(*) FROM SocialWorldState w,json_each(w.StateJson,'$.Buddies') buddy
    WHERE w.WorldId=c.WorldId AND (LOWER(REPLACE(json_extract(buddy.value,'$.A'),'-',''))=c.CharacterId
        OR LOWER(REPLACE(json_extract(buddy.value,'$.B'),'-',''))=c.CharacterId))) FROM Characters c;
