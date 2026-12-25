// content/rules/npcs.json에서 플레이어에게 그대로 보이는 문자열 필드 이름. 적용 도구와 검사가 같은 목록을 쓴다.
// 택시(intro·menu·confirmation·missingMesos·declined)와 수리(prompt·firstPrompt·declined) 안내도 대화창에 그대로 나온다.
export const DISPLAY_KEYS = new Set(['text', 'label', 'title', 'message',
  'intro', 'menu', 'confirmation', 'missingMesos', 'declined', 'prompt', 'firstPrompt']);
