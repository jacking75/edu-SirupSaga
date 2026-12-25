using System.Data.Common;
using Mmo.Data;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed record TransferSupersession(Guid TransferId,string AdmissionId,long OwnerEpoch,long RouteEpoch,long CreatedAt);

public sealed partial class GameRepository
{
    private const string UnsupersededTransfer = "NOT EXISTS(SELECT 1 FROM CharacterTransferSupersessions supersession WHERE supersession.TransferId=CharacterTransfers.TransferId)";
    private static async Task SupersedeExpiredTransfers(DbSession s,DbTransaction tx,long now,string characterId,string admissionId,long ownerEpoch,long routeEpoch,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT * FROM CharacterTransfers WHERE CharacterId=@characterId AND State='OwnerTransferred' AND "+UnsupersededTransfer,new{characterId},tx,ct);
        foreach(var row in rows)
        {
            var receipt=Transfer(row);
            Require(receipt.TargetOwnerEpoch<ownerEpoch&&Id(receipt.TargetAdmissionId)!=admissionId,"transfer_supersession_conflict");
            // 호출자는 같은 TX에서 만료된 character lease의 CAS와 새 admission 활성화를 완료했다.
            await ExecuteAsync(s,"INSERT INTO CharacterTransferSupersessions(TransferId,AdmissionId,OwnerEpoch,RouteEpoch,CreatedAt) VALUES(@transferId,@admissionId,@ownerEpoch,@routeEpoch,@now)",new{transferId=receipt.TransferId.ToString("N"),admissionId,ownerEpoch,routeEpoch,now},tx,ct);
        }
    }
    public async Task<TransferSupersession?> QueryTransferSupersessionAsync(Guid transferId,CancellationToken ct=default)
    {
        await using var s=await sessions.OpenAsync(ct);var rows=await ReadAsync(s,"SELECT * FROM CharacterTransferSupersessions WHERE TransferId=@id",new{id=transferId.ToString("N")},null,ct);
        return rows.Count==0?null:new(transferId,PublicId(rows[0].Text("AdmissionId")),rows[0].Long("OwnerEpoch"),rows[0].Long("RouteEpoch"),rows[0].Long("CreatedAt"));
    }
}
