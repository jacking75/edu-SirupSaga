namespace SirupSaga.Persistence;

public sealed record SackMobSeed(Guid SpawnId,Guid OperationId,CombatLocation Location,int TemplateId,
    int X,int Y,int Ordinal,string SourceNodeId,long SourceMapEpoch);
public sealed record SackSpawnReceipt(int ItemId,int Roll,SackMobSeed[] Seeds);
