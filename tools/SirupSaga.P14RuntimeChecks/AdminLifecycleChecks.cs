using System.Security.Cryptography;
using System.Text;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static partial class Checks
{
    static async Task AdminLifecycle(GameRepository repo,IDbSessionFactory sessions,ContentCatalog content,Services services,Player gm,Player member,Player third,Player fourth)
    {
        WorldAdminIntent Intent(string name,string args="")=>new(){OperationId=Guid.NewGuid(),Name=name,Arguments=args};
        async Task<WorldAdminResult> Admin(WorldAdminIntent intent,bool read=false)
        {
            await Task.Delay(160);await gm.Send(PacketId.WorldAdminUse,new WorldAdminUse{Intent=intent,ReadOnly=read,MapId=gm.Map.MapId,BaselineId=gm.Map.BaselineId,OwnerEpoch=gm.Map.OwnerEpoch,SessionGeneration=gm.Auth.SessionGeneration});
            return await gm.Wait<WorldAdminResult>(r=>r.OperationId==intent.OperationId&&r.Code!="Pending");
        }
        async Task Adopt(Player p,Func<TransferResult,bool> match)
        {
            var transfer=await p.Wait<TransferResult>(r=>r.State=="Activated"&&match(r));p.Map=await p.Wait<MapEnter>(f=>f.OwnerEpoch==transfer.OwnerEpoch&&f.BaselineId==transfer.BaselineId);p.Auth.OwnerEpoch=transfer.OwnerEpoch;p.Auth.SessionGeneration=transfer.SessionGeneration;p.Auth.AdmissionId=transfer.AdmissionId;
            await p.Wait<InventoryFull>(f=>f.OwnerEpoch==p.Map.OwnerEpoch&&f.BaselineId==p.Map.BaselineId);await p.Wait<AbilityFull>(f=>f.OwnerEpoch==p.Map.OwnerEpoch&&f.BaselineId==p.Map.BaselineId);
        }
        await gm.Wait<WorldAdminFull>(f=>f.Authorized);var topology=await services.Topology(6503);var create=Intent("createInstance");Check((await Admin(create)).Accepted,"instance_create_native");
        long initial=gm.Map.OwnerEpoch;var enter=Intent("changeInstance",create.OperationId.ToString());await Task.Delay(160);await gm.Send(PacketId.WorldAdminUse,new WorldAdminUse{Intent=enter,MapId=gm.Map.MapId,BaselineId=gm.Map.BaselineId,OwnerEpoch=gm.Map.OwnerEpoch,SessionGeneration=gm.Auth.SessionGeneration});
        await Adopt(gm,r=>r.TransferId==enter.OperationId&&r.InstanceId==create.OperationId);Check(gm.Map.ChannelId==1&&gm.Map.OwnerEpoch>initial,"instance_same_channel_new_owner");
        // 이동을 일으킨 요청의 결과는 출발 노드가 그 틱에 보낸다. 먼저 받아 두지 않으면 아래 조회가 이 결과를 읽는다.
        Check((await gm.Wait<WorldAdminResult>(r=>r.OperationId==enter.OperationId&&r.Code!="Pending")).Accepted,"instance_enter_result_delivered");
        Check(await Sql(sessions,"SELECT COUNT(*) FROM CharacterRoutes WHERE CharacterId=@id AND InstanceId=@instance",new{id=Guid.Parse(gm.Character.CharacterId).ToString("N"),instance=create.OperationId.ToString("N")},true)==1,"instance_sql_route");
        Check(await Sql(sessions,"SELECT SUM(Active+Pending) FROM Channels",scalar:true)==4,"instance_channel_counter_unchanged");
        Check((await Admin(enter,true)).Replayed,"instance_original_query_no_rewarp");initial=gm.Map.OwnerEpoch;var exit=Intent("changeInstance",Guid.Empty.ToString());await Task.Delay(160);/* 운영 명령은 100ms 간격 제한이 있다 */await gm.Send(PacketId.WorldAdminUse,new WorldAdminUse{Intent=exit,MapId=gm.Map.MapId,BaselineId=gm.Map.BaselineId,OwnerEpoch=gm.Map.OwnerEpoch,SessionGeneration=gm.Auth.SessionGeneration});
        await Adopt(gm,r=>r.TransferId==exit.OperationId&&r.InstanceId==Guid.Empty);await gm.Wait<WorldAdminFull>(f=>f.OwnerEpoch==gm.Map.OwnerEpoch&&f.Authorized);
        Check((await Admin(Intent("deleteInstance",create.OperationId.ToString()))).Accepted,"instance_delete_native");await Eventually(async()=>await Sql(sessions,"SELECT COUNT(*) FROM MapLeases WHERE InstanceId=@id AND LeaseUntil>0",new{id=create.OperationId.ToString("N")},true)==0&&await services.Topology(6503)==topology,"instance_deleted_sql_and_topology_restored");
        Console.WriteLine("P14 actual GM GUID create/change/query/normal exit/delete SQL fencing and resource restoration PASS");
        Guid channel=Guid.NewGuid();await fourth.Send(PacketId.TransferUse,new TransferUse{TransferId=channel,TargetChannelId=1,TargetMapId=103000000,MapId=fourth.Map.MapId,BaselineId=fourth.Map.BaselineId,OwnerEpoch=fourth.Map.OwnerEpoch,SessionGeneration=fourth.Auth.SessionGeneration});await Adopt(fourth,r=>r.TransferId==channel&&r.ChannelId==1);
        long revision=0;
        async Task RefreshSocial(Player p)
        {await p.Send(PacketId.SocialRequest,new SocialRequest{MapId=p.Map.MapId,BaselineId=p.Map.BaselineId,OwnerEpoch=p.Map.OwnerEpoch,SessionGeneration=p.Auth.SessionGeneration});p.Social=await p.Wait<SocialFull>(f=>f.OwnerEpoch==p.Map.OwnerEpoch&&f.BaselineId==p.Map.BaselineId&&f.Revision>=revision);}
        async Task<Guid> Social(Player p,int action,Player? target=null,Guid invite=default)
        {await RefreshSocial(p);var id=Guid.NewGuid();await p.Send(PacketId.SocialUse,p.Use(new SocialIntent{OperationId=id,Action=action,TargetName=target?.Character.Name??"",InvitationId=invite,ExpectedRevision=p.Social.Revision}));var reply=await p.Wait<SocialResult>(r=>r.OperationId==id&&r.Code!="Pending");Check(reply.Accepted,"event_party_"+reply.Code);revision=reply.Revision;return id;}
        await Social(gm,4);foreach(var p in new[]{member,third,fourth}){var invite=await Social(gm,5,p);await Social(p,6,invite:invite);}
        foreach(var p in new[]{gm,member,third,fourth}){await RefreshSocial(p);Check(p.Social.PartyMembers.Length==4,"event_party_members_four");}
        var start=Intent("eventStart","kerning");Check((await Admin(start)).Accepted,"gm_event_start_queued");var eventId=new Guid(SHA256.HashData(Encoding.UTF8.GetBytes(start.OperationId.ToString("N")+":gm-event"))[..16]);
        foreach(var p in new[]{gm,member,third,fourth}){await Adopt(p,r=>r.InstanceId==eventId&&r.MapId==103000800);Check(p.Map.ChannelId==1,"gm_event_selected_channel_preserved");}
        var full=await gm.Wait<EventFull>(f=>f.EventId==eventId&&f.Status=="Active"&&f.OwnerEpoch==gm.Map.OwnerEpoch);Check(full.Participants.Length==4,"gm_event_actual_full_four");
        Check(await Sql(sessions,"SELECT COUNT(*) FROM MapLeases WHERE InstanceId=@id AND LeaseUntil>0",new{id=eventId.ToString("N")},true)==EventRules.Maps(PartyEventKind.Alley).Length,"gm_event_all_pinned_maps");
        await gm.Wait<WorldAdminFull>(f=>f.OwnerEpoch==gm.Map.OwnerEpoch&&f.Authorized);Check((await Admin(start,true)).Replayed,"gm_event_original_query_no_entry");
        var leave=Guid.NewGuid();await gm.Send(PacketId.EventUse,new EventUse{Intent=new(){OperationId=leave,Action=3,Kind=0,EventId=eventId,InstanceGeneration=full.InstanceGeneration,StageRevision=full.StageRevision},MapId=gm.Map.MapId,BaselineId=gm.Map.BaselineId,OwnerEpoch=gm.Map.OwnerEpoch,SessionGeneration=gm.Auth.SessionGeneration});
        foreach(var p in new[]{gm,member,third,fourth})await Adopt(p,r=>r.InstanceId==Guid.Empty&&r.MapId==103000890);
        await Eventually(async()=>await Sql(sessions,"SELECT COUNT(*) FROM PartyEventExits WHERE EventId=@id AND Acknowledged=1",new{id=eventId.ToString("N")},true)==4&&await Sql(sessions,"SELECT COUNT(*) FROM MapLeases WHERE InstanceId=@id AND LeaseUntil>0",new{id=eventId.ToString("N")},true)==0,"gm_event_all_exit_ack_and_unpin");
        Check(await Sql(sessions,"SELECT SUM(Active+Pending) FROM Channels",scalar:true)==4,"gm_event_channel_counter_unchanged");
        Console.WriteLine("P14 actual GM eventStart/4 members/same WS/native EventFull/pinned maps/original query/leader leave/exit ack/resource retirement PASS");
        async Task Eventually(Func<Task<bool>> predicate,string code){for(int i=0;i<200;i++){if(await predicate())return;await Task.Delay(100);}Check(false,code);}
    }
}
