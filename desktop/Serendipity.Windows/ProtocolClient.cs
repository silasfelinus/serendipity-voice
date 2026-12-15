using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.RegularExpressions;

namespace Serendipity.Windows;

public sealed record CommandEnvelope(string Text, Guid RequestId, long CreatedAt)
{
    public static CommandEnvelope Create(string text) =>
        new(Normalize(text), Guid.NewGuid(), DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());

    public static string Normalize(string input)
    {
        var text = input.Trim();
        text = Regex.Replace(text, @"^serendipity\s*:\s*", "", RegexOptions.IgnoreCase);
        if (string.IsNullOrWhiteSpace(text) || text.Length > 1986)
            throw new ArgumentException("Enter a command of at most 1986 characters.");
        return "Serendipity: " + text;
    }

    public bool IsRetryable(long now) => now >= CreatedAt && now - CreatedAt < 4 * 60_000;
}

public sealed record RuntimeHealth(int ProtocolVersion, string BootId, string Mode);
public sealed record ConversationGrant(bool Requested, string Model, int RemainingMs);
public sealed record MusicOffer(string Title, string RelativePath, string LibraryRoot);
public sealed record TextJobReceipt(long Id, string State);
public sealed record PlaybackGrant(Guid LeaseId, int RemainingMs);
public sealed record VoiceReply(string SpokenText, string TranscriptText, bool RequiresConfirmation, string? BlockedReason, MusicOffer? Music = null, TextJobReceipt? TextJob = null);

public sealed class LocalProtocolException(HttpStatusCode status) : Exception($"Local runtime returned HTTP {(int)status}.")
{
    public HttpStatusCode Status { get; } = status;
}

public sealed class ProtocolClient : IDisposable
{
    private readonly HttpClient http;
    private static readonly Uri LocalBase = new("http://127.0.0.1:4173/");

    public ProtocolClient() : this(new HttpClientHandler
    {
        AllowAutoRedirect = false, UseProxy = false, UseCookies = false
    }) { }

    // Injection seam for protocol tests. Production only uses the fixed loopback handler.
    public ProtocolClient(HttpMessageHandler handler)
    {
        http = new HttpClient(handler) { BaseAddress = LocalBase, Timeout = TimeSpan.FromSeconds(15) };
    }

    private static HttpRequestMessage Request(HttpMethod method, string route, string token)
    {
        if (token.Length < 32 || token.Any(char.IsWhiteSpace))
            throw new ArgumentException("Enter the separate local client credential (32+ characters).");
        var request = new HttpRequestMessage(method, new Uri(LocalBase, route));
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return request;
    }

    private async Task<T> Read<T>(HttpRequestMessage request, CancellationToken cancel)
    {
        using var response = await http.SendAsync(request, cancel);
        if (!response.IsSuccessStatusCode) throw new LocalProtocolException(response.StatusCode);
        return await response.Content.ReadFromJsonAsync<T>(cancellationToken: cancel)
            ?? throw new InvalidDataException("Invalid local runtime response.");
    }

    public async Task<RuntimeHealth> HealthAsync(string token, CancellationToken cancel = default)
    {
        using var request = Request(HttpMethod.Get, "api/health", token);
        var health = await Read<RuntimeHealth>(request, cancel);
        if (health.ProtocolVersion != 1 || string.IsNullOrWhiteSpace(health.BootId))
            throw new InvalidDataException("Unsupported local runtime protocol.");
        return health;
    }

    public async Task<ConversationGrant> ConversationAsync(string token, Guid clientId, string action, CancellationToken cancel)
    {
        if (clientId == Guid.Empty || action is not ("acquire" or "renew" or "release"))
            throw new ArgumentException("Invalid conversation reservation request.");
        using var request = Request(HttpMethod.Post, "api/conversation", token);
        request.Content = JsonContent.Create(new { clientId, action });
        var grant = await Read<ConversationGrant>(request, cancel);
        if (string.IsNullOrWhiteSpace(grant.Model) || grant.RemainingMs < 0 || grant.RemainingMs > 30_000 ||
            (action == "release" ? grant.Requested || grant.RemainingMs != 0 : !grant.Requested || grant.RemainingMs <= 0))
            throw new InvalidDataException("Invalid conversation reservation receipt.");
        return grant;
    }

    private static VoiceReply CheckReply(VoiceReply reply)
    {
        if (reply.SpokenText is null || reply.TranscriptText is null ||
            (reply.TextJob is { } job && (job.Id <= 0 || job.State is not ("queued" or "done" or "failed" or "unknown"))))
            throw new InvalidDataException("Invalid command receipt.");
        return reply;
    }

    public async Task<VoiceReply> FollowReplyAsync(string token, Guid requestId, VoiceReply initial,
        CancellationToken cancel, Func<int, CancellationToken, Task>? delay = null)
    {
        if (requestId == Guid.Empty || CheckReply(initial).TextJob is not { State: "queued" } job)
            throw new ArgumentException("A confirmed queued receipt is required.");
        using var window = CancellationTokenSource.CreateLinkedTokenSource(cancel);
        window.CancelAfter(TimeSpan.FromSeconds(135));
        var wait = delay ?? ((ms, ct) => Task.Delay(ms, ct));
        while (true)
        {
            window.Token.ThrowIfCancellationRequested();
            await wait(1100, window.Token);
            window.Token.ThrowIfCancellationRequested();
            VoiceReply reply;
            try
            {
                using var request = Request(HttpMethod.Get, "api/replies/" + requestId.ToString("D"), token);
                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(window.Token);
                timeout.CancelAfter(TimeSpan.FromSeconds(4));
                reply = CheckReply(await Read<VoiceReply>(request, timeout.Token));
            }
            catch (HttpRequestException) when (!window.IsCancellationRequested) { continue; }
            catch (LocalProtocolException e) when ((int)e.Status >= 500 && !window.IsCancellationRequested) { continue; }
            catch (OperationCanceledException) when (!window.IsCancellationRequested) { continue; }
            window.Token.ThrowIfCancellationRequested();
            if (reply.TextJob?.Id != job.Id || reply.RequiresConfirmation != initial.RequiresConfirmation ||
                reply.BlockedReason != initial.BlockedReason || reply.Music != initial.Music)
                throw new InvalidDataException("Reply no longer matches its original receipt.");
            if (reply.TextJob.State != "queued") return reply;
        }
    }

    public async Task<PlaybackGrant> AcquirePlaybackAsync(string token, Guid clientId, CancellationToken cancel)
    {
        using var request = Request(HttpMethod.Post, "api/playback/acquire", token);
        request.Content = JsonContent.Create(new { clientId });
        var grant = await Read<PlaybackGrant>(request, cancel);
        if (grant.LeaseId == Guid.Empty || grant.RemainingMs is <= 1000 or > 60000)
            throw new InvalidDataException("Invalid playback receipt.");
        return grant;
    }

    public async Task ReleasePlaybackAsync(string token, Guid clientId, Guid leaseId, CancellationToken cancel)
    {
        using var request = Request(HttpMethod.Post, "api/playback/release", token);
        request.Content = JsonContent.Create(new { clientId, leaseId });
        using var response = await http.SendAsync(request, cancel);
        if (!response.IsSuccessStatusCode) throw new LocalProtocolException(response.StatusCode);
    }

    public async Task<VoiceReply> SendAsync(string token, CommandEnvelope envelope, CancellationToken cancel = default)
    {
        using var request = Request(HttpMethod.Post, "api/handle", token);
        request.Content = JsonContent.Create(envelope);
        var reply = await Read<VoiceReply>(request, cancel);
        return CheckReply(reply);
    }

    private static ListenerGrant CheckGrant(ListenerGrant grant)
    {
        if (grant.LeaseId == Guid.Empty || grant.Source != "windows" ||
            string.IsNullOrWhiteSpace(grant.BootId))
            throw new InvalidDataException("Invalid microphone lease receipt.");
        _ = ListeningSession.SafeDeadline(0, grant.RemainingMs);
        return grant;
    }

    public async Task<ListenerGrant> AcquireListeningAsync(string token, Guid clientId, CancellationToken cancel)
    {
        using var request = Request(HttpMethod.Post, "api/listening/acquire", token);
        request.Content = JsonContent.Create(new { clientId, source = "windows" });
        return CheckGrant(await Read<ListenerGrant>(request, cancel));
    }

    public async Task<ListenerGrant> RenewListeningAsync(string token, ListenerIdentity identity, CancellationToken cancel)
    {
        using var request = Request(HttpMethod.Post, "api/listening/renew", token);
        request.Content = JsonContent.Create(identity);
        return CheckGrant(await Read<ListenerGrant>(request, cancel));
    }

    public async Task ReleaseListeningAsync(string token, ListenerIdentity identity, CancellationToken cancel)
    {
        using var request = Request(HttpMethod.Post, "api/listening/release", token);
        request.Content = JsonContent.Create(identity);
        using var response = await http.SendAsync(request, cancel);
        if (!response.IsSuccessStatusCode) throw new LocalProtocolException(response.StatusCode);
    }

    public async Task<VoiceReply> SendListeningAsync(string token, ListenerIdentity identity,
        CommandEnvelope envelope, CancellationToken cancel)
    {
        using var request = Request(HttpMethod.Post, "api/listening/command", token);
        request.Content = JsonContent.Create(new { identity.ClientId, identity.Source, identity.LeaseId,
            envelope.Text, envelope.RequestId, envelope.CreatedAt });
        var reply = await Read<VoiceReply>(request, cancel);
        return CheckReply(reply);
    }

    public void Dispose() => http.Dispose();
}
