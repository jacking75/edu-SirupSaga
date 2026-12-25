namespace SirupSaga.Api;

public sealed record RegisterRequest(string Username, string Password, bool EulaAccepted, string? Pin);
public sealed record LoginRequest(string Username, string Password, string? Pin);
public sealed record CreateCharacterRequest(int WorldId, string Name, int Skin, int Face, int Hair, int Gender);
public sealed record AdmissionRequest(int WorldId, string CharacterId, int? ChannelId);
public sealed record ConsumeTicketRequest(string Ticket, int? ExpectedChannelId, Guid GatewayId = default, Guid SessionId = default, long SessionGeneration = 0);
public sealed record ResumeTransferRequest(int? ChannelId);
public sealed record ReleaseAdmissionRequest(string AdmissionId);
public sealed record ApiProblem(string Code, string Message);
public sealed record LoginResponse(SirupSaga.Persistence.AccountView Account, long ExpiresAt);
public sealed record CsrfResponse(string CsrfToken);
