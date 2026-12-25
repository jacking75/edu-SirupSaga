import type { SyrupView } from "../../../generated/protocol/SyrupView";
import { StoreBase } from "../Store";

export class SyrupStore extends StoreBase<SyrupView | undefined> {
  constructor() { super(undefined); }

  full(view: SyrupView): void { this.publish(view); }

  clear(): void {
    if (this.state) this.publish(undefined);
  }
}
