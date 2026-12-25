-- CL39: rename internal identifiers that carried original names. PartyEventKind is stored as a number
-- (checkpoint JSON, WorldAdminEventStarts.Kind) and needs no conversion.
ALTER TABLE CashAccounts RENAME COLUMN MaplePoints TO SyrupPoints;
UPDATE PartyEventPersonalRewards SET Kind=CASE Kind WHEN 'KerningPrize' THEN 'AlleyPrize' WHEN 'ZakumKeys' THEN 'MineKeys'
    WHEN 'ZakumDocuments' THEN 'MineDocuments' WHEN 'LudibriumPrize' THEN 'ToyCastlePrize' END
 WHERE Kind IN('KerningPrize','ZakumKeys','ZakumDocuments','LudibriumPrize');
UPDATE NpcTimedWarps SET RouteId='alley-square' WHERE RouteId='kerning-square';
UPDATE BoatPassengers SET RouteId=CASE RouteId WHEN 'ElliniaOrbis' THEN 'DeepForestCloudGarden' WHEN 'OrbisEllinia' THEN 'CloudGardenDeepForest'
    WHEN 'OrbisLudi' THEN 'CloudGardenToyCastle' WHEN 'LudiOrbis' THEN 'ToyCastleCloudGarden' END,
 RouteJson=REPLACE(REPLACE(REPLACE(REPLACE(RouteJson,'"ElliniaOrbis"','"DeepForestCloudGarden"'),'"OrbisEllinia"','"CloudGardenDeepForest"'),
    '"OrbisLudi"','"CloudGardenToyCastle"'),'"LudiOrbis"','"ToyCastleCloudGarden"')
 WHERE RouteId IN('ElliniaOrbis','OrbisEllinia','OrbisLudi','LudiOrbis');
UPDATE BoatOperations SET ResultJson=REPLACE(REPLACE(REPLACE(REPLACE(ResultJson,'"ElliniaOrbis"','"DeepForestCloudGarden"'),'"OrbisEllinia"','"CloudGardenDeepForest"'),
    '"OrbisLudi"','"CloudGardenToyCastle"'),'"LudiOrbis"','"ToyCastleCloudGarden"')
 WHERE ResultJson LIKE '%"ElliniaOrbis"%' OR ResultJson LIKE '%"OrbisEllinia"%' OR ResultJson LIKE '%"OrbisLudi"%' OR ResultJson LIKE '%"LudiOrbis"%';
UPDATE WorldReactors SET SeedId=CONCAT('toy-castle-box-',SUBSTRING(SeedId,10)) WHERE SeedId LIKE 'ludi-box-%';
UPDATE ReactorOperations SET ResultJson=REPLACE(ResultJson,'"ludi-box-','"toy-castle-box-') WHERE ResultJson LIKE '%"ludi-box-%';
UPDATE P14MapAdministration SET StateJson=REPLACE(StateJson,'"ludi-box:','"toy-castle-box:') WHERE StateJson LIKE '%"ludi-box:%';
