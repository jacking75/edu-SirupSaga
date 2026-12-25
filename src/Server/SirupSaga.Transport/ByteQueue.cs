using System.Threading.Channels;

namespace SirupSaga.Transport;

// Byte and count bounds reserve memory before a producer can publish a packet.
// One consumer owns each socket writer.
public sealed class ByteQueue<T>(int maxCount, int maxBytes, Func<T, int> measure)
{
    private readonly Channel<T> _channel = Channel.CreateBounded<T>(new BoundedChannelOptions(maxCount)
    { SingleReader = true, FullMode = BoundedChannelFullMode.Wait });
    private int _bytes;
    public int Bytes => Volatile.Read(ref _bytes);
    public bool TryWrite(T value)
    {
        int length = measure(value);
        if (Interlocked.Add(ref _bytes, length) > maxBytes)
        {
            Interlocked.Add(ref _bytes, -length);
            return false;
        }
        if (_channel.Writer.TryWrite(value)) return true;
        Interlocked.Add(ref _bytes, -length);
        return false;
    }
    public async IAsyncEnumerable<T> ReadAllAsync(
        [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken token)
    {
        await foreach (var value in _channel.Reader.ReadAllAsync(token))
        {
            // Keep the active send reserved until the consumer advances again.
            try { yield return value; }
            finally { Interlocked.Add(ref _bytes, -measure(value)); }
        }
    }
    public void Complete() => _channel.Writer.TryComplete();

    // 한 writer가 즉시 준비된 프레임만 모은다. 추가 프레임을 기다리지 않으며,
    // active batch의 byte 예약은 실제 socket write가 끝날 때까지 유지한다.
    public async IAsyncEnumerable<T[]> ReadBatchesAsync(int batchCount,int batchBytes,
        [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken token)
    {
        if(batchCount<1 || batchBytes<1)throw new ArgumentOutOfRangeException(nameof(batchCount));
        while(await _channel.Reader.WaitToReadAsync(token))
        {
            var batch=new List<T>(batchCount);int reserved=0;
            while(batch.Count<batchCount && _channel.Reader.TryPeek(out var next))
            {
                int length=measure(next);
                if(batch.Count>0 && (long)reserved+length>batchBytes)break;
                if(!_channel.Reader.TryRead(out var value))break;
                batch.Add(value);reserved=checked(reserved+length);
            }
            if(batch.Count==0)continue;
            try{yield return batch.ToArray();}
            finally{Interlocked.Add(ref _bytes,-reserved);}
        }
    }
}
