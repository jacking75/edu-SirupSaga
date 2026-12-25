CREATE TABLE IF NOT EXISTS CharacterSyrupProgress (
    CharacterId CHAR(32) PRIMARY KEY,
    TutorialDone INT NOT NULL CHECK(TutorialDone IN(0,1)),
    FirstRoute INT NOT NULL CHECK(FirstRoute BETWEEN 0 AND 2),
    VisitStage INT NOT NULL CHECK(VisitStage BETWEEN 0 AND 3),
    FOREIGN KEY(CharacterId) REFERENCES Characters(CharacterId) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
