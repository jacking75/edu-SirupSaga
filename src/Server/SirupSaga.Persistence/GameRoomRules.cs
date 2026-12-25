using System.Security.Cryptography;
using System.Text;

namespace SirupSaga.Persistence;

/// <summary>원본 오목/카드 규칙과 명시적인 차례·관전자 권한을 계산하는 순수 함수다.</summary>
public static class GameRoomRules
{
    public const int MaxObservers = 16;
    public static string PasswordHash(string password) => password.Length == 0 ? "" : Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(password)));
    public static RoomState Create(RoomCommand command, Guid actor, string name, CombatLocation location, long ownerEpoch = 0)
    {
        if (command.Kind == MiniGameKind.MatchCards && command.BoardType is < 0 or > 2) throw new PersistenceException("room_board_invalid");
        if (command.Kind == MiniGameKind.Omok && command.BoardType is < 0 or > 7) throw new PersistenceException("room_board_invalid");
        if (string.IsNullOrWhiteSpace(command.Title) || command.Title.Length > 64 || command.Password.Length > 32 || command.Title.Any(char.IsControl)) throw new PersistenceException("room_title_invalid");
        return new(command.OperationId, 1, 1, location, command.Kind, command.BoardType, command.Title.Trim(), PasswordHash(command.Password),
            [new(actor, name, false, false, ownerEpoch)], [], [], false, false, false, 0, -1, false, -1, -1, new int[225], [], [], -1, [0,0], [], []);
    }
    public static RoomPlan Plan(RoomState state, Guid actor, string name, RoomCommand command, Guid target, int[]? shuffledDeck = null, long ownerEpoch = 0)
    {
        var before = state;
        RoomPlan Reject(string code) => new(before, new(command.OperationId, false, code, before.RoomId, before.Generation, before.Revision), false);
        if (command.RoomId != state.RoomId || command.Generation != state.Generation) return Reject("room_generation_conflict");
        if (command.ExpectedRevision != state.Revision) return Reject("room_revision_conflict");
        if (state.Closed) return Reject("room_closed");
        int slot = Array.FindIndex(state.Players, p => p.CharacterId == actor);
        bool watching = state.Observers.Contains(actor), ended = false;
        var players = state.Players.ToList(); var observers = state.Observers.ToList(); var invitations = state.Invitees.ToList();
        bool Player() => slot >= 0;
        bool Turn() => state.Active && slot == state.Turn;
        void End(int winner, bool draw)
        {
            ended = state.Active; state = state with { Active=false, Winner=winner, Draw=draw, TieRequester=-1, UndoRequester=-1, FirstCard=-1 };
            if(players[0].ExitRequested) { players.Clear(); observers.Clear(); invitations.Clear(); state=state with{Closed=true}; }
            else if(players.Count>1 && players[1].ExitRequested) players.RemoveAt(1);
            for(int i=0;i<players.Count;i++) players[i]=players[i] with{Ready=false,ExitRequested=false};
        }
        switch(command.Action)
        {
            case RoomAction.Invite:
                if(slot!=0 || target==Guid.Empty || target==actor || players.Any(p=>p.CharacterId==target) || invitations.Count>=16) return Reject("room_invitation_invalid");
                if(!invitations.Contains(target)) invitations.Add(target); break;
            case RoomAction.RejectInvitation:
                if(!invitations.Remove(actor)) return Reject("room_invitation_missing"); break;
            case RoomAction.Join:
                if(Player() || watching || state.Active || players.Count>=2) return Reject("room_full_or_busy");
                if(state.PasswordHash!=PasswordHash(command.Password)) return Reject("room_password_invalid");
                players.Add(new(actor,name,false,false,ownerEpoch)); invitations.Remove(actor); break;
            case RoomAction.Watch:
                if(Player() || watching || observers.Count>=MaxObservers) return Reject("room_observer_invalid");
                if(state.PasswordHash!=PasswordHash(command.Password)) return Reject("room_password_invalid");
                observers.Add(actor); invitations.Remove(actor); break;
            case RoomAction.Leave:
            case RoomAction.Disconnect:
                if(!Player() && !watching) return Reject("room_not_member");
                if(watching) observers.Remove(actor);
                else
                {
                    if(state.Active) End(1-slot,false);
                    if(slot==0) {players.Clear();observers.Clear();invitations.Clear();state=state with{Closed=true};}
                    else players.RemoveAll(p=>p.CharacterId==actor);
                } break;
            case RoomAction.Chat:
                if(!Player() && !watching) return Reject("room_not_member");
                if(string.IsNullOrWhiteSpace(command.Text) || command.Text.Length>256 || command.Text.Any(char.IsControl)) return Reject("room_chat_invalid");
                state=state with{Chats=[..state.Chats.TakeLast(31),new(command.OperationId,actor,name,command.Text)]}; break;
            case RoomAction.Ready:
            case RoomAction.Unready:
                if(slot!=1 || state.Active) return Reject("room_guest_required");
                players[slot]=players[slot] with{Ready=command.Action==RoomAction.Ready}; break;
            case RoomAction.Start:
                if(slot!=0 || players.Count!=2 || !players[1].Ready || state.Active) return Reject("room_not_ready");
                int pairs = state.BoardType switch{0=>6,1=>10,2=>15,_=>0};
                var deck=state.Kind==MiniGameKind.MatchCards?shuffledDeck??[]:[];
                if(state.Kind==MiniGameKind.MatchCards && (deck.Length!=pairs*2 || Enumerable.Range(0,pairs).Any(id=>deck.Count(x=>x==id)!=2))) return Reject("room_deck_invalid");
                state=state with{Active=true,Generation=checked(state.Generation+1),OwnerStarts=!state.OwnerStarts,Turn=state.OwnerStarts?1:0,
                    Winner=-1,Draw=false,TieRequester=-1,UndoRequester=-1,Board=new int[225],Deck=[..deck],Matched=new int[deck.Length],
                    FirstCard=-1,Scores=[0,0],Moves=[],Revealed=[]}; break;
            case RoomAction.Kick:
                if(slot!=0 || players.Count!=2 || target!=players[1].CharacterId) return Reject("room_owner_required");
                if(state.Active) End(0,false); players.RemoveAll(p=>p.CharacterId==target); break;
            case RoomAction.Move:
                if(state.Kind!=MiniGameKind.Omok || !Turn()) return Reject("room_turn_required");
                if(command.X is <0 or >=15 || command.Y is <0 or >=15) return Reject("room_move_invalid");
                int index=command.Y*15+command.X; if(state.Board[index]!=0) return Reject("room_cell_occupied");
                var board=(int[])state.Board.Clone(); board[index]=slot+1;
                state=state with{Board=board,Moves=[..state.Moves,new(slot,command.X,command.Y)],TieRequester=-1,UndoRequester=-1};
                if(Win(board,command.X,command.Y,slot+1)) End(slot,false);
                else if(board.All(x=>x!=0)) End(-1,true);
                else state=state with{Turn=1-slot}; break;
            case RoomAction.PickCard:
                if(state.Kind!=MiniGameKind.MatchCards || !Turn()) return Reject("room_turn_required");
                if(command.Card<0 || command.Card>=state.Deck.Length || state.Matched[command.Card]!=0 || command.Card==state.FirstCard) return Reject("room_card_invalid");
                if(state.FirstCard<0) state=state with{FirstCard=command.Card,Revealed=[command.Card]};
                else
                {
                    if(state.Deck[state.FirstCard]==state.Deck[command.Card])
                    {
                        var matched=(int[])state.Matched.Clone();matched[state.FirstCard]=slot+1;matched[command.Card]=slot+1;
                        var scores=(int[])state.Scores.Clone();scores[slot]++;
                        state=state with{Matched=matched,Scores=scores,Revealed=[state.FirstCard,command.Card],FirstCard=-1};
                        if(matched.All(x=>x!=0)) End(scores[0]==scores[1]?-1:scores[0]>scores[1]?0:1,scores[0]==scores[1]);
                    }
                    else state=state with{Revealed=[state.FirstCard,command.Card],FirstCard=-1,Turn=1-slot};
                } break;
            case RoomAction.Skip:
                if(!Turn()) return Reject("room_turn_required"); state=state with{Turn=1-slot,FirstCard=-1}; break;
            case RoomAction.RequestTie:
                if(!Player() || !state.Active || state.TieRequester>=0) return Reject("room_tie_invalid"); state=state with{TieRequester=slot}; break;
            case RoomAction.ReplyTie:
                if(!Player() || !state.Active || state.TieRequester<0 || state.TieRequester==slot) return Reject("room_tie_invalid");
                if(command.Accept) End(-1,true); else state=state with{TieRequester=-1}; break;
            case RoomAction.Forfeit:
                if(!Player() || !state.Active) return Reject("room_player_required"); End(1-slot,false); break;
            case RoomAction.RequestUndo:
                if(!Player() || !state.Active || state.Kind!=MiniGameKind.Omok || !state.Moves.Any(m=>m.Slot==slot) || state.UndoRequester>=0) return Reject("room_undo_invalid");
                state=state with{UndoRequester=slot}; break;
            case RoomAction.ReplyUndo:
                if(!Player() || !state.Active || state.UndoRequester<0 || state.UndoRequester==slot) return Reject("room_undo_invalid");
                if(command.Accept)
                {
                    int last=Array.FindLastIndex(state.Moves,m=>m.Slot==state.UndoRequester);if(last<0)return Reject("room_undo_invalid");
                    var undoBoard=(int[])state.Board.Clone();foreach(var move in state.Moves.Skip(last))undoBoard[move.Y*15+move.X]=0;
                    state=state with{Board=undoBoard,Moves=state.Moves.Take(last).ToArray(),Turn=state.UndoRequester};
                }
                state=state with{UndoRequester=-1};break;
            case RoomAction.RequestExit:
            case RoomAction.CancelExit:
                if(!Player() || !state.Active) return Reject("room_player_required"); players[slot]=players[slot] with{ExitRequested=command.Action==RoomAction.RequestExit};break;
            default:return Reject("room_action_invalid");
        }
        state=state with{Revision=checked(before.Revision+1),Players=players.ToArray(),Observers=observers.ToArray(),Invitees=invitations.ToArray()};
        return new(state,new(command.OperationId,true,"ok",state.RoomId,state.Generation,state.Revision),ended);
    }
    public static bool Win(int[] board,int x,int y,int piece)
    {
        foreach(var (dx,dy) in new[]{(1,0),(0,1),(1,1),(1,-1)})
        {
            int count=1;
            foreach(int sign in new[]{-1,1})
                for(int step=1;step<15;step++) {int xx=x+dx*step*sign,yy=y+dy*step*sign;if(xx is <0 or >=15 || yy is <0 or >=15 || board[yy*15+xx]!=piece)break;count++;}
            if(count>=5)return true;
        }
        return false;
    }
    public static RoomPublicState Public(RoomState state)
    {
        int[] cards=state.Deck.Select((card,index)=>state.Matched[index]>0 || (state.Revealed??[]).Contains(index) || index==state.FirstCard || !state.Active?card:-1).ToArray();
        return new(state.RoomId,state.Generation,state.Revision,state.Location,state.Kind,state.BoardType,state.Title,state.PasswordHash.Length>0,
            state.Players,state.Observers,state.Active,state.Closed,state.Turn,state.Winner,state.Draw,state.TieRequester,state.UndoRequester,
            state.Board,cards,state.Matched,state.FirstCard,state.Scores,state.Chats);
    }
    public static (MiniGameRecord A,MiniGameRecord B) Score(MiniGameRecord a,MiniGameRecord b,int winner,bool draw)
    {
        double ea=1/(1+Math.Pow(10,(b.Rating-a.Rating)/400.0)),eb=1-ea;
        double sa=draw?0.5:winner==0?1:0,sb=1-sa;
        return (a with{Wins=a.Wins+(!draw&&winner==0?1:0),Losses=a.Losses+(!draw&&winner==1?1:0),Draws=a.Draws+(draw?1:0),Rating=checked(a.Rating+(int)(32*(sa-ea)))},
            b with{Wins=b.Wins+(!draw&&winner==1?1:0),Losses=b.Losses+(!draw&&winner==0?1:0),Draws=b.Draws+(draw?1:0),Rating=checked(b.Rating+(int)(32*(sb-eb)))});
    }
}
