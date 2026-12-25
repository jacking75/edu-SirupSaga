import {build} from 'esbuild';
import path from 'node:path';

// DB·socket·브라우저를 사용하지 않는 로컬 규칙 검사다.
const source=`
import {SocialFullProjection} from './src/features/social/fullProjection';
import {SocialFull} from './src/generated/protocol/SocialFull';
import {SocialMemberView} from './src/generated/protocol/SocialMemberView';
const id=(value:number)=>'00000000-0000-0000-0000-'+String(value).padStart(12,'0');
const ensure=(value:unknown,code:string)=>{if(!value)throw new Error(code);};
const fails=(action:()=>unknown,code:string)=>{try{action();}catch{return;}throw new Error(code);};
function chunks(size:number,revision:bigint,snapshot:number,capacity=200):SocialFull[]{
  const members=Array.from({length:size},(_,index)=>Object.assign(new SocialMemberView(),{characterId:id(index+1),name:'friend'+index}));
  return Array.from({length:Math.max(1,Math.ceil(size/64))},(_,chunkIndex)=>Object.assign(new SocialFull(),{
    worldId:1,channelId:1,mapId:100000000,characterId:id(900),baselineId:1n,ownerEpoch:1n,sessionGeneration:1n,
    revision,snapshotId:id(snapshot),buddyCapacity:capacity,chunkIndex,chunkCount:Math.max(1,Math.ceil(size/64)),
    buddies:members.slice(chunkIndex*64,(chunkIndex+1)*64),invitations:[],partyMembers:[]}));
}
const roundtrip=(value:SocialFull)=>{const bytes=SocialFull.serialize(value);return SocialFull.deserialize(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength) as ArrayBuffer)!;};
const projection=new SocialFullProjection(),initial=chunks(200,1n,1000);
for(let index=0;index<3;index++)ensure(projection.accept(roundtrip(initial[index]))===undefined,'partial_200_never_installs');
ensure(projection.accept(roundtrip(initial[0]))===undefined,'identical_duplicate_has_no_install');
ensure(projection.accept(roundtrip(initial[3]))?.buddies?.length===200,'all_four_chunks_install_200');
ensure(projection.accept(roundtrip(initial[0]))===undefined,'installed_snapshot_replay_no_effect');
const installedConflict=roundtrip(initial[0]);installedConflict.buddies![0]!.name='changed';
fails(()=>projection.accept(installedConflict),'installed_snapshot_conflicting_duplicate_rejected');
projection.clear();const old=chunks(100,10n,1001),next=chunks(100,11n,1002);
ensure(projection.accept(old[0])===undefined,'old_partial');ensure(projection.accept(next[0])===undefined,'new_revision_replaces_partial');
ensure(projection.accept(old[1])===undefined,'old_revision_tail_dropped');ensure(projection.accept(next[1])?.revision===11n,'new_revision_own_members_only');
projection.clear();const before=chunks(100,20n,1003),after=chunks(100,20n,1004);
projection.accept(before[0]);projection.accept(after[0]);ensure(projection.accept(before[1])===undefined,'same_revision_old_snapshot_tail_dropped');
ensure(projection.accept(after[1])?.snapshotId===id(1004),'same_revision_new_snapshot_installs');
projection.clear();const duplicate=chunks(100,30n,1005);projection.accept(duplicate[0]);
const corrupt=roundtrip(duplicate[0]);corrupt.buddies![0]!.name='changed';fails(()=>projection.accept(corrupt),'contradictory_duplicate_rejected');
projection.clear();const repeated=chunks(100,31n,1006);repeated[1].buddies![0]=repeated[0].buddies![0];projection.accept(repeated[0]);
fails(()=>projection.accept(repeated[1]),'cross_chunk_duplicate_member_rejected');
projection.clear();const mismatch=chunks(100,32n,1007);projection.accept(mismatch[0]);mismatch[1].ownerEpoch=2n;
fails(()=>projection.accept(mismatch[1]),'mixed_owner_chunks_rejected');
projection.clear();const rebound=chunks(0,0n,1008,20)[0];rebound.baselineId=2n;rebound.ownerEpoch=3n;
ensure(projection.accept(rebound)?.buddies?.length===0,'binding_clear_allows_new_empty_snapshot');
projection.clear();const legacy=chunks(255,33n,1009,255);let installed:SocialFull|undefined;
for(const chunk of legacy)installed=projection.accept(roundtrip(chunk));ensure(installed?.buddies?.length===255,'legacy_capacity_preserved_four_chunks');
console.log('Social chunk local rules + generated codec PASS (no DB/socket/browser)');
`;
const result=await build({stdin:{contents:source,resolveDir:path.resolve('client'),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,target:'es2022'});
try{await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));}
catch(error){console.error('Social chunk local FAIL: '+error.message);process.exitCode=1;}
