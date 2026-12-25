async page => {
  if (page.url() === 'about:blank') await page.goto('http://127.0.0.1:25041/dev/');
  const result = await page.evaluate(async () => {
    const csrf = await (await fetch('/api/auth/csrf')).json();
    const password = crypto.randomUUID();
    const statuses = [];
    let retryAfter;
    let code;
    for (let count = 0; count < 31; count++) {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf.csrfToken },
        body: JSON.stringify({ username: 'auth_rate_probe', password, pin: null })
      });
      statuses.push(response.status);
      if (response.status === 429) {
        retryAfter = response.headers.get('Retry-After');
        code = (await response.json()).code;
      }
    }
    return { first: statuses[0], last: statuses.at(-1), rejected: statuses.filter(status => status === 429).length, unauthorized: statuses.filter(status => status === 401).length, retryAfter, code };
  });
  if (result.first !== 401 || result.last !== 429 || result.code !== 'rate_limited' || Number(result.retryAfter) < 1) throw new Error('잘못된 로그인 연속 요청의 IP 제한·429·Retry-After 계약이 다르다.');
  return { ipThrottle: true, requests: 31, createdAccounts: 0, unauthorized: result.unauthorized, rejected429: result.rejected, retryAfterSeconds: Number(result.retryAfter) };
}
