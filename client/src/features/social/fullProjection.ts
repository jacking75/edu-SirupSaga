import { SocialFull } from "../../generated/protocol/SocialFull";

const empty = "00000000-0000-0000-0000-000000000000";
const stamp = (value: unknown): string => JSON.stringify(value, (_, item) => typeof item === "bigint" ? item.toString() : item);
const metadata = (item: SocialFull): unknown[] => [item.characterId, item.worldId, item.channelId, item.mapId, item.instanceId,
  item.baselineId, item.sessionGeneration, item.ownerEpoch, item.revision, item.chunkCount, item.buddyCapacity,
  item.partyId, item.leaderCharacterId, item.invitations, item.partyMembers];

// 한 binding 안에서도 새 snapshot의 일부를 이전 친구 목록에 섞지 않는다.
export class SocialFullProjection {
  private pending?: SocialFull;
  private readonly chunks = new Map<number, SocialFull>();
  private readonly retired = new Set<string>();
  private readonly retirementOrder: string[] = [];
  private installed?: SocialFull;
  private readonly installedChunks = new Map<number, SocialFull>();

  clear(): void { this.pending = undefined; this.installed = undefined; this.chunks.clear(); this.installedChunks.clear(); this.retired.clear(); this.retirementOrder.length = 0; }
  private retire(id: string): void {
    if (this.retired.has(id)) return;
    this.retired.add(id); this.retirementOrder.push(id);
    if (this.retirementOrder.length > 128) this.retired.delete(this.retirementOrder.shift()!);
  }
  accept(value: SocialFull): SocialFull | undefined {
    if (value.snapshotId === empty || !value.buddies || !value.invitations || !value.partyMembers ||
      value.buddies.length > 64 || value.invitations.length > 64 || value.partyMembers.length > 6 ||
      value.buddies.some(member => !member) || value.invitations.some(invitation => !invitation) || value.partyMembers.some(member => !member) ||
      !Number.isInteger(value.chunkIndex) || !Number.isInteger(value.chunkCount) || value.chunkCount < 1 || value.chunkCount > 4 || value.chunkIndex < 0 || value.chunkIndex >= value.chunkCount ||
      !Number.isInteger(value.buddyCapacity) || value.buddyCapacity < 20 || value.buddyCapacity > 255 ||
      value.chunkIndex + 1 < value.chunkCount && value.buddies.length !== 64 ||
      value.chunkCount > 1 && value.chunkIndex + 1 === value.chunkCount && value.buddies.length === 0)
      throw new Error("소셜 분할 상태 계약이 잘못되었다.");
    if (this.retired.has(value.snapshotId) || this.installed && value.revision < this.installed.revision) return;
    if (this.installed?.snapshotId === value.snapshotId) {
      const previous = this.installedChunks.get(value.chunkIndex);
      if (!previous || stamp(metadata(previous)) !== stamp(metadata(value)) || stamp(previous.buddies) !== stamp(value.buddies))
        throw new Error("설치한 소셜 snapshot의 중복 내용이 다르다.");
      return;
    }
    if (this.pending?.snapshotId !== value.snapshotId) {
      if (this.pending && value.revision < this.pending.revision || value.chunkIndex !== 0) return;
      if (this.pending) this.retire(this.pending.snapshotId);
      this.pending = value; this.chunks.clear();
    }
    const first = this.pending!;
    if (stamp(metadata(first)) !== stamp(metadata(value))) throw new Error("소셜 snapshot의 분할 기준이 다르다.");
    const duplicate = this.chunks.get(value.chunkIndex);
    if (duplicate) {
      if (stamp(duplicate.buddies) !== stamp(value.buddies)) throw new Error("소셜 중복 chunk 내용이 다르다.");
      return;
    }
    this.chunks.set(value.chunkIndex, value);
    if (this.chunks.size !== first.chunkCount) return;
    const buddies = Array.from({ length: first.chunkCount }, (_, index) => this.chunks.get(index)!).flatMap(chunk => chunk.buddies!);
    if (buddies.length > first.buddyCapacity || new Set(buddies.map(member => member!.characterId)).size !== buddies.length ||
      this.chunks.size !== Math.max(1, Math.ceil(buddies.length / 64))) throw new Error("친구 정원 또는 분할 수가 다르다.");
    if (this.installed) this.retire(this.installed.snapshotId);
    this.installedChunks.clear();
    for (const [index, chunk] of this.chunks) this.installedChunks.set(index, chunk);
    const installed = Object.assign(new SocialFull(), first, { buddies });
    this.installed = installed; this.pending = undefined; this.chunks.clear(); return installed;
  }
}
