namespace SirupSaga.Content;

// 숫자 14개는 2040041.js의 공개 단서다. 마지막 선택과 좌표는 NX가 없어 Q03으로 제작했다.
public static class LudiBoxRules
{
    public const int MapId=922010600;
    public const int Rows=15;
    private static readonly int[] Choices=[1,3,3,2,2,1,3,3,3,1,2,3,1,1,1];
    public static (int MapId,int X,int Y) Resolve(string portalId,int x,int y)
    {
        var parts=portalId.Split(':');
        if(parts.Length!=3 || parts[0]!="toy-castle-box" || !int.TryParse(parts[1],out int row) || !int.TryParse(parts[2],out int choice) ||
            row<0 || row>=Rows || choice<1 || choice>3 || portalId!=$"toy-castle-box:{row}:{choice}")throw new InvalidDataException("event_box_invalid");
        if(Math.Abs((long)x-(-200+(choice-1)*200))>48 || Math.Abs((long)y-(300-row*80))>24)throw new InvalidDataException("event_box_out_of_range");
        if(choice!=Choices[row])return(MapId,0,300);
        return row==Rows-1?(922010700,0,300):(MapId,0,300-(row+1)*80);
    }
}
