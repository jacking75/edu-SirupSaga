// 운영 content 후보 생성 공통 처리(CL32·CL33 적용 도구).
// 운영 content는 여러 후보 도구가 누적한 결과라 생성기를 다시 돌리지 않는다. 기존 pack을 보존한 채 바뀐 JSON만 다시 쓰고
// pack SHA·contentHash·preview를 갱신한다(apply-map-design.mjs와 같은 방식). 승격은 `apply-map-design.mjs --promote <후보>`다.
import { readFile, writeFile, cp, access } from 'node:fs/promises';
import { resolve, relative, isAbsolute } from 'node:path';
import { createHash } from 'node:crypto';

const encode = value => JSON.stringify(value, null, 2) + '\n';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const fail = message => { throw new Error(message); };

/** 명령행에서 `--content`·`--out`을 읽고 운영 content pack SHA를 확인한 뒤 읽기 함수를 돌려준다. */
export async function openContent(argv, defaultOut) {
  const args = [...argv];
  const option = name => { const index = args.indexOf(name); if (index < 0) return undefined; const value = args[index + 1]; args.splice(index, 2); return value; };
  const contentRoot = resolve(option('--content') ?? 'content');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '');
  const output = resolve(option('--out') ?? `${defaultOut}/${stamp}`);
  const child = relative(resolve('.runtime'), output);
  if (!child || child.startsWith('..') || isAbsolute(child)) fail('출력은 .runtime 아래 새 후보 경로여야 한다.');
  try { await access(output); fail('기존 후보를 덮어쓰지 않는다.'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const readJson = async path => JSON.parse(await readFile(resolve(contentRoot, path), 'utf8'));
  const manifest = await readJson('manifest.json');
  for (const pack of manifest.packs) if (sha(await readFile(resolve(contentRoot, pack.path))) !== pack.sha256) fail(`pack SHA 불일치: ${pack.path}`);
  return { contentRoot, output, manifest, readJson };
}

/** 운영 content를 후보로 복사하고 바뀐 pack을 쓴 뒤 SHA·contentHash·preview를 갱신한다. */
export async function writeCandidate({ contentRoot, output, manifest }, files, preview) {
  await cp(contentRoot, output, { recursive: true, force: false, errorOnExist: true });
  for (const [path, value] of Object.entries(files)) await writeFile(resolve(output, path), encode(value));
  for (const pack of manifest.packs.filter(pack => pack.path !== 'preview.json')) pack.sha256 = sha(await readFile(resolve(output, pack.path)));
  manifest.contentHash = sha(encode(manifest.packs.filter(pack => pack.path !== 'preview.json')));
  preview.contentHash = manifest.contentHash;
  await writeFile(resolve(output, 'preview.json'), encode(preview));
  manifest.packs.find(pack => pack.path === 'preview.json').sha256 = sha(encode(preview));
  await writeFile(resolve(output, 'manifest.json'), encode(manifest));
  return { output: relative(process.cwd(), output).replaceAll('\\', '/'), contentHash: manifest.contentHash };
}
