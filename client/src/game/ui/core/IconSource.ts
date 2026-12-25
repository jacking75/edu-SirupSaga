// DOM UI(창·HUD·툴팁)에서 atlas 아이콘을 그리는 CSS를 만든다(CL13 4번). WebGL texture를 쓰지 않고 같은 atlas의 2x PNG page를
// CSS 배경으로 잘라 1x 크기로 보여 준다(고배율 화면에서도 선명하다). atlas 정의 JSON은 처음 쓸 때 받고, 받으면 구독자에게 알린다.
// 판정과 무관한 표시 전용이다.
import { resolveAssetUrl, type AssetMeta, type AtlasDefinition } from "../../assets/AssetManifest";
import type { VisualIndex } from "../../assets/VisualIndex";
import { StoreBase } from "../../state/Store";

export interface IconStyle {
  [property: string]: string;
  backgroundImage: string;
  backgroundPosition: string;
  backgroundSize: string;
  width: string;
  height: string;
}

export class IconSource extends StoreBase<number> {
  private readonly definitions = new Map<string, AtlasDefinition | null>();
  private readonly loading = new Set<string>();

  constructor(private readonly meta: AssetMeta, readonly index: VisualIndex, private readonly fetchImpl: typeof fetch = (input, init) => fetch(input, init)) {
    super(0);
  }

  /** 아이템 아이콘 set 이름(index에 없으면 대체 아이콘) */
  itemSet(itemId: number): string { return this.index.item(itemId).set.name; }
  /** 스킬 아이콘 set 이름 */
  skillSet(skillId: number): string { return this.index.skill(skillId).set.name; }

  /**
   * set을 size px 칸에 맞춰 그리는 CSS. 그림 비율을 유지해 가운데에 둔다.
   * atlas 정의를 아직 받지 않았으면 받기 시작하고 undefined를 돌려준다(받으면 다시 그리도록 알린다).
   */
  style(setName: string, size = 32): IconStyle | undefined {
    const set = this.index.set(setName);
    if (!set) return undefined;
    const definition = this.definition(set.atlas);
    const frame = definition?.frames[set.frame];
    if (!definition || !frame) return undefined;
    const page = definition.pages[frame.page]["2x"];
    const scale = Math.min(size / frame.w, size / frame.h, 2);
    const offsetX = (size - frame.w * scale) / 2;
    const offsetY = (size - frame.h * scale) / 2;
    // 상자는 frame 크기로 자르고 여백(margin)으로 가운데에 둔다. 정사각형 상자로 그리면 atlas의 이웃 frame이 여백에 비친다(CL18 실측).
    return {
      backgroundImage: `url("${resolveAssetUrl(this.meta.baseUrl, page.file)}")`,
      backgroundSize: `${(page.width / 2) * scale}px ${(page.height / 2) * scale}px`,
      backgroundPosition: `${-frame.x * scale}px ${-frame.y * scale}px`,
      width: `${frame.w * scale}px`, height: `${frame.h * scale}px`,
      marginLeft: `${offsetX}px`, marginTop: `${offsetY}px`
    };
  }

  /** set을 width×height 상자에 늘려 채우는 CSS(오목 판 나뭇결처럼 비율을 지키지 않아도 되는 바탕 그림). 준비 전이면 undefined */
  stretch(setName: string, width: number, height: number): IconStyle | undefined {
    const set = this.index.set(setName);
    if (!set) return undefined;
    const definition = this.definition(set.atlas);
    const frame = definition?.frames[set.frame];
    if (!definition || !frame) return undefined;
    const page = definition.pages[frame.page]["2x"];
    const sx = width / frame.w, sy = height / frame.h;
    return {
      backgroundImage: `url("${resolveAssetUrl(this.meta.baseUrl, page.file)}")`,
      backgroundSize: `${(page.width / 2) * sx}px ${(page.height / 2) * sy}px`,
      backgroundPosition: `${-frame.x * sx}px ${-frame.y * sy}px`,
      width: `${width}px`, height: `${height}px`
    };
  }

  private definition(atlas: string): AtlasDefinition | undefined {
    const known = this.definitions.get(atlas);
    if (known !== undefined) return known ?? undefined;
    if (!this.loading.has(atlas)) {
      this.loading.add(atlas);
      const path = this.meta.index.atlases[atlas];
      const request = path ? this.fetchImpl(resolveAssetUrl(this.meta.baseUrl, path)).then(response => response.ok ? response.json() as Promise<AtlasDefinition> : null) : Promise.resolve(null);
      void request.catch(() => null).then(definition => {
        this.definitions.set(atlas, definition);
        this.loading.delete(atlas);
        this.publish(this.state + 1);
      });
    }
    return undefined;
  }
}
