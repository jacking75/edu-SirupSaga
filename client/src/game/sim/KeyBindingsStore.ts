// 캐릭터별 키 설정 store(CL17). HUD 퀵슬롯(CL15)과 키 설정 창이 같은 값을 구독하고, 바꾸면 저장(sirupsaga.keys.{characterId})과
// 조작(InputMapper)에 바로 반영한다. DOM을 다루지 않는다.
import { StoreBase } from "../state/Store";
import { defaultBindings, loadBindings, saveBindings, type KeyBindingMap } from "./KeyBindings";

export interface BindingTarget { setBindings(map: KeyBindingMap): void }

export class KeyBindingsStore extends StoreBase<KeyBindingMap> {
  private characterId: string | undefined;

  constructor(private readonly input: BindingTarget) { super(defaultBindings()); }

  /** 입장 캐릭터의 저장값을 읽어 조작에 넣는다. */
  use(characterId: string | undefined): void {
    this.characterId = characterId;
    const map = characterId ? loadBindings(characterId) : defaultBindings();
    this.input.setBindings(map);
    this.publish(map);
  }

  set(map: KeyBindingMap): void {
    this.input.setBindings(map);
    if (this.characterId) saveBindings(this.characterId, map);
    this.publish(map);
  }

  /** 4.3절 기본 배치로 되돌린다 */
  reset(): void { this.set(defaultBindings()); }
}
