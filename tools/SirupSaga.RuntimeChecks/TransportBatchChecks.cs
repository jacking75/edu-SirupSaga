using System.Buffers.Binary;
using SirupSaga.Protocol;
using SirupSaga.Transport;

internal static class TransportBatchChecks
{
    public static async Task RunAsync()
    {
        static void Check(bool value,string code){if(!value)throw new InvalidOperationException(code);}
        var envelopes=Enumerable.Range(1,64).Select(i=>new NodeEnvelope{SessionId=Guid.NewGuid(),GatewayId=Guid.NewGuid(),
            SessionGeneration=i,Packet=PacketCodec.Encode(PacketId.Ping,(uint)i,0,new Ping())}).ToArray();
        await using var bytes=new MemoryStream();
        await EnvelopeCodec.WriteBatchAsync(bytes,envelopes,CancellationToken.None);
        bytes.Position=0;
        await using var fragments=new FragmentStream(bytes);
        foreach(var original in envelopes)
        {
            var read=await EnvelopeCodec.ReadAsync(fragments,CancellationToken.None);
            Check(read.SessionId==original.SessionId && read.GatewayId==original.GatewayId && read.SessionGeneration==original.SessionGeneration &&
                read.Packet.SequenceEqual(original.Packet),"coalesced_fragmented_frames_preserve_binding_order_and_packet");
        }
        Check(bytes.Position==bytes.Length,"coalesced_frames_leave_no_trailing_bytes");
        var queue=new ByteQueue<byte[]>(4,1000,p=>p.Length);
        Check(queue.TryWrite(new byte[400])&&queue.TryWrite(new byte[400]),"batch_queue_fill");
        await using(var reader=queue.ReadBatchesAsync(64,128*1024,CancellationToken.None).GetAsyncEnumerator())
        {
            Check(await reader.MoveNextAsync()&&reader.Current.Length==2,"ready_batch_available");
            Check(queue.Bytes==800&&!queue.TryWrite(new byte[201]),"active_batch_keeps_byte_backpressure");
        }
        Check(queue.Bytes==0&&queue.TryWrite(new byte[1000])&&!queue.TryWrite(new byte[1]),"cancelled_writer_releases_active_batch_reservation");
        byte[] hostile=new byte[4];BinaryPrimitives.WriteInt32LittleEndian(hostile,EnvelopeCodec.MaxSize+1);
        try{await EnvelopeCodec.ReadAsync(new MemoryStream(hostile),CancellationToken.None);throw new InvalidOperationException("oversized_frame_accepted");}
        catch(InvalidDataException){}
        Console.WriteLine("Transport batch PASS: fragmented/coalesced binding·packet order, active byte bound, writer disposal reservation and hostile frame length");
    }
    private sealed class FragmentStream(Stream inner):Stream
    {
        public override bool CanRead=>true;public override bool CanSeek=>false;public override bool CanWrite=>false;
        public override long Length=>throw new NotSupportedException();public override long Position{get=>throw new NotSupportedException();set=>throw new NotSupportedException();}
        public override int Read(byte[] buffer,int offset,int count)=>inner.Read(buffer,offset,Math.Min(count,3));
        public override ValueTask<int> ReadAsync(Memory<byte> buffer,CancellationToken ct=default)=>inner.ReadAsync(buffer[..Math.Min(buffer.Length,3)],ct);
        public override void Flush()=>throw new NotSupportedException();public override long Seek(long offset,SeekOrigin origin)=>throw new NotSupportedException();
        public override void SetLength(long value)=>throw new NotSupportedException();public override void Write(byte[] buffer,int offset,int count)=>throw new NotSupportedException();
    }
}
