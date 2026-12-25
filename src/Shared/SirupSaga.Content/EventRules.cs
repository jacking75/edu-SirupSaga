namespace SirupSaga.Content;

public enum PartyEventKind { Alley, ToyCastle, AbandonedMine, ShadowLordEasy }
public sealed record PartyEventMember(Guid CharacterId,int Level,int WorldId,int ChannelId,int MapId,Guid InstanceId);
public sealed record PartyEventFence(Guid EventId,long Generation,long Revision);
public sealed record PartyEventTimer(Guid EventId,long Generation,long Token);
public sealed record PartyEventState(Guid EventId,long Generation,PartyEventKind Kind,int WorldId,int ChannelId,
    Guid LeaderId,Guid[] Members,long Deadline,long TimerToken,long Revision,int[] ClearedMaps,bool BonusStarted,bool Finished);
public sealed record PartyEventExit(Guid CharacterId,int WorldId,int ChannelId,int MapId,int[] RemoveItemIds);
public sealed record PartyEventTransition(PartyEventState State,PartyEventExit[] Exits);

/// <summary>원본 event의 순수 전이 계약이다. 단계 퍼즐/자산 검증과 SQL 확정은 호출자가 수행한다.</summary>
public static class EventRules
{
    private sealed record Definition(int[] Maps,int[] Primary,int ExitMap,int BonusMap,int BonusExitMap,
        int MinMembers,int ExactMembers,int MinLevel,int MaxLevel,long Duration,int[] Cleanup);
    private static readonly Definition Alley=new(
        [103000800,103000801,103000802,103000803,103000804,103000805],
        [103000800,103000801,103000802,103000803,103000804],103000890,0,0,4,4,21,30,30*60_000,[4001007,4001008]);
    private static readonly Definition ToyCastle=new(
        [922010100,922010200,922010201,922010300,922010400,922010401,922010402,922010403,922010404,922010405,
         922010500,922010501,922010502,922010503,922010504,922010505,922010506,922010600,922010700,922010800,922010900,922011000,922011100],
        [922010100,922010200,922010300,922010400,922010500,922010600,922010700,922010800,922010900],
        922010000,922011000,922011100,3,0,35,50,60*60_000,[4001022,4001023]);
    private static readonly Definition AbandonedMine=new(
        [280010000,280010010,280010011,280010020,280010030,280010031,280010040,280010041,280010050,280010060,
         280010070,280010071,280010080,280010081,280010090,280010091,280010100,280010101,280010110,280010120,
         280010130,280010140,280010150,280011000,280011001,280011002,280011003,280011004,280011005,280011006],
        [],211042300,0,0,1,0,50,200,30*60_000,[4001016,4001015]);
    private static Definition Get(PartyEventKind kind)=>kind switch
    {PartyEventKind.Alley=>Alley,PartyEventKind.ToyCastle=>ToyCastle,PartyEventKind.AbandonedMine=>AbandonedMine,
        PartyEventKind.ShadowLordEasy=>new([BalrogEventRules.BattleMap],[BalrogEventRules.BattleMap],BalrogEventRules.EntryMap,0,0,1,0,65,200,30*60_000,[]),
        _=>throw new InvalidDataException("event_unknown")};
    private static void Require(bool condition,string code){if(!condition)throw new InvalidDataException(code);}
    public static int[] Maps(PartyEventKind kind)=>[..Get(kind).Maps];
    public static int EntryMap(PartyEventKind kind)=>Get(kind).Maps[0];

    public static PartyEventState Start(Guid eventId,long generation,PartyEventKind kind,Guid leaderId,
        IReadOnlyList<PartyEventMember> members,long now)
    {
        var definition=Get(kind);
        Require(eventId!=Guid.Empty && generation>0 && now>=0,"event_identity_invalid");
        Require(members.Count>=definition.MinMembers && members.Count<=6 &&
            (definition.ExactMembers==0 || members.Count==definition.ExactMembers),"event_party_size");
        Require(members.All(member=>member.CharacterId!=Guid.Empty) && members.Select(member=>member.CharacterId).Distinct().Count()==members.Count,"event_members_invalid");
        var leader=members.SingleOrDefault(member=>member.CharacterId==leaderId);
        Require(leader is not null,"event_leader_required");
        var location=leader!;
        Require(location.WorldId>0 && location.ChannelId>0 && location.MapId>0 && location.InstanceId==Guid.Empty &&
            members.All(member=>member.WorldId==location.WorldId && member.ChannelId==location.ChannelId && member.MapId==location.MapId && member.InstanceId==Guid.Empty),"event_party_location");
        // Zakum 원본 입장 NPC는 호출 leader의 레벨만 검사한다.
        Require(kind==PartyEventKind.AbandonedMine
            ?location.Level>=definition.MinLevel && location.Level<=200
            :members.All(member=>member.Level>=definition.MinLevel && member.Level<=definition.MaxLevel),"event_party_level");
        return new(eventId,generation,kind,location.WorldId,location.ChannelId,leaderId,
            members.Select(member=>member.CharacterId).Order().ToArray(),checked(now+definition.Duration),1,1,[],false,false);
    }
    private static void Validate(PartyEventState state,PartyEventFence fence,Guid characterId,long now)
    {
        Require(fence.EventId==state.EventId && fence.Generation==state.Generation,"event_generation_changed");
        Require(fence.Revision==state.Revision,"event_revision_changed");
        Require(!state.Finished && now>=0 && now<state.Deadline,"event_expired");
        Require(state.Members.Contains(characterId),"event_member_required");
    }
    public static PartyEventState Portal(PartyEventState state,PartyEventFence fence,Guid characterId,int sourceMap,int targetMap,long now)
    {
        Validate(state,fence,characterId,now);var definition=Get(state.Kind);
        Require(definition.Maps.Contains(sourceMap) && definition.Maps.Contains(targetMap),"event_map_invalid");
        bool permitted=state.Kind switch
        {
            PartyEventKind.Alley=>state.ClearedMaps.Contains(sourceMap),
            PartyEventKind.ToyCastle=>state.BonusStarted?targetMap==definition.BonusMap:
                targetMap==definition.BonusMap?state.ClearedMaps.Contains(922010900):
                    targetMap==922010600 || state.ClearedMaps.Contains(sourceMap) ||
                        Array.IndexOf(definition.Primary,sourceMap)<0 || Array.IndexOf(definition.Primary,targetMap)<0 ||
                        Array.IndexOf(definition.Primary,targetMap)<=Array.IndexOf(definition.Primary,sourceMap),
            PartyEventKind.AbandonedMine=>true,
            _=>false
        };
        Require(permitted,"event_portal_locked");
        return state.Kind==PartyEventKind.ToyCastle && targetMap==definition.BonusMap && !state.BonusStarted
            ?state with {BonusStarted=true,Deadline=checked(now+60_000),TimerToken=checked(state.TimerToken+1),Revision=checked(state.Revision+1)}
            :state;
    }
    // 원본 NPC 퍼즐·아이템 조건이 검증된 뒤에만 호출한다. 클라이언트 clear 요청으로 연결하지 않는다.
    public static PartyEventState ClearStage(PartyEventState state,PartyEventFence fence,Guid leaderId,int mapId,long now)
    {
        Validate(state,fence,leaderId,now);var definition=Get(state.Kind);
        Require(leaderId==state.LeaderId,"event_leader_required");
        Require(definition.Maps.Contains(mapId),"event_map_invalid");
        if(state.ClearedMaps.Contains(mapId))return state;
        return state with {ClearedMaps=[..state.ClearedMaps,mapId],Revision=checked(state.Revision+1)};
    }
    public static PartyEventTransition Timeout(PartyEventState state,PartyEventTimer timer,long now)
    {
        Require(timer.EventId==state.EventId && timer.Generation==state.Generation && timer.Token==state.TimerToken,"event_timer_changed");
        Require(now>=0,"event_time_invalid");
        if(state.Finished || now<state.Deadline)return new(state,[]);
        var definition=Get(state.Kind);
        int exit=state.BonusStarted?definition.BonusExitMap:definition.ExitMap;
        return new(state with {Finished=true,Members=[],Revision=checked(state.Revision+1)},Exits(state,state.Members,exit,definition));
    }
    public static PartyEventTransition Leave(PartyEventState state,PartyEventFence fence,Guid characterId)
    {
        Require(fence.EventId==state.EventId && fence.Generation==state.Generation,"event_generation_changed");
        Require(fence.Revision==state.Revision,"event_revision_changed");
        if(state.Finished || !state.Members.Contains(characterId))return new(state,[]);
        var definition=Get(state.Kind);var remaining=state.Members.Where(id=>id!=characterId).ToArray();
        bool finished=characterId==state.LeaderId || remaining.Length<(state.Kind is PartyEventKind.AbandonedMine or PartyEventKind.ShadowLordEasy?1:3);
        var affected=finished?state.Members:[characterId];
        return new(state with {Members=finished?[]:remaining,Finished=finished,Revision=checked(state.Revision+1)},Exits(state,affected,definition.ExitMap,definition));
    }
    public static PartyEventTransition LeaveBonus(PartyEventState state,PartyEventFence fence,Guid characterId)
    {
        Require(state.Kind==PartyEventKind.ToyCastle && state.BonusStarted,"event_bonus_required");
        var transition=Leave(state,fence,characterId);
        return transition with{Exits=transition.Exits.Select(exit=>exit with{MapId=221024500}).ToArray()};
    }
    private static PartyEventExit[] Exits(PartyEventState state,Guid[] members,int map,Definition definition)=>members
        .Select(id=>new PartyEventExit(id,state.WorldId,state.ChannelId,map,[..definition.Cleanup])).ToArray();
}
