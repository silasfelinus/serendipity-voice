using System.Text.RegularExpressions;

namespace Serendipity.Windows;

// Account-owned reusable commands saved in Kind Robots Projects > Serendipity
// (GET https://kindrobots.org/api/serendipity/commands, Family/Admin JWT).
// "Serendipity: run <phrase>" resolves against a fresh read of the signed-in
// account's registry. Only the small Kind Robots allowlist is understood.
// An unknown or invalid alias is never forwarded to the shared relay.
public sealed record CommandMapping(string Phrase, string Action, string? Instruction);
public sealed record CommandRegistrySnapshot(int UserId, CommandMapping[] Commands);
internal sealed record CommandRegistryEnvelope(bool Success, CommandRegistrySnapshot? Data);

public enum MappedKind { AgentQueue, Delegate, Local }

public sealed record MappedCommand(MappedKind Kind, string? Text, AgentDraft? Draft);

public static class CommandAlias
{
    public static readonly IReadOnlyDictionary<string, string> LocalText = new Dictionary<string, string>
    {
        ["butterflies-on"] = "Serendipity: turn butterflies on",
        ["butterflies-off"] = "Serendipity: turn butterflies off",
        ["animations-off"] = "Serendipity: turn off all animations",
    };

    private static readonly HashSet<string> Actions = ["agent-queue", "delegate", .. LocalText.Keys];

    // Same normalization as Kind Robots utils/serendipityCommands.ts.
    public static string NormalizePhrase(string value)
    {
        var phrase = Regex.Replace(value.Trim().ToLowerInvariant(), @"\s+", " ");
        if (!Regex.IsMatch(phrase, @"^[a-z0-9][a-z0-9 -]{0,99}$"))
            throw new ArgumentException("Use a phrase of up to 100 letters, numbers, spaces or hyphens.");
        return phrase;
    }

    // True when the text is a run command at all, valid or not.
    public static bool IsRun(string text) =>
        Regex.IsMatch(text.Trim(), @"^(?:serendipity\s*[:,]?\s*)?run(?:\s|$)", RegexOptions.IgnoreCase);

    // Returns the normalized phrase of "Serendipity: run <phrase>", or null.
    public static string? MappedPhrase(string text)
    {
        var intent = Regex.Replace(text.Trim(), @"^serendipity\s*[:,]?\s*", "", RegexOptions.IgnoreCase);
        var match = Regex.Match(intent, @"^run\s+(.+)$", RegexOptions.IgnoreCase | RegexOptions.Singleline);
        if (!match.Success) return null;
        try { return NormalizePhrase(Regex.Replace(match.Groups[1].Value.Trim(), @"[?.!]$", "")); }
        catch (ArgumentException) { return null; }
    }

    public static bool IsValid(CommandMapping mapping) =>
        mapping is not null && Actions.Contains(mapping.Action) &&
        mapping.Phrase is { Length: > 0 and <= 100 } &&
        Regex.IsMatch(mapping.Phrase, @"^[a-z0-9][a-z0-9 -]{0,99}$") &&
        (mapping.Action == "delegate"
            ? mapping.Instruction is { Length: > 0 and <= 1986 } && !string.IsNullOrWhiteSpace(mapping.Instruction)
            : mapping.Instruction is null);

    // Resolves a phrase against the registry snapshot. Null when not mapped.
    public static MappedCommand? Resolve(CommandRegistrySnapshot registry, string phrase)
    {
        var mapping = registry.Commands.FirstOrDefault(c => c.Phrase == phrase);
        if (mapping is null) return null;
        return mapping.Action switch
        {
            "agent-queue" => new MappedCommand(MappedKind.AgentQueue, null, null),
            "delegate" => new MappedCommand(MappedKind.Delegate, null, new AgentDraft(
                mapping.Instruction![..Math.Min(512, mapping.Instruction!.Length)], mapping.Instruction!)),
            _ => LocalText.TryGetValue(mapping.Action, out var text)
                ? new MappedCommand(MappedKind.Local, text, null)
                : null,
        };
    }
}
