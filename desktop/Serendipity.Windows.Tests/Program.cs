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
