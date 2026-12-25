using System.Data.Common;
using System.Security.Cryptography;
using System.Text.Json;
using Mmo.Data;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private static async Task LockP14World(DbSession s,DbTransaction tx,int world,CancellationToken ct)
    {
        await LockSocialWorld(s,tx,world,ct);
        Require(await ExecuteAsync(s,"UPDATE P14WorldState SET Revision=Revision WHERE WorldId=@world",new{world},tx,ct)==1,"world_settings_missing");
    }
    private static async Task<long> P14Revision(DbSession s,DbTransaction tx,int world,CancellationToken ct)
        =>await ScalarAsync(s,"SELECT Revision FROM P14WorldState WHERE WorldId=@world",new{world},tx,ct);
    private static async Task BumpP14(DbSession s,DbTransaction tx,int world,CancellationToken ct)
        =>await ExecuteAsync(s,"UPDATE P14WorldState SET Revision=Revision+1 WHERE WorldId=@world",new{world},tx,ct);
    private static async Task<T?> ReadP14Receipt<T>(DbSession s,DbTransaction tx,Guid operation,int world,string actor,string kind,string? hash,CancellationToken ct) where T:class
    {
        var rows=await ReadAsync(s,"SELECT WorldId,CharacterId,Kind,RequestHash,ResultJson FROM P14Operations WHERE OperationId=@id",new{id=operation.ToString("N")},tx,ct);
        if(rows.Count==0)return null;
        Require(rows[0].Int("WorldId")==world && rows[0].Text("CharacterId")==actor && rows[0].Text("Kind")==kind && (hash is null || rows[0].Text("RequestHash")==hash),"p14_payload_conflict");
        return JsonSerializer.Deserialize<T>(rows[0].Text("ResultJson"))??throw new PersistenceException("p14_receipt_invalid");
    }
    private static Task<int> WriteP14Receipt<T>(DbSession s,DbTransaction tx,Guid operation,int world,string actor,string kind,string hash,T receipt,long now,CancellationToken ct)
        =>ExecuteAsync(s,"INSERT INTO P14Operations(OperationId,WorldId,CharacterId,Kind,RequestHash,ResultJson,CreatedAt) VALUES(@id,@world,@actor,@kind,@hash,@json,@now)",new{id=operation.ToString("N"),world,actor,kind,hash,json=JsonSerializer.Serialize(receipt),now},tx,ct);
    private static async Task<RoomState[]> ReadRooms(DbSession s,DbTransaction? tx,int world,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT StateJson FROM MiniGameRooms WHERE WorldId=@world AND Closed=0",new{world},tx,ct);
        return rows.Select(r=>JsonSerializer.Deserialize<RoomState>(r.Text("StateJson"))??throw new PersistenceException("room_state_invalid")).ToArray();
    }
    private static async Task<MiniGameRecord> ReadGameRecord(DbSession s,DbTransaction tx,Guid character,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT Wins,Losses,Draws,Rating FROM MiniGameRecords WHERE CharacterId=@id",new{id=character.ToString("N")},tx,ct);
        return rows.Count==0?new(character,0,0,0,1000):new(character,rows[0].Int("Wins"),rows[0].Int("Losses"),rows[0].Int("Draws"),rows[0].Int("Rating"));
    }
    private static async Task SaveGameRecord(DbSession s,DbTransaction tx,MiniGameRecord record,CancellationToken ct)
    {
        var args=new{id=record.CharacterId.ToString("N"),wins=record.Wins,losses=record.Losses,draws=record.Draws,rating=record.Rating};
        if(await ExecuteAsync(s,"UPDATE MiniGameRecords SET Wins=@wins,Losses=@losses,Draws=@draws,Rating=@rating WHERE CharacterId=@id",args,tx,ct)==0)
            await ExecuteAsync(s,"INSERT INTO MiniGameRecords(CharacterId,Wins,Losses,Draws,Rating) VALUES(@id,@wins,@losses,@draws,@rating)",args,tx,ct);
    }
    private static async Task SaveRoomPlan(DbSession s,DbTransaction tx,RoomState before,RoomPlan plan,CancellationToken ct)
    {
        if(!plan.Receipt.Accepted)return;
        var state=plan.State;
        Require(await ExecuteAsync(s,"UPDATE MiniGameRooms SET Revision=@revision,Generation=@generation,Closed=@closed,StateJson=@json WHERE RoomId=@id AND Revision=@previous",new{id=state.RoomId.ToString("N"),revision=state.Revision,generation=state.Generation,closed=state.Closed?1:0,json=JsonSerializer.Serialize(state),previous=before.Revision},tx,ct)==1,"room_revision_conflict");
        if(plan.MatchEnded)
        {
            Require(before.Players.Length==2,"room_players_invalid");
            foreach(var member in before.Players.OrderBy(p=>p.CharacterId))
                Require(await ExecuteAsync(s,"UPDATE Characters SET Revision=Revision WHERE CharacterId=@id",new{id=member.CharacterId.ToString("N")},tx,ct)==1,"room_player_missing");
            var a=await ReadGameRecord(s,tx,before.Players[0].CharacterId,ct);var b=await ReadGameRecord(s,tx,before.Players[1].CharacterId,ct);
            var scores=GameRoomRules.Score(a,b,state.Winner,state.Draw);
            await SaveGameRecord(s,tx,scores.A,ct);await SaveGameRecord(s,tx,scores.B,ct);
        }
    }
    private async Task ReconcileRooms(DbSession s,DbTransaction tx,int world,long now,CancellationToken ct)
    {
        var rooms=await ReadRooms(s,tx,world,ct);
        var players=await ReadSocialPlayers(s,tx,world,now,ct,rooms.SelectMany(r=>r.Players.Select(p=>p.CharacterId).Concat(r.Observers)).Distinct().ToArray());
        foreach(var before in rooms)
        {
            var state=before;
            foreach(var seat in before.Players)
            {
                var live=players.SingleOrDefault(p=>p.CharacterId==seat.CharacterId);
                var epochs=await ReadAsync(s,"SELECT OwnerEpoch FROM CharacterLeases WHERE CharacterId=@id",new{id=seat.CharacterId.ToString("N")},tx,ct);
                if(live is {Online:true} && live.ChannelId==state.Location.ChannelId && live.MapId==state.Location.MapId && live.InstanceId==state.Location.InstanceId && epochs.Count==1 && epochs[0].Long("OwnerEpoch")==seat.OwnerEpoch)continue;
                if(!state.Players.Any(p=>p.CharacterId==seat.CharacterId) || state.Closed)continue;
                var command=new RoomCommand(Guid.NewGuid(),RoomAction.Disconnect,state.RoomId,state.Generation,state.Revision);
                var plan=GameRoomRules.Plan(state,seat.CharacterId,seat.Name,command,Guid.Empty);
                await SaveRoomPlan(s,tx,state,plan,ct);state=plan.State;await BumpP14(s,tx,world,ct);
            }
            foreach(var observer in state.Observers)
            {
                var live=players.SingleOrDefault(p=>p.CharacterId==observer);
                if(live is {Online:true} && live.ChannelId==state.Location.ChannelId && live.MapId==state.Location.MapId && live.InstanceId==state.Location.InstanceId)continue;
                var command=new RoomCommand(Guid.NewGuid(),RoomAction.Disconnect,state.RoomId,state.Generation,state.Revision);
                var plan=GameRoomRules.Plan(state,observer,"",command,Guid.Empty);
                await SaveRoomPlan(s,tx,state,plan,ct);state=plan.State;await BumpP14(s,tx,world,ct);
            }
        }
    }
    private static async Task<RoomProjection> ProjectRooms(DbSession s,DbTransaction tx,CombatOwner owner,CombatLocation location,CancellationToken ct)
    {
        var actor=Guid.Parse(owner.CharacterId);var rooms=await ReadRooms(s,tx,location.WorldId,ct);
        var visible=rooms.Where(r=>r.Location==location || r.Players.Any(p=>p.CharacterId==actor) || r.Observers.Contains(actor)).Select(GameRoomRules.Public).ToArray();
        var invites=rooms.Where(r=>r.Location==location && r.Invitees.Contains(actor)).Select(r=>new RoomInvitation(r.RoomId,r.Generation,r.Players[0].CharacterId,r.Players[0].Name,r.Title)).ToArray();
        return new(await P14Revision(s,tx,location.WorldId,ct),visible,invites,await ReadGameRecord(s,tx,actor,ct));
    }
    private static async Task<bool> RoomReconciliationNeeded(DbSession s,int world,long now,CancellationToken ct)
    {
        var rooms=await ReadRooms(s,null,world,ct);
        var players=await ReadSocialPlayers(s,null,world,now,ct,rooms.SelectMany(r=>r.Players.Select(p=>p.CharacterId).Concat(r.Observers)).Distinct().ToArray());
        foreach(var room in rooms)foreach(var seat in room.Players)
        {
            var live=players.SingleOrDefault(p=>p.CharacterId==seat.CharacterId);
            if(live is not{Online:true}||live.ChannelId!=room.Location.ChannelId||live.MapId!=room.Location.MapId||live.InstanceId!=room.Location.InstanceId)return true;
            var epochs=await ReadAsync(s,"SELECT OwnerEpoch FROM CharacterLeases WHERE CharacterId=@id",new{id=seat.CharacterId.ToString("N")},null,ct);
            if(epochs.Count!=1||epochs[0].Long("OwnerEpoch")!=seat.OwnerEpoch)return true;
        }
        foreach(var room in rooms)foreach(var observer in room.Observers)
        {
            var live=players.SingleOrDefault(p=>p.CharacterId==observer);
            if(live is not{Online:true}||live.ChannelId!=room.Location.ChannelId||live.MapId!=room.Location.MapId||live.InstanceId!=room.Location.InstanceId)return true;
        }
        return false;
    }
    public async Task<RoomProjection> LoadRoomsAsync(CombatOwner owner,CombatLocation location,CancellationToken ct=default)
    {
        owner=Normalize(owner);ValidateLocation(location);
        bool reconcile;
        await using(var peek=await sessions.OpenAsync(ct))reconcile=await RoomReconciliationNeeded(peek,location.WorldId,await NowAsync(peek,null,ct),ct);
        return await TransactionAsync(async(s,tx,now,token)=>
        {
            if(reconcile){await LockP14World(s,tx,location.WorldId,token);await ReconcileRooms(s,tx,location.WorldId,now,token);}
            else await LockP14ProjectionWorld(s,tx,location.WorldId,token);
            await LockCombatOwner(s,tx,now,owner,location,token);
            var result=await ProjectRooms(s,tx,owner,location,token);await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,location,token);return result;
        },ct);
    }
    public Task<RoomExecution?> QueryRoomOperationAsync(Guid operation,CombatOwner owner,CombatLocation location,CancellationToken ct=default)
    {
        owner=Normalize(owner);ValidateLocation(location);Require(operation!=Guid.Empty,"invalid_operation");
        return TransactionAsync<RoomExecution?>(async(s,tx,now,token)=>
        {
            await LockP14World(s,tx,location.WorldId,token);await LockCombatOwner(s,tx,now,owner,location,token);
            var receipt=await ReadP14Receipt<RoomOperationReceipt>(s,tx,operation,location.WorldId,owner.CharacterId,"room",null,token);
            if(receipt is null)return null;
            var current=await ProjectRooms(s,tx,owner,location,token);await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,location,token);
            return new(receipt,current,true);
        },ct);
    }
    public Task<RoomExecution> ExecuteRoomAsync(CombatOwner owner,CombatLocation location,RoomCommand command,CancellationToken ct=default)
    {
        owner=Normalize(owner);ValidateLocation(location);
        Require(command.OperationId!=Guid.Empty && Enum.IsDefined(command.Action) && Enum.IsDefined(command.Kind) && command.Password.Length<=32 && command.Title.Length<=64 && command.Text.Length<=256 && command.TargetName.Length<=24,"room_command_invalid");
        var actor=Guid.Parse(owner.CharacterId);string hash=CombatHash(new{actor,world=location.WorldId,command});
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockP14World(s,tx,location.WorldId,token);
            await ReconcileRooms(s,tx,location.WorldId,now,token);
            await LockCombatOwner(s,tx,now,owner,location,token);
            var receipt=await ReadP14Receipt<RoomOperationReceipt>(s,tx,command.OperationId,location.WorldId,owner.CharacterId,"room",hash,token);
            bool replayed=receipt is not null;
            if(receipt is null)
            {
                var rooms=await ReadRooms(s,tx,location.WorldId,token);
                var members=await ReadSocialPlayers(s,tx,location.WorldId,await NowAsync(s,tx,token),token);
                var self=members.Single(p=>p.CharacterId==actor);Require(self.Online && self.Hp>0,"room_actor_unavailable");
                var current=rooms.SingleOrDefault(r=>r.Players.Any(p=>p.CharacterId==actor) || r.Observers.Contains(actor));
                Guid target=command.TargetId;if(target==Guid.Empty && command.TargetName.Length>0)target=members.SingleOrDefault(p=>NameKey(p.Name)==NameKey(command.TargetName))?.CharacterId??Guid.Empty;
                if(command.Action==RoomAction.Create)
                {
                    Require(current is null && location.InstanceId==Guid.Empty,"room_already_member_or_event");
                    var state=GameRoomRules.Create(command,actor,self.Name,location,owner.OwnerEpoch);
                    await ExecuteAsync(s,"INSERT INTO MiniGameRooms(RoomId,WorldId,Revision,Generation,Closed,StateJson) VALUES(@id,@world,1,1,0,@json)",new{id=state.RoomId.ToString("N"),world=location.WorldId,json=JsonSerializer.Serialize(state)},tx,token);
                    receipt=new(command.OperationId,true,"ok",state.RoomId,1,1);await BumpP14(s,tx,location.WorldId,token);
                }
                else
                {
                    var rows=await ReadAsync(s,"SELECT StateJson FROM MiniGameRooms WHERE RoomId=@id AND WorldId=@world",new{id=command.RoomId.ToString("N"),world=location.WorldId},tx,token);
                    Require(rows.Count==1,"room_missing");var before=JsonSerializer.Deserialize<RoomState>(rows[0].Text("StateJson"))??throw new PersistenceException("room_state_invalid");
                    Require(before.Location==location,"room_location_mismatch");
                    if(command.Action is RoomAction.Join or RoomAction.Watch)Require(current is null,"room_already_member");
                    if(command.Action==RoomAction.Invite)Require(members.Any(p=>p.CharacterId==target && p.Online && p.ChannelId==location.ChannelId && p.MapId==location.MapId && p.InstanceId==location.InstanceId),"room_target_unavailable");
                    int[]? deck=null;
                    if(command.Action==RoomAction.Start && before.Kind==MiniGameKind.MatchCards)
                    {
                        int pairs=before.BoardType switch{0=>6,1=>10,2=>15,_=>throw new PersistenceException("room_board_invalid")};
                        deck=Enumerable.Range(0,pairs).SelectMany(i=>new[]{i,i}).ToArray();
                        RandomNumberGenerator.Shuffle(deck.AsSpan());
                    }
                    var plan=GameRoomRules.Plan(before,actor,self.Name,command,target,deck,owner.OwnerEpoch);
                    await SaveRoomPlan(s,tx,before,plan,token);receipt=plan.Receipt;if(receipt.Accepted)await BumpP14(s,tx,location.WorldId,token);
                }
                await WriteP14Receipt(s,tx,command.OperationId,location.WorldId,owner.CharacterId,"room",hash,receipt,await NowAsync(s,tx,token),token);
            }
            var projection=await ProjectRooms(s,tx,owner,location,token);await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,location,token);
            return new RoomExecution(receipt,projection,replayed);
        },ct);
    }
    public Task<bool> CloseP14MembershipAsync(Guid operation,CombatOwner owner,CombatLocation location,bool communication=true,CancellationToken ct=default)
    {
        owner=Normalize(owner);ValidateLocation(location);Require(operation!=Guid.Empty,"invalid_operation");
        var actor=Guid.Parse(owner.CharacterId);string hash=CombatHash(new{actor,world=location.WorldId,communication});
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockP14World(s,tx,location.WorldId,token);await LockCombatOwner(s,tx,now,owner,location,token);
            if(await ReadP14Receipt<RoomOperationReceipt>(s,tx,operation,location.WorldId,owner.CharacterId,"p14leave",hash,token) is not null)return true;
            bool changed=false;
            foreach(var before in await ReadRooms(s,tx,location.WorldId,token))
            {
                if(!before.Players.Any(p=>p.CharacterId==actor) && !before.Observers.Contains(actor))continue;
                var command=new RoomCommand(operation,RoomAction.Disconnect,before.RoomId,before.Generation,before.Revision);
                var plan=GameRoomRules.Plan(before,actor,"",command,Guid.Empty);await SaveRoomPlan(s,tx,before,plan,token);
                changed|=plan.State.Revision!=before.Revision;
            }
            if(communication)
                foreach(var before in await ReadCommunication(s,tx,location.WorldId,token))
                {
                    if(!before.Members.Contains(actor))continue;
                    var members=before.Members.Where(id=>id!=actor).ToArray();await SaveCommunication(s,tx,before,before with{Revision=before.Revision+1,Members=members,Closed=members.Length==0},token);
                    changed=true;
                }
            if(changed)await BumpP14(s,tx,location.WorldId,token);
            await WriteP14Receipt(s,tx,operation,location.WorldId,owner.CharacterId,"p14leave",hash,new RoomOperationReceipt(operation,true,"ok",Guid.Empty,0,0),await NowAsync(s,tx,token),token);
            await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,location,token);return true;
        },ct);
    }
}
