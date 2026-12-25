// 서버 OpenAPI에서 생성한다. client/scripts/generate-api.mjs를 사용한다.
export interface RegisterRequest {
  username: string;
  password: string;
  eulaAccepted: boolean;
  pin?: string | null;
}
export interface LoginRequest {
  username: string;
  password: string;
  pin?: string | null;
}
export interface CreateCharacterRequest {
  worldId: number;
  name: string;
  skin: number;
  face: number;
  hair: number;
  gender: number;
}
export interface AdmissionRequest {
  worldId: number;
  characterId: string;
  channelId?: number | null;
}
export interface AccountView {
  accountId: string;
  username: string;
  eulaAccepted: boolean;
  pinEnabled: boolean;
}
export interface LoginResponse {
  account: AccountView;
  expiresAt: string;
}
export interface WorldView {
  worldId: number;
  name: string;
  state: string;
}
export interface ChannelView {
  worldId: number;
  channelId: number;
  capacity: number;
  pending: number;
  active: number;
  state: string;
  revision: string;
  updatedAt: string;
  number: number;
  status: string;
  population: number;
  congestion: string;
}
export interface Appearance {
  skin: number;
  face: number;
  hair: number;
  gender: number;
}
export interface AppearanceOptionSet {
  skins: number[];
  faces: number[];
  hairs: number[];
  genders: number[];
}
export interface CharacterView {
  characterId: string;
  accountId: string;
  worldId: number;
  name: string;
  appearance: Appearance;
  state: CharacterState;
  revision: string;
  isActive: boolean;
}
export interface CharacterState {
  mapId: number;
  x: number;
  y: number;
  hp: number;
  mp: number;
  maxHp: number;
  maxMp: number;
  level: number;
  job: number;
  exp: string;
  mesos: string;
  fixedX?: number | null;
  fixedY?: number | null;
  ap: number;
  sp: number;
  strength: number;
  dexterity: number;
  intelligence: number;
  luck: number;
  statsRevision: string;
}
export interface TicketResult {
  ticket: string;
  admissionId: string;
  worldId: number;
  channelId: number;
  characterId: string;
  expiresAt: string;
}
export interface ResumeTransferRequest {
  channelId?: number | null;
}
export interface TransferResumeTicket {
  ticket: string;
  transferId: string;
  characterId: string;
  admissionId: string;
  worldId: number;
  channelId: number;
  ownerEpoch: string;
  routeEpoch: string;
  expiresAt: string;
}
export interface ApiProblem {
  code: string;
  message: string;
}
export interface CsrfResponse {
  csrfToken: string;
}
export interface ContentPreview {
  schemaVersion: number;
  contentVersion: string;
  contentHash: string;
  coordinateSystem: string;
  unitsPerPixel: number;
  maps: MapContent[];
  actors: ActorContent[];
  missing: MissingContent[];
}
export interface MapContent {
  mapId: number;
  name: string;
  bounds: Bounds;
  footholds: Foothold[];
  portals: Portal[];
  ladders: Ladder[];
  spawns: Spawn[];
  reconstructionStatus: string;
  evidenceIds: string[];
  rules?: MapMovementRules | null;
}
export interface ActorContent {
  contentId: string;
  category: string;
  name: string;
  visualBounds: Bounds;
  collisionBounds: Bounds;
  hitbox: Bounds;
  anchor: Point;
  attachmentPoints: Record<string, Point>;
  layer: number;
  animationActions: string[];
  assetStatus: string;
  reconstructionStatus: string;
  evidenceIds: string[];
}
export interface MissingContent {
  contentId: string;
  category: string;
  properties: string[];
  reason: string;
}
export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Point {
  x: number;
  y: number;
}
export interface Foothold {
  id: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  previous: number;
  next: number;
  oneWay: boolean;
}
export interface Portal {
  id: string;
  x: number;
  y: number;
  targetMapId: number;
  targetPortal: string;
  kind: string;
}
export interface Ladder {
  id: string;
  x: number;
  y1: number;
  y2: number;
  kind: string;
}
export interface Spawn {
  id: string;
  contentId: string;
  x: number;
  y: number;
  footholdId: number;
}
export interface MapMovementRules {
  swim: boolean;
  jumpAllowed: boolean;
  fieldLimitRaw?: string | null;
  reconstructionStatus: string;
  returnMapId: number;
}
export interface ItemDefinition {
  itemId: number;
  name: string;
  category: number;
  stackMax: number;
  equipSlots: number[];
  stats: ItemStats;
  requirements: ItemRequirements;
  upgradeSlots: number;
  randomizeStats: boolean;
  hp: number;
  mp: number;
  hpPercent: number;
  mpPercent: number;
  scrollSuccess: number;
  scrollCurse: number;
  scrollStats?: ItemStats | null;
  canDrop: boolean;
}
export interface ItemRequirements {
  level: number;
  jobFamily: number;
  strength: number;
  dexterity: number;
  intelligence: number;
  luck: number;
}
export interface ItemStats {
  strength: number;
  dexterity: number;
  intelligence: number;
  luck: number;
  maxHp: number;
  maxMp: number;
  weaponAttack: number;
  magicAttack: number;
  physicalDefense: number;
  magicDefense: number;
  accuracy: number;
  avoidability: number;
  hands: number;
  speed: number;
  jump: number;
}
export interface InventoryItem {
  instanceId: string;
  itemId: number;
  category: number;
  slot: number;
  quantity: number;
  flags: number;
  expiresAt: string;
  upgradeSlots: number;
  scrollLevel: number;
  stats: ItemStats;
}
export interface InventoryCapacity {
  equipment: number;
  use: number;
  setup: number;
  etc: number;
  cash: number;
}
export interface InventorySnapshot {
  revision: string;
  capacity: InventoryCapacity;
  items: InventoryItem[];
}
export interface NpcCharacterSnapshot {
  assets: AssetCharacterSnapshot;
  appearance: NpcAppearance;
  quests: NpcQuestSnapshot;
}
export interface AssetCharacterSnapshot {
  baseState: CharacterState;
  effectiveStats: CombatStats;
  inventory: InventorySnapshot;
  abilities?: AbilitySnapshot | null;
}
export interface CombatStats {
  level: number;
  job: number;
  exp: string;
  hp: number;
  mp: number;
  maxHp: number;
  maxMp: number;
  ap: number;
  sp: number;
  strength: number;
  dexterity: number;
  intelligence: number;
  luck: number;
}
export interface NpcAppearance {
  skin: number;
  face: number;
  hair: number;
  gender: number;
  revision: string;
}
export interface NpcQuestSnapshot {
  revision: string;
  quests: NpcQuestState[];
}
export interface NpcQuestState {
  questId: number;
  status: number;
  record: string;
  generation: string;
  completedAt: string;
  kills: QuestKillCount[];
}
export interface QuestKillCount {
  mobId: number;
  count: number;
}
export interface AbilityCharacterSnapshot {
  assets: AssetCharacterSnapshot;
  abilities: AbilitySnapshot;
}
export interface AbilitySnapshot {
  skillRevision: string;
  effectRevision: string;
  lastCastSequence: string;
  skills: LearnedAbility[];
  cooldowns: AbilityCooldown[];
  buffs: AbilityBuff[];
  recoveryTimers?: AbilityRecoveryTimer[] | null;
  ailments?: PlayerAilment[] | null;
}
export interface LearnedAbility {
  skillId: number;
  level: number;
}
export interface AbilityCooldown {
  skillId: number;
  readyAt: string;
  operationId: string;
}
export interface AbilityBuff {
  instanceId: string;
  sourceCharacterId: string;
  skillId: number;
  level: number;
  stackGroup: string;
  startedAt: string;
  expiresAt: string;
  operationId: string;
  rulesVersion: string;
  bonuses: ItemStats;
  maxHpPercent: number;
  maxMpPercent: number;
  magicGuardPercent: number;
  invinciblePercent: number;
  powerGuardPercent: number;
  darkSight: boolean;
  soulArrow: boolean;
  booster: number;
  mesoGuardPercent: number;
  mesosPerAbsorbedHp: number;
  holySymbolPercent: number;
  recoveryHp: number;
  recoveryPeriodMs: number;
  nextRecoveryAt: string;
  lastRecoveryTick: string;
  shadowDamagePercent: number;
  shadowExtraHits: number;
  comboCount: number;
}
export interface AbilityRecoveryTimer {
  instanceId: string;
  skillId: number;
  level: number;
  nextRecoveryAt: string;
  tickSequence: string;
  rulesVersion: string;
}
export interface PlayerAilment {
  instanceId: string;
  mobSkillId: number;
  level: number;
  kind: number;
  amount: number;
  startedAt: string;
  expiresAt: string;
  operationId: string;
  rulesVersion: string;
  nextTickAt: string;
  tickSequence: string;
}
