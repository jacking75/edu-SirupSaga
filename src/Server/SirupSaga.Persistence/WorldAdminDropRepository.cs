using System.Data.Common;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private static readonly string[] WorldDropTables=["CombatDrops","InventoryWorldDrops","AbilityWorldDrops","ReactorWorldDrops","AdminWorldDrops"];
    private async Task ApplyAdminDrops(DbSession s,DbTransaction tx,long now,CombatOwner owner,CombatLocation location,WorldAdminCommand command,string[] args,int x,int y,CancellationToken ct)
    {
        if(command.Name=="drop")
        {
            int[] ids=[1372010,1402005,1422013,1412021,1382016,1432030,1442002,1302023,1322045,1312015,1332027,1332026,1462017,1472033,1452020,1092029,1092025,0];var random=new StableInventoryRandom(command.OperationId,"world-admin-ground-drops");
            foreach(int template in ids)
            {
                var id=random.NewId();foreach(var table in WorldDropTables)Require(await ScalarAsync(s,$"SELECT COUNT(*) FROM {table} WHERE DropId=@id",new{id=id.ToString("N")},tx,ct)==0,"drop_identity_conflict");
                InventoryItem? item=template==0?null:Items.CreateItem(template,1,random.NewId(),_=>0) with{Stats=Items.Definition(template).Stats,Slot=1};
                await ExecuteAsync(s,"INSERT INTO AdminWorldDrops(DropId,SourceOperationId,OwnerCharacterId,WorldId,ChannelId,MapId,InstanceId,ItemId,IsMesos,Quantity,X,Y,OwnerUntil,ExpiresAt,ItemJson) VALUES(@id,@operation,@owner,@world,@channel,@map,@instance,@template,@mesos,@quantity,@x,@y,@now,@expires,@item)",new{id=id.ToString("N"),operation=command.OperationId.ToString("N"),owner=owner.CharacterId,world=location.WorldId,channel=location.ChannelId,map=location.MapId,instance=location.InstanceId.ToString("N"),template,mesos=template==0?1:0,quantity=template==0?1000:1,x,y,now,expires=now+120000,item=item is null?null:JsonSerializer.Serialize(item)},tx,ct);
            }
            return;
        }
        Guid removed=Guid.Empty;if(command.Name=="dropr")Require(args.Length==1&&Guid.TryParse(args[0],out removed)&&removed!=Guid.Empty,"admin_drop_invalid");
        int changed=0;
        foreach(var table in WorldDropTables)
            changed+=await ExecuteAsync(s,$"UPDATE {table} SET ExpiresAt=CASE WHEN ExpiresAt>@now THEN @now ELSE ExpiresAt END WHERE "+P14MapWhere+" AND PickedBy IS NULL"+(removed==Guid.Empty?"":" AND DropId=@drop"),new{world=location.WorldId,channel=location.ChannelId,map=location.MapId,instance=location.InstanceId.ToString("N"),now,drop=removed.ToString("N")},tx,ct);
        if(removed!=Guid.Empty)Require(changed==1,"admin_drop_missing");
    }
}
