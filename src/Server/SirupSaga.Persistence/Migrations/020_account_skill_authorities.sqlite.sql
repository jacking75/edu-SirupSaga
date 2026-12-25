CREATE TABLE AccountSkillAuthorities (
 AccountId TEXT PRIMARY KEY REFERENCES Accounts(AccountId), Revision INTEGER NOT NULL CHECK(Revision>0),
 CanUseGmSkills INTEGER NOT NULL DEFAULT 0 CHECK(CanUseGmSkills IN(0,1)), ExpiresAt INTEGER NOT NULL
);
