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
    private static void ValidateNpcOpen(NpcOpenSemantic intent)=>Require(intent.OperationId!=Guid.Empty && intent.ActorSlot>=0 && intent.ActorGeneration>0,"invalid_npc_open");
    private static string NpcHash<T>(string characterId,string kind,T intent)=>CombatHash(new{characterId,kind,intent});
    private static async Task<NpcOperationReceipt?> NpcReceipt(DbSession s,DbTransaction? tx,string id,string characterId,string kind,string hash,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT CharacterId,Kind,RequestHash,ResultJson FROM NpcOperations WHERE OperationId=@id",new{id},tx,ct);
        if(rows.Count==0)return null;
        Require(rows[0].Text("CharacterId")==characterId && rows[0].Text("Kind")==kind && rows[0].Text("RequestHash")==hash,"npc_payload_conflict");
        return JsonSerializer.Deserialize<NpcOperationReceipt>(rows[0].Text("ResultJson"))??throw new PersistenceException("npc_receipt_invalid");
    }
    private static Task StoreNpcReceipt(DbSession s,DbTransaction tx,string kind,string workHash,NpcOperationReceipt result,long now,CancellationToken ct)=>
        ExecuteAsync(s,"INSERT INTO NpcOperations(OperationId,CharacterId,Kind,RequestHash,WorkHash,ResultJson,CreatedAt) VALUES(@id,@characterId,@kind,@hash,@workHash,@json,@now)",
            new{id=result.OperationId.ToString("N"),characterId=Id(result.Snapshot.Binding.CharacterId),kind,hash=result.RequestHash,workHash,json=JsonSerializer.Serialize(result),now},tx,ct);
    private static (NpcConversation Conversation,NpcConversationBinding Binding) NpcConversationOf(Row row)=>
        (JsonSerializer.Deserialize<NpcConversation>(row.Text("ConversationJson"))??throw new PersistenceException("npc_conversation_invalid"),
        JsonSerializer.Deserialize<NpcConversationBinding>(row.Text("BindingJson"))??throw new PersistenceException("npc_binding_invalid"));
    private static bool NpcBindingCurrent(NpcConversationBinding binding,CombatOwner owner,CombatLocation location,long generation,long baselineId)=>
        Id(binding.CharacterId)==owner.CharacterId && binding.Location==location && binding.SessionGeneration==generation && binding.OwnerEpoch==owner.OwnerEpoch && binding.BaselineId==baselineId;
    private static NpcConversationSnapshot NpcSnapshot(NpcRules rules,NpcConversation conversation,NpcConversationBinding binding,NpcCharacterSnapshot character,NpcStorageSnapshot? storage,long now)=>
        new(conversation,binding,rules.Render(conversation,NpcState(character),storage,now),character,storage);

    // IO completion recovery may resolve a committed receipt after its captured
    // lease was lost. Public client queries still validate their current owner.
    public async Task<NpcOperationReceipt?> FindNpcOperationAsync(Guid operationId,CancellationToken ct=default)
    {
        Require(operationId!=Guid.Empty,"invalid_npc_operation");
        await using var s=await sessions.OpenAsync(ct);
        var rows=await ReadAsync(s,"SELECT ResultJson FROM NpcOperations WHERE OperationId=@id",new{id=operationId.ToString("N")},null,ct);
        return rows.Count==0?null:JsonSerializer.Deserialize<NpcOperationReceipt>(rows[0].Text("ResultJson"))??throw new PersistenceException("npc_receipt_invalid");
    }

    public async Task<NpcOperationReceipt> OpenNpcAsync(NpcOpenCommand command,NpcRules rules,CancellationToken ct=default)
    {
        ValidateNpcOpen(command.Intent); ValidateLocation(command.Location);
        Require(command.SessionGeneration>0 && command.BaselineId>0 && command.ExpectedStatsRevision>=0 && command.NpcId>0 && command.ContentHash.Length==64,"invalid_npc_open_work");
        command=command with{Owner=Normalize(command.Owner)};
        var definition=rules.Definition(command.NpcId);
        string characterId=command.Owner.CharacterId,id=command.Intent.OperationId.ToString("N"),hash=NpcHash(characterId,"open",command.Intent);
        try
        {
            return await TransactionAsync(async(s,tx,now,token)=>
            {
                var known=await NpcReceipt(s,tx,id,characterId,"open",hash,token);if(known is not null)return known;
                string accountId=await NpcAccountId(s,tx,characterId,token);
                if(definition.NeedsStorage)await LockNpcStorage(s,tx,accountId,token);
                if(definition.NeedsSocial)await LockSocialWorld(s,tx,command.Location.WorldId,token);
                if(definition.NeedsPet)await LockCashAccount(s,tx,accountId,characterId,token);
                await LockCombatOwner(s,tx,now,command.Owner,command.Location,token);
                known=await NpcReceipt(s,tx,id,characterId,"open",hash,token);if(known is not null)return known;
                // Opening cannot strand its immutable captured revision behind a
                // separate expiry commit; expiry is part of this receipt TX.
                _=await PrepareCombatAssets(s,tx,characterId,command.ExpectedStatsRevision,command.CurrentVitals,token);
                var character=await ReadNpcCharacter(s,tx,characterId,token);
                var storage=definition.NeedsStorage?await ReadNpcStorage(s,tx,accountId,token):null;
                now=await NowAsync(s,tx,token);await ValidateCombatOwner(s,tx,now,command.Owner,command.Location,token);
                var openingState=NpcState(character) with{PositionX=command.PlayerX,PositionY=command.PlayerY};
                if(definition.Kind=="guild")openingState=openingState with{Guild=await ReadNpcGuild(s,tx,characterId,token)};
                if(definition.NeedsPet)openingState=openingState with{Pet=await ReadNpcPet(s,tx,characterId,token)};
                if(definition.Kind is "training" or "training-partial" or "training-timed")openingState=await ReadNpcTraining(s,tx,characterId,command.Location,openingState,now,token);
                var openingRandom=new StableInventoryRandom(command.Intent.OperationId,hash+":"+rules.Version);
                int ordinal=0;
                Guid OpeningItemId()=>new(SHA256.HashData(Encoding.UTF8.GetBytes($"npc-open-item:{id}:{ordinal++}"))[..16]);
                var opened=rules.Open(command.NpcId,new Guid(SHA256.HashData(Encoding.UTF8.GetBytes("npc-open:"+id))[..16]),openingState,storage,now,OpeningItemId,openingRandom.Next);
                Require(opened.Conversation.ContentHash==command.ContentHash,"npc_content_changed");
                if(opened.Character is {} openedCharacter)
                {
                    await WriteNpcCharacter(s,tx,characterId,character,openingState,openedCharacter,opened.Warp,token);
                    character=await ReadNpcCharacter(s,tx,characterId,token);
                }
                var binding=new NpcConversationBinding(PublicId(characterId),command.Location,command.Intent.ActorSlot,command.Intent.ActorGeneration,command.SessionGeneration,command.Owner.OwnerEpoch,command.BaselineId);
                var previous=await SelectAsync(s,new Query("NpcConversations").Where("CharacterId",characterId).Where("State","active"),tx,token);
                foreach(var row in previous)
                {
                    var old=NpcConversationOf(row).Conversation with{State=NpcConversationStatus.Closed};
                    await ExecuteAsync(s,"UPDATE NpcConversations SET State='closed',ConversationJson=@json WHERE ConversationId=@conversation",new{conversation=row.Text("ConversationId"),json=JsonSerializer.Serialize(old)},tx,token);
                }
                await ExecuteAsync(s,"INSERT INTO NpcConversations(ConversationId,CharacterId,NpcId,StepId,State,ExpiresAt,BindingJson,ConversationJson) VALUES(@conversation,@characterId,@npc,@step,@state,@expires,@binding,@json)",
                    new{conversation=opened.Conversation.ConversationId.ToString("N"),characterId,npc=command.NpcId,step=opened.Conversation.StepId,state=opened.Conversation.State==NpcConversationStatus.Active?"active":"closed",expires=opened.Conversation.ExpiresAt,binding=JsonSerializer.Serialize(binding),json=JsonSerializer.Serialize(opened.Conversation)},tx,token);
                var result=new NpcOperationReceipt(command.Intent.OperationId,true,"Opened",hash,new(opened.Conversation,binding,opened.View,character,storage),opened.Warp);
                await StoreNpcReceipt(s,tx,"open",CombatHash(command),result,now,token);
                long completed=await NowAsync(s,tx,token);
                if(opened.Character is {} finalCharacter)
                {
                    var remaining=finalCharacter.Inventory.Items.GroupBy(item=>item.InstanceId).ToDictionary(group=>group.Key,group=>group.Sum(item=>(long)item.Quantity));
                    foreach(var source in openingState.Inventory.Items)
                        if(source.ExpiresAt>now && remaining.GetValueOrDefault(source.InstanceId)<source.Quantity)
                            Require(source.ExpiresAt>completed,"item_expired");
                }
                await ValidateCombatOwner(s,tx,completed,command.Owner,command.Location,token);return result;
            },ct);
        }
        catch(Exception error)when(sessions.Provider.IsUniqueViolation(error))
        {
            await using var s=await sessions.OpenAsync(ct);
            return await NpcReceipt(s,null,id,characterId,"open",hash,ct)??throw new PersistenceException("npc_operation_conflict");
        }
    }

    public async Task<NpcOperationReceipt> ExecuteNpcAsync(NpcOperationCommand command,NpcRules rules,CancellationToken ct=default)
    {
        NpcRules.ValidateIntent(command.Intent);ValidateLocation(command.Location);
        Require(command.SessionGeneration>0 && command.BaselineId>0 && command.ExpectedStatsRevision>=0 && command.RandomSeed!=Guid.Empty,"invalid_npc_work");
        command=command with{Owner=Normalize(command.Owner)};
        string characterId=command.Owner.CharacterId,id=command.Intent.OperationId.ToString("N"),hash=NpcHash(characterId,"use",command.Intent);
        try
        {
            return await TransactionAsync(async(s,tx,now,token)=>
            {
                var known=await NpcReceipt(s,tx,id,characterId,"use",hash,token);if(known is not null)return known;
                var row=(await SelectAsync(s,new Query("NpcConversations").Where("ConversationId",command.Intent.ConversationId.ToString("N")).Where("CharacterId",characterId),tx,token)).SingleOrDefault();
                Require(row is not null,"npc_conversation_missing");
                var (conversation,binding)=NpcConversationOf(row!);var definition=rules.Definition(conversation.NpcId);
                string accountId=await NpcAccountId(s,tx,characterId,token);
                if(definition.NeedsStorage)await LockNpcStorage(s,tx,accountId,token);
                if(definition.NeedsSocial)await LockSocialWorld(s,tx,command.Location.WorldId,token);
                if(definition.NeedsPet)await LockCashAccount(s,tx,accountId,characterId,token);
                await LockCombatOwner(s,tx,now,command.Owner,command.Location,token);
                known=await NpcReceipt(s,tx,id,characterId,"use",hash,token);if(known is not null)return known;
                row=(await SelectAsync(s,new Query("NpcConversations").Where("ConversationId",command.Intent.ConversationId.ToString("N")),tx,token)).Single();
                (conversation,binding)=NpcConversationOf(row);
                var before=await ReadNpcCharacter(s,tx,characterId,token);
                var storage=definition.NeedsStorage?await ReadNpcStorage(s,tx,accountId,token):null;
                var originalStorage=storage;
                now=await NowAsync(s,tx,token);await ValidateCombatOwner(s,tx,now,command.Owner,command.Location,token);
                bool accepted=false;string code;NpcWarp? warp=null;
                var state=NpcState(before,command.CurrentVitals) with{PositionX=command.PlayerX,PositionY=command.PlayerY};
                if(definition.Kind=="guild")state=state with{Guild=await ReadNpcGuild(s,tx,characterId,token)};
                if(definition.NeedsPet)state=state with{Pet=await ReadNpcPet(s,tx,characterId,token)};
                if(definition.Kind is "training" or "training-partial" or "training-timed")state=await ReadNpcTraining(s,tx,characterId,command.Location,state,now,token);
                bool current=NpcBindingCurrent(binding,command.Owner,command.Location,command.SessionGeneration,command.BaselineId) &&
                    before.Assets.BaseState.StatsRevision==command.ExpectedStatsRevision && conversation.StepId==command.Intent.ExpectedStepId &&
                    conversation.State==NpcConversationStatus.Active && conversation.ExpiresAt>now;
                NpcEffectPlan? plan=null;
                try
                {
                    Require(NpcBindingCurrent(binding,command.Owner,command.Location,command.SessionGeneration,command.BaselineId),"npc_binding_changed");
                    Require(before.Assets.BaseState.StatsRevision==command.ExpectedStatsRevision,"stats_revision_conflict");
                    var random=new StableInventoryRandom(command.RandomSeed,hash+":"+rules.Version);
                    plan=rules.Advance(conversation,command.Intent,state,storage,random.Next,now);
                    accepted=plan.Accepted;code=plan.Code;
                }
                catch(Exception error)when(error is NpcException or InventoryException or PersistenceException)
                {
                    code=error switch{NpcException e=>e.Code,InventoryException e=>e.Code,PersistenceException e=>e.Code,_=>"npc_rejected"};
                    // A current command may discover expiry even when its item
                    // effect fails. Persist only expiry, never a partial plan.
                    if(current)
                    {
                        await ExpireAssets(s,tx,characterId,before.Assets,state.Vitals,now,token);
                        before=await ReadNpcCharacter(s,tx,characterId,token);
                    }
                }
                if(plan is not null)
                {
                    if(plan.GuildMutation is not null)
                        plan=plan with{Character=await ApplyNpcGuild(s,tx,characterId,command.Location,command.Intent.OperationId,plan.GuildMutation,plan.Character,token)};
                    if(plan.PetMutation is not null)
                        plan=plan with{Character=await ApplyNpcPet(s,tx,characterId,command.Intent.OperationId,plan.PetMutation,plan.Character,token)};
                    await WriteNpcCharacter(s,tx,characterId,before,state,plan.Character,plan.Warp,token);
                    if(plan.TimedWarp is not null)await StoreNpcTimedWarp(s,tx,characterId,command.Intent.OperationId,
                        plan.TimedWarp,command.Owner,command.Location,now,token);
                    if(storage is not null && plan.Storage is not null && plan.Storage.Revision!=storage.Revision)
                        await WriteNpcStorage(s,tx,accountId,storage,plan.Storage,token);
                    conversation=plan.NextConversation;storage=plan.Storage;warp=plan.Warp;
                    Require(await ExecuteAsync(s,"UPDATE NpcConversations SET StepId=@step,State=@state,ConversationJson=@json WHERE ConversationId=@conversation AND StepId=@expected",
                        new{conversation=conversation.ConversationId.ToString("N"),step=conversation.StepId,state=conversation.State==NpcConversationStatus.Active?"active":"closed",json=JsonSerializer.Serialize(conversation),expected=command.Intent.ExpectedStepId},tx,token)==1,"npc_step_conflict");
                    before=await ReadNpcCharacter(s,tx,characterId,token);
                }
                var visible=NpcBindingCurrent(binding,command.Owner,command.Location,command.SessionGeneration,command.BaselineId)?conversation:conversation with{State=NpcConversationStatus.Closed};
                var result=new NpcOperationReceipt(command.Intent.OperationId,accepted,code,hash,NpcSnapshot(rules,visible,binding,before,storage,now),warp);
                await StoreNpcReceipt(s,tx,"use",CombatHash(new{command,rules.Version}),result,now,token);
                var completed=await NowAsync(s,tx,token);
                if(accepted && plan?.PetMutation is not null)
                    Require(plan.Character.Pet is {} trained && trained.Pets.All(pet=>pet.ExpiresAt>completed),"npc_pet_unavailable");
                if(accepted && command.Intent.ItemInstanceId!=Guid.Empty)
                {
                    var used=state.Inventory.Items.Concat(originalStorage?.Items??[]).FirstOrDefault(i=>i.InstanceId==command.Intent.ItemInstanceId);
                    Require(used is null || used.ExpiresAt==0 || used.ExpiresAt>completed,"item_expired");
                }
                if(accepted && plan is not null)
                {
                    // Stylist coupons are selected by catalog ID, not an input
                    // instance. Consumption must not bypass the final expiry
                    // fence just because the semantic omits ItemInstanceId.
                    var remaining=plan.Character.Inventory.Items.Concat(plan.Storage?.Items??[])
                        .GroupBy(i=>i.InstanceId).ToDictionary(g=>g.Key,g=>g.Sum(i=>(long)i.Quantity));
                    foreach(var source in state.Inventory.Items.Concat(originalStorage?.Items??[]))
                        if(source.ExpiresAt>now && remaining.GetValueOrDefault(source.InstanceId)<source.Quantity)
                            Require(source.ExpiresAt>completed,"item_expired");
                }
                await ValidateCombatOwner(s,tx,completed,command.Owner,command.Location,token);return result;
            },ct);
        }
        catch(Exception error)when(sessions.Provider.IsUniqueViolation(error))
        {
            await using var s=await sessions.OpenAsync(ct);
            return await NpcReceipt(s,null,id,characterId,"use",hash,ct)??throw new PersistenceException("npc_operation_conflict");
        }
    }

    public Task<NpcQueryResult> QueryNpcAsync(NpcOperationQuery query,NpcRules rules,CancellationToken ct=default)
    {
        Require((query.OpenIntent is null)!=(query.Intent is null),"invalid_npc_query");
        if(query.OpenIntent is not null)ValidateNpcOpen(query.OpenIntent);else NpcRules.ValidateIntent(query.Intent!);
        var owner=Normalize(query.Owner);ValidateLocation(query.Location);Require(query.SessionGeneration>0 && query.BaselineId>0,"invalid_npc_generation");
        string kind=query.OpenIntent is null?"use":"open";
        var id=query.OpenIntent?.OperationId??query.Intent!.OperationId;
        string hash=query.OpenIntent is null?NpcHash(owner.CharacterId,kind,query.Intent!):NpcHash(owner.CharacterId,kind,query.OpenIntent);
        return TransactionAsync(async(s,tx,now,token)=>
        {
            // Storage is account-wide. Acquire the same header before the
            // character as writers, including when the current dialog changes.
            // Query never applies expiry or saved HP/MP to live assets.
            await LockNpcStorage(s,tx,await NpcAccountId(s,tx,owner.CharacterId,token),token);
            await LockCombatOwner(s,tx,now,owner,query.Location,token);
            var known=await NpcReceipt(s,tx,id.ToString("N"),owner.CharacterId,kind,hash,token);
            var character=await ReadNpcCharacter(s,tx,owner.CharacterId,token);
            now=await NowAsync(s,tx,token);await ValidateCombatOwner(s,tx,now,owner,query.Location,token);
            var snapshot=await CurrentNpcSnapshot(s,tx,owner,query.Location,query.SessionGeneration,query.BaselineId,Guid.Empty,rules,character,now,token);
            return new NpcQueryResult(known is null?"NotFound":known.Accepted?"Committed":"Rejected",known,character,snapshot);
        },ct);
    }
    public Task<NpcConversationSnapshot?> LoadNpcConversationAsync(NpcConversationRequest request,NpcRules rules,CancellationToken ct=default)
    {
        var owner=Normalize(request.Owner);ValidateLocation(request.Location);Require(request.SessionGeneration>0 && request.BaselineId>0,"invalid_npc_generation");
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockNpcStorage(s,tx,await NpcAccountId(s,tx,owner.CharacterId,token),token);
            await LockCombatOwner(s,tx,now,owner,request.Location,token);
            var character=await ReadNpcCharacter(s,tx,owner.CharacterId,token);
            now=await NowAsync(s,tx,token);await ValidateCombatOwner(s,tx,now,owner,request.Location,token);
            return await CurrentNpcSnapshot(s,tx,owner,request.Location,request.SessionGeneration,request.BaselineId,request.ConversationId,rules,character,now,token);
        },ct);
    }
    private async Task<NpcConversationSnapshot?> CurrentNpcSnapshot(DbSession s,DbTransaction tx,CombatOwner owner,CombatLocation location,long generation,long baselineId,Guid conversationId,NpcRules rules,NpcCharacterSnapshot character,long now,CancellationToken ct)
    {
        var select=new Query("NpcConversations").Where("CharacterId",owner.CharacterId);
        if(conversationId==Guid.Empty)select.Where("State","active");else select.Where("ConversationId",conversationId.ToString("N"));
        foreach(var row in await SelectAsync(s,select.OrderByDesc("ExpiresAt"),tx,ct))
        {
            var (conversation,binding)=NpcConversationOf(row);
            if(conversation.State!=NpcConversationStatus.Active || conversation.ExpiresAt<=now || !NpcBindingCurrent(binding,owner,location,generation,baselineId))continue;
            var storage=rules.Definition(conversation.NpcId).NeedsStorage?await ReadNpcStorage(s,tx,await NpcAccountId(s,tx,owner.CharacterId,ct),ct):null;
            return NpcSnapshot(rules,conversation,binding,character,storage,now);
        }
        return null;
    }
}
