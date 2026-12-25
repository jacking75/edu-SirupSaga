import { build } from 'esbuild';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const [clientRootArgument, outputArgument] = process.argv.slice(2);
if (!clientRootArgument || !outputArgument) throw new Error('clientRoot와 검증 script 출력 경로가 필요하다.');
const clientRoot = path.resolve(clientRootArgument), outputRoot = path.resolve(outputArgument);
const names = ['MoveInput', 'TransferResult', 'EventUse', 'EventRequest', 'EventFull', 'EventResult'];
const entry = `export { decodePacket, ProtocolHash } from './PacketContract';\n` + names.map(name => `export { ${name} } from './${name}';`).join('\n');
// ProtocolTool이 생성한 실제 serializer를 사용한다. 검증용 수제 wire codec을 만들지 않는다.
const result = await build({ stdin: { contents: entry, resolveDir: path.join(clientRoot, 'src/generated/protocol'), loader: 'ts' }, bundle: true, format: 'iife', globalName: '__sirupEventWireCodec', platform: 'node', target: 'es2022', write: false, legalComments: 'none' });
await mkdir(outputRoot, { recursive: true });
for (const name of ['verify-event.js', 'verify-event-full.js']) {
  const script = await readFile(new URL(name, import.meta.url), 'utf8');
  if (!script.startsWith('async page => {')) throw new Error('검증 함수의 주입 위치가 다르다.');
  const declaration = `const __sirupCodecSource = ${JSON.stringify(result.outputFiles[0].text)};\n`;
  await writeFile(path.join(outputRoot, name), name === 'verify-event.js' ? script.replace('async page => {', `async page => {\n${declaration}\n`) : script, 'utf8');
}
console.log('정식 생성 이벤트 코덱과 native WebSocket 관찰 경로가 준비됐다.');
