using NAudio.Wave;
using System.Globalization;
using System.Speech.AudioFormat;
using System.Speech.Recognition;

namespace Serendipity.Windows;

public sealed record MicrophoneDevice(int Index, string Label)
{
    public override string ToString() => Label;
}

public sealed class MicrophoneCapture : IDisposable
{
    public const int MaxSeconds = 20;
    public const int SampleRate = 16000;
    private const int MaxBytes = MaxSeconds * SampleRate * 2;
    private readonly object gate = new();
    private readonly MemoryStream audio = new();
    private readonly TaskCompletionSource<byte[]> completion = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private WaveInEvent? wave;
    private readonly Func<bool> ownsMicrophone;
    private bool discard;
    private bool finished;
    private int stopRequested;

    public static IReadOnlyList<MicrophoneDevice> Devices() =>
        Enumerable.Range(0, WaveInEvent.DeviceCount)
            .Select(i => new MicrophoneDevice(i, $"{i + 1}. {WaveInEvent.GetCapabilities(i).ProductName}"))
            .ToArray();

    public Task<byte[]> Completion => completion.Task;

    public MicrophoneCapture(int index, Func<bool>? ownsMicrophone = null)
    {
        this.ownsMicrophone = ownsMicrophone ?? (() => true);
        if (!this.ownsMicrophone()) throw new InvalidOperationException("Microphone ownership lost.");
        if (index < 0 || index >= WaveInEvent.DeviceCount)
            throw new ArgumentException("Select an available microphone.");
        var input = new WaveInEvent
        {
            DeviceNumber = index,
            WaveFormat = new WaveFormat(SampleRate, 16, 1),
            BufferMilliseconds = 100
        };
        wave = input;
        input.DataAvailable += OnData;
        input.RecordingStopped += OnStopped;
        try { input.StartRecording(); }
        catch
        {
            input.Dispose();
            audio.Dispose();
            throw;
        }
    }

    private void OnData(object? sender, WaveInEventArgs e)
    {
        if (!ownsMicrophone()) { Stop(true); return; }
        lock (gate)
        {
            if (discard || finished) return;
            int remaining = MaxBytes - (int)audio.Length;
            if (remaining > 0) audio.Write(e.Buffer, 0, Math.Min(remaining, e.BytesRecorded));
        }
    }

    private void OnStopped(object? sender, StoppedEventArgs e) => Complete(e.Exception);

    private void Complete(Exception? error)
    {
        byte[] result;
        lock (gate)
        {
            if (finished) return;
            finished = true;
            result = discard || error is not null ? [] : audio.ToArray();
            if (audio.TryGetBuffer(out var segment)) Array.Clear(segment.Array!, segment.Offset, segment.Count);
            audio.Dispose();
        }
        var input = Interlocked.Exchange(ref wave, null);
        if (input is not null)
        {
            input.DataAvailable -= OnData;
            input.RecordingStopped -= OnStopped;
            input.Dispose();
        }
        if (error is not null) completion.TrySetException(error);
        else completion.TrySetResult(result);
    }

    public void Stop(bool discardAudio)
    {
        lock (gate) discard |= discardAudio;
        if (Interlocked.Exchange(ref stopRequested, 1) != 0) return;
        try { wave?.StopRecording(); }
        catch (Exception e) { Complete(e); }
    }

    public void Dispose() => Stop(true);
}

public static class LocalSpeech
{
    // SAPI installed recognizers only: no remote recognizer or audio files.
    public static string Transcribe(byte[] pcm)
    {
        var speech = Recognize(pcm);
        return speech.Confidence >= 0.45f ? speech.Text : "";
    }

    public static SpeechText Recognize(byte[] pcm)
    {
        if (pcm.Length < MicrophoneCapture.SampleRate / 2) return new("", 0);
        var recognizers = SpeechRecognitionEngine.InstalledRecognizers();
        var recognizer = recognizers.FirstOrDefault(r => r.Culture.Name == CultureInfo.CurrentUICulture.Name)
            ?? recognizers.FirstOrDefault(r => r.Culture.TwoLetterISOLanguageName == CultureInfo.CurrentUICulture.TwoLetterISOLanguageName)
            ?? recognizers.FirstOrDefault()
            ?? throw new InvalidOperationException("Install a Windows speech recognition language or use typed input.");
        using var engine = new SpeechRecognitionEngine(recognizer);
        using var stream = new MemoryStream(pcm, writable: false);
        engine.SetInputToAudioStream(stream, new SpeechAudioFormatInfo(
            MicrophoneCapture.SampleRate, AudioBitsPerSample.Sixteen, AudioChannel.Mono));
        engine.EndSilenceTimeout = TimeSpan.FromMilliseconds(650);
        engine.LoadGrammar(new DictationGrammar());
        var result = engine.Recognize(TimeSpan.FromSeconds(8));
        return result is null ? new("", 0) : new(result.Text, result.Confidence);
    }
}
