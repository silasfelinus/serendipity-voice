using System.Buffers.Binary;

namespace Serendipity.Windows;

public sealed record SpeechSegment(byte[] Pcm, long StartedAt, long EndedAt);

// 100 ms PCM frames, bounded pre-roll, two voiced frames to start and
// seven quiet frames to end. A clipped/overlong utterance is discarded.
public sealed class SpeechSegmenter : IDisposable
{
    public const int FrameBytes = MicrophoneCapture.SampleRate * 2 / 10;
    private const int MaxFrames = 120;
    private const int QuietFrames = 7;
    private readonly byte[] buffer = new byte[FrameBytes * MaxFrames];
    private readonly byte[] frame = new byte[FrameBytes];
    private int frameFill, count, voiced, quiet;
    private bool recording, clipped;
    private long startedAt;

    public SpeechSegment? Push(ReadOnlySpan<byte> bytes, long now)
    {
        // WaveIn normally delivers complete frames, but handle partial reads.
        SpeechSegment? completed = null;
        while (!bytes.IsEmpty)
        {
            int size = Math.Min(bytes.Length, FrameBytes - frameFill);
            bytes[..size].CopyTo(frame.AsSpan(frameFill));
            frameFill += size;
            bytes = bytes[size..];
            if (frameFill != FrameBytes) continue;
            var next = ProcessFrame(now);
            if (next is not null)
            {
                if (completed is not null) Array.Clear(completed.Pcm);
                completed = next;
            }
            frameFill = 0;
            Array.Clear(frame);
        }
        return completed;
    }

    private SpeechSegment? ProcessFrame(long now)
    {
        double squares = 0;
        for (int i = 0; i < frame.Length; i += 2)
        {
            int sample = BinaryPrimitives.ReadInt16LittleEndian(frame.AsSpan(i, 2));
            squares += (double)sample * sample;
        }
        bool loud = Math.Sqrt(squares / (frame.Length / 2)) >= 350;
        if (!recording)
        {
            if (count >= 3)
            {
                Buffer.BlockCopy(buffer, FrameBytes, buffer, 0, FrameBytes * 2);
                count = 2;
            }
            Buffer.BlockCopy(frame, 0, buffer, count++ * FrameBytes, FrameBytes);
            voiced = loud ? voiced + 1 : 0;
            if (voiced >= 2)
            {
                recording = true;
                startedAt = now - 100;
            }
            return null;
        }

        if (count < MaxFrames) Buffer.BlockCopy(frame, 0, buffer, count++ * FrameBytes, FrameBytes);
        else clipped = true;
        quiet = loud ? 0 : quiet + 1;
        if (quiet < QuietFrames) return null;
        SpeechSegment? segment = clipped ? null : new(buffer.AsSpan(0, count * FrameBytes).ToArray(), startedAt, now);
        Reset();
        return segment;
    }

    private void Reset()
    {
        Array.Clear(buffer);
        count = voiced = quiet = 0;
        recording = clipped = false;
    }

    public void Dispose()
    {
        Reset();
        Array.Clear(frame);
        frameFill = 0;
    }
}
