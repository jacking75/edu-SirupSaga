using System.Data.Common;
using System.Text.Json;
using System.Security.Cryptography;
using System.Text;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed record WorldAdminEventStart(Guid OperationId,Guid EventId,Guid CharacterId,int WorldId,int ChannelId,int EntryMapId,int Kind,Guid PartyId,Guid[] Members,string Status,string Code,long ExpiresAt);
public sealed partial class GameRepository
{
    public static Guid WorldAdminEventId(Guid operation)=>new(SHA256.HashData(Encoding.UTF8.GetBytes(operation.ToString("N")+":gm-event"))[..16]);
    private static async Task<WorldAdminEventStart?> ReadAdminEventStart(DbSession s,DbTransaction tx,string character,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT * FROM WorldAdminEventStarts WHERE CharacterId=@character ORDER BY Revision DESC LIMIT 1",new{character},tx,ct);
        if(rows.Count==0)return null;var r=rows[0];return new(Guid.Parse(r.Text("OperationId")),Guid.Parse(r.Text("EventId")),Guid.Parse(r.Text("CharacterId")),r.Int("WorldId"),r.Int("ChannelId"),r.Int("EntryMapId"),r.Int("Kind"),Guid.Parse(r.Text("PartyId")),JsonSerializer.Deserialize<Guid[]>(r.Text("MembersJson"))!,r.Text("Status"),r.Text("Code"),r.Long("ExpiresAt"));
    }
    private async Task ValidateAdminEventStart(DbSession s,DbTransaction tx,long now,CombatOwner owner,CombatLocation location,int kind,CancellationToken ct)
    {
        int entry=kind switch{0=>103000000,1=>922010000,2=>211042300,_=>0};Require(location.MapId==entry&&location.InstanceId==Guid.Empty,"event_entry_invalid");
        var state=await ReadSocialState(s,tx,location.WorldId,ct);var party=state.Parties.SingleOrDefault(p=>p.LeaderCharacterId==Guid.Parse(owner.CharacterId));Require(party is not null,"event_leader_required");
        var players=await ReadSocialPlayers(s,tx,location.WorldId,now,ct,party!.Members);
        Require(players.Length==party.Members.Length&&players.All(p=>p.Online&&p.ChannelId==location.ChannelId&&p.MapId==location.MapId&&p.InstanceId==Guid.Empty),"event_party_location");
        try{_=EventRules.Start(Guid.NewGuid(),1,(PartyEventKind)kind,Guid.Parse(owner.CharacterId),players.Select(p=>new PartyEventMember(p.CharacterId,p.Level,location.WorldId,p.ChannelId,p.MapId,p.InstanceId)).ToArray(),now);}
        catch(InvalidDataException e){throw new PersistenceException(e.Message);}
        Require(await ScalarAsync(s,"SELECT COUNT(*) FROM WorldAdminEventStarts WHERE CharacterId=@character AND Status='Pending'",new{character=owner.CharacterId},tx,ct)==0,"admin_event_start_pending");
    }
    private async Task WriteAdminEventStart(DbSession s,DbTransaction tx,long now,CombatOwner owner,CombatLocation location,WorldAdminReceipt receipt,CancellationToken ct)
    {
        var effect=receipt.Effects.SingleOrDefault(e=>e.Kind=="eventStart");if(effect is null)return;
        var state=await ReadSocialState(s,tx,location.WorldId,ct);var party=state.Parties.Single(p=>p.LeaderCharacterId==Guid.Parse(owner.CharacterId));
        await ExecuteAsync(s,"INSERT INTO WorldAdminEventStarts(OperationId,EventId,CharacterId,WorldId,ChannelId,EntryMapId,Kind,PartyId,MembersJson,Revision,Status,Code,ExpiresAt,CreatedAt) VALUES(@operation,@eventId,@character,@world,@channel,@map,@kind,@party,@members,@revision,'Pending','event_start_queued',@expires,@now)",new{operation=receipt.OperationId.ToString("N"),eventId=WorldAdminEventId(receipt.OperationId).ToString("N"),character=owner.CharacterId,world=location.WorldId,channel=location.ChannelId,map=location.MapId,kind=effect.TemplateId,party=party.PartyId.ToString("N"),members=JsonSerializer.Serialize(party.Members.Order().ToArray()),revision=await P14Revision(s,tx,location.WorldId,ct),expires=now+30000,now},tx,ct);
    }
    private static async Task ValidateAdminEventRecovery(DbSession s,DbTransaction tx,long now,EventStartCommand command,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT * FROM WorldAdminEventStarts WHERE EventId=@id",new{id=command.EventId.ToString("N")},tx,ct);if(rows.Count==0)return;var r=rows[0];
        var members=JsonSerializer.Deserialize<Guid[]>(r.Text("MembersJson"))!;
        Require(r.Text("Status")=="Pending"&&r.Long("ExpiresAt")>now&&r.Int("WorldId")==command.Coordinator.WorldId&&r.Int("ChannelId")==command.InstanceOwner.Location.ChannelId&&r.Int("Kind")== (int)command.Kind&&r.Text("PartyId")==command.PartyId.ToString("N")&&members.Order().SequenceEqual(command.Members.Select(a=>Guid.Parse(a.Owner.CharacterId)).Order()),"admin_event_recovery_conflict");
    }
    public Task FailWorldAdminEventStartAsync(Guid operation,CombatOwner owner,CombatLocation location,string code,CancellationToken ct=default)
    {
        owner=Normalize(owner);ValidateLocation(location);Require(code.Length is>0 and<=80,"admin_event_code_invalid");
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockP14World(s,tx,location.WorldId,token);await LockCombatOwner(s,tx,now,owner,location,token);
            Require(await ScalarAsync(s,"SELECT COUNT(*) FROM PartyEvents e JOIN WorldAdminEventStarts a ON a.EventId=e.EventId WHERE a.OperationId=@operation",new{operation=operation.ToString("N")},tx,token)==0,"admin_event_already_started");
            var current=await ReadAdminEventStart(s,tx,owner.CharacterId,token);
            if(current is null||current.OperationId!=operation||current.Status!="Pending")return true;
            now=await NowAsync(s,tx,token);
            if(code=="admin_event_start_expired")Require(now>=current.ExpiresAt,"admin_event_not_expired");
            if(code=="admin_event_source_changed")Require(location.MapId!=current.EntryMapId||location.InstanceId!=Guid.Empty,"admin_event_source_unchanged");
            if(code=="admin_event_party_changed")
            {
                var social=await ReadSocialState(s,tx,location.WorldId,token);var party=social.Parties.SingleOrDefault(p=>p.PartyId==current.PartyId);
                Require(party is null||party.LeaderCharacterId!=current.CharacterId||!party.Members.Order().SequenceEqual(current.Members.Order()),"admin_event_party_unchanged");
            }
            await ExecuteAsync(s,"UPDATE WorldAdminEventStarts SET Status='Failed',Code=@code,CompletedAt=@now WHERE OperationId=@operation AND CharacterId=@character AND WorldId=@world AND ChannelId=@channel AND Status='Pending'",new{operation=operation.ToString("N"),character=owner.CharacterId,world=location.WorldId,channel=location.ChannelId,code,now},tx,token);
            await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,location,token);return true;
        },ct);
    }
}
