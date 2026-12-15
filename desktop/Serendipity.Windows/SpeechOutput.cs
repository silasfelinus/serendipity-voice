using System.Speech.Synthesis;
using NAudio.Wave;

namespace Serendipity.Windows;

public interface ISpeechOutput
{
    IReadOnlyList<string> Voices();
    Task<bool> SpeakAsync(string voice, string text, CancellationToken cancel);
}

// Windows-installed SAPI voices only. No remote synthesis or audio files.
public sealed class LocalSpeechOutput : ISpeechOutput
{
    public AudioDestination Destination { get; set; } = AudioDestination.LocalDefault;
    public int Volume { get; set; } = 50;

    public IReadOnlyList<string> Voices()
    {
        using var synth = new SpeechSynthesizer();
        return synth.GetInstalledVoices().Where(v => v.Enabled)
            .Select(v => v.VoiceInfo.Name).Distinct().Order().ToArray();
    }

    public async Task<bool> SpeakAsync(string voice, string text, CancellationToken cancel)
    {
        cancel.ThrowIfCancellationRequested();
        using var synth = new SpeechSynthesizer();
        synth.SelectVoice(voice);
        var destination = Destination;
        int volume = Volume;
        _ = OutputPolicy.Gain(volume);
        // Keep the established local default path. Selected endpoints use
        // a temporary in-memory wave stream, never an audio file.
        using var wave = destination.Id is null ? null : new MemoryStream();
        if (wave is null)
        {
            synth.Volume = volume;
            synth.SetOutputToDefaultAudioDevice();
        }
        else
        {
            synth.Volume = 100;
            synth.SetOutputToWaveStream(wave);
        }
        var completion = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        void Completed(object? sender, SpeakCompletedEventArgs e)
        {
            if (e.Error is not null) completion.TrySetException(e.Error);
            else completion.TrySetResult(!e.Cancelled);
        }
        synth.SpeakCompleted += Completed;
        try
        {
            synth.SpeakAsync(text);
            using var registration = cancel.Register(() =>
            {
                try { synth.SpeakAsyncCancelAll(); }
                catch (Exception error) { completion.TrySetException(error); }
            });
            // A missing driver callback must not leave the UI indefinitely busy.
            // Dispose the synthesizer before allowing a subsequent microphone turn.
            try
            {
                bool rendered = await completion.Task.WaitAsync(TimeSpan.FromSeconds(45))
                    && !cancel.IsCancellationRequested;
                if (!rendered || wave is null) return rendered;
                synth.SetOutputToNull();
                wave.Position = 0;
                using var reader = new WaveFileReader(wave);
                return await LocalAudioOutput.PlayAsync(reader.ToSampleProvider(), reader.TotalTime,
                    destination, volume, cancel, () => { });
            }
            catch (TimeoutException)
            {
                synth.SpeakAsyncCancelAll();
                throw;
            }
        }
        finally { synth.SpeakCompleted -= Completed; }
    }
}

public static class SpeechTurn
{
    public const int MaxSpokenCharacters = 480;
    public const int QuietMilliseconds = 1000;

    public static string TextFor(VoiceReply reply)
    {
        var body = string.Join(" ", reply.SpokenText.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
        var prefix = !string.IsNullOrWhiteSpace(reply.BlockedReason) ? "Blocked. "
            : reply.RequiresConfirmation ? "Review required. " : "";
        var text = prefix + body;
        if (text.Length <= MaxSpokenCharacters) return text.Trim();
        int limit = MaxSpokenCharacters - 1;
        // Avoid splitting a surrogate pair or speaking a long partial word.
        if (char.IsHighSurrogate(text[limit - 1])) limit--;
        int space = text.LastIndexOf(' ', limit - 1);
        if (space >= limit - 40) limit = space;
        return text[..limit].TrimEnd() + "…";
    }

    public static async Task<bool> SpeakReceiptAsync(
        ISpeechOutput output, string voice, VoiceReply reply, CancellationToken cancel)
    {
        if (cancel.IsCancellationRequested || string.IsNullOrWhiteSpace(voice) ||
            (reply.TextJob is { State: not "done" })) return false;
        var text = TextFor(reply);
        if (string.IsNullOrWhiteSpace(text)) return false;
        return await output.SpeakAsync(voice, text, cancel) && !cancel.IsCancellationRequested;
    }

    public static bool CanRearm(VoiceReply? receipt, bool playbackFinished, bool requested,
        bool stillArmed, bool muted, bool sameGeneration)
        => receipt is not null && (receipt.TextJob is null || receipt.TextJob.State == "done") && !receipt.RequiresConfirmation
            && string.IsNullOrWhiteSpace(receipt.BlockedReason)
            && playbackFinished && requested && stillArmed && !muted && sameGeneration;
}
