using System.Data;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using MySqlConnector;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;
using SirupSaga.Transport;

internal static class StructuredDropChecks
{
    private sealed class Player(CharacterView character,ConsumedTicket admission,int status)
    {
        public readonly CharacterView Character=character;public readonly ConsumedTicket Admission=admission;
        public readonly int Status=status;public readonly Guid Session=Guid.NewGuid();public uint Sequence=1;
        public long Epoch,Baseline;
    }
    internal static async Task RunAsync(string contentRoot,bool mysql)
    {
        foreach(string mode in new[]{"Single","Graph"})await RunAsync(contentRoot,mysql,mode);
    }
    private static async Task RunAsync(string contentRoot,bool mysql,string mode)
    {
        contentRoot=Path.GetFullPath(contentRoot);
        var original=ContentCatalog.Load(contentRoot);var baseline=ItemRules.Load("content/rules/items.json");
        int newHat=original.Items.Definitions.First(item=>item.Category==1&&item.EquipSlots.Contains(-1)&&!baseline.ContainsDefinition(item.ItemId)).ItemId;
        const int mobId=1110100,questId=2065,questItem=4031146;
        Ensure(original.Combat.Drops(mobId).Any(drop=>drop.ItemId==questItem&&drop.QuestId==questId),"source-quest-row-missing");
        var cards=JsonNode.Parse(File.ReadAllText(Path.Combine(contentRoot,"evidence/structured-data-cards.json")))!;
        var sourceDrops=JsonNode.Parse(File.ReadAllText(Path.Combine(cards["sourceRoot"]!.GetValue<string>(),"drops.json")))!.AsObject();
        foreach(var sourceMob in sourceDrops)
        {
            var rows=System.Text.Json.JsonSerializer.Deserialize<MobDropRule[]>(sourceMob.Value!.ToJsonString(),ContentCatalog.JsonOptions)!;
            Ensure(original.Combat.Drops(int.Parse(sourceMob.Key)).SequenceEqual(rows),"source-drop-row-order-"+sourceMob.Key);
        }
        var recoveredRows=new Dictionary<int,MobDropRule>();
        foreach(int recoveredMob in new[]{6130101,6300005,8130100,8150000,8500002,8510000,8800002})
        {
            var card=cards["mobs"]!.AsArray().Single(node=>node!["mobId"]!.GetValue<int>()==recoveredMob)!;
            var previous=System.Text.Json.JsonSerializer.Deserialize<MobDropRule[]>(card["previousEntries"]!.ToJsonString(),ContentCatalog.JsonOptions)!;
            recoveredRows.Add(recoveredMob,original.Combat.Drops(recoveredMob).First(row=>!row.IsMesos&&row.QuestId==0&&!previous.Contains(row)));
        }
        string ownedRoot=Path.GetFullPath(Path.Combine("artifacts/runtime-checks","structured-drops-"+Guid.NewGuid().ToString("N")));
        Copy(contentRoot,ownedRoot);
        // 몬스터 HP·확률·배치는 predicate와 실제 TX를 분리해 확인하는 소유 fixture다.
        var combat=JsonNode.Parse(File.ReadAllText(Path.Combine(ownedRoot,"rules/combat.json")))!;
        var mob=combat["mobs"]!.AsArray().Single(node=>node!["mobId"]!.GetValue<int>()==mobId)!;
        mob["level"]=1;mob["maxHp"]=1;mob["exp"]=0;mob["physicalAttack"]=0;mob["physicalDefense"]=0;
        mob["provisional"]!["walkPixelsPerSecond"]=0;mob["provisional"]!["respawnMilliseconds"]=600_000;
        combat["testPolicy"]!["dropOwnerMilliseconds"]=1000;
        combat["drops"]!["mobs"]!.AsArray().Single(node=>node!["mobId"]!.GetValue<int>()==mobId)!["entries"]=new JsonArray(
            JsonNode.Parse($$"""{"isMesos":false,"itemId":{{questItem}},"min":0,"max":0,"questId":{{questId}},"chance":1000000}"""),
            JsonNode.Parse($$"""{"isMesos":false,"itemId":{{newHat}},"min":0,"max":0,"questId":0,"chance":1000000}"""));
        foreach(var recovered in recoveredRows)
        {
            var recoveredMob=combat["mobs"]!.AsArray().Single(node=>node!["mobId"]!.GetValue<int>()==recovered.Key)!;
            recoveredMob["level"]=1;recoveredMob["maxHp"]=1;recoveredMob["exp"]=0;recoveredMob["physicalAttack"]=0;recoveredMob["physicalDefense"]=0;recoveredMob["magicAttack"]=0;recoveredMob["avoidability"]=0;
            recoveredMob["provisional"]!["walkPixelsPerSecond"]=0;recoveredMob["provisional"]!["respawnMilliseconds"]=600_000;
            combat["drops"]!["mobs"]!.AsArray().Single(node=>node!["mobId"]!.GetValue<int>()==recovered.Key)!["entries"]=new JsonArray(
                JsonNode.Parse(System.Text.Json.JsonSerializer.Serialize(recovered.Value with{Chance=1_000_000},ContentCatalog.JsonOptions)));
        }
        File.WriteAllText(Path.Combine(ownedRoot,"rules/combat.json"),combat.ToJsonString());
        var preview=JsonNode.Parse(File.ReadAllText(Path.Combine(ownedRoot,"preview.json")))!;
        var map=preview["maps"]!.AsArray().Single(node=>node!["mapId"]!.GetValue<int>()==100000000)!;
        var spawns=map["spawns"]!.AsArray();foreach(var value in spawns.Where(node=>node!["contentId"]!.GetValue<string>().StartsWith("mob:",StringComparison.Ordinal)).ToArray())spawns.Remove(value);
        for(int index=0;index<3;index++)spawns.Add(JsonNode.Parse($$"""{"id":"quest-drop-{{index}}","contentId":"mob:{{mobId}}","x":{{100+index*200}},"y":300,"footholdId":1}"""));
        int recoveredIndex=0;foreach(int recoveredMob in recoveredRows.Keys)spawns.Add(JsonNode.Parse($$"""{"id":"recovered-drop-{{recoveredIndex}}","contentId":"mob:{{recoveredMob}}","x":{{80+60*recoveredIndex++}},"y":300,"footholdId":1}"""));
        File.WriteAllText(Path.Combine(ownedRoot,"preview.json"),preview.ToJsonString());
        var manifest=JsonNode.Parse(File.ReadAllText(Path.Combine(ownedRoot,"manifest.json")))!;
        foreach(var pack in manifest["packs"]!.AsArray())pack!["sha256"]=Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(File.ReadAllBytes(Path.Combine(ownedRoot,pack["path"]!.GetValue<string>()))));
        File.WriteAllText(Path.Combine(ownedRoot,"manifest.json"),manifest.ToJsonString());
        var content=ContentCatalog.Load(ownedRoot);var options=new DbOptions();MySqlConnection? admin=null;string database="";
        try
        {
            if(mysql)
            {
                string connection=Environment.GetEnvironmentVariable("SIRUP_MYSQL_CONNECTION")??throw new PersistenceException("connection_environment_missing");
                var builder=new MySqlConnectionStringBuilder(connection){Database="",UseAffectedRows=false};admin=new(builder.ConnectionString);await admin.OpenAsync();
                database="sirupsaga_structure_verify_"+Guid.NewGuid().ToString("N")[..16];await using(var create=admin.CreateCommand()){create.CommandText=$"CREATE DATABASE `{database}` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin";await create.ExecuteNonQueryAsync();}
                builder.Database=database;options.Provider=DbProviderKind.MySql;options.ConnectionString=builder.ConnectionString;
            }
            else options.ConnectionString="Data Source="+Path.Combine(ownedRoot,"game.sqlite");
            var sessions=PersistenceSetup.Create(options);var repository=new GameRepository(sessions,content.Items,content.Abilities);await repository.MigrateAsync();
            var players=new List<Player>();
            for(int status=0;status<3;status++)
            {
                string suffix=Guid.NewGuid().ToString("N")[..10],password=Guid.NewGuid().ToString("N");
                var account=await repository.RegisterAsync("qd"+suffix,password,true);_=await repository.LoginAsync(account.Username,password);
                var character=await repository.CreateCharacterAsync(account.AccountId,"qd"+suffix,1,new Appearance());
                await using(var session=await sessions.OpenAsync(CancellationToken.None))
                {
                    await using var command=session.Connection.CreateCommand();command.CommandText="INSERT INTO CharacterQuests(CharacterId,QuestId,Status,Record,Generation,CompletedAt) VALUES(@id,@quest,@status,'',1,@now)";
                    foreach(var pair in new(string,object)[]{("@id",Guid.Parse(character.CharacterId).ToString("N")),("@quest",questId),("@status",status),("@now",status==2?DateTimeOffset.UtcNow.ToUnixTimeMilliseconds():0L)}){var parameter=command.CreateParameter();parameter.ParameterName=pair.Item1;parameter.Value=pair.Item2;command.Parameters.Add(parameter);}
                    await command.ExecuteNonQueryAsync();
                    if(status==2)
                    {
                        command.Parameters.Clear();command.CommandText="DELETE FROM InventoryItems WHERE CharacterId=@id AND Category=1 AND Slot>0";
                        var owner=command.CreateParameter();owner.ParameterName="@id";owner.Value=Guid.Parse(character.CharacterId).ToString("N");command.Parameters.Add(owner);await command.ExecuteNonQueryAsync();
                        for(int slot=1;slot<=24;slot++)
                        {
                            var item=content.Items.CreateItem(newHat,1,Guid.NewGuid(),_=>0);
                            command.Parameters.Clear();command.CommandText="INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@instance,@id,@item,1,@slot,1,0,0,@upgrades,0,@stats)";
                            foreach(var pair in new(string,object)[]{("@instance",item.InstanceId.ToString("N")),("@id",Guid.Parse(character.CharacterId).ToString("N")),("@item",newHat),("@slot",slot),("@upgrades",item.UpgradeSlots),("@stats",System.Text.Json.JsonSerializer.Serialize(item.Stats))}){var parameter=command.CreateParameter();parameter.ParameterName=pair.Item1;parameter.Value=pair.Item2;command.Parameters.Add(parameter);}
                            await command.ExecuteNonQueryAsync();
                        }
                    }
                }
                var ticket=await repository.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);players.Add(new(character,await repository.ConsumeTicketAsync(ticket.Ticket,1),status));
            }
            using var runtime=new FrameRuntime(content,new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{["Frame:Mode"]=mode}).Build(),NullLogger<FrameRuntime>.Instance,repository);
            using var stop=new CancellationTokenSource();var peer=new NodePeer{Stop=stop};Guid gateway=Guid.NewGuid();
            using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(90));await using var outbound=peer.Outbound.ReadAllAsync(timeout.Token).GetAsyncEnumerator();
            var pending=new List<(Guid Session,object Body)>();var observed=new List<(Guid Session,object Body)>();
            void Input<T>(Player player,PacketId id,T body)=>Ensure(runtime.TryEnqueue(new(peer,new NodeEnvelope{SessionId=player.Session,GatewayId=gateway,SessionGeneration=9,
                CharacterId=Guid.Parse(player.Admission.CharacterId),AdmissionId=Guid.Parse(player.Admission.AdmissionId),WorldId=1,ChannelId=1,Packet=PacketCodec.Encode(id,player.Sequence++,0,body)})),"input-full");
            async Task<T> Wait<T>(Player player,Func<T,bool> predicate)where T:class
            {
                while(true){int index=pending.FindIndex(pair=>pair.Session==player.Session&&pair.Body is T typed&&predicate(typed));if(index>=0){var result=(T)pending[index].Body;pending.RemoveAt(index);return result;}
                    Ensure(await outbound.MoveNextAsync(),"outbound-ended");var envelope=outbound.Current;Ensure(envelope.Packet.Length>0,"socket-closed");foreach(var body in OutboundBodies.Unbatch(PacketCodec.Decode(envelope.Packet).Body)){pending.Add((envelope.SessionId,body));observed.Add((envelope.SessionId,body));}}
            }
            try
            {
                await runtime.StartAsync(CancellationToken.None);
                foreach(var player in players){Input(player,PacketId.Hello,new Hello{ProtocolHash=ProtocolContract.Hash,ContentHash=content.Hash});_=await Wait<HelloResult>(player,_=>true);
                    Input(player,PacketId.Authenticate,new Authenticate());var auth=await Wait<AuthResult>(player,_=>true);Ensure(auth.Accepted,"authenticate");player.Epoch=auth.OwnerEpoch;
                    var full=await Wait<CombatFull>(player,_=>true);player.Baseline=full.BaselineId;_=await Wait<QuestFull>(player,questPage=>questPage.Quests.Any(quest=>quest.QuestId==questId&&quest.Status==player.Status));}
                var targets=observed.Where(pair=>pair.Session==players[0].Session).Select(pair=>pair.Body).OfType<SnapshotChunk>().SelectMany(chunk=>chunk.Actors).Where(actor=>actor.Kind==3&&actor.ContentId=="mob:"+mobId).OrderBy(actor=>actor.X).ToArray();
                Ensure(targets.Length==3,"fixture-targets");
                long recoveryLastHitTick=0;
                foreach(var player in players)
                {
                    var target=targets[player.Status];Ensure(runtime.TryEnqueueWorldPosition(new(player.Session,9,player.Epoch,100000000,target.X-10,300)),"position");_=await Wait<MoveAck>(player,ack=>ack.State.X==(target.X-10)*256);
                    Guid attack=Guid.NewGuid();Input(player,PacketId.AttackUse,new AttackUse{AttackId=attack,AttackSequence=1,TargetSlot=target.Slot,TargetGeneration=target.Generation,Direction=1,Kind=0,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=9,OwnerEpoch=player.Epoch});
                    var hit=await Wait<AttackResult>(player,result=>result.AttackId==attack);Ensure(hit.Killed,"kill");if(player.Status==1)recoveryLastHitTick=hit.ServerTick;
                    var reward=await Wait<CombatFull>(player,full=>full.Reason=="kill"&&full.ServerTick>=hit.ServerTick);
                    var drops=reward.Drops.Where(drop=>drop.OwnerCharacterId==Guid.Parse(player.Character.CharacterId)).ToArray();
                    Ensure(drops.Count(drop=>drop.ItemId==questItem)==(player.Status==1?1:0),"quest-state-drop-predicate");Ensure(drops.Count(drop=>drop.ItemId==newHat)==1,"unknown-definition-drop");
                    foreach(var drop in drops)
                    {
                        Guid operation=Guid.NewGuid();var input=new DropPickup{OperationId=operation,DropId=drop.DropId,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=9,OwnerEpoch=player.Epoch};
                        Input(player,PacketId.DropPickup,input);var picked=await Wait<PickupResult>(player,result=>result.OperationId==operation&&result.Status!="Pending");
                        if(player.Status==2)
                        {
                            Ensure(!picked.Accepted&&picked.Status=="Rejected"&&picked.Code=="inventory_full","full-equipment-bag-rejection");
                            Ensure(await repository.FindDropPickupAsync(operation) is null,"full-bag-committed-receipt");
                            var fullBag=await repository.LoadAssetCharacterAsync(player.Character.CharacterId);Ensure(fullBag.Inventory.Revision==0&&fullBag.Inventory.Items.Count(item=>item.Category==1&&item.Slot>0)==24,"full-bag-partial-grant");
                            Ensure((await repository.LoadCombatDropsAsync(new(1,1,100000000,Guid.Empty))).Any(currentDrop=>currentDrop.DropId==drop.DropId&&currentDrop.PickedBy is null),"full-bag-consumed-drop");continue;
                        }
                        Ensure(picked.Accepted,"pickup-new-definition");
                        var asset=await repository.LoadAssetCharacterAsync(player.Character.CharacterId);long revision=asset.Inventory.Revision;int count=asset.Inventory.Items.Where(item=>item.ItemId==drop.ItemId).Sum(item=>item.Quantity);
                        Input(player,PacketId.DropPickup,input);_=await Wait<PickupResult>(player,result=>result.OperationId==operation&&result.Status=="Committed"&&result.ServerTick>picked.ServerTick);
                        Input(player,PacketId.PickupQuery,new PickupQuery{OperationId=operation,DropId=drop.DropId,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=9,OwnerEpoch=player.Epoch});_=await Wait<PickupResult>(player,result=>result.OperationId==operation&&result.Status=="Committed");
                        var current=await repository.LoadAssetCharacterAsync(player.Character.CharacterId);Ensure(current.Inventory.Revision==revision&&current.Inventory.Items.Where(item=>item.ItemId==drop.ItemId).Sum(item=>item.Quantity)==count,"duplicate-pickup-asset");
                    }
                    if(player.Status==1)
                    {
                        var before=await repository.LoadAssetCharacterAsync(player.Character.CharacterId);var hat=before.Inventory.Items.Single(item=>item.ItemId==newHat);
                        var intent=new InventoryIntent{OperationId=Guid.NewGuid(),ExpectedRevision=before.Inventory.Revision,Action=(int)InventoryAction.Equip,InstanceId=hat.InstanceId,TargetSlot=-1};
                        var use=new InventoryUse{Intent=intent,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=9,OwnerEpoch=player.Epoch};Input(player,PacketId.InventoryUse,use);
                        var installed=await Wait<InventoryResult>(player,result=>result.OperationId==intent.OperationId&&result.Status!="Pending");Ensure(installed.Accepted,"new-equipment-install");
                        var after=await repository.LoadAssetCharacterAsync(player.Character.CharacterId);Ensure(after.Inventory.Items.Single(item=>item.InstanceId==hat.InstanceId).Slot==-1,"new-equipment-slot");
                        Input(player,PacketId.InventoryUse,use);_=await Wait<InventoryResult>(player,result=>result.OperationId==intent.OperationId&&result.ServerTick>installed.ServerTick);
                        Input(player,PacketId.InventoryQuery,new InventoryQuery{Intent=intent,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=9,OwnerEpoch=player.Epoch});_=await Wait<InventoryResult>(player,result=>result.OperationId==intent.OperationId&&result.Status=="Committed");
                        var current=await repository.LoadAssetCharacterAsync(player.Character.CharacterId);Ensure(current.Inventory.Revision==after.Inventory.Revision&&current.Inventory.Items.Count(item=>item.InstanceId==hat.InstanceId)==1&&current.BaseState.Mp==after.BaseState.Mp&&current.BaseState.Mesos==after.BaseState.Mesos,"duplicate-equipment-assets");
                    }
                    Input(player,PacketId.AttackUse,new AttackUse{AttackId=attack,AttackSequence=1,TargetSlot=target.Slot,TargetGeneration=target.Generation,Direction=1,Kind=0,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=9,OwnerEpoch=player.Epoch});
                    var replay=await Wait<AttackResult>(player,result=>result.AttackId==attack);
                    Ensure(replay.ServerTick==hit.ServerTick&&replay.Damage==hit.Damage&&replay.KillRewardId==hit.KillRewardId,"duplicate-attack-receipt");
                }
                var recoveryPlayer=players[1];long attackSequence=1,lastHitTick=recoveryLastHitTick;
                foreach(var recovered in recoveredRows)
                {
                    var target=observed.Where(pair=>pair.Session==recoveryPlayer.Session).Select(pair=>pair.Body).OfType<SnapshotChunk>()
                        .SelectMany(chunk=>chunk.Actors).First(actor=>actor.Kind==3&&actor.ContentId=="mob:"+recovered.Key);
                    Ensure(runtime.TryEnqueueWorldPosition(new(recoveryPlayer.Session,9,recoveryPlayer.Epoch,100000000,target.X-10,300)),"recovered-position");
                    _=await Wait<MoveAck>(recoveryPlayer,ack=>ack.State.X==(target.X-10)*256&&ack.ServerTick>=lastHitTick+content.Combat.Policy.AttackCooldownTicks);
                    Guid attack=Guid.NewGuid();var intent=new AttackUse{AttackId=attack,AttackSequence=++attackSequence,TargetSlot=target.Slot,TargetGeneration=target.Generation,Direction=1,Kind=0,MapId=100000000,BaselineId=recoveryPlayer.Baseline,SessionGeneration=9,OwnerEpoch=recoveryPlayer.Epoch};
                    Input(recoveryPlayer,PacketId.AttackUse,intent);var hit=await Wait<AttackResult>(recoveryPlayer,result=>result.AttackId==attack);Ensure(hit.Killed,"recovered-kill-"+recovered.Key);lastHitTick=hit.ServerTick;
                    var reward=await Wait<CombatFull>(recoveryPlayer,page=>page.Reason=="kill"&&page.ServerTick>=hit.ServerTick);
                    var drop=reward.Drops.Single(value=>value.ItemId==recovered.Value.ItemId&&value.OwnerCharacterId==Guid.Parse(recoveryPlayer.Character.CharacterId));
                    Guid operation=Guid.NewGuid();var pickup=new DropPickup{OperationId=operation,DropId=drop.DropId,MapId=100000000,BaselineId=recoveryPlayer.Baseline,SessionGeneration=9,OwnerEpoch=recoveryPlayer.Epoch};
                    Input(recoveryPlayer,PacketId.DropPickup,pickup);Ensure((await Wait<PickupResult>(recoveryPlayer,result=>result.OperationId==operation&&result.Status!="Pending")).Accepted,"recovered-pickup-"+recovered.Key);
                    var asset=await repository.LoadAssetCharacterAsync(recoveryPlayer.Character.CharacterId);
                    Input(recoveryPlayer,PacketId.PickupQuery,new PickupQuery{OperationId=operation,DropId=drop.DropId,MapId=100000000,BaselineId=recoveryPlayer.Baseline,SessionGeneration=9,OwnerEpoch=recoveryPlayer.Epoch});
                    Ensure((await Wait<PickupResult>(recoveryPlayer,result=>result.OperationId==operation&&result.Status=="Committed")).Accepted,"recovered-query-"+recovered.Key);
                    Ensure((await repository.LoadAssetCharacterAsync(recoveryPlayer.Character.CharacterId)).Inventory.Revision==asset.Inventory.Revision,"recovered-query-grant-"+recovered.Key);
                    Input(recoveryPlayer,PacketId.AttackUse,intent);var replay=await Wait<AttackResult>(recoveryPlayer,result=>result.AttackId==attack);
                    Ensure(replay.ServerTick==hit.ServerTick&&replay.Damage==hit.Damage&&replay.KillRewardId==hit.KillRewardId,"recovered-attack-receipt-"+recovered.Key);
                }
                await using(var session=await sessions.OpenAsync(timeout.Token)){await using var count=session.Connection.CreateCommand();count.CommandText="SELECT COUNT(*) FROM CombatKills";Ensure(Convert.ToInt64(await count.ExecuteScalarAsync(timeout.Token))==10,"duplicate-kill-reward");}
                foreach(var player in players){Input(player,PacketId.LeaveWorld,new LeaveWorld());Ensure((await Wait<LeaveResult>(player,_=>true)).Saved,"final-save");}
                Ensure(runtime.Status.FatalError is null,"frame-fatal");
                Console.WriteLine($"Structured drop {sessions.Provider.Name}/{mode} PASS: 원본528개 전체행·7종 복원 drop 실제 kill/pickup·미진행/진행/완료 quest·신규 정의 착용·가방 정원 rollback·원래 ID 중복 자산0·최종 저장이다.");
            }
            finally{await runtime.StopAsync(CancellationToken.None);}
        }
        finally
        {
            if(admin is not null){if(database.StartsWith("sirupsaga_structure_verify_",StringComparison.Ordinal)&&database.Length=="sirupsaga_structure_verify_".Length+16&&admin.State==ConnectionState.Open){await using var drop=admin.CreateCommand();drop.CommandText=$"DROP DATABASE `{database}`";await drop.ExecuteNonQueryAsync();}await admin.DisposeAsync();}
        }
    }
    private static void Ensure(bool value,string code){if(!value)throw new InvalidOperationException("structured-drop-"+code);}
    private static void Copy(string source,string target){Directory.CreateDirectory(target);foreach(string file in Directory.GetFiles(source))File.Copy(file,Path.Combine(target,Path.GetFileName(file)));foreach(string child in Directory.GetDirectories(source))Copy(child,Path.Combine(target,Path.GetFileName(child)));}
}
