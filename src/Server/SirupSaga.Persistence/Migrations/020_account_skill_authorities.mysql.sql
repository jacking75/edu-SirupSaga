CREATE TABLE AccountSkillAuthorities (
 AccountId CHAR(32) PRIMARY KEY, Revision BIGINT NOT NULL CHECK(Revision>0),
 CanUseGmSkills BIGINT NOT NULL DEFAULT 0 CHECK(CanUseGmSkills IN(0,1)), ExpiresAt BIGINT NOT NULL,
 FOREIGN KEY(AccountId) REFERENCES Accounts(AccountId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
