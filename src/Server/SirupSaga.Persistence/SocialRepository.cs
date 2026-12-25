using System.Data.Common;
using System.Text.Json;
using Mmo.Data;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private static async Task<SocialState> ReadSocialState(DbSession s,DbTransaction? tx,int world,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT Revision,StateJson FROM SocialWorldState WHERE WorldId=@world",new{world},tx,ct);
        Require(rows.Count==1,"social_world_missing");
        var state=JsonSerializer.Deserialize<SocialState>(rows[0].Text("StateJson"))??throw new PersistenceException("social_state_invalid");
        Require(state.Revision==rows[0].Long("Revision"),"social_state_revision_invalid");
        return state;
    }
    private static async Task LockSocialWorld(DbSession s,DbTransaction tx,int world,CancellationToken ct)
        =>Require(await ExecuteAsync(s,"UPDATE SocialWorldState SET Revision=Revision WHERE WorldId=@world",new{world},tx,ct)==1,"social_world_missing");

    // 읽기 projection과 presence 갱신은 월드 membership을 수정하지 않는다.
    // MySQL의 공유 잠금으로 같은 월드의 독립 owner들이 함께 읽되,
    // membership 변경의 배타 잠금과 world → owner 잠금 순서를 유지한다.
    private async Task LockSocialProjectionWorld(DbSession s,DbTransaction tx,int world,CancellationToken ct)
    {
        if(sessions.Provider.Name!="mysql"){await LockSocialWorld(s,tx,world,ct);return;}
        Require((await ReadAsync(s,"SELECT WorldId FROM SocialWorldState WHERE WorldId=@world FOR SHARE",new{world},tx,ct)).Count==1,"social_world_missing");
    }

    private static async Task<SocialMember[]> ReadSocialPlayers(DbSession s,DbTransaction? tx,int world,long now,CancellationToken ct,Guid[]? members=null)
    {
        if(members is{Length:0})return [];
        var values=new Dictionary<string,object>{{"world",world}};
        string filter="";
        if(members is not null)
        {
            var distinct=members.Distinct().ToArray();
            filter=" AND c.CharacterId IN("+string.Join(',',distinct.Select((id,index)=>{string key="member"+index;values.Add(key,id.ToString("N"));return "@"+key;}))+")";
        }
        var rows=await ReadAsync(s,"SELECT c.CharacterId,c.Name,COALESCE(npcSocial.BuddyCapacity,20) AS BuddyCapacity,c.Hp,c.MaxHp,c.Level,c.Job,c.MapId,c.AdmissionId,l.OwnerEpoch,l.LeaseUntil,p.OwnerEpoch AS PresenceEpoch,p.ChannelId AS PresenceChannel,p.MapId AS PresenceMap,p.InstanceId AS PresenceInstance,p.Hp AS PresenceHp,p.MaxHp AS PresenceMaxHp,p.Level AS PresenceLevel,p.Job AS PresenceJob,a.ChannelId AS ActiveChannel,a.State AS AdmissionState,a.ExpiresAt AS AdmissionExpires,account.AuthRevision AS CurrentAuthRevision,a.AuthRevision AS AdmissionAuthRevision FROM Characters c LEFT JOIN NpcSocialStates npcSocial ON npcSocial.CharacterId=c.CharacterId LEFT JOIN CharacterLeases l ON l.CharacterId=c.CharacterId LEFT JOIN SocialPresence p ON p.CharacterId=c.CharacterId LEFT JOIN ChannelAdmissions a ON a.AdmissionId=c.AdmissionId LEFT JOIN Accounts account ON account.AccountId=c.AccountId WHERE c.WorldId=@world"+filter,values,tx,ct);
        return rows.Select(r=>
        {
            bool online=!r.Null("AdmissionId") && !r.Null("LeaseUntil") && r.Long("LeaseUntil")>now && !r.Null("AdmissionState") && r.Text("AdmissionState")=="active" && r.Long("AdmissionExpires")>now && r.Long("AdmissionAuthRevision")==r.Long("CurrentAuthRevision");
            bool current=online && !r.Null("PresenceEpoch") && r.Long("PresenceEpoch")==r.Long("OwnerEpoch");
            return new SocialMember(Guid.Parse(r.Text("CharacterId")),r.Text("Name"),online,online?r.Int("ActiveChannel"):0,
                online?(current?r.Int("PresenceMap"):r.Int("MapId")):0,current?Guid.Parse(r.Text("PresenceInstance")):Guid.Empty,
                current?r.Int("PresenceHp"):r.Int("Hp"),current?r.Int("PresenceMaxHp"):r.Int("MaxHp"),current?r.Int("PresenceLevel"):r.Int("Level"),current?r.Int("PresenceJob"):r.Int("Job"),r.Int("BuddyCapacity"));
        }).ToArray();
    }
    private static SocialProjection ProjectSocial(SocialState state,Guid actor,SocialMember[] players)
    {
        var buddyIds=state.Buddies.Where(b=>b.A==actor || b.B==actor).Select(b=>b.A==actor?b.B:b.A).ToHashSet();
        var invites=state.Invitations.Where(i=>i.FromCharacterId==actor || i.ToCharacterId==actor).ToArray();
        var invitedIds=invites.SelectMany(i=>new[]{i.FromCharacterId,i.ToCharacterId}).ToHashSet();
        var party=state.Parties.SingleOrDefault(p=>p.Members.Contains(actor));
        return new(state.Revision,players.Where(p=>buddyIds.Contains(p.CharacterId)).ToArray(),invites,
            players.Where(p=>invitedIds.Contains(p.CharacterId)).ToArray(),party?.PartyId??Guid.Empty,party?.LeaderCharacterId??Guid.Empty,
            party is null?[]:party.Members.Select(id=>players.Single(p=>p.CharacterId==id)).ToArray(),
            players.Single(p=>p.CharacterId==actor).BuddyCapacity);
    }

    public Task<SocialProjection> LoadSocialAsync(CombatOwner owner,CombatLocation location,CancellationToken ct=default)
    {
        owner=Normalize(owner);ValidateLocation(location);
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockSocialProjectionWorld(s,tx,location.WorldId,token);
            await LockCombatOwner(s,tx,now,owner,location,token);
            var state=await ReadSocialState(s,tx,location.WorldId,token);
            var players=await ReadSocialPlayers(s,tx,location.WorldId,await NowAsync(s,tx,token),token,SocialProjectionMembers(state,Guid.Parse(owner.CharacterId)));
            await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,location,token);
            return ProjectSocial(state,Guid.Parse(owner.CharacterId),players);
        },ct);
    }

    private static Guid[] SocialProjectionMembers(SocialState state,Guid actor)
        =>state.Buddies.Where(b=>b.A==actor||b.B==actor).Select(b=>b.A==actor?b.B:b.A)
            .Concat(state.Invitations.Where(i=>i.FromCharacterId==actor||i.ToCharacterId==actor).SelectMany(i=>new[]{i.FromCharacterId,i.ToCharacterId}))
            .Concat(state.Parties.SingleOrDefault(p=>p.Members.Contains(actor))?.Members??[]).Append(actor).Distinct().ToArray();

    private static void ValidateSocialPresence(int hp,int maxHp,int level,int job)
        =>Require(hp is>=0 and<=32767&&maxHp is>0 and<=32767&&hp<=maxHp&&level is>=1 and<=200&&job>=0,"social_presence_invalid");

    private static async Task WriteSocialPresence(DbSession s,DbTransaction tx,CombatOwner owner,CombatLocation location,int hp,int maxHp,int level,int job,CancellationToken token)
    {
            var values=new{id=owner.CharacterId,epoch=owner.OwnerEpoch,channel=location.ChannelId,map=location.MapId,instance=location.InstanceId.ToString("N"),hp,maxHp,level,job};
            var rows=await ReadAsync(s,"SELECT OwnerEpoch,ChannelId,MapId,InstanceId,Hp,MaxHp,Level,Job FROM SocialPresence WHERE CharacterId=@id",new{id=owner.CharacterId},tx,token);
            bool changed=rows.Count==0 || rows[0].Long("OwnerEpoch")!=owner.OwnerEpoch || rows[0].Int("ChannelId")!=location.ChannelId || rows[0].Int("MapId")!=location.MapId || rows[0].Text("InstanceId")!=location.InstanceId.ToString("N") || rows[0].Int("Hp")!=hp || rows[0].Int("MaxHp")!=maxHp || rows[0].Int("Level")!=level || rows[0].Int("Job")!=job;
            if(!changed)return;
            if(rows.Count==0)await ExecuteAsync(s,"INSERT INTO SocialPresence(CharacterId,OwnerEpoch,ChannelId,MapId,InstanceId,Hp,MaxHp,Level,Job) VALUES(@id,@epoch,@channel,@map,@instance,@hp,@maxHp,@level,@job)",values,tx,token);
            else await ExecuteAsync(s,"UPDATE SocialPresence SET OwnerEpoch=@epoch,ChannelId=@channel,MapId=@map,InstanceId=@instance,Hp=@hp,MaxHp=@maxHp,Level=@level,Job=@job WHERE CharacterId=@id",values,tx,token);
    }

    public Task UpdateSocialPresenceAsync(CombatOwner owner,CombatLocation location,int hp,int maxHp,int level,int job,CancellationToken ct=default)
    {
        owner=Normalize(owner);ValidateLocation(location);ValidateSocialPresence(hp,maxHp,level,job);
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockSocialProjectionWorld(s,tx,location.WorldId,token);await LockCombatOwner(s,tx,now,owner,location,token);
            await WriteSocialPresence(s,tx,owner,location,hp,maxHp,level,job,token);
            await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,location,token);return true;
        },ct);
    }

    public Task<SocialRefreshSnapshot> RefreshSocialAsync(CombatOwner owner,CombatLocation location,int hp,int maxHp,int level,int job,CancellationToken ct=default)
    {
        owner=Normalize(owner);ValidateLocation(location);ValidateSocialPresence(hp,maxHp,level,job);
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockSocialProjectionWorld(s,tx,location.WorldId,token);await LockCombatOwner(s,tx,now,owner,location,token);
            await WriteSocialPresence(s,tx,owner,location,hp,maxHp,level,job,token);
            var state=await ReadSocialState(s,tx,location.WorldId,token);
            var players=await ReadSocialPlayers(s,tx,location.WorldId,await NowAsync(s,tx,token),token,SocialProjectionMembers(state,Guid.Parse(owner.CharacterId)));
            var rows=await ReadAsync(s,"SELECT MessageJson FROM SocialOutbox WHERE RecipientId=@id AND AcknowledgedAt IS NULL ORDER BY CreatedAt,EventId LIMIT 32",new{id=owner.CharacterId},tx,token);
            var messages=rows.Select(r=>JsonSerializer.Deserialize<SocialMessage>(r.Text("MessageJson"))??throw new PersistenceException("social_message_invalid")).ToArray();
            await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,location,token);
            return new SocialRefreshSnapshot(ProjectSocial(state,Guid.Parse(owner.CharacterId),players),messages);
        },ct);
    }

    private static async Task WriteSocialState(DbSession s,DbTransaction tx,int world,SocialState before,SocialState after,CancellationToken ct)
    {
        if(before.Revision==after.Revision)return;
        Require(await ExecuteAsync(s,"UPDATE SocialWorldState SET Revision=@revision,StateJson=@json WHERE WorldId=@world AND Revision=@previous",new{world,revision=after.Revision,json=JsonSerializer.Serialize(after),previous=before.Revision},tx,ct)==1,"social_revision_conflict");
    }
    private static async Task<SocialOperationReceipt?> SocialReceipt(DbSession s,DbTransaction? tx,string operation,string actor,string hash,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT CharacterId,RequestHash,ResultJson FROM SocialOperations WHERE OperationId=@operation",new{operation},tx,ct);
        if(rows.Count==0)return null;
        Require(rows[0].Text("CharacterId")==actor && rows[0].Text("RequestHash")==hash,"social_payload_conflict");
        return JsonSerializer.Deserialize<SocialOperationReceipt>(rows[0].Text("ResultJson"))??throw new PersistenceException("social_receipt_invalid");
    }
    public async Task<SocialOperationReceipt> ExecuteSocialAsync(CombatOwner owner,CombatLocation location,SocialCommand command,CancellationToken ct=default)
    {
        owner=Normalize(owner);ValidateLocation(location);
        Require(command.OperationId!=Guid.Empty && Enum.IsDefined(command.Action) && Enum.IsDefined(command.ChatChannel) && command.ExpectedRevision>=0 && command.TargetName.Length<=24 && command.Text.Length<=256,"social_command_invalid");
        var actor=Guid.Parse(owner.CharacterId);string operation=command.OperationId.ToString("N"),hash=CombatHash(new{actor,command});
        await using(var lookup=await sessions.OpenAsync(ct))
        {var known=await SocialReceipt(lookup,null,operation,owner.CharacterId,hash,ct);if(known is not null)return known;}
        return await TransactionAsync(async(s,tx,now,token)=>
        {
            await LockSocialWorld(s,tx,location.WorldId,token);
            var known=await SocialReceipt(s,tx,operation,owner.CharacterId,hash,token);if(known is not null)return known;
            await LockCombatOwner(s,tx,now,owner,location,token);
            var state=await ReadSocialState(s,tx,location.WorldId,token);
            var players=await ReadSocialPlayers(s,tx,location.WorldId,await NowAsync(s,tx,token),token);
            var target=command.TargetCharacterId;
            if(target==Guid.Empty && command.TargetName.Length>0)
            {
                var key=NameKey(command.TargetName);
                target=players.SingleOrDefault(p=>NameKey(p.Name)==key)?.CharacterId??Guid.Empty;
            }
            var plan=WorldSocialRules.Plan(state,actor,target,command,players);
            if(command.Action==SocialAction.BuddyInvite && plan.Receipt.Accepted && await ScalarAsync(s,"SELECT COUNT(*) FROM Characters a JOIN Characters b ON a.AccountId=b.AccountId WHERE a.CharacterId=@actor AND b.CharacterId=@target",new{actor=owner.CharacterId,target=target.ToString("N")},tx,token)>0)
                plan=new(state,new(command.OperationId,false,"buddy_same_account",state.Revision),[]);
            await WriteSocialState(s,tx,location.WorldId,state,plan.State,token);
            now=await NowAsync(s,tx,token);
            if(command.Action==SocialAction.Chat && plan.Receipt.Accepted)
            {
                var message=new SocialMessage(command.OperationId,command.OperationId,actor,players.Single(p=>p.CharacterId==actor).Name,command.ChatChannel,command.Text,state.Revision);
                foreach(var recipient in plan.ChatRecipients)
                    await ExecuteAsync(s,"INSERT INTO SocialOutbox(EventId,RecipientId,WorldId,Revision,MessageJson,CreatedAt) VALUES(@eventId,@recipient,@world,@revision,@json,@now)",
                        new{eventId=operation,recipient=recipient.ToString("N"),world=location.WorldId,revision=state.Revision,json=JsonSerializer.Serialize(message),now},tx,token);
            }
            else if(plan.Receipt.Accepted)
                await EmitSocialRefresh(s,tx,location.WorldId,command.OperationId,actor,players.Single(p=>p.CharacterId==actor).Name,plan.State.Revision,players.Select(p=>p.CharacterId).ToArray(),now,token);
            await ExecuteAsync(s,"INSERT INTO SocialOperations(OperationId,CharacterId,RequestHash,ResultJson,CreatedAt) VALUES(@operation,@actor,@hash,@json,@now)",
                new{operation,actor=owner.CharacterId,hash,json=JsonSerializer.Serialize(plan.Receipt),now},tx,token);
            await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,location,token);
            return plan.Receipt;
        },ct);
    }

    private static async Task EmitSocialRefresh(DbSession s,DbTransaction tx,int world,Guid eventId,Guid actor,string name,long revision,Guid[] recipients,long now,CancellationToken ct)
    {
        var message=new SocialMessage(eventId,eventId,actor,name,SocialChannel.World,"",revision,true);
        foreach(var recipient in recipients)
            await ExecuteAsync(s,"INSERT INTO SocialOutbox(EventId,RecipientId,WorldId,Revision,MessageJson,CreatedAt) VALUES(@eventId,@recipient,@world,@revision,@json,@now)",
                new{eventId=eventId.ToString("N"),recipient=recipient.ToString("N"),world,revision,json=JsonSerializer.Serialize(message),now},tx,ct);
    }

    private async Task CleanupDeletedSocial(DbSession s,DbTransaction tx,int world,string characterId,long now,CancellationToken ct)
    {
        var actor=Guid.Parse(characterId);var state=await ReadSocialState(s,tx,world,ct);
        var led=state.Parties.Where(p=>p.LeaderCharacterId==actor).Select(p=>p.PartyId).ToHashSet();
        var updated=state with
        {
            Revision=checked(state.Revision+1),
            Buddies=state.Buddies.Where(b=>b.A!=actor && b.B!=actor).ToArray(),
            Invitations=state.Invitations.Where(i=>i.FromCharacterId!=actor && i.ToCharacterId!=actor && !led.Contains(i.PartyId)).ToArray(),
            Parties=state.Parties.Where(p=>!led.Contains(p.PartyId)).Select(p=>p with{Members=p.Members.Where(id=>id!=actor).ToArray()}).ToArray()
        };
        await WriteSocialState(s,tx,world,state,updated,ct);
        var players=await ReadSocialPlayers(s,tx,world,now,ct);
        await EmitSocialRefresh(s,tx,world,Guid.NewGuid(),actor,players.Single(p=>p.CharacterId==actor).Name,updated.Revision,players.Where(p=>p.CharacterId!=actor).Select(p=>p.CharacterId).ToArray(),now,ct);
        await ExecuteAsync(s,"DELETE FROM SocialPresence WHERE CharacterId=@characterId",new{characterId},tx,ct);
        await ExecuteAsync(s,"DELETE FROM SocialOutbox WHERE RecipientId=@characterId",new{characterId},tx,ct);
    }

    public Task<SocialMessage[]> ReadSocialOutboxAsync(CombatOwner owner,CombatLocation location,CancellationToken ct=default)
    {
        owner=Normalize(owner);ValidateLocation(location);
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockCombatOwner(s,tx,now,owner,location,token);
            var rows=await ReadAsync(s,"SELECT MessageJson FROM SocialOutbox WHERE RecipientId=@id AND AcknowledgedAt IS NULL ORDER BY CreatedAt,EventId LIMIT 32",new{id=owner.CharacterId},tx,token);
            return rows.Select(r=>JsonSerializer.Deserialize<SocialMessage>(r.Text("MessageJson"))??throw new PersistenceException("social_message_invalid")).ToArray();
        },ct);
    }
    public Task AcknowledgeSocialAsync(CombatOwner owner,CombatLocation location,Guid eventId,CancellationToken ct=default)
    {
        owner=Normalize(owner);ValidateLocation(location);Require(eventId!=Guid.Empty,"social_event_invalid");
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockCombatOwner(s,tx,now,owner,location,token);
            await ExecuteAsync(s,"UPDATE SocialOutbox SET AcknowledgedAt=@now WHERE EventId=@eventId AND RecipientId=@id AND AcknowledgedAt IS NULL",new{now,eventId=eventId.ToString("N"),id=owner.CharacterId},tx,token);
            await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,location,token);return true;
        },ct);
    }
}
