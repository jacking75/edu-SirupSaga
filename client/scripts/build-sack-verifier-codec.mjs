import {build} from 'esbuild';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';

const [clientRootArgument,outputArgument]=process.argv.slice(2);
if(!clientRootArgument||!outputArgument)throw new Error('clientRoot와 검증 script 출력 경로가 필요하다.');
const clientRoot=path.resolve(clientRootArgument),outputRoot=path.resolve(outputArgument);
const names=['InventoryUse','InventoryQuery','InventoryFull','InventoryDelta','InventoryResult','AbilityFull'];
const entry="export {decodePacket,ProtocolHash} from './PacketContract';\n"+names.map(name=>`export {${name}} from './${name}';`).join('\n');
const result=await build({stdin:{contents:entry,resolveDir:path.join(clientRoot,'src/generated/protocol'),loader:'ts'},bundle:true,
 format:'iife',globalName:'__sirupSackWireCodec',platform:'node',target:'es2022',write:false,legalComments:'none'});
await mkdir(outputRoot,{recursive:true});
const script=await readFile(new URL('verify-sacks.js',import.meta.url),'utf8');
if(!script.startsWith('async page => {'))throw new Error('검증 함수의 주입 위치가 다르다.');
await writeFile(path.join(outputRoot,'verify-sacks.js'),script.replace('async page => {',`async page => {\nconst __sirupSackCodecSource=${JSON.stringify(result.outputFiles[0].text)};\n`),'utf8');
for(const name of ['verify-sacks-prepare.js','verify-sacks-restart.js'])await writeFile(path.join(outputRoot,name),await readFile(new URL(name,import.meta.url),'utf8'),'utf8');
console.log('S5 정식 생성 serializer와 native WebSocket observer script 준비다.');
