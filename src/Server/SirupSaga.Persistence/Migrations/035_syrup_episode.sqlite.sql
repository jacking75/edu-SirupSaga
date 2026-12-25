CREATE TABLE IF NOT EXISTS CharacterSyrupProgress (
    CharacterId TEXT PRIMARY KEY REFERENCES Characters(CharacterId) ON DELETE CASCADE,
    TutorialDone INTEGER NOT NULL CHECK(TutorialDone IN(0,1)),
    FirstRoute INTEGER NOT NULL CHECK(FirstRoute BETWEEN 0 AND 2),
    VisitStage INTEGER NOT NULL CHECK(VisitStage BETWEEN 0 AND 3)
);
