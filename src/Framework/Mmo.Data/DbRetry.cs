namespace Mmo.Data;

/// <summary>
/// 일시적 오류에만 다시 시도한다(§2.4 <c>IsTransient</c>).
///
/// <b>왜 재시도 범위를 좁게 잡는가</b>: "예외가 나면 다시 해 본다"로 만들면 진짜 버그
/// (제약 위반, 문법 오류, 잘못된 타입)를 세 번씩 반복한 뒤에야 실패로 보고하게 된다.
/// 오류 코드로 판단하는 것이 그 경계선이다.
///
/// 저장 실패는 치명적이지 않다 — 더티가 유지되어 다음 주기에 다시 시도한다(§2.8-4).
/// 그래서 여기서 무한정 버티지 않고 몇 번 만에 포기하는 편이 낫다.
/// </summary>
public static class DbRetry
{
    public static async Task<T> RunAsync<T>(IDbSessionFactory sessions,
                                            Func<DbSession, CancellationToken, Task<T>> work,
                                            CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(sessions);
        ArgumentNullException.ThrowIfNull(work);

        var options = sessions.Options;
        int attempt = 0;

        while (true)
        {
            try
            {
                await using var session = await sessions.OpenAsync(ct).ConfigureAwait(false);
                return await work(session, ct).ConfigureAwait(false);
            }
            catch (Exception ex) when (attempt < options.MaxRetries
                                       && sessions.Provider.IsTransient(ex)
                                       && !ct.IsCancellationRequested)
            {
                attempt++;

                // 시도마다 2배. 잠금 경합은 같은 간격으로 재시도하면 같은 자리에서 다시 부딪친다.
                int delay = options.RetryDelayMs << (attempt - 1);
                await Task.Delay(delay, ct).ConfigureAwait(false);
            }
        }
    }
}
