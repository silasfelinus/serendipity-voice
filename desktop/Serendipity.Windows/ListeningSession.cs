namespace Serendipity.Windows;

public sealed record ListenerIdentity(Guid ClientId, string Source, Guid LeaseId);
public sealed record ListenerGrant(Guid LeaseId, string Source, int RemainingMs, string BootId);

// Conservative deadline measured from the start of each HTTP request, not
// from arrival of the reply. A delayed reply never buys extra listening time.
public sealed class ListeningSession
{
    private readonly ProtocolClient client;
    private readonly string token;
    private readonly CancellationTokenSource stop = new();
    private readonly CancellationTokenSource lost = new();
    private readonly Task heartbeat;
    private long deadline;
    private int ended;
    public ListenerIdentity Identity { get; }
    public string BootId { get; }
    public CancellationToken Lost => lost.Token;
    public bool Valid => !lost.IsCancellationRequested &&
        Environment.TickCount64 < Interlocked.Read(ref deadline);

    private ListeningSession(ProtocolClient client, string token, ListenerIdentity identity,
        ListenerGrant grant, long started)
    {
        this.client = client;
        this.token = token;
        Identity = identity;
        BootId = grant.BootId;
        deadline = SafeDeadline(started, grant.RemainingMs);
        heartbeat = Maintain();
    }

    public static long SafeDeadline(long started, int remainingMs)
    {
        if (remainingMs is <= 1000 or > 15000)
            throw new InvalidDataException("Invalid microphone lease duration.");
        return started + remainingMs - 1000;
    }

    public static async Task<ListeningSession> AcquireAsync(ProtocolClient client, string token,
        CancellationToken cancel)
    {
        var clientId = Guid.NewGuid();
        long started = Environment.TickCount64;
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancel);
        timeout.CancelAfter(TimeSpan.FromSeconds(4));
        var grant = await client.AcquireListeningAsync(token, clientId, timeout.Token);
        var identity = new ListenerIdentity(clientId, "windows", grant.LeaseId);
        var session = new ListeningSession(client, token, identity, grant, started);
        if (cancel.IsCancellationRequested || !session.Valid)
        {
            await session.EndAsync();
            throw new OperationCanceledException("Microphone grant expired or canceled.");
        }
        return session;
    }

    private async Task Maintain()
    {
        try
        {
            while (!stop.IsCancellationRequested)
            {
                await Task.Delay(4000, stop.Token).ConfigureAwait(false);
                if (!Valid) break;
                long started = Environment.TickCount64;
                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(stop.Token);
                timeout.CancelAfter(TimeSpan.FromSeconds(3));
                var grant = await client.RenewListeningAsync(token, Identity, timeout.Token).ConfigureAwait(false);
                if (!Valid || grant.LeaseId != Identity.LeaseId || grant.BootId != BootId) break;
                Interlocked.Exchange(ref deadline, SafeDeadline(started, grant.RemainingMs));
            }
        }
        catch { /* Network or authorization loss stops this listener, never reacquires. */ }
        finally
        {
            try { lost.Cancel(); } catch (AggregateException) { }
        }
    }

    public async Task<VoiceReply> SendAsync(CommandEnvelope command, CancellationToken cancel)
    {
        if (!Valid) throw new InvalidOperationException("Microphone ownership lost.");
        using var linked = CancellationTokenSource.CreateLinkedTokenSource(cancel, Lost);
        return await client.SendListeningAsync(token, Identity, command, linked.Token);
    }

    // Call only after the microphone and recognition worker have stopped.
    public async Task EndAsync()
    {
        if (Interlocked.Exchange(ref ended, 1) != 0) return;
        stop.Cancel();
        await heartbeat.ConfigureAwait(false);
        try
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(3));
            await client.ReleaseListeningAsync(token, Identity, timeout.Token).ConfigureAwait(false);
        }
        catch { /* The relay will expire this exact lease. Never release another owner. */ }
        finally { stop.Dispose(); lost.Dispose(); }
    }
}
