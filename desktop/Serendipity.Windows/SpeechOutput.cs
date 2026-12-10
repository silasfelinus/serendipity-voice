using System.Speech.Synthesis;

namespace Serendipity.Windows;

public interface ISpeechOutput
{
    IReadOnlyList<string> Voices();
    Task<bool> SpeakAsync(string voice, string text, CancellationToken cancel);
}

// Windows-installed SAPI voices only. No remote synthesis or audio files.
public sealed class LocalSpeechOutput : ISpeechOutput
{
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
        synth.SetOutputToDefaultAudioDevice();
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
            try { return await completion.Task.WaitAsync(TimeSpan.FromSeconds(45)) && !cancel.IsCancellationRequested; }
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
        if (cancel.IsCancellationRequested || string.IsNullOrWhiteSpace(voice)) return false;
        var text = TextFor(reply);
        if (string.IsNullOrWhiteSpace(text)) return false;
        return await output.SpeakAsync(voice, text, cancel) && !cancel.IsCancellationRequested;
    }

    public static bool CanRearm(VoiceReply? receipt, bool playbackFinished, bool requested,
        bool stillArmed, bool muted, bool sameGeneration)
        => receipt is not null && !receipt.RequiresConfirmation
            && string.IsNullOrWhiteSpace(receipt.BlockedReason)
            && playbackFinished && requested && stillArmed && !muted && sameGeneration;
}
