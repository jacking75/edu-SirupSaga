using SirupSaga.Content;

namespace SirupSaga.Persistence;

public sealed record WorldRewardRates(long Version,int ExpPermille,int DropPermille,int MesosPermille)
{
    public static WorldRewardRates Default {get;}=new(1,1000,1000,1000);
    public long Experience(long value)=>checked(value*ExpPermille/1000);
    public long Mesos(long value)=>checked(value*MesosPermille/1000);
}
public sealed record WorldSettings(int WorldId,long Version,WorldRewardRates Rates,string Message,int Ribbon);
public sealed record WorldNotice(Guid NoticeId,int ChannelId,string Kind,string Text,long CreatedAt);
public sealed record AccountSanction(Guid SanctionId,Guid CharacterId,string Name,string Reason,long StartedAt,long ExpiresAt,long? RevokedAt);
public sealed record WorldAdminCommand(Guid OperationId,string Name,string Arguments="",Guid TargetId=default,string TargetName="",long ExpectedSettingsVersion=0);
public sealed record AdminActor(CombatOwner Owner,CombatLocation Location,CharacterVitals Vitals,long StatsRevision,long InventoryRevision,long SkillRevision,long EffectRevision,int? X=null,int? Y=null);
public sealed record WorldAdminEffect(string Kind,Guid TargetId,int MapId=0,int X=0,int Y=0,Guid InstanceId=default,int TemplateId=0,int Quantity=0,string Text="",int ActorGeneration=0);
public sealed record WorldAdminMob(int Slot,int Generation,int MobId,int Hp);
public sealed record WorldAdminMapCapture(MapLeaseFence? Fence,int X,int Y,WorldAdminMob[] Mobs,CoordinatorFence? Coordinator=null);
public sealed record WorldAdminPortal(string Id,bool Enabled);
public sealed record WorldAdminProperty(string Key,string Value);
public sealed record WorldAdminMapState(CombatLocation Location,long Revision,string Bgm,bool TimerVisible,string ScreenEffect,WorldAdminPortal[] Portals,WorldAdminProperty[] Properties);
public sealed record WorldAdminReceipt(Guid OperationId,bool Accepted,string Code,long SettingsVersion,WorldAdminEffect[] Effects,string[] Lines,Guid[]? ChangedCharacterIds=null);
public sealed record WorldAdminCharacter(Guid CharacterId,AssetCharacterSnapshot Character,NpcCharacterSnapshot? Npc=null);
public sealed record WorldAdminAssetOutcome(WorldAdminCharacter[] Characters,WorldAdminEffect[] Effects,string[] Lines);
public sealed record WorldAdminProjection(WorldSettings Settings,bool Authorized,string[] Commands,WorldNotice[] Notices,AccountSanction[] Sanctions,WorldAdminMapState? Map=null,WorldAdminPlacement? PendingPlacement=null,WorldAdminEventStart? EventStart=null);
public sealed record WorldAdminExecution(WorldAdminReceipt Receipt,WorldAdminProjection Current,WorldAdminCharacter[] Characters,bool Replayed);
public sealed record WorldAdminTargetRoute(CombatOwner Owner,CombatLocation Location,NodeView Node);
public sealed record WorldAdminForwardCommand(CombatOwner SourceOwner,CombatLocation SourceLocation,WorldAdminCommand Command,
    CombatOwner TargetOwner,CombatLocation TargetLocation,WorldAdminMapCapture? SourceMap=null);
public static class WorldAdminCommands
{
    public static bool RequiresTargetActor(string name)=>name is "kill" or "revive" or "hp" or "mp" or "setMaxHP" or "setMaxMP" or "str" or "dex" or "int" or "luk" or "questFinish" or "questUntil" or "questReset" or "skillLv" or "maxSkills" or "resetSkills" or "exp" or "gexp" or "ap" or "sp" or "level" or "levelup" or "job" or "item" or "mesos" or "nx" or "maplepoints" or "warp" or "warpTo" or "loadout" or "partyCreate" or "guildCreate" or "guildDisband" or "guildPoints";
    public static readonly string[] All=["rate","setWorldMessage","showRates","packet","mapInfo","pos","notice","msgBox","header","wheader","kill","revive","createInstance","changeInstance","deleteInstance","hp","mp","setMaxHP","setMaxMP","str","dex","int","luk","questFinish","questUntil","questReset","skillLv","maxSkills","resetSkills","exp","gexp","ap","sp","level","levelup","job","item","mesos","nx","maplepoints","warp","warpTo","loadout","clearDrops","removeTimer","killMob","killAll","killmobs","spawn","spawnMob","spawnBoss","partyCreate","guildCreate","guildDisband","guildPoints","changeBgm","testMob","portal","drop","dropr","npco","whereami","wrong","clear","gate","eventStart","events","clearInstProps","properties","enablePortal","ban","unban","banhistory"];
}
