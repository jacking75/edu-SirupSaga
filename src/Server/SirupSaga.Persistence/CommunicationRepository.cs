using System.Data.Common;
using System.Text.Json;
using Mmo.Data;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private static async Task<CommunicationState[]> ReadCommunication(DbSession s,DbTransaction? tx,int world,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT StateJson FROM CommunicationRooms WHERE WorldId=@world AND Closed=0",new{world},tx,ct);
        return rows.Select(r=>JsonSerializer.Deserialize<CommunicationState>(r.Text("StateJson"))??throw new PersistenceException("communication_state_invalid")).ToArray();
    }
    private static async Task SaveCommunication(DbSession s,DbTransaction tx,CommunicationState before,CommunicationState after,CancellationToken ct)
        =>Require(await ExecuteAsync(s,"UPDATE CommunicationRooms SET Revision=@revision,Closed=@closed,StateJson=@json WHERE RoomId=@id AND Revision=@previous",new{id=after.WindowId.ToString("N"),revision=after.Revision,closed=after.Closed?1:0,json=JsonSerializer.Serialize(after),previous=before.Revision},tx,ct)==1,"communication_revision_conflict");
    private async Task<CommunityProjection> ProjectCommunity(DbSession s,DbTransaction tx,CombatOwner owner,CombatLocation location,long now,CancellationToken ct)
    {
        var actor=Guid.Parse(owner.CharacterId);var states=await ReadCommunication(s,tx,location.WorldId,ct);
        var visibleStates=states.Where(r=>r.Members.Contains(actor)||r.Invitees.Contains(actor)).ToArray();
        var players=await ReadSocialPlayers(s,tx,location.WorldId,now,ct,visibleStates.SelectMany(r=>r.Members).Distinct().ToArray());
        var views=new List<CommunicationView>();var invitations=new List<RoomInvitation>();
        foreach(var state in visibleStates)
        {
            if(state.Invitees.Contains(actor))
            {
                var inviter=players.SingleOrDefault(p=>p.CharacterId==state.Members[0]);
                if(inviter is not null)invitations.Add(new(state.WindowId,state.Revision,inviter.CharacterId,inviter.Name,"communication"));
            }
            if(!state.Members.Contains(actor))continue;
            var members=new List<CommunicationMember>();
            foreach(var id in state.Members)
            {
                var rows=await ReadAsync(s,"SELECT Name,Skin,Face,Hair,Gender FROM Characters WHERE CharacterId=@id",new{id=id.ToString("N")},tx,ct);
                Require(rows.Count==1,"communication_member_missing");var r=rows[0];
                var equipment=await ReadAsync(s,"SELECT * FROM InventoryItems WHERE CharacterId=@id AND Slot<0 ORDER BY Slot",new{id=id.ToString("N")},tx,ct);
                members.Add(new(id,r.Text("Name"),players.Single(p=>p.CharacterId==id).ChannelId,new(r.Int("Skin"),r.Int("Face"),r.Int("Hair"),r.Int("Gender")),equipment.Select(Item).ToArray()));
            }
            views.Add(new(state.WindowId,state.Revision,members.ToArray(),state.Invitees,state.Chats));
        }
        var fameRows=await ReadAsync(s,"SELECT c.CharacterId,c.Name,COALESCE(f.Fame,0) AS Fame,COALESCE(f.Revision,0) AS FameRevision FROM Characters c LEFT JOIN CharacterFame f ON c.CharacterId=f.CharacterId LEFT JOIN CharacterLeases l ON l.CharacterId=c.CharacterId LEFT JOIN ChannelAdmissions a ON a.AdmissionId=c.AdmissionId LEFT JOIN Accounts account ON account.AccountId=c.AccountId LEFT JOIN SocialPresence p ON p.CharacterId=c.CharacterId WHERE c.WorldId=@world AND (c.CharacterId=@actor OR (l.LeaseUntil>@now AND a.State='active' AND a.ExpiresAt>@now AND a.AuthRevision=account.AuthRevision AND a.ChannelId=@channel AND (CASE WHEN p.OwnerEpoch=l.OwnerEpoch THEN p.MapId ELSE c.MapId END)=@map AND (CASE WHEN p.OwnerEpoch=l.OwnerEpoch THEN p.InstanceId ELSE @empty END)=@instance)) ORDER BY CASE WHEN c.CharacterId=@actor THEN 0 ELSE 1 END,c.CharacterId LIMIT 128",new{world=location.WorldId,actor=owner.CharacterId,now,channel=location.ChannelId,map=location.MapId,empty=Guid.Empty.ToString("N"),instance=location.InstanceId.ToString("N")},tx,ct);
        return new(await P14Revision(s,tx,location.WorldId,ct),views.ToArray(),invitations.ToArray(),fameRows.Select(r=>new FameView(Guid.Parse(r.Text("CharacterId")),r.Text("Name"),r.Int("Fame"),r.Long("FameRevision"))).ToArray());
    }
    public async Task<CommunityProjection> LoadCommunityAsync(CombatOwner owner,CombatLocation location,CancellationToken ct=default)
    {
        owner=Normalize(owner);ValidateLocation(location);
        bool reconcile;
        await using(var peek=await sessions.OpenAsync(ct))
        {
            var states=await ReadCommunication(peek,null,location.WorldId,ct);var live=await ReadSocialPlayers(peek,null,location.WorldId,await NowAsync(peek,null,ct),ct,states.SelectMany(r=>r.Members).Distinct().ToArray());
            reconcile=states.Any(r=>r.Members.Any(id=>!live.Any(p=>p.CharacterId==id&&p.Online)));
        }
        return await TransactionAsync(async(s,tx,now,token)=>
        {
            if(reconcile)await LockP14World(s,tx,location.WorldId,token);else await LockP14ProjectionWorld(s,tx,location.WorldId,token);
            await LockCombatOwner(s,tx,now,owner,location,token);
            if(reconcile)
            {
                var states=await ReadCommunication(s,tx,location.WorldId,token);
                var players=await ReadSocialPlayers(s,tx,location.WorldId,now,token,states.SelectMany(r=>r.Members).Distinct().ToArray());
                foreach(var before in states)
                {
                    var live=before.Members.Where(id=>players.Any(p=>p.CharacterId==id && p.Online)).ToArray();
                    if(live.Length==before.Members.Length)continue;
                    await SaveCommunication(s,tx,before,before with{Revision=before.Revision+1,Closed=live.Length==0,Members=live},token);
                    await BumpP14(s,tx,location.WorldId,token);
                }
            }
            var projection=await ProjectCommunity(s,tx,owner,location,await NowAsync(s,tx,token),token);
            await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,location,token);return projection;
        },ct);
    }
    public Task<CommunityExecution?> QueryCommunityOperationAsync(Guid operation,CombatOwner owner,CombatLocation location,CancellationToken ct=default)
    {
        owner=Normalize(owner);ValidateLocation(location);Require(operation!=Guid.Empty,"invalid_operation");
        return TransactionAsync<CommunityExecution?>(async(s,tx,now,token)=>
        {
            await LockP14World(s,tx,location.WorldId,token);await LockCombatOwner(s,tx,now,owner,location,token);
            var receipt=await ReadP14Receipt<CommunityReceipt>(s,tx,operation,location.WorldId,owner.CharacterId,"community",null,token);
            if(receipt is null)return null;
            var current=await ProjectCommunity(s,tx,owner,location,await NowAsync(s,tx,token),token);await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,location,token);
            return new(receipt,current,true);
        },ct);
    }
    public Task<CommunityExecution> ExecuteCommunityAsync(CombatOwner owner,CombatLocation location,CommunityCommand command,CancellationToken ct=default)
    {
        owner=Normalize(owner);ValidateLocation(location);
        Require(command.OperationId!=Guid.Empty && Enum.IsDefined(command.Action) && command.TargetName.Length<=24 && command.Text.Length<=256,"community_command_invalid");
        string hash=CombatHash(new{actor=owner.CharacterId,world=location.WorldId,command});var actor=Guid.Parse(owner.CharacterId);
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockP14World(s,tx,location.WorldId,token);await LockCombatOwner(s,tx,now,owner,location,token);
            var receipt=await ReadP14Receipt<CommunityReceipt>(s,tx,command.OperationId,location.WorldId,owner.CharacterId,"community",hash,token);bool replay=receipt is not null;
            if(receipt is null)
            {
                var players=await ReadSocialPlayers(s,tx,location.WorldId,now,token);var self=players.Single(p=>p.CharacterId==actor);
                Guid target=command.TargetId;if(target==Guid.Empty && command.TargetName.Length>0)target=players.SingleOrDefault(p=>NameKey(p.Name)==NameKey(command.TargetName))?.CharacterId??Guid.Empty;
                if(command.Action is CommunityAction.FameUp or CommunityAction.FameDown)
                    receipt=await ExecuteFame(s,tx,now,owner,location,command,target,players,token);
                else
                {
                    var states=await ReadCommunication(s,tx,location.WorldId,token);var own=states.SingleOrDefault(r=>r.Members.Contains(actor));
                    if(command.Action==CommunityAction.CreateWindow)
                    {
                        Require(own is null,"communication_already_member");var state=new CommunicationState(command.OperationId,1,false,[actor],[],[],[]);
                        await ExecuteAsync(s,"INSERT INTO CommunicationRooms(RoomId,WorldId,Revision,Closed,StateJson) VALUES(@id,@world,1,0,@json)",new{id=state.WindowId.ToString("N"),world=location.WorldId,json=JsonSerializer.Serialize(state)},tx,token);
                        receipt=new(command.OperationId,true,"ok",state.WindowId,1);
                    }
                    else
                    {
                        var before=states.SingleOrDefault(r=>r.WindowId==command.WindowId);Require(before is not null,"communication_missing");var state=before!;
                        Require(state.Revision==command.ExpectedRevision,"communication_revision_conflict");
                        var members=state.Members.ToList();var invited=state.Invitees.ToList();var blocked=state.Blocked.ToList();
                        switch(command.Action)
                        {
                            case CommunityAction.InviteWindow:
                                Require(members.Contains(actor) && target!=actor && target!=Guid.Empty && !members.Contains(target) && !blocked.Contains(target) && invited.Count<32 && players.Any(p=>p.CharacterId==target && p.Online),"communication_target_invalid");
                                if(!invited.Contains(target))invited.Add(target);break;
                            case CommunityAction.JoinWindow:
                                Require(own is null && members.Count<3 && invited.Remove(actor) && !blocked.Contains(actor),"communication_invitation_invalid");members.Add(actor);break;
                            case CommunityAction.RejectWindow:
                                Require(invited.Remove(actor),"communication_invitation_invalid");blocked.Add(actor);break;
                            case CommunityAction.LeaveWindow:
                                Require(members.Remove(actor),"communication_not_member");break;
                            case CommunityAction.WindowChat:
                                Require(members.Contains(actor),"communication_not_member");Require(!string.IsNullOrWhiteSpace(command.Text) && !command.Text.Any(char.IsControl),"communication_chat_invalid");
                                state=state with{Chats=[..state.Chats.TakeLast(31),new(command.OperationId,actor,self.Name,command.Text)]};break;
                            case CommunityAction.RefreshAppearance:Require(members.Contains(actor),"communication_not_member");break;
                            default:throw new PersistenceException("communication_action_invalid");
                        }
                        state=state with{Revision=state.Revision+1,Closed=members.Count==0,Members=members.ToArray(),Invitees=invited.ToArray(),Blocked=blocked.Distinct().ToArray()};
                        await SaveCommunication(s,tx,before!,state,token);receipt=new(command.OperationId,true,"ok",state.WindowId,state.Revision);
                    }
                }
                if(receipt.Accepted)await BumpP14(s,tx,location.WorldId,token);
                await WriteP14Receipt(s,tx,command.OperationId,location.WorldId,owner.CharacterId,"community",hash,receipt,await NowAsync(s,tx,token),token);
            }
            var projection=await ProjectCommunity(s,tx,owner,location,await NowAsync(s,tx,token),token);await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,location,token);
            return new CommunityExecution(receipt,projection,replay);
        },ct);
    }
    private static async Task<CommunityReceipt> ExecuteFame(DbSession s,DbTransaction tx,long now,CombatOwner owner,CombatLocation location,CommunityCommand command,Guid target,SocialMember[] players,CancellationToken ct)
    {
        var actor=Guid.Parse(owner.CharacterId);var self=players.Single(p=>p.CharacterId==actor);
        CommunityReceipt Reject(string code)=>new(command.OperationId,false,code,Guid.Empty,0);
        if(self.Level<15)return Reject("fame_level_required");
        if(target==actor || !players.Any(p=>p.CharacterId==target && p.Online && p.ChannelId==location.ChannelId && p.MapId==location.MapId && p.InstanceId==location.InstanceId))return Reject("fame_target_invalid");
        if(await ScalarAsync(s,"SELECT COUNT(*) FROM FameHistory WHERE FromCharacterId=@actor AND CreatedAt>@after",new{actor=owner.CharacterId,after=now-86_400_000L},tx,ct)>0)return Reject("fame_daily_limit");
        if(await ScalarAsync(s,"SELECT COUNT(*) FROM FameHistory WHERE FromCharacterId=@actor AND ToCharacterId=@target AND CreatedAt>@after",new{actor=owner.CharacterId,target=target.ToString("N"),after=now-2_592_000_000L},tx,ct)>0)return Reject("fame_monthly_limit");
        var rows=await ReadAsync(s,"SELECT Fame,Revision FROM CharacterFame WHERE CharacterId=@target",new{target=target.ToString("N")},tx,ct);
        int fame=(rows.Count==0?0:rows[0].Int("Fame"))+(command.Action==CommunityAction.FameUp?1:-1);long revision=(rows.Count==0?0:rows[0].Long("Revision"))+1;
        if(fame is <short.MinValue or >short.MaxValue)return Reject("fame_out_of_range");
        if(rows.Count==0)await ExecuteAsync(s,"INSERT INTO CharacterFame(CharacterId,Fame,Revision) VALUES(@target,@fame,@revision)",new{target=target.ToString("N"),fame,revision},tx,ct);
        else await ExecuteAsync(s,"UPDATE CharacterFame SET Fame=@fame,Revision=@revision WHERE CharacterId=@target",new{target=target.ToString("N"),fame,revision},tx,ct);
        await ExecuteAsync(s,"INSERT INTO FameHistory(OperationId,FromCharacterId,ToCharacterId,Delta,CreatedAt) VALUES(@operation,@actor,@target,@delta,@now)",new{operation=command.OperationId.ToString("N"),actor=owner.CharacterId,target=target.ToString("N"),delta=command.Action==CommunityAction.FameUp?1:-1,now},tx,ct);
        return new(command.OperationId,true,"ok",Guid.Empty,revision,fame);
    }
}
