import type { AppearanceOptionSet, ChannelView, CharacterView, TicketResult, WorldView } from "../../../generated/api";
import type { AccountForm, ApiClient, CharacterCreateForm } from "../../net/ApiClient";
import { StoreBase } from "../Store";

export interface RecoveryTransfer { id: string; characterId: string; worldId: number; channelId: number }
export interface SessionStoreState {
  loggedIn: boolean;
  worlds: WorldView[];
  worldId: number | undefined;
  characters: CharacterView[];
  characterId: string | undefined;
  channels: ChannelView[];
  /** 사용자가 명시적으로 고른 채널이다. 선택 전에는 입장할 수 없다. */
  channelId: number | undefined;
  appearances: AppearanceOptionSet | undefined;
  entering: boolean;
  inWorld: boolean;
  ticket: TicketResult | undefined;
  recoveryTransfer: RecoveryTransfer | undefined;
}

const recoveryKey = "sirupSagaTransferRecovery";

/**
 * 계정·월드·채널·캐릭터·입장 ticket·연결 여부를 담는다. REST는 ApiClient로만 부른다.
 * 채널 선택은 항상 사용자 명시 선택이며 자동으로 고르지 않는다.
 */
export class SessionStore extends StoreBase<SessionStoreState> {
  /** 서버가 401로 거절했을 때 부른다. 화면 이동은 App이 정한다. */
  onExpired: (() => void) | undefined;

  constructor(private readonly api: ApiClient) {
    let recoveryTransfer: RecoveryTransfer | undefined;
    try { recoveryTransfer = JSON.parse(sessionStorage.getItem(recoveryKey) ?? "null") ?? undefined; } catch { sessionStorage.removeItem(recoveryKey); }
    super({ loggedIn: false, worlds: [], worldId: undefined, characters: [], characterId: undefined, channels: [], channelId: undefined, appearances: undefined, entering: false, inWorld: false, ticket: undefined, recoveryTransfer });
    api.onUnauthorized = () => { this.patch({ loggedIn: false, channelId: undefined }); this.onExpired?.(); };
  }

  get character(): CharacterView | undefined { return this.state.characters.find(value => value.characterId === this.state.characterId); }

  async register(account: AccountForm): Promise<void> { await this.api.register(account); }

  async login(account: AccountForm): Promise<void> {
    await this.api.login(account);
    this.patch({ loggedIn: true, characters: [], characterId: undefined, channels: [], channelId: undefined });
  }

  async loadWorlds(): Promise<WorldView[]> { const worlds = await this.api.worlds(); this.patch({ worlds }); return worlds; }
  async loadAppearances(): Promise<AppearanceOptionSet> { const appearances = await this.api.appearanceOptions(); this.patch({ appearances }); return appearances; }

  async logout(): Promise<void> {
    await this.api.logout();
    this.patch({ loggedIn: false, channelId: undefined });
  }

  async selectWorld(worldId: number | undefined): Promise<void> {
    this.patch({ worldId, characterId: undefined });
    await this.refreshCharacters();
  }

  /**
   * 캐릭터 목록을 다시 받는다. 기존 개발 도구는 캐릭터와 채널을 모두 다시 고르게 한다.
   * 정식 클라이언트(D1: 월드 → 채널 → 캐릭터)는 이미 명시적으로 고른 채널을 유지한다(keepChannel). 캐릭터 선택은 비운다.
   */
  async refreshCharacters(keepChannel = false): Promise<void> {
    const worldId = this.state.worldId;
    const characters = worldId !== undefined ? await this.api.characters(worldId) : [];
    this.patch({ characters, characterId: undefined });
    if (!keepChannel) await this.refreshChannels();
  }

  /** 캐릭터 목록만 다시 받는다(선택·채널 유지). 월드에서 나온 뒤 캐릭터 선택 화면이 저장된 레벨·HP를 보이게 한다. */
  async reloadCharacters(): Promise<void> {
    const worldId = this.state.worldId;
    if (worldId === undefined) return;
    const characters = await this.api.characters(worldId);
    if (this.state.worldId !== worldId) return;
    const characterId = characters.some(value => value.characterId === this.state.characterId) ? this.state.characterId : undefined;
    this.patch({ characters, characterId });
  }

  /**
   * 캐릭터를 고른다. 기존 개발 도구는 캐릭터를 바꾸면 채널 선택을 다시 받는다.
   * 정식 클라이언트는 D1 순서(월드 → 채널 → 캐릭터)라 이미 명시적으로 고른 채널을 유지한다(keepChannel).
   */
  selectCharacter(characterId: string | undefined, keepChannel = false): void { this.patch(keepChannel ? { characterId } : { characterId, channelId: undefined }); }
  selectChannel(channelId: number | undefined): void { this.patch({ channelId }); }

  async refreshChannels(resetSelection = true): Promise<ChannelView[]> {
    if (resetSelection) this.patch({ channelId: undefined });
    this.patch({ channels: [] });
    const worldId = this.state.worldId;
    if (worldId === undefined) return [];
    const channels = await this.api.channels(worldId);
    this.patch({ channels });
    return channels;
  }

  async createCharacter(form: Omit<CharacterCreateForm, "worldId">, keepChannel = false): Promise<void> {
    if (this.state.worldId === undefined) throw new Error("월드를 먼저 선택해야 한다.");
    await this.api.createCharacter({ worldId: this.state.worldId, ...form });
    await this.refreshCharacters(keepChannel);
  }

  async deleteCharacter(keepChannel = false): Promise<void> {
    if (!this.state.characterId) return;
    await this.api.deleteCharacter(this.state.characterId);
    await this.refreshCharacters(keepChannel);
  }

  /** 선택 채널의 입장 ticket을 받는다. 복구 입장은 확정된 이동 기록의 채널과 같아야 한다. */
  async issueTicket(recovering: boolean): Promise<TicketResult> {
    const { channelId, characterId, worldId, recoveryTransfer } = this.state;
    if (channelId === undefined) throw new Error("채널을 명시적으로 선택해야 한다.");
    if (recovering && (!recoveryTransfer || recoveryTransfer.characterId !== characterId || recoveryTransfer.channelId !== channelId)) throw new Error("복구할 캐릭터의 확정 채널을 명시적으로 선택해야 한다.");
    const ticket = recovering ? await this.api.resumeTransfer(recoveryTransfer!.id, channelId) : await this.api.issueTicket({ worldId: worldId!, characterId: characterId!, channelId });
    this.patch({ ticket });
    return ticket;
  }

  setEntering(entering: boolean): void { this.patch({ entering }); }
  setInWorld(inWorld: boolean): void { this.patch({ inWorld, entering: inWorld ? false : this.state.entering }); }

  rememberTransfer(id: string, channelId: number): void {
    const ticket = this.state.ticket;
    if (!ticket) return;
    const recoveryTransfer = { id, channelId, characterId: ticket.characterId, worldId: ticket.worldId };
    sessionStorage.setItem(recoveryKey, JSON.stringify(recoveryTransfer));
    this.patch({ recoveryTransfer });
  }

  forgetTransfer(): void { sessionStorage.removeItem(recoveryKey); this.patch({ recoveryTransfer: undefined }); }

  private patch(value: Partial<SessionStoreState>): void { this.publish({ ...this.state, ...value }); }
}
