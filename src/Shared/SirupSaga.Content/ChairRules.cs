namespace SirupSaga.Content;

public sealed record ChairPosture(long Revision,Guid ItemInstanceId,int ItemId,int X,int Y,long NextHealAt,long HealSequence)
{
    public static ChairPosture Empty{get;}=new(0,Guid.Empty,0,0,0,0,0);
    public bool Sitting=>ItemId!=0;
}
public sealed record ChairRecovery(ChairPosture Posture,CharacterVitals Vitals,int HpRecovered);

// 착석/서기와10초 HP 회복은 원본 handler 계약이다. NX RecoveryHP는 없으므로
// 보유한301 설치 아이템의 회복50을 Q03 자체 정책으로 정한다. client healAmount는 받지 않는다.
public static class ChairRules
{
    public const int PeriodMs=10000;
    public const int RecoveryHp=50;
    public static bool IsChair(int itemId)=>itemId/10000==301;
    private static void Require(bool condition,string code){if(!condition)throw new InventoryException(code);}
    private static long Revision(ChairPosture posture)
    {Require(posture.Revision<long.MaxValue,"chair_revision_overflow");return posture.Revision+1;}
    private static bool Owned(InventorySnapshot inventory,Guid instance,int itemId,long now)=>inventory.Items.Any(item=>
        item.InstanceId==instance&&item.ItemId==itemId&&item.Category==3&&item.Slot>0&&item.Quantity>0&&(item.ExpiresAt==0||item.ExpiresAt>now));
    public static ChairPosture Sit(ChairPosture before,InventorySnapshot inventory,Guid instance,int x,int y,bool groundedIdle,long now)
    {
        var item=inventory.Items.SingleOrDefault(item=>item.InstanceId==instance);
        Require(item is not null&&IsChair(item.ItemId)&&Owned(inventory,instance,item.ItemId,now),"chair_item_not_owned");
        Require(groundedIdle,"chair_position_ineligible");Require(now>=0&&now<=long.MaxValue-PeriodMs,"chair_time_invalid");
        return new(Revision(before),instance,item!.ItemId,x,y,now+PeriodMs,0);
    }
    public static ChairPosture Stand(ChairPosture before)=>before.Sitting?new(Revision(before),Guid.Empty,0,0,0,0,0):before;
    public static ChairRecovery Recover(ChairPosture before,InventorySnapshot inventory,CharacterVitals vitals,int maximumHp,
        long capturedRevision,long capturedNextAt,long capturedSequence,int x,int y,bool groundedIdle,long now)
    {
        Require(before.Sitting&&before.Revision==capturedRevision&&before.NextHealAt==capturedNextAt&&before.HealSequence==capturedSequence,
            "chair_stale_recovery");
        Require(vitals.Hp>0&&vitals.Hp<=maximumHp&&vitals.Mp>=0&&groundedIdle&&before.X==x&&before.Y==y,
            "chair_position_ineligible");
        Require(now>=before.NextHealAt&&now<=long.MaxValue-PeriodMs,"chair_recovery_not_due");
        Require(Owned(inventory,before.ItemInstanceId,before.ItemId,now),"chair_item_not_owned");
        Require(before.HealSequence<long.MaxValue,"chair_sequence_overflow");
        int hp=(int)Math.Min(maximumHp,(long)vitals.Hp+RecoveryHp);
        return new(before with{Revision=Revision(before),NextHealAt=now+PeriodMs,HealSequence=before.HealSequence+1},
            new(hp,vitals.Mp),hp-vitals.Hp);
    }
}
