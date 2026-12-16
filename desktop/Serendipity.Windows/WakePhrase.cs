using System.Text.RegularExpressions;

namespace Serendipity.Windows;

public sealed record SpeechText(string Text, float Confidence);
public enum WakeOutcome { Ignored, WaitingForCommand, Command, Expired }
public sealed record WakeDecision(WakeOutcome Outcome, string? Command = null);

// One wake opens one bounded command window; no persistent voice identity.
public sealed class WakePhrase
{
    public const long FollowUpMilliseconds = 7000;
    public const float MinimumConfidence = 0.70f;
    private long? armedUntil;
    public long? ArmedUntil => armedUntil;
    private static readonly Regex Prefix = new(
        @"^serendipity(?=$|[\s,:;.!?—-])[\s,:;.!?—-]*",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    private static readonly Regex SpokenColon = new(
        @"^colon\b[\s,:;.!?—-]*", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    public WakeDecision Accept(SpeechText speech, long startedAt, long endedAt)
    {
        bool expired = armedUntil is long deadline && startedAt >= deadline;
        bool followUp = !expired && armedUntil.HasValue;
        // Every finalized utterance consumes the old window, even if unclear.
        armedUntil = null;
        if (!float.IsFinite(speech.Confidence) || speech.Confidence < MinimumConfidence)
            return new(expired ? WakeOutcome.Expired : WakeOutcome.Ignored);

        var text = speech.Text.Trim();
        var prefix = Prefix.Match(text);
        if (prefix.Success)
        {
            var task = SpokenColon.Replace(text[prefix.Length..], "").Trim();
            if (!HasCommand(task))
            {
                armedUntil = endedAt + FollowUpMilliseconds;
                return new(WakeOutcome.WaitingForCommand);
            }
            armedUntil = null;
            return Command(task);
        }

        if (followUp && HasCommand(text))
            return Command(text);
        return new(expired ? WakeOutcome.Expired : WakeOutcome.Ignored);
    }

    private static bool HasCommand(string text) => text.Any(char.IsLetterOrDigit);
    private static WakeDecision Command(string task)
    {
        try { return new(WakeOutcome.Command, CommandEnvelope.Normalize(task)); }
        catch (ArgumentException) { return new(WakeOutcome.Ignored); }
    }
}
