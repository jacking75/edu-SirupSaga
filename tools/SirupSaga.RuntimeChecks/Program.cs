using SirupSaga.GameNode;
using SirupSaga.Transport;
if(args.Contains("--structured-drops"))
{
    int contentIndex=Array.IndexOf(args,"--content");
    await StructuredDropChecks.RunAsync(contentIndex>=0?args[contentIndex+1]:".runtime/p16-npc-predicates-candidate-v12",args.Contains("--mysql"));return;
}
if(args.Contains("--transport-batch")){await TransportBatchChecks.RunAsync();return;}
if(args.Contains("--syrup-episode")){await SyrupEpisodeChecks.RunAsync();return;}
if(args.Contains("--movement")){await MovementChecks.RunAsync();return;}
if (args.Contains("--cashpet-db")) { await CashPetDbChecks.RunAsync(false); return; }
if (args.Contains("--cashpet-mysql")) { await CashPetDbChecks.RunAsync(true); return; }
if (args.Contains("--cashpet")) { await CashPetRuntimeChecks.RunAsync(); return; }
if (args.Contains("--ability-door-candidate")) { await DoorAbilityChecks.RunAsync(true); return; }
if (args.Contains("--ability-door")) { await DoorAbilityChecks.RunAsync(false); return; }
if (args.Contains("--economy")) { await EconomyChecks.RunAsync(); return; }
if (args.Contains("--ability-consumption-candidate")) { await ConsumptionAbilityChecks.RunAsync(true); return; }
if (args.Contains("--ability-consumption")) { await ConsumptionAbilityChecks.RunAsync(false); return; }
if (args.Contains("--ability-knockback-candidate")) { await ConsumptionAbilityChecks.KnockbackAsync(true); return; }
if (args.Contains("--ability-knockback")) { await ConsumptionAbilityChecks.KnockbackAsync(false); return; }
if (args.Contains("--ability-drain-candidate")) { await ConsumptionAbilityChecks.DrainAsync(true); return; }
if (args.Contains("--ability-drain")) { await ConsumptionAbilityChecks.DrainAsync(false); return; }
if (args.Contains("--ability-meso-up-candidate")) { await MesoAbilityChecks.RunAsync(true); return; }
if (args.Contains("--ability-meso-up")) { await MesoAbilityChecks.RunAsync(false); return; }
if (args.Contains("--ability-mp-eater-candidate")) { await MpEaterAbilityChecks.RunAsync(true); return; }
if (args.Contains("--ability-mp-eater")) { await MpEaterAbilityChecks.RunAsync(false); return; }
if (args.Contains("--ability-elements-candidate")) { await ElementAbilityChecks.RunAsync(true); return; }
if (args.Contains("--ability-elements")) { await ElementAbilityChecks.RunAsync(false); return; }
if (args.Contains("--ability-follow-candidate")) { await FollowAbilityChecks.RunAsync(true); return; }
if (args.Contains("--ability-follow")) { await FollowAbilityChecks.RunAsync(false); return; }
if (args.Contains("--ability-mortal-candidate")) { await MortalAbilityChecks.RunAsync(true); return; }
if (args.Contains("--ability-mortal")) { await MortalAbilityChecks.RunAsync(false); return; }
if (args.Contains("--ability-resistance-candidate")) { await ResistanceAbilityChecks.RunAsync(true); return; }
if (args.Contains("--ability-resistance")) { await ResistanceAbilityChecks.RunAsync(false); return; }
if (args.Contains("--ability-dragon-blood-candidate")) { await DragonBloodChecks.RunAsync(true); return; }
if (args.Contains("--ability-dragon-blood")) { await DragonBloodChecks.RunAsync(false); return; }
if (args.Contains("--ability-combo-candidate")) { await ComboAbilityChecks.RunAsync(true); return; }
if (args.Contains("--ability-combo")) { await ComboAbilityChecks.RunAsync(false); return; }
if (args.Contains("--ability-drops-candidate")) { await AbilityDropChecks.RunAsync(true); return; }
if (args.Contains("--ability-drops")) { await AbilityDropChecks.RunAsync(false); return; }
if (args.Contains("--ability-puppet-candidate")) { await PuppetAbilityChecks.RunAsync(true); return; }
if (args.Contains("--ability-puppet")) { await PuppetAbilityChecks.RunAsync(false); return; }
if (args.Contains("--ability-doom-candidate")) { await DoomAbilityChecks.RunAsync(true); return; }
if (args.Contains("--ability-doom")) { await DoomAbilityChecks.RunAsync(false); return; }
if (args.Contains("--ability-resurrection-candidate")) { await ResurrectionAbilityChecks.RunAsync(true); return; }
if (args.Contains("--ability-resurrection")) { await ResurrectionAbilityChecks.RunAsync(false); return; }
if (args.Contains("--ability-gm-candidate")) { await GmAbilityChecks.RunAsync(true); return; }
if (args.Contains("--ability-gm")) { await GmAbilityChecks.RunAsync(false); return; }
if (args.Contains("--ability-ailments")) { await AilmentAbilityChecks.RunAsync(); return; }
if (args.Contains("--ability-ailments-candidate")) { await AilmentAbilityChecks.RunAsync(true); return; }
if (args.Contains("--ability-passive")) { await PassiveAbilityChecks.RunAsync(); return; }
if (args.Contains("--ability-passive-candidate")) { await PassiveAbilityChecks.RunAsync(true); return; }
if (args.Contains("--ability-money")) { await ExtendedAbilityChecks.RunMoneyAsync(); return; }
if (args.Contains("--ability-extended")) { await ExtendedAbilityChecks.RunAsync(); return; }
if (args.Contains("--party")) { await PartyChecks.RunAsync(); return; }
if (args.Contains("--social")) { await SocialChecks.RunAsync(); return; }
if (args.Contains("--ability")) { await AbilityChecks.RunAsync(); return; }
if (args.Contains("--npc-chunks")) { NpcQuestChunkChecks.Run(); return; }
if (args.Contains("--npc")) { await NpcChecks.RunAsync(); NpcQuestChunkChecks.Run(); return; }
if (args.Contains("--inventory")) { Directory.CreateDirectory("artifacts/runtime-checks"); await InventoryChecks.RunAsync(); return; }
if (args.Contains("--expiry-combat")) { Directory.CreateDirectory("artifacts/runtime-checks"); await InventoryExpiryCombatChecks.RunAsync(); return; }

if (args.Contains("--presentation")) { await PresentationChecks.RunAsync(); return; }
if (args.Contains("--combat")) { Directory.CreateDirectory("artifacts/runtime-checks"); await CombatChecks.RunAsync(); return; }
if (args.Contains("--combat-retry")) { Directory.CreateDirectory("artifacts/runtime-checks"); await CombatChecks.RunRetryAsync(); return; }

// 실제 bridge를 사용한다. 완료 지연은 실제 파일 receipt를 읽는 작업의 gate다.
string artifact = Path.GetFullPath("artifacts/runtime-checks");
Directory.CreateDirectory(artifact);
var releaseFirst = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
var firstFinished = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
var releaseSecond = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
var secondFinished = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
var bridge = new IoCompletionBridge(2);
Guid session = Guid.NewGuid();
var firstContext = new IoContext(session, 1, 7, Guid.NewGuid());
var secondContext = new IoContext(session, 1, 7, Guid.NewGuid());
int applied = 0;
var acceptedReceipts = new List<string>();
void Ensure(bool condition, string description)
{
    if (!condition) throw new InvalidOperationException(description);
}
void Apply(IoCompletion completion)
{
    Ensure(FrameRuntime.CurrentPhase == LogicPhase.Admin, "완료는 Admin에서 적용해야 한다.");
    ++applied;
    Ensure(completion.Error is null, "파일 receipt 작업이 실패했다.");
    acceptedReceipts.Add((string)completion.Result!);
}
async Task<string> Receipt(string name, Task gate, TaskCompletionSource finished)
{
    await gate;
    string file = Path.Combine(artifact, name + ".txt");
    await File.WriteAllTextAsync(file, name);
    string result = await File.ReadAllTextAsync(file);
    finished.SetResult();
    return result;
}
try
{
    FrameRuntime.CurrentPhase = LogicPhase.Admin;
    Ensure(bridge.Begin(firstContext, () => Receipt("first", releaseFirst.Task, firstFinished), Apply), "첫 I/O 발행이 실패했다.");
    Ensure(bridge.Begin(secondContext, () => Receipt("second", releaseSecond.Task, secondFinished), Apply), "두 번째 I/O 발행이 실패했다.");
    bool thirdStarted = false;
    Ensure(!bridge.Begin(new(session, 1, 7, Guid.NewGuid()), () => { thirdStarted = true; return Task.FromResult("third"); }, Apply), "포화 상태에서 I/O를 발행했다.");
    Ensure(!thirdStarted, "포화 상태에서 외부 작업을 실행했다.");
    FrameRuntime.CurrentPhase = LogicPhase.Spatial;
    releaseSecond.SetResult();
    await secondFinished.Task.WaitAsync(TimeSpan.FromSeconds(3));
    // DrainWorkersAsync는 첫 번째 작업이 아직 gate에서 기다리므로 완료될 수 없다.
    Ensure(!bridge.DrainWorkersAsync().IsCompleted, "지연 중인 worker가 drain에서 누락됐다.");
    Ensure(applied == 0, "worker continuation이 게임 상태를 직접 적용했다.");
    FrameRuntime.CurrentPhase = LogicPhase.Admin;
    Ensure(!bridge.Begin(new(session, 1, 7, Guid.NewGuid()), () => Task.FromResult("third"), Apply), "완료가 소비되기 전에 slot이 반환됐다.");
    // worker ready publication까지 실제 worker를 기다리는 장벽을 사용한다.
    releaseFirst.SetResult();
    await firstFinished.Task.WaitAsync(TimeSpan.FromSeconds(3));
    await bridge.DrainWorkersAsync().WaitAsync(TimeSpan.FromSeconds(3));
    Ensure(applied == 0, "Admin 관찰 전에 완료가 적용됐다.");
    FrameRuntime.CurrentPhase = LogicPhase.Spatial;
    bool issueBlocked = false, applyBlocked = false;
    try { bridge.Begin(new(session, 1, 7, Guid.NewGuid()), () => Task.FromResult("wrong phase"), Apply); }
    catch (InvalidOperationException) { issueBlocked = true; }
    try { bridge.ApplyReady(); } catch (InvalidOperationException) { applyBlocked = true; }
    Ensure(issueBlocked && applyBlocked, "B에서 I/O 발행 또는 완료 적용이 허용됐다.");
    FrameRuntime.CurrentPhase = LogicPhase.Admin;
    bridge.ApplyReady();
    Ensure(applied == 2 && acceptedReceipts.Count == 2, "역순 완료에서 receipt가 유실됐다.");
    bridge.ApplyReady();
    Ensure(applied == 2, "receipt를 중복 적용했다.");
    Ensure(bridge.InFlight == 0, "완료 소비 후 slot을 반환하지 않았다.");
    Console.WriteLine("Runtime bridge PASS: 지연/역순 파일 receipt, slot 유지·포화 거절, 완료 유실/중복 방지, B 발행·적용 거절");
}
finally
{
    releaseFirst.TrySetResult(); releaseSecond.TrySetResult();
    FrameRuntime.CurrentPhase = LogicPhase.Admin;
    await bridge.DrainWorkersAsync();
    FrameRuntime.CurrentPhase = LogicPhase.Idle;
}
await NodeChecks.RunAsync();
await DelayedAuthenticationChecks.RunAsync();
await DelayedLeaveChecks.RunAsync();
await LeaseIsolationChecks.RunAsync();
await WorldChecks.RunAsync();
await MovementChecks.RunAsync();
await CombatChecks.RunAsync();
await PresentationChecks.RunAsync();
await InventoryChecks.RunAsync();
await InventoryExpiryCombatChecks.RunAsync();
await AbilityChecks.RunAsync();
NpcQuestChunkChecks.Run();
await NpcChecks.RunAsync();
var queue = new ByteQueue<byte[]>(4, 16, value => value.Length);
Ensure(queue.TryWrite(new byte[10]), "첫 송신 packet을 예약하지 못했다.");
await using (var consumer = queue.ReadAllAsync(CancellationToken.None).GetAsyncEnumerator())
{
    Ensure(await consumer.MoveNextAsync(), "첫 송신 packet을 꺼내지 못했다.");
    // consumer가 송신을 마칠 때까지 active packet의 예약이 남아야 한다.
    Ensure(!queue.TryWrite(new byte[7]), "대기 중인 송신 packet의 byte 예약을 조기 반환했다.");
}
Ensure(queue.TryWrite(new byte[16]), "송신 consumer 종료 후 byte 예약이 반환되지 않았다.");
queue.Complete();
Console.WriteLine("Runtime byte queue PASS: active 송신의 byte 예약 유지와 consumer 종료 후 회수");
