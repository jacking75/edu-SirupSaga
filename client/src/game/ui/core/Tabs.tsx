// 탭(CL13). 창 안의 분류 전환(아이템 창 장비/소비/설치/기타/캐시, 채팅 탭 등)에 쓴다.
export interface TabItem<T extends string> { id: T; label: string; disabled?: boolean }

export function Tabs<T extends string>({ tabs, active, onChange, label }: { tabs: readonly TabItem<NoInfer<T>>[]; active: T; onChange(id: NoInfer<T>): void; label?: string }) {
  return (
    <div class="tabs" role="tablist" aria-label={label}>
      {tabs.map(tab => (
        <button key={tab.id} type="button" role="tab" aria-selected={tab.id === active} disabled={tab.disabled}
          class={`tab${tab.id === active ? " active" : ""}`} onClick={() => onChange(tab.id)}>{tab.label}</button>
      ))}
    </div>
  );
}
