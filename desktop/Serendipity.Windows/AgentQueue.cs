using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.RegularExpressions;

namespace Serendipity.Windows;

public sealed record AgentWorkOrder(int Id, string Title, string Priority, DateTimeOffset? DueDate, int? ProjectId);
public sealed record AgentQueueSnapshot(int UserId, int Count, AgentWorkOrder[] Todos, bool DispatchEnabled = false);
public sealed record AgentDraft(string Title, string Description, string Priority = "NORMAL");
public sealed record AgentBatch(Guid RequestId, bool Confirmed, AgentDraft[] Orders);
public sealed record AgentTodoReceipt(int Id, string Status);
public sealed record AgentDispatchReceipt(int UserId, Guid RequestId, AgentTodoReceipt[] Todos, bool Deduplicated);
internal sealed record AgentDispatchEnvelope(bool Success, AgentDispatchReceipt? Data);
internal sealed record AgentQueueEnvelope(bool Success, AgentQueueSnapshot? Data);

public sealed class AgentQueueClient : IDisposable
{
    private static readonly Uri Endpoint = new("https://kindrobots.org/api/serendipity/todos");
    private static readonly Uri CommandsEndpoint = new("https://kindrobots.org/api/serendipity/commands");
    private readonly HttpClient http;
    private string? credential;
    public int? AccountId { get; private set; }
    public bool DispatchEnabled { get; private set; }

    public AgentQueueClient() : this(new HttpClientHandler
    {
        AllowAutoRedirect = false, UseCookies = false, UseProxy = false
    }) { }

    public AgentQueueClient(HttpMessageHandler handler)
    {
        http = new HttpClient(handler)
        {
            Timeout = TimeSpan.FromSeconds(12),
            MaxResponseContentBufferSize = 64 * 1024
        };
    }

    public async Task<AgentQueueSnapshot> ConnectAsync(string token, CancellationToken cancel = default)
    {
        Disconnect();
        // Only signed-in user JWTs; the server validates the signature and owner.
        if (token.Length > 8192 || !Regex.IsMatch(token, @"^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$"))
            throw new ArgumentException("A Kind Robots user session credential is required.");
        var snapshot = await ReadAsync(token, cancel);
        cancel.ThrowIfCancellationRequested();
        credential = token;
        AccountId = snapshot.UserId;
        DispatchEnabled = snapshot.DispatchEnabled;
        return snapshot;
    }

    public async Task<AgentQueueSnapshot> RefreshAsync(CancellationToken cancel = default)
    {
        var token = credential ?? throw new InvalidOperationException("Connect your Kind Robots account first.");
        var expected = AccountId;
        try
        {
            var snapshot = await ReadAsync(token, cancel);
            if (snapshot.UserId != expected || credential != token || AccountId != expected)
            {
                Disconnect();
                throw new InvalidDataException("Account binding changed.");
            }
            DispatchEnabled = snapshot.DispatchEnabled;
            return snapshot;
        }
        catch (AgentQueueAuthException)
        {
            Disconnect();
            throw;
        }
    }

    private async Task<AgentQueueSnapshot> ReadAsync(string token, CancellationToken cancel)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, Endpoint);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        request.Headers.CacheControl = new CacheControlHeaderValue { NoCache = true, NoStore = true };
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        using var response = await http.SendAsync(request, cancel);
        if (response.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden)
            throw new AgentQueueAuthException();
        if (!response.IsSuccessStatusCode)
            throw new InvalidOperationException("Agent queue unavailable.");
        var envelope = await response.Content.ReadFromJsonAsync<AgentQueueEnvelope>(cancellationToken: cancel);
        var data = envelope?.Data;
        if (envelope?.Success != true || data is null || data.UserId <= 0 || data.Count < 0 ||
            data.Todos is null || data.Todos.Length != Math.Min(20, data.Count) ||
            data.Todos.Any(t => t is null || t.Id <= 0 || string.IsNullOrWhiteSpace(t.Title) ||
                t.Title.Length > 2000 || t.Priority is not ("HIGH" or "NORMAL" or "LOW") ||
                t.ProjectId is <= 0) ||
            data.Todos.Select(t => t.Id).Distinct().Count() != data.Todos.Length)
            throw new InvalidDataException("Invalid agent queue receipt.");
        return data;
    }

    public async Task<AgentDispatchReceipt> SubmitAsync(AgentBatch batch, CancellationToken cancel = default)
    {
        var token = credential ?? throw new InvalidOperationException("Connect your Kind Robots account first.");
        int expected = AccountId ?? throw new InvalidOperationException("No account binding.");
        if (!batch.Confirmed || batch.RequestId == Guid.Empty || batch.Orders is null ||
            batch.Orders.Length is < 1 or > 5 || batch.Orders.Any(o => o is null ||
                string.IsNullOrWhiteSpace(o.Title) || o.Title.Length > 512 ||
                string.IsNullOrWhiteSpace(o.Description) || o.Description.Length > 4000 ||
                o.Priority is not ("HIGH" or "NORMAL" or "LOW")))
            throw new ArgumentException("Review and confirm valid agent work first.");
        using var request = new HttpRequestMessage(HttpMethod.Post, Endpoint);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        request.Headers.CacheControl = new CacheControlHeaderValue { NoCache = true, NoStore = true };
        request.Content = JsonContent.Create(batch);
        using var response = await http.SendAsync(request, cancel);
        if (response.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden)
        {
            Disconnect();
            throw new AgentQueueAuthException();
        }
        if (!response.IsSuccessStatusCode) throw new InvalidOperationException("Submission not confirmed.");
        var envelope = await response.Content.ReadFromJsonAsync<AgentDispatchEnvelope>(cancellationToken: cancel);
        var data = envelope?.Data;
        if (credential != token || AccountId != expected || data?.UserId != expected)
            throw new InvalidDataException("Account or receipt mismatch.");
        if (envelope?.Success != true || data is null || data.RequestId != batch.RequestId ||
            data.Todos is null || data.Todos.Length != batch.Orders.Length ||
            data.Todos.Any(t => t is null || t.Id <= 0 || t.Status is not ("OPEN" or "DONE" or "ARCHIVED")) ||
            data.Todos.Select(t => t.Id).Distinct().Count() != data.Todos.Length)
            throw new InvalidDataException("Invalid dispatch receipt.");
        return data;
    }

    // Fresh read of the connected account's reusable commands. Same fixed HTTPS
    // origin, session credential and account binding as the queue read.
    public async Task<CommandRegistrySnapshot> ReadCommandsAsync(CancellationToken cancel = default)
    {
        var token = credential ?? throw new InvalidOperationException("Connect your Kind Robots account first.");
        int expected = AccountId ?? throw new InvalidOperationException("No account binding.");
        using var request = new HttpRequestMessage(HttpMethod.Get, CommandsEndpoint);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        request.Headers.CacheControl = new CacheControlHeaderValue { NoCache = true, NoStore = true };
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        using var response = await http.SendAsync(request, cancel);
        if (response.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden)
        {
            Disconnect();
            throw new AgentQueueAuthException();
        }
        if (!response.IsSuccessStatusCode) throw new InvalidOperationException("Command registry unavailable.");
        var envelope = await response.Content.ReadFromJsonAsync<CommandRegistryEnvelope>(cancellationToken: cancel);
        var data = envelope?.Data;
        if (credential != token || AccountId != expected || data?.UserId != expected)
        {
            Disconnect();
            throw new InvalidDataException("Account binding changed.");
        }
        if (envelope?.Success != true || data.Commands is null || data.Commands.Length > 100 ||
            data.Commands.Any(c => !CommandAlias.IsValid(c)) ||
            data.Commands.Select(c => c.Phrase).Distinct().Count() != data.Commands.Length)
            throw new InvalidDataException("Invalid command registry receipt.");
        return data;
    }

    public void Disconnect()
    {
        credential = null;
        AccountId = null;
        DispatchEnabled = false;
    }

    public void Dispose()
    {
        Disconnect();
        http.Dispose();
    }
}

public sealed class AgentQueueAuthException() : Exception("Kind Robots session expired or was denied.") { }

public static class AgentQueueTurn
{
    public static AgentDraft? DelegateDraft(string text)
    {
        var intent = CommandEnvelope.Normalize(text)["Serendipity: ".Length..].Trim();
        var match = Regex.Match(intent, @"^delegate(?: to conductor)?\s*[:,]?\s+(.+)$", RegexOptions.IgnoreCase | RegexOptions.Singleline);
        if (!match.Success || string.IsNullOrWhiteSpace(match.Groups[1].Value)) return null;
        var instruction = match.Groups[1].Value.Trim();
        return new AgentDraft(instruction[..Math.Min(512, instruction.Length)], instruction);
    }

    public static bool IsQueueRead(string text)
    {
        var intent = CommandEnvelope.Normalize(text)["Serendipity: ".Length..].Trim().TrimEnd('?', '.', '!');
        intent = Regex.Replace(intent, @"\s+", " ").ToLowerInvariant();
        return intent is "agent queue" or "show agent queue" or "show the agent queue" or
            "what is in the agent queue" or "what's in the agent queue" or
            "what are my open tasks" or "show open todos" or "list open todos" or
            "show pending agent work" or "what work is queued" or "what is queued for conductor";
    }

    public static VoiceReply Reply(AgentQueueSnapshot snapshot)
    {
        var header = snapshot.Count == 0
            ? "No open agent work orders."
            : $"{snapshot.Count} open agent work order(s). Showing {snapshot.Todos.Length} in pickup order.";
        var items = snapshot.Todos.Select(t =>
            $"#{t.Id} [{t.Priority}] {OneLine(t.Title)}" +
            (t.ProjectId is int p ? $" | Project #{p}" : "") +
            (t.DueDate is DateTimeOffset due ? $" | Due {due:yyyy-MM-dd}" : ""));
        return new VoiceReply("The private agent work queue is on screen.",
            header + "\r\n\r\n" + string.Join("\r\n", items), false, null);
    }

    private static string OneLine(string text) => string.Join(" ", text.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
}
