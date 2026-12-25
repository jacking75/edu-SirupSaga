import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, 'artifacts', 'protocol-ts');
const fixtures = path.join(root, 'artifacts', 'protocol');
mkdirSync(output, { recursive: true });
execFileSync('dotnet', ['run', '--project', 'tools/SirupSaga.ProtocolTool', '--', 'selftest'], { cwd: root, stdio: 'inherit' });
execFileSync('dotnet', ['run', '--project', 'tools/SirupSaga.ProtocolTool', '--', 'fixture'], { cwd: root, stdio: 'inherit' });
execFileSync(process.execPath, [path.join(root, 'client/node_modules/typescript/bin/tsc'), '--target', 'ES2022', '--module', 'ES2022', '--moduleResolution', 'Bundler', '--strict', '--outDir', output,
  path.join(root, 'client/src/protocolSafety.ts'), ...['Ping', 'SnapshotChunk', 'MoveAck', 'MoveInput', 'CombatFull', 'AttackUse', 'InventoryFull', 'InventoryUse', 'NpcFull', 'NpcUse', 'NpcQuery', 'QuestFull', 'StorageFull', 'AbilityFull', 'AbilityUse', 'ActorEffectBatch', 'DropEventBatch', 'CharacterInfoView'].map(n => path.join(root, `client/src/generated/protocol/${n}.ts`))], { cwd: root, stdio: 'inherit' });
writeFileSync(path.join(output, 'package.json'), '{"type":"module"}\n');
const { Ping } = await import(pathToFileURL(path.join(output, 'generated/protocol/Ping.js')));
const { SnapshotChunk } = await import(pathToFileURL(path.join(output, 'generated/protocol/SnapshotChunk.js')));
const { MoveAck } = await import(pathToFileURL(path.join(output, 'generated/protocol/MoveAck.js')));
const { MoveInput } = await import(pathToFileURL(path.join(output, 'generated/protocol/MoveInput.js')));
const { CombatFull } = await import(pathToFileURL(path.join(output, 'generated/protocol/CombatFull.js')));
const { AttackUse } = await import(pathToFileURL(path.join(output, 'generated/protocol/AttackUse.js')));
const { InventoryFull } = await import(pathToFileURL(path.join(output, 'generated/protocol/InventoryFull.js')));
const { InventoryUse } = await import(pathToFileURL(path.join(output, 'generated/protocol/InventoryUse.js')));
const { decodePacket, encodePacket, PacketId } = await import(pathToFileURL(path.join(output, 'generated/protocol/PacketContract.js')));
const { decodeSafe, preflightBody: preflightRaw } = await import(pathToFileURL(path.join(output, 'protocolSafety.js')));
const arrayBuffer = bytes => bytes instanceof ArrayBuffer ? bytes : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
const preflightBody = (id, bytes) => preflightRaw(id, arrayBuffer(bytes));
for (const name of ['unicode', 'null', 'empty']) {
  const packet = decodePacket(arrayBuffer(readFileSync(path.join(fixtures, `${name}.csharp.bin`))));
  const dto = decodeSafe(PacketId.Ping, packet.body, Ping);
  assert.equal(dto.clientTime, 9223372036854775807n);
  assert.equal(dto.operationId, '01234567-89ab-cdef-0123-456789abcdef');
  assert.equal(packet.requestId, 18446744073709551615n);
  if (name === 'unicode') { assert.equal(dto.label, '한글 왕복 🧁'); assert.deepEqual(dto.samples, [-9223372036854775808n, -9007199254740993n, 0n, 9007199254740993n, 9223372036854775807n]); }
  if (name === 'null') { assert.equal(dto.label, null); assert.equal(dto.samples, null); }
  if (name === 'empty') { assert.equal(dto.label, ''); assert.deepEqual(dto.samples, []); }
  writeFileSync(path.join(fixtures, `${name}.typescript.bin`), encodePacket(packet.packetId, packet.sequence, packet.requestId, Ping.serialize(dto)));
}
const nullPacket = decodePacket(arrayBuffer(readFileSync(path.join(fixtures, 'null.csharp.bin'))));
const worldPacket = decodePacket(arrayBuffer(readFileSync(path.join(fixtures, 'world.csharp.bin'))));
const movementPacket = decodePacket(arrayBuffer(readFileSync(path.join(fixtures, 'movement.csharp.bin'))));
const movement = decodeSafe(PacketId.MoveAck, movementPacket.body, MoveAck);
assert.equal(movement.state.x, -65792);
assert.equal(movement.state.vx, -4096);
assert.equal(movement.state.climbingId, 'rope:한글');
assert.equal(movement.lastAcceptedInput, 9000000000000n);
assert.equal(movement.speedPercent,140);assert.equal(movement.jumpPercent,123);
assert.equal(movement.skillRevision,9007199254740993n);assert.equal(movement.effectRevision,9223372036854775807n);
assert.deepEqual({clientTick:movement.inputOrigin.clientTick,serverTick:movement.inputOrigin.serverTick},{clientTick:9000000000000n,serverTick:9007199254740993n});
writeFileSync(path.join(fixtures, 'movement.typescript.bin'), encodePacket(PacketId.MoveAck, 5, 0n, MoveAck.serialize(movement)));
for(const damage of [v=>v.inputOrigin.clientTick=-1n,v=>v.inputOrigin.clientTick=9000000000001n,v=>v.inputOrigin.serverTick=-1n]){
  const broken=decodeSafe(PacketId.MoveAck,movementPacket.body,MoveAck);damage(broken);
  assert.throws(()=>preflightBody(PacketId.MoveAck,MoveAck.serialize(broken)));
}
const noOrigin=decodeSafe(PacketId.MoveAck,movementPacket.body,MoveAck);noOrigin.inputOrigin=null;
assert.equal(decodeSafe(PacketId.MoveAck,arrayBuffer(MoveAck.serialize(noOrigin)),MoveAck).inputOrigin,null);
const wrongOriginCount=movementPacket.body.slice(0);new DataView(wrongOriginCount).setUint8(wrongOriginCount.byteLength-17,1);
assert.throws(()=>preflightBody(PacketId.MoveAck,wrongOriginCount));
assert.throws(()=>preflightBody(PacketId.MoveAck,movementPacket.body.slice(0,-1)));
movement.state = null;
assert.throws(() => preflightBody(PacketId.MoveAck, MoveAck.serialize(movement)));
const moveInput = new MoveInput(); Object.assign(moveInput, {inputSequence:1n,clientTick:0n,sessionGeneration:1n,ownerEpoch:1n,mapId:100000000,baselineId:1n,horizontal:2});
assert.throws(() => preflightBody(PacketId.MoveInput, MoveInput.serialize(moveInput)));
moveInput.horizontal=0; moveInput.inputSequence=9000000000001n;
assert.throws(() => preflightBody(PacketId.MoveInput, MoveInput.serialize(moveInput)));
moveInput.inputSequence=1n; moveInput.clientTick=-1n;
assert.throws(() => preflightBody(PacketId.MoveInput, MoveInput.serialize(moveInput)));
const world = decodeSafe(PacketId.SnapshotChunk, worldPacket.body, SnapshotChunk);
assert.equal(world.baselineId, 9223372036854775807n);
assert.equal(world.ownerEpoch, 9007199254740993n);
assert.equal(world.actors[0].x, -257);
assert.equal(world.actors[0].name, '한글 actor');
assert.equal(world.actors[0].appearance.revision,9007199254740993n);
assert.equal(world.actors[0].appearance.hair,31000);
assert.equal(world.actors[0].hp, 17);
assert.equal(world.actors[0].maxHp, 50);
assert.equal(world.actors[0].action, 'hit');
assert.deepEqual(world.actors[0].equipment.map(e=>[e.slot,e.itemId]),[[-11,1302000]]);
writeFileSync(path.join(fixtures, 'world.typescript.bin'), encodePacket(PacketId.SnapshotChunk, 4, 0n, SnapshotChunk.serialize(world)));
world.actors[0].generation = 0;
assert.throws(() => preflightBody(PacketId.SnapshotChunk, SnapshotChunk.serialize(world)));
world.actors = [null];
assert.throws(() => preflightBody(PacketId.SnapshotChunk, SnapshotChunk.serialize(world)));
world.actors = null;
assert.throws(() => preflightBody(PacketId.SnapshotChunk, SnapshotChunk.serialize(world)));
world.actors = decodeSafe(PacketId.SnapshotChunk, worldPacket.body, SnapshotChunk).actors;
world.chunkCount = 65;
assert.throws(() => preflightBody(PacketId.SnapshotChunk, SnapshotChunk.serialize(world)));
const combatPacket = decodePacket(arrayBuffer(readFileSync(path.join(fixtures, 'combat.csharp.bin'))));
const combat = decodeSafe(PacketId.CombatFull, combatPacket.body, CombatFull);
assert.equal(combat.reason, '획득 🧁');
assert.equal(combat.characterId, '01234567-89ab-cdef-0123-456789abcdef');
assert.equal(combat.stats.exp, 9223372036854775807n);
assert.equal(combat.stats.statsRevision, 9223372036854775807n);
assert.equal(combat.inventoryRevision,9007199254740993n);
assert.equal(combat.stats.strength, 32767);
assert.equal(combat.drops[0].ownerUntil, 9007199254740993n);
assert.equal(combat.drops[0].expiresAt, 9223372036854775807n);
assert.equal(combat.drops[0].x, -257);
writeFileSync(path.join(fixtures, 'combat.typescript.bin'), encodePacket(PacketId.CombatFull, 6, 0n, CombatFull.serialize(combat)));
const freshCombat = () => decodeSafe(PacketId.CombatFull, combatPacket.body, CombatFull);
const invalidCombat = freshCombat(); invalidCombat.stats = null;
assert.throws(() => preflightBody(PacketId.CombatFull, CombatFull.serialize(invalidCombat)));
const nullDrop = freshCombat(); nullDrop.drops = [null];
assert.throws(() => preflightBody(PacketId.CombatFull, CombatFull.serialize(nullDrop)));
const manyDrops = freshCombat(); manyDrops.drops = Array(129).fill(manyDrops.drops[0]);
assert.throws(() => preflightBody(PacketId.CombatFull, CombatFull.serialize(manyDrops)));
const manyChunks = freshCombat(); manyChunks.dropChunkCount = 65;
assert.throws(() => preflightBody(PacketId.CombatFull, CombatFull.serialize(manyChunks)));
const negativeHp = freshCombat(); negativeHp.stats.hp = -1;
assert.throws(() => preflightBody(PacketId.CombatFull, CombatFull.serialize(negativeHp)));
const negativeInventoryRevision=freshCombat();negativeInventoryRevision.inventoryRevision=-1n;
assert.throws(()=>preflightBody(PacketId.CombatFull,CombatFull.serialize(negativeInventoryRevision)));
const attack = new AttackUse(); Object.assign(attack, {attackId:'01234567-89ab-cdef-0123-456789abcdef',attackSequence:9000000000001n,targetSlot:1,targetGeneration:1,direction:1,kind:0,mapId:100000000,baselineId:1n,sessionGeneration:1n,ownerEpoch:1n});
assert.throws(() => preflightBody(PacketId.AttackUse, AttackUse.serialize(attack)));
attack.attackSequence = 1n; attack.kind = 2;
assert.throws(() => preflightBody(PacketId.AttackUse, AttackUse.serialize(attack)));
const inventoryPacket=decodePacket(arrayBuffer(readFileSync(path.join(fixtures,'inventory.csharp.bin'))));
const inventory=decodeSafe(PacketId.InventoryFull,inventoryPacket.body,InventoryFull);
assert.equal(inventory.revision,9223372036854775807n);assert.equal(inventory.items[0].expiresAt,9223372036854775807n);
assert.equal(inventory.items[0].stats.weaponAttack,32767);assert.equal(inventory.capacity.equipment,255);
writeFileSync(path.join(fixtures,'inventory.typescript.bin'),encodePacket(PacketId.InventoryFull,7,18446744073709551615n,InventoryFull.serialize(inventory)));
for(const damage of [v=>v.items[0].stats=null,v=>v.items=[null],v=>v.items=Array(129).fill(v.items[0]),v=>v.items[0].quantity=32768,
  v=>v.chunkCount=12,v=>v.totalItems=1311,v=>v.capacity.use=256]){
  const broken=decodeSafe(PacketId.InventoryFull,inventoryPacket.body,InventoryFull);damage(broken);
  assert.throws(()=>preflightBody(PacketId.InventoryFull,InventoryFull.serialize(broken)));
}
const use=new InventoryUse();Object.assign(use,{mapId:100000000,baselineId:1n,sessionGeneration:1n,ownerEpoch:1n});
use.intent={operationId:'01234567-89ab-cdef-0123-456789abcdef',expectedRevision:0n,action:7,instanceId:'01234567-89ab-cdef-0123-456789abcdef',targetSlot:0,quantity:0,targetInstanceId:'00000000-0000-0000-0000-000000000000',mesosAmount:0n};
assert.throws(()=>preflightBody(PacketId.InventoryUse,InventoryUse.serialize(use)));
use.intent.action=0;use.intent.quantity=-1;assert.throws(()=>preflightBody(PacketId.InventoryUse,InventoryUse.serialize(use)));
use.intent.quantity=1;use.intent.targetSlot=-21;assert.throws(()=>preflightBody(PacketId.InventoryUse,InventoryUse.serialize(use)));
const npcFixtures = {};
for (const [name,type] of [['npc','NpcFull'],['npc-null','NpcFull'],['npc-use','NpcUse'],['npc-query','NpcQuery'],['quests','QuestFull'],['storage','StorageFull']]) {
  const ctor=(await import(pathToFileURL(path.join(output,`generated/protocol/${type}.js`))))[type];
  const frame=decodePacket(arrayBuffer(readFileSync(path.join(fixtures,`${name}.csharp.bin`))));
  const value=decodeSafe(PacketId[type],frame.body,ctor);
  npcFixtures[name]={ctor,frame,value};
  writeFileSync(path.join(fixtures,`${name}.typescript.bin`),encodePacket(frame.packetId,frame.sequence,frame.requestId,ctor.serialize(value)));
}
assert.equal(npcFixtures.npc.value.appearance.revision,9007199254740993n);
assert.equal(npcFixtures.npc.value.conversation.stepId,9223372036854775807n);
assert.equal(npcFixtures.npc.value.view.markup.map(x=>x.text).join(''),'\uD55C'.repeat(1364)+'\uD83E\uDDEA\uB05D');
assert.equal(npcFixtures['npc-null'].value.conversation,null);
assert.equal(npcFixtures['npc-null'].value.view,null);
assert.equal(npcFixtures['npc-query'].value.openIntent,null);
assert.equal(npcFixtures['npc-use'].value.intent.text,'\uD55C\uAE00 \uB300\uD654 \uD83E\uDDEA');
assert.equal(npcFixtures.quests.value.chunkCount,1024);
assert.equal(npcFixtures.quests.value.quests[0].record,'\uD55C'.repeat(1365)+'a');
assert.equal(npcFixtures.storage.value.items[0].stats.strength,17);
assert.equal(npcFixtures.storage.value.items[0].expiresAt,9223372036854775807n);
for(const [name,damage] of [
  ['npc-use',v=>v.intent.action=19],['npc-use',v=>v.intent.expectedStepId=0n],['npc-use',v=>v.intent.number=2147483648n],['npc-use',v=>v.intent=null],
  ['npc',v=>v.appearance.gender=2],['npc',v=>v.view.markup[0].text='\uD55C'.repeat(1366)],
  ['quests',v=>v.chunkCount=1025],['quests',v=>v.totalQuests=4097],['quests',v=>v.quests[0].kills=[null]],
  ['quests',v=>v.quests=Array.from({length:8},()=>({questId:2,status:1,record:'',generation:1n,completedAt:0n,kills:Array.from({length:128},()=>({mobId:100100,count:0}))}))]
]) {
  const {ctor,frame}=npcFixtures[name];const broken=decodeSafe(frame.packetId,frame.body,ctor);damage(broken);
  assert.throws(()=>preflightBody(frame.packetId,ctor.serialize(broken)));
}
console.log('Protocol NPC PASS: appearance/revisions, Korean+emoji markup, nullable conversation/query, storage rolled stats, variable quest chunks and nested budget');
const abilityFixtures={};
for(const [name,type] of [['ability','AbilityFull'],['ability-use','AbilityUse']]){
  const { [type]:ctor }=await import(pathToFileURL(path.join(output,`generated/protocol/${type}.js`)));
  const frame=decodePacket(arrayBuffer(readFileSync(path.join(fixtures,`${name}.csharp.bin`))));
  const value=decodeSafe(frame.packetId,frame.body,ctor);abilityFixtures[name]={ctor,frame,value};
  writeFileSync(path.join(fixtures,`${name}.typescript.bin`),encodePacket(frame.packetId,9,18446744073709551615n,ctor.serialize(value)));
}
assert.equal(abilityFixtures.ability.value.operationId,'01234567-89ab-cdef-0123-456789abcdef');
assert.equal(abilityFixtures.ability.value.skillRevision,9223372036854775807n);
assert.equal(abilityFixtures.ability.value.buffs[0].bonuses.strength,-32767);
assert.equal(abilityFixtures.ability.value.buffs[0].shadowDamagePercent,1000);
assert.equal(abilityFixtures.ability.value.buffs[0].stackGroup,'하이퍼 바디 🧪');
for(const [name,damage] of [['ability',v=>v.skillRevision=-1n],['ability',v=>v.effectRevision=-1n],['ability',v=>v.inventoryRevision=-1n],
  ['ability',v=>v.chunkCount=65],['ability',v=>v.buffs=[null]],['ability',v=>v.buffs[0].bonuses.strength=-32768],
  ['ability',v=>v.buffs[0].recoveryPeriodMs=60001],['ability-use',v=>v.intent.expectedEffectRevision=-1n],
  ['ability-use',v=>v.intent.castSequence=9000000000001n],['ability-use',v=>v.intent.targets=[null]]]){
  const {ctor,frame}=abilityFixtures[name];const broken=decodeSafe(frame.packetId,frame.body,ctor);damage(broken);
  assert.throws(()=>preflightBody(frame.packetId,ctor.serialize(broken)));
}
for(const [name,type] of [['effects','ActorEffectBatch'],['drop-events','DropEventBatch'],['character-info','CharacterInfoView']]){
  const { [type]:ctor }=await import(pathToFileURL(path.join(output,`generated/protocol/${type}.js`)));
  const frame=decodePacket(arrayBuffer(readFileSync(path.join(fixtures,`${name}.csharp.bin`))));
  const value=decodeSafe(frame.packetId,frame.body,ctor);
  if(name==='effects'){assert.deepEqual(value.effects[0].targets[0].damages,[0,2147483647,17]);assert.equal(value.effects[0].targets[0].criticalMask,5);
    assert.deepEqual(value.effects[0].targets[1].damages,[]);assert.equal(value.effects[0].targets[1].miss,true);assert.equal(value.effects[0].serverTick,9223372036854775807n);}
  if(name==='drop-events'){assert.equal(value.events[0].fromX,-257);assert.equal(value.events[1].fromX,-2147483648);assert.equal(value.events[0].pickerSlot,2147483647);}
  if(name==='character-info'){assert.equal(value.name,'한글 캐릭터 🧁');assert.equal(value.fame,-30000);assert.deepEqual(value.equipment.map(e=>[e.slot,e.itemId]),[[-11,1302000],[-1,1002140]]);}
  writeFileSync(path.join(fixtures,`${name}.typescript.bin`),encodePacket(frame.packetId,10,0n,ctor.serialize(value)));
}
console.log('Protocol presentation TS PASS: ActorEffectBatch/DropEventBatch/CharacterInfoView decode and re-encode');
console.log('Protocol Ability PASS: four revisions, original operation, signed bonuses, typed buff clocks, hostile nested target and movement modifiers');
const badArray = nullPacket.body.slice(0); new DataView(badArray).setInt32(29, 2147483647, true);
assert.throws(() => preflightBody(PacketId.Ping, badArray), /상한/);
const badString = nullPacket.body.slice(0); new DataView(badString).setInt32(25, 2147483647, true);
assert.throws(() => preflightBody(PacketId.Ping, badString), /상한/);
const badCount = nullPacket.body.slice(0); new DataView(badCount).setUint8(0, 3);
assert.throws(() => preflightBody(PacketId.Ping, badCount), /필드/);
assert.throws(() => preflightBody(PacketId.Ping, nullPacket.body.slice(0, -1)), /길이/);
const trailing = new Uint8Array(nullPacket.body.byteLength + 1); trailing.set(new Uint8Array(nullPacket.body));
assert.throws(() => preflightBody(PacketId.Ping, trailing.buffer), /불필요/);
console.log('Protocol hostile TypeScript PASS: reader 전 거짓 배열/문자열 길이와 count/truncation/trailing 거절');
execFileSync('dotnet', ['run', '--project', 'tools/SirupSaga.ProtocolTool', '--', 'check-echo'], { cwd: root, stdio: 'inherit' });
