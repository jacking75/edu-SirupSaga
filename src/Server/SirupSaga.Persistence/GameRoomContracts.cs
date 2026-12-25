namespace SirupSaga.Persistence;

public enum MiniGameKind { Omok, MatchCards }
public enum RoomAction { Create, Invite, RejectInvitation, Join, Watch, Leave, Chat, Ready, Unready, Start, Kick, Move, PickCard, Skip, RequestTie, ReplyTie, Forfeit, RequestUndo, ReplyUndo, RequestExit, CancelExit, Disconnect }
public sealed record RoomCommand(Guid OperationId, RoomAction Action, Guid RoomId, long Generation, long ExpectedRevision,
    MiniGameKind Kind = MiniGameKind.Omok, int BoardType = 0, string Title = "", string Password = "", Guid TargetId = default,
    string TargetName = "", int X = 0, int Y = 0, int Card = 0, bool Accept = false, string Text = "");
public sealed record RoomSeat(Guid CharacterId, string Name, bool Ready, bool ExitRequested, long OwnerEpoch = 0);
public sealed record RoomMove(int Slot, int X, int Y);
public sealed record RoomChat(Guid MessageId, Guid CharacterId, string Name, string Text);
public sealed record RoomState(Guid RoomId, long Generation, long Revision, CombatLocation Location, MiniGameKind Kind,
    int BoardType, string Title, string PasswordHash, RoomSeat[] Players, Guid[] Observers, Guid[] Invitees, bool Active,
    bool Closed, bool OwnerStarts, int Turn, int Winner, bool Draw, int TieRequester, int UndoRequester,
    int[] Board, int[] Deck, int[] Matched, int FirstCard, int[] Scores, RoomMove[] Moves, RoomChat[] Chats, int[]? Revealed = null);
public sealed record RoomOperationReceipt(Guid OperationId, bool Accepted, string Code, Guid RoomId, long Generation, long Revision);
public sealed record RoomPlan(RoomState State, RoomOperationReceipt Receipt, bool MatchEnded);
public sealed record MiniGameRecord(Guid CharacterId, int Wins, int Losses, int Draws, int Rating);
public sealed record RoomPublicState(Guid RoomId, long Generation, long Revision, CombatLocation Location, MiniGameKind Kind,
    int BoardType, string Title, bool HasPassword, RoomSeat[] Players, Guid[] Observers, bool Active, bool Closed,
    int Turn, int Winner, bool Draw, int TieRequester, int UndoRequester, int[] Board, int[] Cards, int[] Matched,
    int FirstCard, int[] Scores, RoomChat[] Chats);
public sealed record RoomInvitation(Guid RoomId, long Generation, Guid FromId, string FromName, string Title);
public sealed record RoomProjection(long Revision, RoomPublicState[] Rooms, RoomInvitation[] Invitations, MiniGameRecord Record);
public sealed record RoomExecution(RoomOperationReceipt Receipt, RoomProjection Current, bool Replayed);
