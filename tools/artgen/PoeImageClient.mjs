import sharp from 'sharp';

// Poe API 호출을 담당하는 유일한 파일(계획 6.4.1·6.4.2).
// 키는 process.env.POE_API_KEY에서만 읽고 Authorization 헤더로만 보낸다.
// 오류 메시지에는 요청 헤더를 넣지 않으며 응답 본문에서도 키·Bearer 값을 지운다.

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

export const MISSING_KEY_MESSAGE = 'POE_API_KEY 환경 변수가 없다';

export class PoeApiError extends Error {
  /** kind: insufficient-points | rate-limit | server | network | timeout | auth | refused | bad-request | bad-response */
  constructor(kind, status, message) {
    super(message);
    this.name = 'PoeApiError';
    this.kind = kind;
    this.status = status;
  }

  get retryable() {
    return ['rate-limit', 'server', 'network', 'timeout'].includes(this.kind);
  }
}

export class MissingKeyError extends Error {
  constructor() {
    super(MISSING_KEY_MESSAGE);
    this.name = 'MissingKeyError';
  }
}

function classify(status, body) {
  if (status === 402 || /insufficient|not enough (points|credits|compute)|out of (points|credits)|no (remaining )?points|point balance/i.test(body)) {
    return 'insufficient-points';
  }
  if (status === 401 || status === 403) return 'auth';
  if (status === 429) return 'rate-limit';
  if (status >= 500) return 'server';
  if (/safety|policy|blocked|moderation|prohibited|violat/i.test(body)) return 'refused';
  return 'bad-request';
}

export class PoeImageClient {
  #apiKey;

  constructor({ apiKey, baseUrl, generateTimeoutMs = 240000, usageTimeoutMs = 30000, fetchImpl = globalThis.fetch }) {
    if (!apiKey) throw new MissingKeyError();
    const url = new URL(baseUrl);
    // 키가 평문으로 외부에 나가지 않도록 https만 허용한다. http는 로컬 검사 서버에만 허용한다.
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname))) {
      throw new Error(`허용하지 않는 API 주소: ${url.origin}`);
    }
    this.#apiKey = apiKey;
    this.baseUrl = url.origin;
    this.generateTimeoutMs = generateTimeoutMs;
    this.usageTimeoutMs = usageTimeoutMs;
    this.fetchImpl = fetchImpl;
  }

  /** 환경 변수에서 키를 읽어 만든다. 값은 반환하거나 출력하지 않는다. */
  static fromEnv(apiConfig) {
    const apiKey = process.env.POE_API_KEY;
    if (!apiKey) throw new MissingKeyError();
    return new PoeImageClient({ ...apiConfig, apiKey });
  }

  /**
   * POST /v1/responses. 무손실 WebP 기준 시트도 전송 시 PNG로 맞춘다.
   * 반환: { image: Buffer(PNG), realModel, responseId, text }
   */
  async generateImage({ model, prompt, refs = [], aspectRatio, imageSize }) {
    const content = [{ type: 'input_text', text: prompt }];
    for (const ref of refs) {
      const bytes = ref.path?.endsWith('.webp') ? await sharp(ref.bytes).png().toBuffer() : ref.bytes;
      content.push({ type: 'input_image', image_url: `data:image/png;base64,${bytes.toString('base64')}` });
    }
    const body = {
      model,
      input: [{ role: 'user', content }],
      aspect_ratio: aspectRatio,
      image_size: imageSize,
      image_only: true,
    };
    const json = await this.#request('POST', '/v1/responses', body, this.generateTimeoutMs);
    const output = Array.isArray(json.output) ? json.output : [];
    const texts = [];
    for (const item of output) {
      if (item.type === 'message' && Array.isArray(item.content)) {
        for (const part of item.content) if (typeof part.text === 'string') texts.push(part.text);
      }
    }
    const text = this.#sanitize(texts.join('\n')).slice(0, 2000);
    const call = output.find((item) => item.type === 'image_generation_call' && typeof item.result === 'string' && item.result.length > 0);
    if (!call) throw new PoeApiError('refused', 200, `이미지가 없는 응답(안전 필터 거절 가능): ${text.slice(0, 300)}`);
    return { image: Buffer.from(call.result, 'base64'), realModel: typeof json.model === 'string' ? json.model : null, responseId: json.id ?? null, text };
  }

  /** GET /v1/models → 모델 ID 목록(생성 비용 없음) */
  async listModels() {
    const json = await this.#request('GET', '/v1/models', null, this.usageTimeoutMs);
    return Array.isArray(json.data) ? json.data.map((m) => String(m.id)) : [];
  }

  /** GET /usage/current_balance → 잔여 point */
  async getCurrentBalance() {
    const json = await this.#request('GET', '/usage/current_balance', null, this.usageTimeoutMs);
    return json.current_point_balance;
  }

  /** GET /usage/points_history?limit=N → [{ creationTimeUs, botName, queryId, costUsd, costPoints }] */
  async getPointsHistory(limit) {
    const json = await this.#request('GET', `/usage/points_history?limit=${Number(limit)}`, null, this.usageTimeoutMs);
    if (!Array.isArray(json.data)) throw new PoeApiError('bad-response', 200, 'points_history 응답에 data 배열이 없다');
    return json.data.map((d) => ({
      creationTimeUs: Number(d.creation_time),
      botName: String(d.bot_name ?? ''),
      queryId: String(d.query_id ?? ''),
      costUsd: Number.parseFloat(d.cost_usd ?? '0'),
      costPoints: Number(d.cost_points ?? 0),
      costBreakdownInPoints: d.cost_breakdown_in_points ?? null,
    }));
  }

  async #request(method, path, body, timeoutMs) {
    let response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers: { Authorization: `Bearer ${this.#apiKey}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const kind = error?.name === 'TimeoutError' ? 'timeout' : 'network';
      throw new PoeApiError(kind, 0, `${method} ${path} 실패: ${this.#sanitize(String(error?.message ?? error))}`);
    }
    const text = await response.text();
    if (!response.ok) {
      throw new PoeApiError(classify(response.status, text), response.status, `${method} ${path} HTTP ${response.status}: ${this.#sanitize(text).slice(0, 500)}`);
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new PoeApiError('bad-response', response.status, `${method} ${path} 응답이 JSON이 아니다`);
    }
  }

  #sanitize(text) {
    let out = String(text);
    if (this.#apiKey) out = out.split(this.#apiKey).join('[redacted]');
    return out
      .replace(/Bearer\s+[^\s"',}]+/gi, 'Bearer [redacted]')
      .replace(/("?authorization"?\s*[:=]\s*"?)[^"',}\s]+/gi, '$1[redacted]');
  }
}
