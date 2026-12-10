using System.Net;
using System.Text;
using System.Text.Json;
using Serendipity.Windows;

static void Check(bool value, string label)
{
    if (!value) throw new Exception("FAIL: " + label);
}

Check(CommandEnvelope.Normalize("what is next for conductor") == "Serendipity: what is next for conductor", "typed fallback");
Check(CommandEnvelope.Normalize("SERENDIPITY :  hello") == "Serendipity: hello", "prefix normalization");
try { CommandEnvelope.Normalize("Serendipity: "); throw new Exception("empty accepted"); }
catch (ArgumentException) { }
try { CommandEnvelope.Normalize(new string('x', 2001)); throw new Exception("oversize accepted"); }
catch (ArgumentException) { }

var command = CommandEnvelope.Create("turn butterflies on");
Check(command.RequestId != Guid.Empty, "UUID");
Check(command.IsRetryable(command.CreatedAt + 120_000), "retry within window");
Check(!command.IsRetryable(command.CreatedAt + 300_000), "expired retry rejected");
Check(!command.IsRetryable(command.CreatedAt - 1), "future timestamp rejected");

var token = new string('x', 40);
var handler = new FakeHandler();
using var client = new ProtocolClient(handler);
try { await client.HealthAsync("short"); throw new Exception("short credential accepted"); }
catch (ArgumentException) { }
Check(handler.Calls.Count == 0, "credential rejected before network");
var health = await client.HealthAsync(token);
Check(health.ProtocolVersion == 1 && health.BootId == "test-boot", "health negotiation");
var reply = await client.SendAsync(token, command);
Check(reply.SpokenText == "draft" && reply.RequiresConfirmation, "reply parsed");
await client.SendAsync(token, command);
Check(handler.Calls.Count == 3, "request count");
Check(handler.Calls.All(c => c.Uri.StartsWith("http://127.0.0.1:4173/api/") && c.Authorization == "Bearer " + token), "fixed loopback auth");
Check(handler.Calls[1].Body == handler.Calls[2].Body, "same ID and timestamp on retry");
using var json = JsonDocument.Parse(handler.Calls[1].Body!);
Check(json.RootElement.GetProperty("requestId").GetGuid() == command.RequestId, "wire request ID");
Check(json.RootElement.GetProperty("createdAt").GetInt64() == command.CreatedAt, "wire timestamp");
Check(!handler.Calls[1].Body!.Contains(token), "credential not in request body");
Console.WriteLine("Desktop protocol contract checks passed (no hardware required).");

// Synthetic speech and PCM fixtures exercise the deterministic wake gate.
var wakePhrase = new WakePhrase();
Check(wakePhrase.Accept(new("Serendipity, what is next for conductor", .91f), 1000, 2000).Command ==
    "Serendipity: what is next for conductor", "natural comma");
Check(wakePhrase.Accept(new("SERENDIPITY colon turn butterflies on", .91f), 3000, 4000).Command ==
    "Serendipity: turn butterflies on", "spoken colon");
Check(wakePhrase.Accept(new("Serendipityville is a town", .99f), 5000, 6000).Outcome == WakeOutcome.Ignored, "word boundary");
Check(wakePhrase.Accept(new("I said Serendipity yesterday", .99f), 6000, 7000).Outcome == WakeOutcome.Ignored, "prefix required");
Check(wakePhrase.Accept(new("Serendipity send a task", .30f), 7000, 8000).Outcome == WakeOutcome.Ignored, "low confidence");
Check(wakePhrase.Accept(new("Serendipity.", .91f), 8000, 9000).Outcome == WakeOutcome.WaitingForCommand, "wake only");
Check(wakePhrase.Accept(new("turn butterflies off", .95f), 12000, 13000).Command ==
    "Serendipity: turn butterflies off", "follow-up within window");
Check(wakePhrase.Accept(new("Serendipity", .91f), 20000, 21000).Outcome == WakeOutcome.WaitingForCommand, "new wake");
Check(wakePhrase.Accept(new("unrelated conversation", .99f), 28000, 29000).Outcome == WakeOutcome.Expired, "follow-up timeout");
Check(wakePhrase.Accept(new("another phrase", .99f), 29000, 30000).Outcome == WakeOutcome.Ignored, "no stale wake");
Check(wakePhrase.Accept(new("Serendipity: ...", .99f), 31000, 32000).Outcome == WakeOutcome.WaitingForCommand, "punctuation is not a command");

using (var segmenter = new SpeechSegmenter())
{
    var silent = new byte[SpeechSegmenter.FrameBytes];
    var loud = new byte[SpeechSegmenter.FrameBytes];
    for (int i = 0; i < loud.Length; i += 2)
        System.Buffers.Binary.BinaryPrimitives.WriteInt16LittleEndian(loud.AsSpan(i, 2), 1200);
    for (int i = 0; i < 30; i++) Check(segmenter.Push(silent, i * 100L) is null, "silence suppressed");
    Check(segmenter.Push(loud, 3000) is null, "single transient suppressed");
    for (int i = 31; i < 40; i++) Check(segmenter.Push(silent, i * 100L) is null, "transient did not open a clip");
    for (int i = 40; i < 45; i++) Check(segmenter.Push(loud, i * 100L) is null, "voiced segment");
    SpeechSegment? clip = null;
    for (int i = 45; i < 52; i++) clip = segmenter.Push(silent, i * 100L);
    Check(clip is not null && clip.Pcm.Length > 0 && clip.StartedAt < clip.EndedAt, "utterance finalized on silence");
    Array.Clear(clip!.Pcm);
    for (int i = 52; i < 190; i++) Check(segmenter.Push(loud, i * 100L) is null, "long noise bounded");
    for (int i = 190; i < 197; i++) Check(segmenter.Push(silent, i * 100L) is null, "clipped utterance discarded");
}
Console.WriteLine("Wake phrase and synthetic PCM segmentation checks passed.");

sealed class FakeHandler : HttpMessageHandler
{
    public List<(string Uri, string? Authorization, string? Body)> Calls { get; } = [];
    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        Calls.Add((request.RequestUri!.AbsoluteUri, request.Headers.Authorization?.ToString(),
            request.Content is null ? null : await request.Content.ReadAsStringAsync(cancellationToken)));
        var body = request.Method == HttpMethod.Get
            ? """{"protocolVersion":1,"bootId":"test-boot","mode":"draft-only"}"""
            : """{"spokenText":"draft","transcriptText":"review","requiresConfirmation":true}""";
        return new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent(body, Encoding.UTF8, "application/json")
        };
    }
}
