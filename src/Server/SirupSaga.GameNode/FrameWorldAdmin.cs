using SirupSaga.Persistence;
using SirupSaga.Protocol;

namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    private sealed class WorldAdminRuntime
    {
        public Guid? PollToken;
        public WorldAdminProjection? Projection;
        public long NextPoll,NextInput,NextRequest,SentBaseline;
        public bool SendFull;
        public Guid LastOperation;
        public readonly List<WorldAdminResult> Replies=[];
    }
    private sealed record WorldAdminWork(RuntimeSession Source,WorldAdminCommand Command,bool ReadOnly);
    private readonly Dictionary<RuntimeSession,WorldAdminRuntime> _worldAdmin=[];
    private readonly Dictionary<Guid,WorldAdminWork> _worldAdminWork=[];
    private readonly Dictionary<int,WorldRewardRates> _worldRewardRates=[];
    private readonly Dictionary<int,(Guid? Token,long Next)> _worldRatePolls=[];
    private readonly Queue<(Guid Operation,WorldAdminEffect Effect)> _worldAdminEffects=[];
    private WorldAdminRuntime WorldAdmin(RuntimeSession session){if(!_worldAdmin.TryGetValue(session,out var state))_worldAdmin.Add(session,state=new());return state;}
    private void WorldAdminReply(RuntimeSession session,Guid operation,bool accepted,string code,long version=0,string[]? lines=null,bool replayed=false)
    {var state=WorldAdmin(session);if(state.Replies.Count<8)state.Replies.Add(new(){OperationId=operation,Accepted=accepted,Code=code,SettingsVersion=version,Lines=lines??[],Replayed=replayed});state.NextPoll=0;}
    private void AcceptWorldAdmin(RuntimeSession session,WorldAdminUse request)
    {
        if(!CombatFence(session,request.MapId,request.BaselineId,request.SessionGeneration,request.OwnerEpoch))return;
        var state=WorldAdmin(session);if(request.RequestFull){if(Environment.TickCount64>=state.NextRequest){state.NextPoll=0;state.SendFull=true;state.NextRequest=Environment.TickCount64+250;}return;}
        var i=request.Intent;var command=new WorldAdminCommand(i.OperationId,i.Name,i.Arguments,i.TargetId,i.TargetName,i.ExpectedSettingsVersion);
        if(command.OperationId==Guid.Empty){WorldAdminReply(session,command.OperationId,false,"invalid_operation");return;}
        if(_assetOperations.ContainsKey(command.OperationId))
        {
            bool same=_worldAdminWork.TryGetValue(command.OperationId,out var old)&&ReferenceEquals(old.Source,session)&&old.Command==command;
            WorldAdminReply(session,command.OperationId,false,same?"Pending":"p14_payload_conflict");return;
        }
        if(Environment.TickCount64<state.NextInput){WorldAdminReply(session,command.OperationId,false,"admin_rate_limited");return;}state.NextInput=Environment.TickCount64+100;
        if(state.Projection?.Authorized!=true){WorldAdminReply(session,command.OperationId,false,"ability_gm_permission_required");return;}
        var ids=new HashSet<Guid>{session.Binding.CharacterId};if(command.TargetId!=Guid.Empty)ids.Add(command.TargetId);
        if(command.TargetName.Length>0)foreach(var peer in _sessions.Values.Where(p=>p.Lease is not null&&p.Projection is not null&&p.Binding.WorldId==session.Binding.WorldId))
            if(string.Equals(_world.FindActor(peer.Projection!.Key,peer.Projection.Handle)?.Name,command.TargetName,StringComparison.OrdinalIgnoreCase))ids.Add(peer.Binding.CharacterId);
        if(command.Name is "ban" or "unban" or "banhistory")ids=[session.Binding.CharacterId];
        var live=_sessions.Values.Where(p=>p.Lease is not null&&!p.Closing&&!p.TransferFrozen&&!p.LeaseFailed&&p.Fighter is not null&&ids.Contains(p.Binding.CharacterId)).GroupBy(p=>p.Binding.CharacterId).Select(g=>g.MaxBy(p=>p.Lease!.OwnerEpoch)!).ToArray();
        if(live.Any(p=>p.AssetOperation is not null||p.Fighter!.AbilityContact is not null||p.Fighter.AbilityHitRecovery is not null||p.Fighter.AbilityComboHit is not null||p.Fighter.AbilityDropHit is not null||HasUnresolvedKill(p.Fighter)||NpcTransitionPending(p)))
        {WorldAdminReply(session,command.OperationId,false,"admin_asset_busy");return;}
        if(!request.ReadOnly&&command.Name is "drop" or "dropr" or "clearDrops"&&_combatMaps.TryGetValue(session.Fighter!.MapKey,out var loadingDrops)&&loadingDrops.Loading)
        {WorldAdminReply(session,command.OperationId,false,"admin_asset_busy");return;}
        var actors=live.Select(p=>new AdminActor(Owner(p),Location(p.Fighter!.MapKey),new(p.Fighter.Stats.Hp,p.Fighter.Stats.Mp),p.Fighter.StatsRevision,p.Fighter.Inventory!.Revision,p.Fighter.Abilities.SkillRevision,p.Fighter.Abilities.EffectRevision,p.Fighter.X,p.Fighter.Y)).ToArray();
        var owner=Owner(session);var location=Location(session.Fighter!.MapKey);_worldAdminWork[command.OperationId]=new(session,command,request.ReadOnly);
        bool targetLocal=command.TargetName.Length>0?live.Any(p=>string.Equals(_world.FindActor(p.Projection!.Key,p.Projection.Handle)?.Name,command.TargetName,StringComparison.OrdinalIgnoreCase)):command.TargetId==Guid.Empty||live.Any(p=>p.Binding.CharacterId==command.TargetId);
        var mapCapture=new WorldAdminMapCapture(_nodeMembership?.Lease(location)?.Fence,session.Fighter.X,session.Fighter.Y,_combatMaps.TryGetValue(session.Fighter.MapKey,out var currentMap)?currentMap.Mobs.Select(m=>new WorldAdminMob(m.Mob.Handle.Slot,m.Mob.Handle.Generation,m.Mob.Rule.MobId,m.Mob.Hp)).ToArray():[]);
        Reserve(new(command.OperationId,"world-admin",live.Select(Participant).ToArray(),async()=>
        {
            if(!request.ReadOnly){var capture=mapCapture;if(command.Name=="clearInstProps"&&location.InstanceId!=Guid.Empty)capture=capture with{Coordinator=await EventCoordinator(location.WorldId)};if(WorldAdminCommands.RequiresTargetActor(command.Name)&&!targetLocal)return await ForwardWorldAdmin(owner,location,command,capture);return await _repository.ExecuteWorldAdminAsync(owner,location,command,actors,_content,mapCapture:capture);}
            return await _repository.QueryWorldAdminOperationAsync(command.OperationId,owner,location)??new WorldAdminExecution(new(command.OperationId,false,"NotFound",0,[],[]),await _repository.LoadWorldAdminAsync(owner,location),[],true);
        },async()=>await _repository.QueryWorldAdminOperationAsync(command.OperationId,owner,location)){Map=session.Fighter.MapKey});
    }
    private void AdminWorldAdmin()
    {
        AdminForwardedCommands();
        AdminRecoverMobSeeds();
        foreach(int world in _sessions.Values.Where(p=>p.Lease is not null&&!p.LeaseFailed).Select(p=>p.Binding.WorldId).Distinct())
        {
            var poll=_worldRatePolls.GetValueOrDefault(world);if(poll.Token is not null||Environment.TickCount64<poll.Next)continue;
            var context=new IoContext(Guid.Empty,0,0,Guid.NewGuid());_worldRatePolls[world]=(context.RequestToken,Environment.TickCount64+500);
            if(!_io.Begin(context,()=>_repository.LoadWorldSettingsAsync(world),completion=>
            {
                if(_worldRatePolls.GetValueOrDefault(world).Token!=completion.Context.RequestToken)return;_worldRatePolls[world]=(null,Environment.TickCount64+500);
                if(completion.Result is WorldSettings settings&&(!_worldRewardRates.TryGetValue(world,out var old)||settings.Version>=old.Version))_worldRewardRates[world]=settings.Rates;
            }))_worldRatePolls[world]=(null,Environment.TickCount64+500);
        }
        foreach(var session in _sessions.Values)
        {
            if(session.Closing||session.TransferFrozen||session.Lease is null||session.LeaseFailed||session.Fighter is null)continue;
            var state=WorldAdmin(session);if(state.PollToken is not null||Environment.TickCount64<state.NextPoll)continue;
            var owner=Owner(session);var location=Location(session.Fighter.MapKey);var context=new IoContext(session.Binding.SessionId,session.Binding.SessionGeneration,owner.OwnerEpoch,Guid.NewGuid());state.PollToken=context.RequestToken;state.NextPoll=Environment.TickCount64+(state.Projection?.Authorized==true?1500:5000);
            if(!_io.Begin(context,()=>_repository.LoadWorldAdminAsync(owner,location),completion=>
            {
                if(state.PollToken!=completion.Context.RequestToken)return;state.PollToken=null;if(!SocialCurrent(session,completion.Context)||session.Fighter is null||Location(session.Fighter.MapKey)!=location)return;
                if(completion.Result is WorldAdminProjection projection){state.Projection=projection;state.SendFull=true;_worldRewardRates[location.WorldId]=projection.Settings.Rates;RecoverAdminPlacement(session,projection.PendingPlacement);RecoverAdminEventStart(session,projection.EventStart);}
            }))state.PollToken=null;
        }
        ApplyWorldAdminEffects();
    }
    private bool ApplyWorldAdminReceipt(AssetOperation operation,object receipt)
    {
        if(operation.Kind!="world-admin")return false;var execution=(WorldAdminExecution)receipt;
        foreach(var participant in operation.Participants.Where(p=>Matching(p,operation.Id)))
        {
            var asset=execution.Characters.SingleOrDefault(c=>c.CharacterId==participant.Session.Binding.CharacterId);
            if(asset is not null){ApplyAssetCharacter(participant.Session,asset.Character,operation.Id,"world-admin");if(asset.Npc is{} npc)InstallNpcQuestCredit(participant.Session,npc.Quests,operation.Id);participant.Session.InventoryNeedsFull=true;participant.Session.InventoryOperationId=operation.Id;var ability=AbilityState(participant.Session);ability.OperationId=operation.Id;ability.NeedsFull=true;}
        }
        if(ApplyForwardedAdmin(operation,execution))return true;
        if(_worldAdminWork.Remove(operation.Id,out var work))
        {
            var state=WorldAdmin(work.Source);state.Projection=execution.Current;state.LastOperation=operation.Id;state.SendFull=true;_worldRewardRates[work.Source.Binding.WorldId]=execution.Current.Settings.Rates;
            WorldAdminReply(work.Source,operation.Id,execution.Receipt.Accepted,execution.Receipt.Code,execution.Receipt.SettingsVersion,execution.Receipt.Lines,execution.Replayed);
            foreach(var peer in _sessions.Values.Where(s=>s.Binding.WorldId==work.Source.Binding.WorldId))
                if(_worldAdmin.TryGetValue(peer,out var cache))
                {cache.NextPoll=0;if(peer.Projection?.Key==work.Source.Projection?.Key&&cache.Projection is{} old)cache.Projection=old with{Map=execution.Current.Map};}
            if(!execution.Replayed&&!work.ReadOnly&&execution.Receipt.Accepted)foreach(var effect in execution.Receipt.Effects)_worldAdminEffects.Enqueue((operation.Id,effect));
        }
        return true;
    }
    private void RejectWorldAdmin(AssetOperation operation,string code)
    {if(RejectForwardedAdmin(operation.Id,code))return;if(_worldAdminWork.Remove(operation.Id,out var work))WorldAdminReply(work.Source,operation.Id,false,code);}
    private void ApplyWorldAdminEffects()
    {
        while(_worldAdminEffects.TryDequeue(out var work))
        {
            var target=_sessions.Values.Where(p=>p.Binding.CharacterId==work.Effect.TargetId&&p.Lease is not null&&!p.LeaseFailed&&!p.Closing).MaxBy(p=>p.Lease!.OwnerEpoch);
            if(target is null)continue;
            if(work.Effect.Kind=="cashRefresh"){var cash=CashPetState(target);cash.RetryAt=0;cash.Snapshot=null;_cashPetSent.TryRemove(target,out _);continue;}
            var effect=work.Effect;var key=new MapInstanceKey(target.Binding.WorldId,target.Binding.ChannelId,effect.MapId,effect.InstanceId);
            if(effect.Kind=="pinInstance"){_nodeMembership?.PinInstance(effect.InstanceId);continue;}
            if(effect.Kind=="unpinInstance"){_nodeMembership?.UnpinInstance(effect.InstanceId);continue;}
            if(effect.Kind=="warp")
            {
                QueueNpcClose(target);
                if(!BeginAssetTransfer(target,work.Operation,effect.MapId,effect.X,effect.Y,effect.InstanceId)&&target.Projection is{} projection)
                {_world.Relocate(projection,effect.MapId,effect.X,effect.Y,effect.InstanceId);target.Movement?.ResetPosition(effect.MapId,effect.X,effect.Y);target.Character=target.Character! with{MapId=effect.MapId,X=effect.X,Y=effect.Y,FixedX=null,FixedY=null};SynchronizeTopology();SetSection(target,_world.Section(projection));}
                continue;
            }
            if(effect.Kind=="spawnMob"&&_combatMaps.ContainsKey(key)){for(int index=0;index<effect.Quantity;++index)InstallAdminSeed(new(GameRepository.WorldAdminSpawnId(work.Operation,effect.TemplateId,index),work.Operation,Location(key),effect.TemplateId,effect.X,effect.Y,index));continue;}
            if(effect.Kind=="killMob"&&target.Fighter is{} fighter&&fighter.MapKey==key&&_combatMaps.TryGetValue(key,out var mobMap))
            {
                var victim=mobMap.Mobs.FirstOrDefault(m=>m.Mob.Handle.Slot==effect.TemplateId&&m.Mob.Handle.Generation==effect.ActorGeneration).Mob;
                if(victim is not null){bool protectedState=victim.DamageBlocked;victim.DamageBlocked=false;CombatSystem.ApplyAbilityDamage(fighter,victim,int.MaxValue,work.Operation,_tick,true);victim.DamageBlocked=protectedState;}continue;
            }
            if(effect.Kind=="reloadDrops"&&_combatMaps.TryGetValue(key,out var ground))
            {foreach(var id in ground.Drops.Keys)ground.RemovedDrops.Add(id);ground.Drops.Clear();ground.Loaded=false;ground.Loading=false;ground.NextLoad=0;continue;}
            if(effect.Kind=="eventStart"&&_worldAdmin.TryGetValue(target,out var start))RecoverAdminEventStart(target,start.Projection?.EventStart);
        }
    }
    private bool WorldAdminPortalEnabled(RuntimeSession session,string id)
        =>_worldAdmin.TryGetValue(session,out var admin)&&admin.Projection?.Map is{} map&&map.Location==Location(session.Projection!.Key)&&map.Portals.SingleOrDefault(p=>p.Id==id)?.Enabled!=false;
    private void CollectWorldAdminOutputs(RuntimeSession session)
    {
        if(!_worldAdmin.TryGetValue(session,out var state)||session.Lease is null||session.Projection is null)return;
        if(state.Projection is{} projection&&(state.SendFull||state.SentBaseline!=session.WorldBaseline))
        {
            var settings=projection.Settings;var full=new WorldAdminFull{WorldId=session.Binding.WorldId,ChannelId=session.Binding.ChannelId,MapId=session.Projection.Key.MapId,InstanceId=session.Projection.Key.InstanceId,CharacterId=session.Binding.CharacterId,BaselineId=session.WorldBaseline,SessionGeneration=session.Binding.SessionGeneration,OwnerEpoch=session.Lease.OwnerEpoch,SettingsVersion=settings.Version,ExpPermille=settings.Rates.ExpPermille,DropPermille=settings.Rates.DropPermille,MesosPermille=settings.Rates.MesosPermille,Message=settings.Message,Ribbon=settings.Ribbon,Authorized=projection.Authorized,Commands=projection.Commands,Notices=projection.Notices.Select(n=>new WorldNoticeView{NoticeId=n.NoticeId,ChannelId=n.ChannelId,Kind=n.Kind,Text=n.Text,CreatedAt=n.CreatedAt}).ToArray(),Sanctions=projection.Sanctions.Take(32).Select(s=>new SanctionView{SanctionId=s.SanctionId,CharacterId=s.CharacterId,Name=s.Name,Reason=s.Reason,StartedAt=s.StartedAt,ExpiresAt=s.ExpiresAt,RevokedAt=s.RevokedAt??0}).ToArray(),LastOperationId=state.LastOperation};
            if(projection.Map is{} map&&map.Location==Location(session.Projection.Key))full.Map=new(){Revision=map.Revision,Bgm=map.Bgm,TimerVisible=map.TimerVisible,ScreenEffect=map.ScreenEffect,Portals=map.Portals.Select(p=>new WorldAdminPortalView{Id=p.Id,Enabled=p.Enabled}).ToArray(),Properties=map.Properties.Select(p=>new WorldAdminPropertyView{Key=p.Key,Value=p.Value}).ToArray()};
            if(projection.EventStart is{} eventStart)full.Map.Properties=[..full.Map.Properties,new(){Key="eventStart:"+eventStart.OperationId.ToString("N"),Value=eventStart.Status+":"+eventStart.Code}];
            session.Results.Add((PacketId.WorldAdminFull,0,full));state.SendFull=false;state.SentBaseline=session.WorldBaseline;
        }
        foreach(var reply in state.Replies){reply.BaselineId=session.WorldBaseline;reply.SessionGeneration=session.Binding.SessionGeneration;reply.OwnerEpoch=session.Lease.OwnerEpoch;session.Results.Add((PacketId.WorldAdminResult,0,reply));}state.Replies.Clear();
    }
    private void ForgetWorldAdmin(RuntimeSession session){_worldAdmin.Remove(session);_adminPlacementAcks.Remove(session);_adminEventFailures.Remove(session);}
}
