using NAudio.Wave;
using System.Threading.Channels;

namespace Serendipity.Windows;

public sealed record WakeNotice(string Message, long? ArmedUntil = null);

// One selected microphone, one CPU speech worker, at most one queued clip.
// No audio files, cloud API, or independent GPU consumer.
public sealed class WakeListener : IDisposable
{
    private readonly WaveInEvent input;
    private readonly SpeechSegmenter segmenter = new();
    private readonly object gate = new();
    private readonly Channel<SpeechSegment> clips = Channel.CreateBounded<SpeechSegment>(
        new BoundedChannelOptions(1) { SingleReader = true, SingleWriter = true, FullMode = BoundedChannelFullMode.Wait });
    private readonly CancellationTokenSource cancel = new();
    private readonly TaskCompletionSource stopped = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private readonly IProgress<WakeNotice> status;
    private readonly Func<bool> ownsMicrophone;
    private int stopRequested;
    public Task<string?> Completion { get; }

    public WakeListener(int index, IProgress<WakeNotice> status, Func<bool>? ownsMicrophone = null)
    {
        this.status = status;
        this.ownsMicrophone = ownsMicrophone ?? (() => true);
        if (!this.ownsMicrophone()) throw new InvalidOperationException("Microphone ownership lost.");
        if (index < 0 || index >= WaveInEvent.DeviceCount)
            throw new ArgumentException("Select an available microphone.");
        input = new WaveInEvent
        {
            DeviceNumber = index,
            WaveFormat = new WaveFormat(MicrophoneCapture.SampleRate, 16, 1),
            BufferMilliseconds = 100,
        };
        input.DataAvailable += OnData;
        input.RecordingStopped += OnStopped;
        try { input.StartRecording(); }
        catch
        {
            input.Dispose();
            segmenter.Dispose();
            cancel.Dispose();
            throw;
        }
        Completion = Task.Run(Process);
    }

    private void OnData(object? sender, WaveInEventArgs e)
    {
        if (!ownsMicrophone()) { Stop(); return; }
        lock (gate)
        {
            if (Volatile.Read(ref stopRequested) != 0) return;
            var clip = segmenter.Push(e.Buffer.AsSpan(0, e.BytesRecorded), Environment.TickCount64);
            if (clip is not null && !clips.Writer.TryWrite(clip)) Array.Clear(clip.Pcm);
        }
    }

    private void OnStopped(object? sender, StoppedEventArgs e)
    {
        Interlocked.Exchange(ref stopRequested, 1);
        lock (gate)
        {
            segmenter.Dispose();
            clips.Writer.TryComplete();
        }
        cancel.Cancel();
        if (e.Exception is not null) stopped.TrySetException(e.Exception);
        else stopped.TrySetResult();
    }

    public void Stop()
    {
        if (Interlocked.Exchange(ref stopRequested, 1) != 0) return;
        lock (gate)
        {
            segmenter.Dispose();
            clips.Writer.TryComplete();
        }
        cancel.Cancel();
        try { input.StopRecording(); }
        catch (Exception e) { stopped.TrySetException(e); }
    }

    private async Task<string?> Process()
    {
        var phrase = new WakePhrase();
        try
        {
            await foreach (var clip in clips.Reader.ReadAllAsync(cancel.Token))
            {
                try
                {
                    if (cancel.IsCancellationRequested || !ownsMicrophone()) return null;
                    var speech = LocalSpeech.Recognize(clip.Pcm);
                    if (cancel.IsCancellationRequested || !ownsMicrophone()) return null;
                    bool wasArmed = phrase.ArmedUntil.HasValue;
                    var decision = phrase.Accept(speech, clip.StartedAt, clip.EndedAt);
                    if (decision.Outcome == WakeOutcome.Command) return decision.Command;
                    if (decision.Outcome == WakeOutcome.WaitingForCommand)
                        status.Report(new("Wake heard. Say your command within seven seconds.", phrase.ArmedUntil));
                    else if (decision.Outcome == WakeOutcome.Expired)
                        status.Report(new("Wake expired. Listening for Serendipity again."));
                    else if (wasArmed)
                        status.Report(new("Command not clear. Say Serendipity again."));
                }
                finally { Array.Clear(clip.Pcm); }
            }
            return null;
        }
        catch (OperationCanceledException) when (cancel.IsCancellationRequested) { return null; }
        finally
        {
            Stop();
            while (clips.Reader.TryRead(out var queued)) Array.Clear(queued.Pcm);
            try { await stopped.Task; }
            finally
            {
                input.DataAvailable -= OnData;
                input.RecordingStopped -= OnStopped;
                input.Dispose();
                cancel.Dispose();
            }
        }
    }

    public void Dispose() => Stop();
}
