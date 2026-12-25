using Mmo.Data;
using SqlKata;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private static readonly string DummyHash = PasswordHasher.Hash("anonymous-account-timing-placeholder");

    public async Task<AccountView> RegisterAsync(string username, string password, bool acceptEula, string? pin = null, CancellationToken ct = default)
    {
        var key = NameKey(username);
        Require(password.Length is >= 8 and <= 128, "invalid_password");
        Require(acceptEula, "eula_required");
        Require(pin is null || pin.Length is >= 4 and <= 6 && pin.All(char.IsAsciiDigit), "invalid_pin");
        var accountId = NewId();
        var passwordHash = PasswordHasher.Hash(password);
        var pinHash = pin is null ? null : PasswordHasher.Hash(pin);
        try
        {
            return await TransactionAsync(async (session, tx, now, token) =>
            {
                await ExecuteAsync(session, "INSERT INTO Accounts(AccountId,Username,NameKey,PasswordHash,PinHash,EulaAccepted,CreatedAt) VALUES(@accountId,@username,@key,@passwordHash,@pinHash,1,@now)",
                    new { accountId, username = username.Trim().Normalize(), key, passwordHash, pinHash, now }, tx, token);
                return new AccountView(PublicId(accountId), username.Trim().Normalize(), true, pin is not null);
            }, ct);
        }
        catch (Exception error) when (sessions.Provider.IsUniqueViolation(error)) { throw new PersistenceException("account_exists"); }
    }

    public async Task<LoginResult> LoginAsync(string username, string password, string? pin = null, CancellationToken ct = default)
    {
        Require(password.Length <= 128 && (pin?.Length ?? 0) <= 6, "invalid_credentials");
        var key = NameKey(username);
        await using var session = await sessions.OpenAsync(ct);
        var now = await NowAsync(session, null, ct);
        var accounts = await SelectAsync(session, new Query("Accounts").Where("NameKey", key), null, ct);
        var account = accounts.SingleOrDefault();
        var passwordMatches = PasswordHasher.Verify(password, account?.Text("PasswordHash") ?? DummyHash);
        var pinMatches = account is null || account.Null("PinHash") || PasswordHasher.Verify(pin ?? "", account.Text("PinHash"));
        if (account is null) throw new PersistenceException("invalid_credentials");
        Require(account.Long("LockedUntil") <= now, "login_locked");
        if (!passwordMatches || !pinMatches)
        {
            await ExecuteAsync(session, "UPDATE Accounts SET LockedUntil=CASE WHEN FailedLogins+1>=5 THEN @until ELSE LockedUntil END,FailedLogins=FailedLogins+1 WHERE AccountId=@accountId",
                new { until = now + 30_000, accountId = account.Text("AccountId") }, null, ct);
            throw new PersistenceException("invalid_credentials");
        }
        Require(account.Int("EulaAccepted") != 0, "eula_required");
        var sessionToken = Secret();
        var tokenHash = SecretHash(sessionToken);
        var expiresAt = now + 86_400_000;
        await TransactionAsync(async (db, tx, _, token) =>
        {
            await ExecuteAsync(db,"UPDATE Accounts SET AuthRevision=AuthRevision WHERE AccountId=@id",new{id=account.Text("AccountId")},tx,token);
            await AssertNotBanned(db,tx,account.Text("AccountId"),await NowAsync(db,tx,token),token);
            await ExecuteAsync(db, "UPDATE Accounts SET FailedLogins=0,LockedUntil=0,AuthRevision=AuthRevision+1 WHERE AccountId=@id", new { id = account.Text("AccountId") }, tx, token);
            await ExecuteAsync(db, "DELETE FROM AuthSessions WHERE AccountId=@id", new { id = account.Text("AccountId") }, tx, token);
            await ExecuteAsync(db, "INSERT INTO AuthSessions(TokenHash,AccountId,AuthRevision,ExpiresAt) SELECT @tokenHash,AccountId,AuthRevision,@expiresAt FROM Accounts WHERE AccountId=@accountId", new { tokenHash, accountId = account.Text("AccountId"), expiresAt }, tx, token);
            return true;
        }, ct);
        return new LoginResult(sessionToken, Account(account), expiresAt);
    }

    public async Task<AccountView?> GetSessionAsync(string sessionToken, CancellationToken ct = default)
    {
        if (sessionToken.Length != 64 || sessionToken.Any(character => !char.IsAsciiHexDigit(character))) return null;
        var hash = SecretHash(sessionToken);
        await using var session = await sessions.OpenAsync(ct);
        var now = await NowAsync(session, null, ct);
        var rows = await SelectAsync(session, new Query("AuthSessions").Join("Accounts", "Accounts.AccountId", "AuthSessions.AccountId")
            .Where("TokenHash", hash).Where("ExpiresAt", ">", now).WhereColumns("AuthSessions.AuthRevision", "=", "Accounts.AuthRevision").Select("Accounts.*"), null, ct);
        return rows.Count == 0 ? null : Account(rows[0]);
    }

    public async Task LogoutAsync(string sessionToken, CancellationToken ct = default)
    {
        var hash = SecretHash(sessionToken);
        await TransactionAsync(async (session, tx, _, token) =>
        {
            var rows = await SelectAsync(session, new Query("AuthSessions").Where("TokenHash", hash), tx, token);
            if (rows.Count != 0)
            {
                await ExecuteAsync(session, "UPDATE Accounts SET AuthRevision=AuthRevision+1 WHERE AccountId=@accountId AND AuthRevision=@revision", new { accountId = rows[0].Text("AccountId"), revision = rows[0].Long("AuthRevision") }, tx, token);
                await ExecuteAsync(session, "DELETE FROM AuthSessions WHERE TokenHash=@hash", new { hash }, tx, token);
            }
            return true;
        }, ct);
    }
}
