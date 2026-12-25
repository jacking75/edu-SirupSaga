using System.Data.Common;
using System.Security.Cryptography;
using System.Text;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    public static Guid SackSpawnId(Guid operation,int template,int ordinal)
        =>new(SHA256.HashData(Encoding.UTF8.GetBytes($"sack-spawn:{operation:N}:{template}:{ordinal}"))[..16]);

    private async Task<bool> IsSackIntent(DbSession s,DbTransaction tx,InventoryOperationCommand command,CancellationToken ct)
    {
        if(command.Intent.Action!=InventoryAction.Use)return false;
        var rows=await ReadAsync(s,"SELECT ItemId FROM InventoryItems WHERE CharacterId=@character AND InstanceId=@instance",
            new{character=command.Owner.CharacterId,instance=command.Intent.InstanceId.ToString("N")},tx,ct);
        return rows.Count==1 && Items.Definition(rows[0].Int("ItemId")).SpawnMobs is{Length:>0};
    }
    private static bool DistributedSackOwner(CombatOwner owner)
        =>owner.NodeId.LastIndexOf(':') is var separator && separator>=0 && Guid.TryParseExact(owner.NodeId[(separator+1)..],"N",out _);

    private static async Task ValidateSackFence(DbSession s,DbTransaction tx,long now,InventoryOperationCommand command,CancellationToken ct)
    {
        Require(!DistributedSackOwner(command.Owner)||command.SackMapFence is not null,"sack_map_fence_required");
        if(command.SackMapFence is{} fence)
        {
            Require(fence.Location==command.Location && fence.Owner.OwnerId==command.Owner.NodeId,"sack_map_fence_mismatch");
            await ValidateMapLease(s,tx,now,fence,true,ct);
        }
    }
    private SackPlan PrepareSackPlan(InventoryOperationCommand command,AssetCharacterSnapshot before,
        CharacterVitals vitals,long now,StableInventoryRandom random,ContentCatalog? content)
    {
        var item=before.Inventory.Items.SingleOrDefault(item=>item.InstanceId==command.Intent.InstanceId)
            ??throw new InventoryException("item_missing");
        var definitions=Items.Definition(item.ItemId).SpawnMobs??throw new InventoryException("item_not_sack");
        if(content is null)throw new InventoryException("sack_content_missing");
        var map=content.Preview().Maps.SingleOrDefault(map=>map.MapId==command.Location.MapId);
        if(map is null || command.X<map.Bounds.X || command.X>map.Bounds.X+map.Bounds.Width ||
            command.Y<map.Bounds.Y || command.Y>map.Bounds.Y+map.Bounds.Height)throw new InventoryException("sack_position_invalid");
        foreach(var mob in definitions)
        {
            try{_=content.Combat.Mob(mob.MobId);}
            catch(InvalidDataException){throw new InventoryException("sack_mob_content_missing");}
            if(!content.Preview().Actors.Any(actor=>actor.ContentId=="mob:"+mob.MobId))throw new InventoryException("sack_mob_content_missing");
        }
        return Items.PlanSack(before.Inventory,item.InstanceId,vitals,now,random.Next);
    }
    private static SackSpawnReceipt SackReceipt(InventoryOperationCommand command,int itemId,SackPlan plan)
        =>new(itemId,plan.Roll,plan.MobIds.Select((template,ordinal)=>new SackMobSeed(
            SackSpawnId(command.Intent.OperationId,template,ordinal),command.Intent.OperationId,command.Location,
            template,command.X,command.Y,ordinal,command.Owner.NodeId,command.SackMapFence?.OwnerEpoch??0)).ToArray());

    private static async Task WriteSackSeeds(DbSession s,DbTransaction tx,long now,SackSpawnReceipt receipt,string character,CancellationToken ct)
    {
        foreach(var seed in receipt.Seeds)
            await ExecuteAsync(s,"INSERT INTO SackMobSeeds(SpawnId,OperationId,CharacterId,WorldId,ChannelId,MapId,InstanceId,TemplateId,Ordinal,X,Y,SourceNodeId,SourceMapEpoch,Status,Revision,CreatedAt) VALUES(@spawn,@operation,@character,@world,@channel,@map,@instance,@template,@ordinal,@x,@y,@node,@epoch,'Alive',1,@now)",
                new{spawn=seed.SpawnId.ToString("N"),operation=seed.OperationId.ToString("N"),character,world=seed.Location.WorldId,
                    channel=seed.Location.ChannelId,map=seed.Location.MapId,instance=seed.Location.InstanceId.ToString("N"),
                    template=seed.TemplateId,ordinal=seed.Ordinal,x=seed.X,y=seed.Y,node=seed.SourceNodeId,epoch=seed.SourceMapEpoch,now},tx,ct);
    }
    private static SackMobSeed SackSeed(Row row)=>new(Guid.Parse(row.Text("SpawnId")),Guid.Parse(row.Text("OperationId")),
        new(row.Int("WorldId"),row.Int("ChannelId"),row.Int("MapId"),Guid.Parse(row.Text("InstanceId"))),
        row.Int("TemplateId"),row.Int("X"),row.Int("Y"),row.Int("Ordinal"),row.Text("SourceNodeId"),row.Long("SourceMapEpoch"));

    private async Task CommitSackSpawnKill(DbSession s,DbTransaction tx,KillRewardCommand command,CancellationToken ct)
    {
        if(command.SackSpawnId==Guid.Empty)return;
        Require(await ExecuteAsync(s,"UPDATE SackMobSeeds SET Status='Killed',Revision=Revision+1,KillRewardId=@reward WHERE SpawnId=@spawn AND Status='Alive' AND "+MapWhere+" AND TemplateId=@template",
            new{spawn=command.SackSpawnId.ToString("N"),reward=command.KillRewardId.ToString("N"),world=command.Location.WorldId,
                channel=command.Location.ChannelId,map=command.Location.MapId,instance=command.Location.InstanceId.ToString("N"),template=command.MobId},tx,ct)==1,"sack_spawn_already_killed");
        int next=BossPhaseRules.Next(command.MobId);
        if(next==0)return;
        var previous=SackSeed((await ReadAsync(s,"SELECT * FROM SackMobSeeds WHERE SpawnId=@id",new{id=command.SackSpawnId.ToString("N")},tx,ct)).Single());
        var row=(await ReadAsync(s,"SELECT CharacterId FROM SackMobSeeds WHERE SpawnId=@id",new{id=command.SackSpawnId.ToString("N")},tx,ct)).Single();
        await WriteSackSeeds(s,tx,await NowAsync(s,tx,ct),
            new(0,0,[previous with{SpawnId=SackSpawnId(previous.OperationId,next,previous.Ordinal),TemplateId=next}]),row.Text("CharacterId"),ct);
    }

    public Task<SackMobSeed[]> LoadSackMobSeedsAsync(MapLeaseFence fence,CancellationToken ct=default)
        =>TransactionAsync(async(s,tx,now,token)=>
        {
            await LockSocialProjectionWorld(s,tx,fence.Location.WorldId,token);
            await ValidateMapLease(s,tx,await NowAsync(s,tx,token),fence,true,token);
            var rows=await ReadAsync(s,"SELECT * FROM SackMobSeeds WHERE "+MapWhere+" AND Status='Alive' ORDER BY SpawnId",MapArgs(fence.Location),tx,token);
            await ValidateMapLease(s,tx,await NowAsync(s,tx,token),fence,true,token);return rows.Select(SackSeed).ToArray();
        },ct);

    public Task<SackMobSeed[]> LoadLocalSackMobSeedsAsync(CombatOwner owner,CombatLocation location,CancellationToken ct=default)
    {
        owner=Normalize(owner);ValidateLocation(location);Require(!DistributedSackOwner(owner),"sack_map_fence_required");
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockSocialProjectionWorld(s,tx,location.WorldId,token);await LockCombatOwner(s,tx,now,owner,location,token);
            var rows=await ReadAsync(s,"SELECT * FROM SackMobSeeds WHERE "+MapWhere+" AND Status='Alive' ORDER BY SpawnId",MapArgs(location),tx,token);
            await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,location,token);return rows.Select(SackSeed).ToArray();
        },ct);
    }
}
