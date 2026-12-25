import type { AppearanceOptionSet, ChannelView, CharacterView, TicketResult, WorldView } from "../../generated/api";
import { loadPreview, type ContentPreview } from "../../content";
import { ApiError } from "./errors";

export interface AccountForm { username: string; password: string; pin: string; eulaAccepted: boolean }
export interface CharacterCreateForm { worldId: number; name: string; gender: number; skin: number; face: number; hair: number }
export interface TicketRequest { worldId: number; characterId: string; channelId: number }
export type RulePackName = "combat" | "items" | "abilities" | "npcs";

/**
 * REST 호출을 한 곳에 모은다. 비-GET 요청 전에 CSRF 토큰을 받고, 64bit ID는 문자열로 유지한다.
 * 401을 받으면 토큰을 버리고 `onUnauthorized`로 알린다.
 */
export class ApiClient {
  onUnauthorized: (() => void) | undefined;
  private csrfToken = "";

  constructor(private readonly fetcher: typeof fetch = (input, init) => fetch(input, init)) {}

  async request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
    if (method !== "GET" && !this.csrfToken) {
      const csrfResponse = await this.fetcher("/api/auth/csrf", { credentials: "same-origin" });
      if (!csrfResponse.ok) throw new Error("CSRF 토큰을 준비하지 못했다.");
      this.csrfToken = (await csrfResponse.json()).csrfToken;
    }
    const response = await this.fetcher(`/api/${path}`, {
      method,
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", ...(method !== "GET" ? { "X-CSRF-Token": this.csrfToken } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {})
    });
    const value = await response.json();
    if (response.status === 401) {
      this.csrfToken = "";
      this.onUnauthorized?.();
    }
    if (!response.ok) throw new ApiError(response.status, value?.code, value?.message);
    return value as T;
  }

  /** 로그아웃 뒤 다음 계정의 요청이 이전 토큰을 쓰지 않게 한다. */
  resetCsrf(): void { this.csrfToken = ""; }

  register(account: AccountForm): Promise<unknown> { return this.request("accounts", "POST", account); }
  login(account: AccountForm): Promise<unknown> { return this.request("auth/login", "POST", account); }
  async logout(): Promise<void> { await this.request("auth/logout", "POST"); this.csrfToken = ""; }
  worlds(): Promise<WorldView[]> { return this.request("worlds"); }
  channels(worldId: number | string): Promise<ChannelView[]> { return this.request(`worlds/${worldId}/channels`); }
  characters(worldId: number | string): Promise<CharacterView[]> { return this.request(`worlds/${worldId}/characters`); }
  appearanceOptions(): Promise<AppearanceOptionSet> { return this.request("characters/appearance-options"); }
  createCharacter(form: CharacterCreateForm): Promise<unknown> { return this.request("characters", "POST", form); }
  deleteCharacter(characterId: string): Promise<unknown> { return this.request(`characters/${characterId}`, "DELETE"); }
  inventory<T = unknown>(characterId: string): Promise<T> { return this.request(`characters/${characterId}/inventory`); }
  issueTicket(request: TicketRequest): Promise<TicketResult> { return this.request("game-tickets", "POST", request); }
  resumeTransfer(transferId: string, channelId: number): Promise<TicketResult> { return this.request(`transfers/${transferId}/resume`, "POST", { channelId }); }
  contentPreview(): Promise<ContentPreview> { return loadPreview(); }
  rules<T = unknown>(name: RulePackName): Promise<T> { return this.request(`content/rules/${name}`); }
}
