using System.Data.Common;
using System.Text.Json;
using System.Text;
using Mmo.Data;
using SirupSaga.Content;
using SqlKata;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    // Quest records must fit both MemoryPack string encodings before commit.
    private static bool IsWireQuestRecord(string record)
    {
        if(record.Length>2048)return false;
        try{return new UTF8Encoding(false,true).GetByteCount(record)<=4096;}
        catch(EncoderFallbackException){return false;}
    }
    public Task<NpcCharacterSnapshot> LoadNpcCharacterAsync(string characterId,CancellationToken ct=default)
    {
        characterId=Id(characterId);
        return TransactionAsync(async(s,tx,_,token)=>
        {
            Require(await ExecuteAsync(s,"UPDATE Characters SET Revision=Revision WHERE CharacterId=@characterId",new{characterId},tx,token)==1,"character_not_found");
            return await ReadNpcCharacter(s,tx,characterId,token);
        },ct);
    }

    private async Task<NpcCharacterSnapshot> ReadNpcCharacter(DbSession s,DbTransaction tx,string characterId,CancellationToken ct)
    {
        var assets=await LoadAssets(s,tx,characterId,false,ct);
        var social=await ReadNpcSocial(s,tx,characterId,ct);
        var character=(await SelectAsync(s,new Query("Characters").Where("CharacterId",characterId),tx,ct)).Single();
        var metadata=(await SelectAsync(s,new Query("NpcCharacterMetadata").Where("CharacterId",characterId),tx,ct)).SingleOrDefault();
        var appearance=new NpcAppearance(character.Int("Skin"),character.Int("Face"),character.Int("Hair"),character.Int("Gender"),metadata?.Long("AppearanceRevision")??0);
        var quests=await SelectAsync(s,new Query("CharacterQuests").Where("CharacterId",characterId).OrderBy("QuestId"),tx,ct);
        var kills=await SelectAsync(s,new Query("CharacterQuestKills").Where("CharacterId",characterId).OrderBy("MobId"),tx,ct);
        return new(assets,appearance,new(metadata?.Long("QuestRevision")??0,quests.Select(q=>new NpcQuestState(q.Int("QuestId"),q.Int("Status"),q.Text("Record"),q.Long("Generation"),
            q.Long("CompletedAt"),kills.Where(k=>k.Int("QuestId")==q.Int("QuestId")).Select(k=>new QuestKillCount(k.Int("MobId"),k.Int("Count"))).ToArray())).ToArray()),social);
    }
    private static NpcCharacterState NpcState(NpcCharacterSnapshot value,CharacterVitals? captured=null)=>
        new(BaseStats(value.Assets.BaseState),captured??Vitals(value.Assets.BaseState),value.Assets.Inventory,value.Assets.BaseState.Mesos,value.Appearance,value.Quests,value.Assets.Abilities,value.Social, MapId: value.Assets.BaseState.MapId);

    private async Task<string> NpcAccountId(DbSession s,DbTransaction tx,string characterId,CancellationToken ct)
    {
        var character=(await SelectAsync(s,new Query("Characters").Where("CharacterId",characterId),tx,ct)).SingleOrDefault();
        Require(character is not null,"character_not_found"); return character!.Text("AccountId");
    }
    // Account storage precedes the character lock in every NPC operation.
    // Two characters sharing storage therefore cannot both spend its revision.
    private async Task LockNpcStorage(DbSession s,DbTransaction tx,string accountId,CancellationToken ct)
    {
        await ExecuteAsync(s,sessions.Provider.Name=="mysql"?"INSERT IGNORE INTO AccountStorage(AccountId) VALUES(@accountId)":"INSERT OR IGNORE INTO AccountStorage(AccountId) VALUES(@accountId)",new{accountId},tx,ct);
        Require(await ExecuteAsync(s,"UPDATE AccountStorage SET Revision=Revision WHERE AccountId=@accountId",new{accountId},tx,ct)==1,"storage_missing");
    }
    private async Task<NpcStorageSnapshot> ReadNpcStorage(DbSession s,DbTransaction tx,string accountId,CancellationToken ct)
    {
        var header=(await SelectAsync(s,new Query("AccountStorage").Where("AccountId",accountId),tx,ct)).SingleOrDefault();
        if(header is null)return new(Guid.Parse(accountId),0,20,0,[]);
        var rows=await SelectAsync(s,new Query("AccountStorageItems").Where("AccountId",accountId).OrderBy("Slot"),tx,ct);
        return new(Guid.Parse(accountId),header.Long("Revision"),header.Int("Capacity"),header.Long("Mesos"),rows.Select(Item).ToArray());
    }
    private async Task WriteNpcStorage(DbSession s,DbTransaction tx,string accountId,NpcStorageSnapshot before,NpcStorageSnapshot after,CancellationToken ct)
    {
        Require(after.AccountId==before.AccountId && after.Revision==checked(before.Revision+1) && after.Capacity is >=20 and <=255 && after.Mesos>=0 &&
            after.Items.Length<=after.Capacity && after.Items.Select(i=>i.InstanceId).Distinct().Count()==after.Items.Length &&
            after.Items.Select(i=>i.Slot).Distinct().Count()==after.Items.Length && after.Items.All(i=>i.Slot>0 && i.Slot<=after.Capacity),"invalid_storage_snapshot");
        foreach(var item in after.Items)
        {
            Items.Validate(new(0,new(255,255,255,255,255),[item]));
            Require(await ScalarAsync(s,"SELECT COUNT(*) FROM InventoryItems WHERE InstanceId=@instance",new{instance=item.InstanceId.ToString("N")},tx,ct)==0,"item_ownership_conflict");
        }
        Require(await ExecuteAsync(s,"UPDATE AccountStorage SET Revision=@revision,Capacity=@capacity,Mesos=@mesos WHERE AccountId=@accountId AND Revision=@expected",
            new{accountId,revision=after.Revision,capacity=after.Capacity,mesos=after.Mesos,expected=before.Revision},tx,ct)==1,"storage_revision_conflict");
        await ExecuteAsync(s,"DELETE FROM AccountStorageItems WHERE AccountId=@accountId",new{accountId},tx,ct);
        foreach(var i in after.Items)
            await ExecuteAsync(s,"INSERT INTO AccountStorageItems(InstanceId,AccountId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@instance,@accountId,@itemId,@category,@slot,@quantity,@flags,@expiresAt,@upgradeSlots,@scrollLevel,@stats)",
                new{instance=i.InstanceId.ToString("N"),accountId,itemId=i.ItemId,category=i.Category,slot=i.Slot,quantity=i.Quantity,flags=i.Flags,expiresAt=i.ExpiresAt,upgradeSlots=i.UpgradeSlots,scrollLevel=i.ScrollLevel,stats=JsonSerializer.Serialize(i.Stats)},tx,ct);
    }
    private async Task WriteNpcCharacter(DbSession s,DbTransaction tx,string characterId,NpcCharacterSnapshot before,NpcCharacterState captured,NpcCharacterState after,NpcWarp? warp,CancellationToken ct)
    {
        var afterAbility=after.Abilities??before.Assets.Abilities??AbilitySnapshot.Empty;
        Items.Validate(after.Inventory); _=Effective(new(after.BaseStats,after.Vitals,after.Inventory,after.Mesos,afterAbility));
        Require(after.Mesos>=0 && after.Appearance.Gender==before.Appearance.Gender,"invalid_npc_character");
        bool inventory=after.Inventory.Revision!=before.Assets.Inventory.Revision;
        bool appearance=after.Appearance.Revision!=before.Appearance.Revision;
        bool quests=after.Quests.Revision!=before.Quests.Revision;
        var oldSocial=before.Social??new NpcSocialContext();
        var newSocial=after.Social??oldSocial;
        bool social=newSocial!=oldSocial;
        if(social)await WriteNpcSocial(s,tx,characterId,oldSocial,newSocial,ct);
        var oldAbility=before.Assets.Abilities??AbilitySnapshot.Empty;
        if(afterAbility.SkillRevision!=oldAbility.SkillRevision || afterAbility.EffectRevision!=oldAbility.EffectRevision)
            await WriteAbilityState(s,tx,characterId,oldAbility,afterAbility,ct);
        // A warp is also an authoritative completion. Its fresh stats revision
        // lets phase 0 install it exactly once even when no asset value changes.
        bool assets=inventory||appearance||quests||social||warp is not null||after.BaseStats!=captured.BaseStats||after.Vitals!=captured.Vitals||after.Mesos!=captured.Mesos;
        if(inventory)
        {
            Require(after.Inventory.Revision==checked(before.Assets.Inventory.Revision+1),"inventory_revision_conflict");
            await WriteInventory(s,tx,characterId,after.Inventory,ct);
        }
        if(assets)
        {
            var b=after.BaseStats;var v=after.Vitals;
            Require(await ExecuteAsync(s,"UPDATE Characters SET Hp=@hp,Mp=@mp,MaxHp=@maxHp,MaxMp=@maxMp,Level=@level,Job=@job,Exp=@exp,Ap=@ap,Sp=@sp,Strength=@strength,Dexterity=@dexterity,Intelligence=@intelligence,Luck=@luck,Mesos=@mesos,StatsRevision=StatsRevision+1,Revision=Revision+1 WHERE CharacterId=@characterId AND StatsRevision=@expected AND StatsRevision<@maximum",
                new{characterId,hp=v.Hp,mp=v.Mp,maxHp=b.MaxHp,maxMp=b.MaxMp,level=b.Level,job=b.Job,exp=b.Exp,ap=b.Ap,sp=b.Sp,strength=b.Strength,dexterity=b.Dexterity,intelligence=b.Intelligence,luck=b.Luck,mesos=after.Mesos,expected=before.Assets.BaseState.StatsRevision,maximum=long.MaxValue},tx,ct)==1,"stats_revision_conflict");
        }
        if(appearance||quests)
        {
            await ExecuteAsync(s,sessions.Provider.Name=="mysql"?"INSERT IGNORE INTO NpcCharacterMetadata(CharacterId) VALUES(@characterId)":"INSERT OR IGNORE INTO NpcCharacterMetadata(CharacterId) VALUES(@characterId)",new{characterId},tx,ct);
            Require(after.Appearance.Revision==(appearance?checked(before.Appearance.Revision+1):before.Appearance.Revision) &&
                after.Quests.Revision==(quests?checked(before.Quests.Revision+1):before.Quests.Revision),"npc_revision_conflict");
            Require(await ExecuteAsync(s,"UPDATE NpcCharacterMetadata SET AppearanceRevision=@appearance,QuestRevision=@quest WHERE CharacterId=@characterId AND AppearanceRevision=@expectedAppearance AND QuestRevision=@expectedQuest",
                new{characterId,appearance=after.Appearance.Revision,quest=after.Quests.Revision,expectedAppearance=before.Appearance.Revision,expectedQuest=before.Quests.Revision},tx,ct)==1,"npc_revision_conflict");
        }
        if(appearance)
            await ExecuteAsync(s,"UPDATE Characters SET Skin=@skin,Face=@face,Hair=@hair WHERE CharacterId=@characterId",new{characterId,skin=after.Appearance.Skin,face=after.Appearance.Face,hair=after.Appearance.Hair},tx,ct);
        if(quests)
        {
            Require(after.Quests.Quests.Length<=4096 && after.Quests.Quests.Select(q=>q.QuestId).Distinct().Count()==after.Quests.Quests.Length,"invalid_quest_snapshot");
            foreach(var q in after.Quests.Quests)
            {
                Require(q.QuestId>0 && q.Status is >=0 and <=2 && q.Generation>0 && q.CompletedAt>=0 && IsWireQuestRecord(q.Record) && q.Kills.Length<=32 &&
                    q.Kills.All(k=>k.MobId>0 && k.Count>=0) && q.Kills.Select(k=>k.MobId).Distinct().Count()==q.Kills.Length,"invalid_quest_state");
                var existing=before.Quests.Quests.FirstOrDefault(v=>v.QuestId==q.QuestId);
                if(existing is null)
                    await ExecuteAsync(s,"INSERT INTO CharacterQuests(CharacterId,QuestId,Status,Record,Generation,CompletedAt) VALUES(@characterId,@quest,@status,@record,@generation,@completed)",new{characterId,quest=q.QuestId,status=q.Status,record=q.Record,generation=q.Generation,completed=q.CompletedAt},tx,ct);
                else
                    await ExecuteAsync(s,"UPDATE CharacterQuests SET Status=@status,Record=@record,Generation=@generation,CompletedAt=@completed WHERE CharacterId=@characterId AND QuestId=@quest",new{characterId,quest=q.QuestId,status=q.Status,record=q.Record,generation=q.Generation,completed=q.CompletedAt},tx,ct);
                await ExecuteAsync(s,"DELETE FROM CharacterQuestKills WHERE CharacterId=@characterId AND QuestId=@quest",new{characterId,quest=q.QuestId},tx,ct);
                foreach(var kill in q.Kills)
                    await ExecuteAsync(s,"INSERT INTO CharacterQuestKills(CharacterId,QuestId,MobId,Count) VALUES(@characterId,@quest,@mob,@count)",new{characterId,quest=q.QuestId,mob=kill.MobId,count=kill.Count},tx,ct);
            }
        }
        if(warp is not null)
        {
            Require(warp.MapId>0 && warp.X is >=-32768 and <=32768 && warp.Y is >=-32768 and <=32768,"invalid_npc_warp");
            await RememberMapChange(s,tx,characterId,warp.MapId,ct);
            await ExecuteAsync(s,"UPDATE Characters SET MapId=@map,X=@x,Y=@y,FixedX=@fixedX,FixedY=@fixedY,Revision=Revision+1 WHERE CharacterId=@characterId",
                new{characterId,map=warp.MapId,x=warp.X,y=warp.Y,fixedX=warp.X*256,fixedY=warp.Y*256},tx,ct);
        }
    }
}
