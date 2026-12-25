// net 계층의 오류다. 사용자 문구 변환은 UI(개발 도구의 entry, 정식 클라이언트의 messages.ko.ts)가 한다.

/** REST 응답 오류다. `code`는 서버 `ApiProblem.code`를 그대로 담는다. */
export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string | undefined, serverMessage: string | undefined) {
    super(serverMessage ?? code ?? `요청을 완료하지 못했다. HTTP ${status}다.`);
    this.name = "ApiError";
  }
}

/** 등록되지 않았거나 현재 단계에서 허용하지 않는 패킷, 계약 위반이다. 세션을 닫는다. */
export class ProtocolViolation extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProtocolViolation";
  }
}
