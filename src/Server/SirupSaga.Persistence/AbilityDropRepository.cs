using System.Data.Common;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SqlKata;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private async Task<long> ConsumeAbilityMesos(DbSession s,DbTransaction tx,AbilityOperationCommand command,AbilityLevel level,long now,CancellationToken ct)
    {
        var ids=command.MesoDrops??[];
        Require(ids.Length is>=1 and<=20&&ids.All(id=>id!=Guid.Empty)&&ids.Distinct().Count()==ids.Length&&
            command.CurrentX is>=-32768 and<=32768&&command.CurrentY is>=-32768 and<=32768,"ability_meso_required");
        long total=0;
        foreach(var id in ids.Order())
        {
            string dropId=id.ToString("N");string? table=null;
            foreach(string name in WorldDropTables)
                if(await ExecuteAsync(s,$"UPDATE {name} SET Quantity=Quantity WHERE DropId=@dropId",new{dropId},tx,ct)==1){table=name;break;}
            Require(table is not null,"ability_meso_drop_missing");
            now=await NowAsync(s,tx,ct);var rows=await SelectAsync(s,new Query(table!).Where("DropId",dropId),tx,ct);var row=rows.Single();
            Require(row.Int("IsMesos")==1&&row.Null("PickedBy")&&row.Long("ExpiresAt")>now&&row.Text("OwnerCharacterId")==command.Owner.CharacterId&&
                row.Int("WorldId")==command.Location.WorldId&&row.Int("ChannelId")==command.Location.ChannelId&&row.Int("MapId")==command.Location.MapId&&row.Text("InstanceId")==command.Location.InstanceId.ToString("N")&&
                Math.Abs((long)row.Int("X")-command.CurrentX)<=level.RangeX&&Math.Abs((long)row.Int("Y")-command.CurrentY)<=level.RangeY,"ability_meso_drop_unavailable");
            total=checked(total+row.Long("Quantity"));
            Require(await ExecuteAsync(s,$"UPDATE {table} SET PickedBy=@owner,ConsumedBy=@operation WHERE DropId=@dropId AND PickedBy IS NULL AND ExpiresAt>@now AND OwnerCharacterId=@owner",
                new{owner=command.Owner.CharacterId,operation=command.Intent.OperationId.ToString("N"),dropId,now},tx,ct)==1,"ability_meso_drop_unavailable");
        }
        await ValidateCombatOwner(s,tx,await NowAsync(s,tx,ct),command.Owner,command.Location,ct);return total;
    }
    private static async Task ValidateConsumedMesos(DbSession s,DbTransaction tx,AbilityOperationCommand command,long finishedAt,CancellationToken ct)
    {
        foreach(var id in command.MesoDrops??[])
        {
            int valid=0;
            foreach(string table in WorldDropTables)
                valid+=(int)await ScalarAsync(s,$"SELECT COUNT(*) FROM {table} WHERE DropId=@id AND ConsumedBy=@operation AND ExpiresAt>@finishedAt",
                    new{id=id.ToString("N"),operation=command.Intent.OperationId.ToString("N"),finishedAt},tx,ct);
            Require(valid==1,"ability_meso_drop_unavailable");
        }
    }
    private static async Task<AbilityDropHitReceipt?> ReadAbilityDropHit(DbSession s,DbTransaction? tx,AbilityDropHitCommand command,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT CharacterId,RequestHash,ResultJson FROM AbilityDropHitOperations WHERE OperationId=@id",new{id=command.OperationId.ToString("N")},tx,ct);
        if(rows.Count==0)return null;
        Require(rows[0].Text("CharacterId")==command.Owner.CharacterId&&rows[0].Text("RequestHash")==CombatHash(command),"ability_payload_conflict");
        return JsonSerializer.Deserialize<AbilityDropHitReceipt>(rows[0].Text("ResultJson"))??throw new PersistenceException("ability_receipt_invalid");
    }
    public async Task<AbilityDropHitReceipt?> FindAbilityDropHitAsync(AbilityDropHitCommand command,CancellationToken ct=default)
    {command=command with{Owner=Normalize(command.Owner)};await using var s=await sessions.OpenAsync(ct);return await ReadAbilityDropHit(s,null,command,ct);}
    public async Task<AbilityDropHitReceipt> CommitAbilityDropHitAsync(AbilityDropHitCommand command,CancellationToken ct=default)
    {
        Require(command.OperationId!=Guid.Empty&&command.SourceOperationId!=Guid.Empty&&command.SpawnGeneration!=Guid.Empty&&
            command.Targets.Length is>=1 and<=6&&command.Targets.Select(t=>t.Target).Distinct().Count()==command.Targets.Length&&
            command.Targets.All(t=>t.ActualDamage>0&&t.X is>=-32768 and<=32768&&t.Y is>=-32768 and<=32768),"ability_drop_invalid");
        ValidateLocation(command.Location);command=command with{Owner=Normalize(command.Owner)};
        try
        {
            return await TransactionAsync(async(s,tx,now,ct)=>
            {
                var known=await ReadAbilityDropHit(s,tx,command,ct);if(known is not null)return known;
                await LockCombatOwner(s,tx,now,command.Owner,command.Location,ct);known=await ReadAbilityDropHit(s,tx,command,ct);if(known is not null)return known;
                if(command.SkillId!=0)
                {
                    var casts=await ReadAsync(s,"SELECT CharacterId,ResultJson FROM AbilityOperations WHERE OperationId=@id",new{id=command.SourceOperationId.ToString("N")},tx,ct);
                    var cast=casts.Count==1?JsonSerializer.Deserialize<AbilityOperationReceipt>(casts[0].Text("ResultJson")):null;var effect=cast?.RuntimeEffect;
                    Require(casts.Count==1&&casts[0].Text("CharacterId")==command.Owner.CharacterId&&cast is{Accepted:true}&&
                        effect is{Effect:AbilityEffect.Melee or AbilityEffect.Ranged}&&effect.SkillId==command.SkillId&&
                        effect.Location==command.Location&&effect.OwnerEpoch==command.Owner.OwnerEpoch&&command.Targets.All(t=>effect.Targets.Contains(t.Target)),"ability_drop_cast_mismatch");
                }
                var asset=await LoadAssets(s,tx,command.Owner.CharacterId,false,ct);var ability=asset.Abilities??AbilitySnapshot.Empty;
                Require(asset.BaseState.StatsRevision==command.StatsRevision&&asset.Inventory.Revision==command.InventoryRevision&&
                    ability.SkillRevision==command.SkillRevision&&ability.EffectRevision==command.EffectRevision,"ability_revision_conflict");
                now=await NowAsync(s,tx,ct);var (current,vitals)=await ExpireAssets(s,tx,command.Owner.CharacterId,asset,command.CurrentVitals,now,ct);
                Require(vitals.Hp>0,"ability_dead");
                var buff=(current.Abilities??AbilitySnapshot.Empty).Buffs.SingleOrDefault(b=>b.InstanceId==command.PickpocketInstanceId&&b.SkillId==4211003&&b.ExpiresAt>now);
                bool steal=command.SkillId==4201004;Require(steal||buff is not null,"ability_pickpocket_stale");
                Require(current.BaseState.Job/10==42&&AbilityCombatRules.Weapon(current.Inventory)==AbilityWeapon.Dagger,"ability_weapon_required");
                int level=steal?(current.Abilities??AbilitySnapshot.Empty).Skills.FirstOrDefault(v=>v.SkillId==4201004)?.Level??0:buff!.Level;
                Require(level>0,"ability_not_learned");
                var rng=new Random(BitConverter.ToInt32(SHA256.HashData(Encoding.UTF8.GetBytes(command.SourceOperationId.ToString("N")+":skill-drops"))));
                var drops=new List<CombatDrop>();
                foreach(var target in command.Targets.OrderBy(t=>t.Target.Slot))
                {
                    if(steal)
                    {
                        string key=CombatHash(new{command.SpawnGeneration,command.Owner.NodeId,command.Location,target.Target});
                        // 확률 판정이 실패해도 같은 generation에서는 한 번만 시도하는 Q03 계약이다.
                        if(await ScalarAsync(s,"SELECT COUNT(*) FROM AbilityStolenMobs WHERE MobKey=@key",new{key},tx,ct)>0)continue;
                        await ExecuteAsync(s,"INSERT INTO AbilityStolenMobs(MobKey,SourceOperationId,CharacterId,CreatedAt) VALUES(@key,@source,@characterId,@now)",
                            new{key,source=command.SourceOperationId.ToString("N"),characterId=command.Owner.CharacterId,now},tx,ct);
                    }
                    int probability=Math.Min(100,level*5);if(rng.Next(100)>=probability)continue;
                    long amount=steal?Math.Max(1,level*2):Math.Clamp((long)target.ActualDamage*Math.Min(30,level)/100,1,5000);
                    Guid id=new(SHA256.HashData(Encoding.UTF8.GetBytes(command.SourceOperationId.ToString("N")+":"+target.Target.Slot+":drop"))[..16]);
                    var drop=new CombatDrop(id,Guid.Empty,PublicId(command.Owner.CharacterId),command.Location,0,true,amount,target.X,target.Y,now+30000,now+60000,null);
                    await ExecuteAsync(s,"INSERT INTO AbilityWorldDrops(DropId,SourceOperationId,OwnerCharacterId,WorldId,ChannelId,MapId,InstanceId,IsMesos,Quantity,X,Y,OwnerUntil,ExpiresAt) VALUES(@id,@source,@owner,@world,@channel,@map,@instance,1,@amount,@x,@y,@until,@expires)",
                        new{id=id.ToString("N"),source=command.SourceOperationId.ToString("N"),owner=command.Owner.CharacterId,world=command.Location.WorldId,channel=command.Location.ChannelId,map=command.Location.MapId,instance=command.Location.InstanceId.ToString("N"),amount,x=target.X,y=target.Y,until=drop.OwnerUntil,expires=drop.ExpiresAt},tx,ct);
                    drops.Add(drop);
                }
                if(vitals!=Vitals(current.BaseState))await WriteVitals(s,tx,command.Owner.CharacterId,vitals,ct);
                var result=new AbilityDropHitReceipt(command.OperationId,await ReadAbilityCharacter(s,tx,command.Owner.CharacterId,Abilities,ct),drops.ToArray());
                await ExecuteAsync(s,"INSERT INTO AbilityDropHitOperations(OperationId,SourceOperationId,CharacterId,RequestHash,ResultJson,WorkJson,CreatedAt) VALUES(@id,@source,@characterId,@hash,@result,@work,@now)",
                    new{id=command.OperationId.ToString("N"),source=command.SourceOperationId.ToString("N"),characterId=command.Owner.CharacterId,hash=CombatHash(command),result=JsonSerializer.Serialize(result),work=JsonSerializer.Serialize(command),now},tx,ct);
                var completed=await NowAsync(s,tx,ct);
                if(buff is not null)Require(buff.ExpiresAt>completed,"ability_pickpocket_stale");
                await ValidateCombatOwner(s,tx,completed,command.Owner,command.Location,ct);return result;
            },ct);
        }
        catch(Exception error)when(sessions.Provider.IsUniqueViolation(error)){return await FindAbilityDropHitAsync(command,ct)??throw new PersistenceException("ability_operation_conflict");}
    }
}
