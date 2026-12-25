using System.Collections.Concurrent;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;
namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    private sealed class CashPetCache {public CashPetSnapshot? Snapshot;public Guid? Token;public long RetryAt;public long NextPickup;public long Baseline;}
    private sealed record CashPetQuery(CashPetReceipt? Receipt,CashPetSnapshot Snapshot,AssetCharacterSnapshot Character);
    private readonly Dictionary<RuntimeSession,CashPetCache> _cashPets=[];
    private readonly Dictionary<Guid,(RuntimeSession Session,CashPetCommand Command,bool Query)> _cashPetRequests=[];
    private readonly Dictionary<MapInstanceKey,(long RetryAt,Guid? Token,CashMapEffect[] Effects)> _cashMapEffects=[];
    private readonly ConcurrentDictionary<RuntimeSession,long> _cashPetSent=new();
    private CashPetCache CashPetState(RuntimeSession session)
    {if(!_cashPets.TryGetValue(session,out var cache))_cashPets.Add(session,cache=new());return cache;}
    private void ForgetCashPets(RuntimeSession session){_cashPets.Remove(session);_cashPetSent.TryRemove(session,out _);}
    private static bool CashPetBusy(RuntimeSession session)=>session.Closing||session.TransferFrozen||session.LeaseFailed||session.AssetOperation is not null||session.Fighter is not{} f||f.DeathId is not null||f.AbilityContact is not null||f.AbilityHitRecovery is not null||f.AbilityComboHit is not null||f.AbilityDropHit is not null;
    private void AcceptCashPet(RuntimeSession session,CashPetUse request)
    {
        if(!CombatFence(session,request.MapId,request.BaselineId,request.SessionGeneration,request.OwnerEpoch)||session.TransferFrozen)return;
        var state=CashPetState(session);
        if(request.Action==0){state.RetryAt=0;_cashPetSent.TryRemove(session,out _);return;}
        if(request.OperationId==Guid.Empty){CashPetReply(session,request.OperationId,false,"cash_invalid","Rejected");return;}
        if(_cashPetRequests.TryGetValue(request.OperationId,out var previous))
        {CashPetReply(session,request.OperationId,false,ReferenceEquals(previous.Session,session)?"Pending":"cash_payload_conflict","Pending");return;}
        if(CashPetBusy(session)||!request.Query&&session.Fighter!.Dead){CashPetReply(session,request.OperationId,false,"AssetBusy","Rejected");return;}
        var fighter=session.Fighter!;
        var intent=new CashPetIntent(request.OperationId,(CashPetAction)request.Action,request.AccountRevision,request.PetRevision,request.InventoryRevision,request.ProductVersion,request.Sn,request.Currency,request.InstanceId,request.Text,request.Value,request.TargetValue,request.TeleportRevision);
        CashPetWarp? warp=null;
        bool teleport=!request.Query&&intent.Action==CashPetAction.UseCash&&fighter.Inventory!.Items.Any(i=>i.InstanceId==intent.InstanceId&&i.ItemId is 5040000 or 5041000);
        if(teleport)
        {
            if(fighter.MapKey.InstanceId!=Guid.Empty||BoatState(session).Passenger?.Status is "Boarded" or "Flying"||intent.TargetValue is not(0 or 1))
            {CashPetReply(session,intent.OperationId,false,"cash_teleport_destination_invalid","Rejected");return;}
            if(intent.TargetValue==0)
            {
                try{warp=CashTeleportLanding(intent.Value);}
                catch(PersistenceException error){CashPetReply(session,intent.OperationId,false,error.Code,"Rejected");return;}
            }
        }
        var command=new CashPetCommand(intent,Owner(session),Location(fighter.MapKey),new(fighter.Stats.Hp,fighter.Stats.Mp),fighter.StatsRevision,warp);
        _cashPetRequests.Add(intent.OperationId,(session,command,request.Query));
        async Task<object> Query()=>new CashPetQuery(await _repository.FindCashPetAsync(command),await _repository.ReadCashPetViewAsync(command.Owner.CharacterId),await _repository.LoadAssetCharacterAsync(command.Owner.CharacterId));
        async Task<object> Execute()
        {
            if(request.Query)return await Query();
            if(teleport&&intent.TargetValue==1)
            {
                var known=await _repository.FindCashPetAsync(command);if(known is not null)return known;
                var target=await _repository.ResolveCashTeleportTargetAsync(command.Location,intent.Text);
                var landing=CashTeleportLanding(target.MapId) with{TargetCharacterId=target.CharacterId,TargetOwnerEpoch=target.OwnerEpoch};
                return await _repository.ExecuteCashPetAsync(command with{Warp=landing});
            }
            return await _repository.ExecuteCashPetAsync(command);
        }
        Reserve(new(intent.OperationId,"cashpet",[Participant(session)],Execute,async()=>request.Query?await Query():await _repository.FindCashPetAsync(command)){Map=fighter.MapKey});
    }
    private CashPetWarp CashTeleportLanding(int mapId)
    {
        var target=_content.Preview().Maps.SingleOrDefault(m=>m.MapId==mapId);var portal=target?.Portals.FirstOrDefault(p=>p.Id=="sp"||p.Kind=="town")??target?.Portals.FirstOrDefault();
        bool protectedMap=Enum.GetValues<PartyEventKind>().Any(kind=>EventRules.Maps(kind).Contains(mapId))||mapId is 280030000 or 220080001||_content.Events?.World.Boats.Any(route=>route.FlightMapId==mapId||route.CabinMapId==mapId)==true;
        if(protectedMap||target is null||portal is null||!DoorLandingValid(target,portal.X,portal.Y))throw new PersistenceException("cash_teleport_destination_invalid");
        return new(target.MapId,portal.X,portal.Y);
    }
    private void CashPetReply(RuntimeSession session,Guid operation,bool accepted,string code,string status,int effect=0,string text="")
    {
        var fighter=session.Fighter!;
        session.Results.Add(((PacketId)71,0,new CashPetResult{OperationId=operation,Accepted=accepted,Code=code,Status=status,EffectItemId=effect,EffectText=text,MapId=fighter.MapKey.MapId,BaselineId=session.WorldBaseline,SessionGeneration=session.Binding.SessionGeneration,OwnerEpoch=session.Lease!.OwnerEpoch,ServerTick=_tick}));
        _cashPetSent.TryRemove(session,out _);
    }
    private void RejectCashPet(AssetOperation operation,string code)
    {
        if(_cashPetRequests.Remove(operation.Id,out var request)&&Matching(operation.Participants[0],operation.Id))
        {CashPetState(request.Session).RetryAt=0;CashPetReply(request.Session,operation.Id,false,code,"Rejected");if(code=="lease_lost"){request.Session.LeaseFailed=true;request.Session.Closing=true;CloseSocketSession(request.Session);}}
    }
    private bool ApplyCashPet(AssetOperation operation,object receipt)
    {
        if(operation.Kind!="cashpet")return false;
        if(!_cashPetRequests.Remove(operation.Id,out var request)||!Matching(operation.Participants[0],operation.Id))return true;
        var session=request.Session;CashPetReceipt? result=receipt as CashPetReceipt;
        var current=result?.Character;var snapshot=result?.CashPet;
        if(receipt is CashPetQuery query){result=query.Receipt;current=query.Character;snapshot=query.Snapshot;}
        if(current is null||snapshot is null)return true;
        var state=CashPetState(session);state.Token=null;state.Snapshot=snapshot;state.RetryAt=0;
        ApplyAssetCharacter(session,current,operation.Id,"cashpet");session.InventoryNeedsFull=true;
        if(result is{Accepted:true,Replayed:false,TargetMapId:>0}&&!request.Query)
        {
            int x=current.BaseState.X,y=current.BaseState.Y,map=current.BaseState.MapId;
            if(!BeginAssetTransfer(session,operation.Id,map,x,y))
            {
                session.Movement!.ResetForTransition(map,x,y);var physical=session.Movement.State;var projection=session.Projection!;
                session.Character=session.Character! with{MapId=map,X=physical.X/256,Y=physical.Y/256,FixedX=physical.X,FixedY=physical.Y};
                _world.Relocate(projection,map,session.Character.X,session.Character.Y);projection.NeedsBaseline=true;
                session.Fighter!.ResetMap(projection.Handle,session.Character.X,session.Character.Y);session.Fighter.MapKey=projection.Key;
                SynchronizeTopology();SetSection(session,_world.Section(projection));
            }
        }
        CashPetReply(session,operation.Id,result is{Accepted:true},result is null?"NotFound":request.Query||result.Replayed?"Replay":result.Code,result is null?"NotFound":"Committed",request.Query||result?.Replayed!=false?0:result.EffectItemId,request.Query||result?.Replayed!=false?"":result.EffectText);
        if(result?.EffectItemId is>=5120000 and<=5120009)_cashMapEffects.Remove(operation.Map);
        return true;
    }
    private void AdminCashPets()
    {
        if(!Enum.IsDefined((PacketId)70))return;
        long clock=Environment.TickCount64,now=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        foreach(var session in _sessions.Values)
        {
            if(session.Lease is null||CashPetBusy(session))continue;
            var state=CashPetState(session);var fighter=session.Fighter!;
            if(state.Baseline!=session.WorldBaseline){state.Baseline=session.WorldBaseline;state.RetryAt=0;_cashPetSent.TryRemove(session,out _);}
            if(state.Token is null&&clock>=state.RetryAt)
            {
                state.RetryAt=clock+1000;var context=new IoContext(session.Binding.SessionId,session.Binding.SessionGeneration,session.Lease.OwnerEpoch,Guid.NewGuid());state.Token=context.RequestToken;
                var location=Location(fighter.MapKey);var owner=Owner(session);
                if(!_io.Begin(context,()=>_repository.LoadCashPetAsync(owner,location),completion=>
                {
                    if(state.Token!=completion.Context.RequestToken)return;state.Token=null;
                    if(SocialCurrent(session,completion.Context)&&completion.Result is CashPetSnapshot snapshot){state.Snapshot=snapshot;state.RetryAt=Environment.TickCount64+(snapshot.Pet is{Equipped:true}?1000:5000);_cashPetSent.TryRemove(session,out _);}
                }))state.Token=null;
            }
            if(state.Snapshot?.Pet is not{Equipped:true,AutoPickup:true} pet||pet.ExpiresAt<=now||fighter.Dead||clock<state.NextPickup||!_combatMaps.TryGetValue(fighter.MapKey,out var map))continue;
            state.NextPickup=clock+500;
            var drop=map.Drops.Values.Where(d=>d.ExpiresAt>now&&(Guid.Parse(d.OwnerCharacterId)==session.Binding.CharacterId||d.OwnerUntil<=now)&&Math.Abs((long)d.X-fighter.X)<=28&&Math.Abs((long)d.Y-fighter.Y)<=48&&fighter.Inventory!.Items.Any(i=>i.ItemId==(d.IsMesos?1812000:1812001)&&i.Slot<0&&(i.ExpiresAt==0||i.ExpiresAt>now))).OrderBy(d=>d.DropId).FirstOrDefault();
            if(drop is null)continue;
            var command=new DropPickupCommand(Guid.NewGuid(),drop.DropId,Owner(session),Location(fighter.MapKey),fighter.X-20,fighter.Y,fighter.Stats.Hp,fighter.Stats.Mp,fighter.StatsRevision,new(pet.InstanceId,pet.Generation));
            Reserve(new(command.OperationId,"pickup",[Participant(session)],async()=>await _repository.PickupCombatDropAsync(command),async()=>await _repository.FindDropPickupAsync(command.OperationId)){Map=fighter.MapKey,DropId=drop.DropId});
        }
        foreach(var map in _sessions.Values.Where(s=>s.Fighter is not null&&!s.Closing).Select(s=>s.Fighter!.MapKey).Distinct())
        {
            var state=_cashMapEffects.GetValueOrDefault(map,(0,null,[]));if(state.Token is not null||clock<state.RetryAt)continue;
            var token=Guid.NewGuid();_cashMapEffects[map]=(clock+1000,token,state.Effects);
            if(!_io.Begin(new(Guid.Empty,1,0,token),()=>_repository.LoadCashMapEffectsAsync(Location(map)),completion=>
            {var latest=_cashMapEffects.GetValueOrDefault(map);if(latest.Token!=token)return;_cashMapEffects[map]=(latest.RetryAt,null,completion.Result is CashMapEffect[] effects?effects:latest.Effects);}))_cashMapEffects[map]=(clock+1000,null,state.Effects);
        }
    }
    private void CollectCashPetOutputs(RuntimeSession session)
    {
        if(!Enum.IsDefined((PacketId)70)||session.Fighter is not{} fighter||session.Lease is null||session.Projection?.NeedsBaseline!=false||!_cashPets.TryGetValue(session,out var cache)||cache.Snapshot is not{} snapshot)return;
        if(_cashPetSent.TryGetValue(session,out long last)&&_tick-last<4)return;_cashPetSent[session]=_tick;
        long now=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var pets=_cashPets.Where(pair=>pair.Key.Fighter?.MapKey==fighter.MapKey&&!pair.Key.Closing&&pair.Value.Snapshot?.Pet is{Equipped:true} p&&p.ExpiresAt>now&&!(pair.Key.Fighter.Abilities.Buffs.Any(b=>b.SkillId==5101004&&b.ExpiresAt>now)&&pair.Key!=session))
            .OrderBy(pair=>pair.Key==session?0:1).ThenBy(pair=>Math.Abs((long)pair.Key.Fighter!.X-fighter.X)+Math.Abs((long)pair.Key.Fighter.Y-fighter.Y)).Take(128)
            .Select(pair=>{var owner=pair.Key.Fighter!;var pet=pair.Value.Snapshot!.Pet!;return new PetActorView{OwnerCharacterId=pair.Key.Binding.CharacterId,OwnerSlot=owner.Handle.Slot,OwnerGeneration=owner.Handle.Generation,InstanceId=pet.InstanceId,Generation=pet.Generation,Name=pet.Name,ItemId=pet.ItemId,Level=pet.Level,Closeness=pet.Closeness,Fullness=pet.Fullness,ExpiresAt=pet.ExpiresAt,X=Math.Clamp(owner.X-20,-32768,32768),Y=owner.Y};}).ToArray();
        var effects=_cashMapEffects.GetValueOrDefault(fighter.MapKey).Effects??[];
        session.Results.Add(((PacketId)70,0,new CashPetFull{TeleportRevision=(snapshot.TeleportRocks??TeleportRockState.Empty).Revision,RegularTeleportMaps=(snapshot.TeleportRocks??TeleportRockState.Empty).Regular,VipTeleportMaps=(snapshot.TeleportRocks??TeleportRockState.Empty).Vip,ProductVersion=CashPetRules.Version,Products=CashPetRules.AvailableProducts(_content.Items).Select(p=>new CashProductView{Sn=p.Sn,ItemId=p.ItemId,Name=p.Name,Price=p.Price,Count=p.Count,PeriodDays=p.PeriodDays,PackageItems=p.PackageItems}).ToArray(),Locker=snapshot.Locker.Select(i=>new CashLockerView{InstanceId=i.InstanceId,Sn=i.Sn,ItemId=i.ItemId,Quantity=i.Quantity,ExpiresAt=i.ExpiresAt}).ToArray(),Pets=pets,Effects=effects.Where(e=>e.ExpiresAt>now).Select(e=>new CashEffectView{OperationId=e.OperationId,ItemId=e.ItemId,Text=e.Text,SourceName=e.SourceName,ExpiresAt=e.ExpiresAt}).ToArray(),EquippedPetId=snapshot.Pet?.InstanceId??Guid.Empty,AccountRevision=snapshot.AccountRevision,PetRevision=snapshot.PetRevision,InventoryRevision=fighter.Inventory!.Revision,Nx=snapshot.Nx,SyrupPoints=snapshot.SyrupPoints,MapId=fighter.MapKey.MapId,InstanceId=fighter.MapKey.InstanceId,BaselineId=session.WorldBaseline,SessionGeneration=session.Binding.SessionGeneration,OwnerEpoch=session.Lease.OwnerEpoch,ServerTick=_tick}));
    }
}
