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
Check(wakePhrase.ArmedUntil == 39000, "seven-second capture-clock deadline");
Check(wakePhrase.Accept(new("unclear command", .20f), 33000, 34000).Outcome == WakeOutcome.Ignored, "unclear follow-up consumes wake");
Check(wakePhrase.ArmedUntil is null, "unclear command disarms");
Check(wakePhrase.Accept(new("unrelated conversation", .99f), 35000, 36000).Outcome == WakeOutcome.Ignored, "no passive command after unclear follow-up");
Check(wakePhrase.Accept(new("Serendipity", .99f), 40000, 41000).Outcome == WakeOutcome.WaitingForCommand, "rearm explicitly");
Check(wakePhrase.Accept(new("switch the theme to cyberpunk", .99f), 47999, 49000).Command ==
    "Serendipity: switch the theme to cyberpunk", "capture started before deadline may finish after deadline");
Check(wakePhrase.ArmedUntil is null, "successful follow-up disarms");
Check(wakePhrase.Accept(new("another command", .99f), 49000, 50000).Outcome == WakeOutcome.Ignored, "one-shot follow-up");
Check(wakePhrase.Accept(new("Serendipity", .99f), 51000, 52000).Outcome == WakeOutcome.WaitingForCommand, "wake before boundary");
Check(wakePhrase.Accept(new("not a command", .99f), 59000, 60000).Outcome == WakeOutcome.Expired, "exact deadline expired");
Check(wakePhrase.Accept(new("Serendipity", .99f), 61000, 62000).Outcome == WakeOutcome.WaitingForCommand, "wake before punctuation");
Check(wakePhrase.Accept(new("...", .99f), 63000, 64000).Outcome == WakeOutcome.Ignored, "empty follow-up consumes wake");
Check(wakePhrase.Accept(new("passive conversation", .99f), 65000, 66000).Outcome == WakeOutcome.Ignored, "no command after empty follow-up");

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

// Speech is derived only from a validated receipt; full transcript is not spoken.
var speaker = new FakeSpeechOutput();
var accepted = new VoiceReply("The project is ready.", "Private long transcript", false, null);
Check(await SpeechTurn.SpeakReceiptAsync(speaker, "Test voice", accepted, CancellationToken.None), "typed receipt spoken");
Check(speaker.Text == "The project is ready.", "only spoken reply");
var spokenCommand = new WakePhrase().Accept(new("Serendipity, what is next", .95f), 1000, 2000);
Check(spokenCommand.Outcome == WakeOutcome.Command, "spoken route fixture");
var voiceEnvelope = CommandEnvelope.Create(spokenCommand.Command!);
var voiceReceipt = await client.SendAsync(token, voiceEnvelope);
Check(await SpeechTurn.SpeakReceiptAsync(speaker, "Test voice", voiceReceipt, CancellationToken.None), "spoken receipt routed then spoken");
Check(speaker.Text!.StartsWith("Review required."), "review status audible");
Check(SpeechTurn.TextFor(new("I can't do that", "", true, "gate")).StartsWith("Blocked."), "blocked status audible");
Check(SpeechTurn.TextFor(new(new string('x', 1000), "", false, null)).Length <= SpeechTurn.MaxSpokenCharacters, "bounded speech");
using (var canceled = new CancellationTokenSource())
{
    canceled.Cancel();
    int count = speaker.Calls;
    Check(!await SpeechTurn.SpeakReceiptAsync(speaker, "Test voice", accepted, canceled.Token), "canceled playback skipped");
    Check(speaker.Calls == count, "no playback call after cancel");
}
speaker.Finish = false;
Check(!await SpeechTurn.SpeakReceiptAsync(speaker, "Test voice", accepted, CancellationToken.None), "interrupted speech not success");
Check(SpeechTurn.CanRearm(accepted, true, true, true, false, true), "completed response may rearm");
Check(!SpeechTurn.CanRearm(accepted, false, true, true, false, true), "no rearm before playback completion");
Check(!SpeechTurn.CanRearm(accepted, true, true, true, true, true), "muted does not rearm");
Check(!SpeechTurn.CanRearm(accepted, true, true, true, false, false), "stopped generation does not rearm");
Check(!SpeechTurn.CanRearm(accepted, true, false, true, false, true), "rearm opt-in");
Check(!SpeechTurn.CanRearm(voiceReceipt, true, true, true, false, true), "review stops conversational rearm");
Check(!SpeechTurn.CanRearm(null, true, true, true, false, true), "no receipt means no rearm");
Check(!SpeechTurn.CanRearm(new("blocked", "", false, "gate"), true, true, true, false, true), "blocked receipt stops rearm");
Console.WriteLine("Speech output receipt and turn-taking contract checks passed.");

// Playback path validation is hardware-independent; decoding and sound are tested on Ferngrotto.
var library = Path.Combine(Path.GetTempPath(), "serendipity-music-" + Guid.NewGuid());
Directory.CreateDirectory(library);
try
{
    Directory.CreateDirectory(Path.Combine(library, "albums"));
    var track = Path.Combine(library, "albums", "fox.mp3");
    File.WriteAllText(track, "fixture");
    var offer = new MusicOffer("Fox", @"albums\fox.mp3", library);
    Check(MusicPath.Resolve(library, offer) == track, "approved track");
    foreach (var invalid in new[] {
        offer with { RelativePath = @"..\fox.mp3" }, offer with { RelativePath = track },
        offer with { RelativePath = @"albums\fox.mp3:secret" },
        offer with { RelativePath = @"albums\.\fox.mp3" },
        offer with { RelativePath = @"albums\missing.exe" },
        offer with { LibraryRoot = Path.GetDirectoryName(library)! },
        offer with { LibraryRoot = @"\\server\share" },
    })
    {
        bool rejected = false;
        try { MusicPath.Resolve(library, invalid); }
        catch (Exception error) when (error is ArgumentException or IOException or UnauthorizedAccessException) { rejected = true; }
        Check(rejected, "unsafe or missing track rejected");
    }
}
finally { Directory.Delete(library, true); }
Console.WriteLine("Music library path safety checks passed.");

// Account-private agent queue uses a separate, fixed HTTPS endpoint and never the relay.
const string sessionJwt = "fixture.header.signature";
var queueHandler = new QueueHandler();
using (var queue = new AgentQueueClient(queueHandler))
{
    try { await queue.ConnectAsync("local-client-secret"); throw new Exception("non-JWT accepted"); }
    catch (ArgumentException) { }
    Check(queueHandler.Calls.Count == 0, "invalid session not sent");
    var snapshot = await queue.ConnectAsync(sessionJwt);
    Check(queue.AccountId == 17 && snapshot.Count == 2, "account binding from server receipt");
    Check(AgentQueueTurn.IsQueueRead("Serendipity: show agent queue"), "private queue intent");
    Check(AgentQueueTurn.IsQueueRead("what are my open tasks?"), "spoken status question");
    Check(!AgentQueueTurn.IsQueueRead("create a task for slime city"), "not a write");
    Check(!AgentQueueTurn.IsQueueRead("show agent queue and delete everything"), "no compound guess");
    var queueReply = AgentQueueTurn.Reply(await queue.RefreshAsync());
    Check(queueReply.TranscriptText.Contains("#81 [HIGH] Fix layout") &&
        !queueReply.SpokenText.Contains("Fix layout"), "private titles not spoken");
    Check(queueHandler.Calls.All(c => c.Uri == "https://kindrobots.org/api/serendipity/todos" &&
        c.Method == HttpMethod.Get && c.Auth == "Bearer " + sessionJwt), "fixed private GET only");
    queueHandler.UserId = 18;
    try { await queue.RefreshAsync(); throw new Exception("wrong account accepted"); }
    catch (InvalidDataException) { }
    Check(queue.AccountId is null, "mismatch disconnects");
    queueHandler.UserId = 17;
    await queue.ConnectAsync(sessionJwt);
    queueHandler.Status = HttpStatusCode.Unauthorized;
    try { await queue.RefreshAsync(); throw new Exception("expired account accepted"); }
    catch (AgentQueueAuthException) { }
    Check(queue.AccountId is null, "expired session disconnected");
    queueHandler.Status = HttpStatusCode.OK;
    queueHandler.BadCount = true;
    try { await queue.ConnectAsync(sessionJwt); throw new Exception("invalid receipt accepted"); }
    catch (InvalidDataException) { }
    Check(queue.AccountId is null, "bad receipt not connected");
}
Console.WriteLine("Private agent queue account and routing checks passed.");


Check(AgentQueueTurn.DelegateDraft("Serendipity: delegate Improve the tutorial")?.Description == "Improve the tutorial", "delegate intent");
Check(AgentQueueTurn.DelegateDraft("play music") is null, "non-delegate remains local");
using (var dispatchClient = new AgentQueueClient(new DispatchHandler()))
{
    var snapshot = await dispatchClient.ConnectAsync(sessionJwt);
    Check(snapshot.DispatchEnabled && dispatchClient.DispatchEnabled, "server dispatch availability");
    var batch = new AgentBatch(Guid.NewGuid(), true, [new AgentDraft("Fix layout", "Keep cards visible")]);
    var first = await dispatchClient.SubmitAsync(batch);
    var retry = await dispatchClient.SubmitAsync(batch);
    Check(first.RequestId == batch.RequestId && first.Todos[0].Id == retry.Todos[0].Id && retry.Deduplicated, "same work order recovered");
    try { await dispatchClient.SubmitAsync(batch with { Confirmed = false }); throw new Exception("unconfirmed accepted"); }
    catch (ArgumentException) { }
}
Console.WriteLine("Private delegation and submission receipt checks passed.");

// Reusable account commands: exact normalized phrases, allowlisted actions,
// fresh account-bound registry reads, unknown aliases never reach the relay.
Check(CommandAlias.IsRun("Serendipity: run morning check") && CommandAlias.IsRun("run") && !CommandAlias.IsRun("running late"), "run intent detection");
Check(CommandAlias.MappedPhrase("Serendipity, run   Morning  Check?") == "morning check", "phrase normalization");
Check(CommandAlias.MappedPhrase("Serendipity: run") is null && CommandAlias.MappedPhrase("run rm -rf /") is null, "invalid phrase rejected");
Check(CommandAlias.MappedPhrase("turn butterflies on") is null, "non-run text unaffected");
var registryHandler = new RegistryHandler();
using (var registryClient = new AgentQueueClient(registryHandler))
{
    try { await registryClient.ReadCommandsAsync(); throw new Exception("registry read without account"); }
    catch (InvalidOperationException) { }
    await registryClient.ConnectAsync(sessionJwt);
    var registry = await registryClient.ReadCommandsAsync();
    Check(registryHandler.Calls.Last() == "https://kindrobots.org/api/serendipity/commands", "fixed registry endpoint");
    Check(CommandAlias.Resolve(registry, "show work")?.Kind == MappedKind.AgentQueue, "queue mapping");
    var mappedDraft = CommandAlias.Resolve(registry, "fix cards");
    Check(mappedDraft?.Kind == MappedKind.Delegate && mappedDraft.Draft?.Description == "Fix the card layout", "delegate mapping opens draft");
    Check(CommandAlias.Resolve(registry, "party")?.Text == "Serendipity: turn butterflies on", "local effect mapping");
    Check(CommandAlias.Resolve(registry, "unknown phrase") is null, "unknown alias unresolved");
    registryHandler.Mode = "bad-action";
    try { await registryClient.ReadCommandsAsync(); throw new Exception("unlisted action accepted"); }
    catch (InvalidDataException) { }
    registryHandler.Mode = "duplicate";
    try { await registryClient.ReadCommandsAsync(); throw new Exception("duplicate phrase accepted"); }
    catch (InvalidDataException) { }
    registryHandler.Mode = "other-account";
    try { await registryClient.ReadCommandsAsync(); throw new Exception("foreign registry accepted"); }
    catch (InvalidDataException) { }
    Check(registryClient.AccountId is null, "registry account mismatch disconnects");
    registryHandler.Mode = "ok";
    await registryClient.ConnectAsync(sessionJwt);
    registryHandler.Mode = "denied";
    try { await registryClient.ReadCommandsAsync(); throw new Exception("denied registry accepted"); }
    catch (AgentQueueAuthException) { }
    Check(registryClient.AccountId is null, "denied registry disconnects");
}
Console.WriteLine("Reusable command alias and registry checks passed.");

var selectedSpeaker = new AudioDestination("fixture-endpoint", "Paired Bluetooth speaker");
var privateReply = new VoiceReply("Private task details", "Private transcript", true, null);
Check(OutputPolicy.ReplyFor(privateReply, selectedSpeaker, false, false).SpokenText.Contains("on screen"), "selected speaker default generic");
Check(OutputPolicy.ReplyFor(privateReply, selectedSpeaker, true, true).SpokenText.Contains("on screen"), "private reply remains generic");
Check(OutputPolicy.ReplyFor(privateReply, selectedSpeaker, true, false).SpokenText == privateReply.SpokenText, "explicit non-private speech opt-in");
Check(OutputPolicy.ReplyFor(privateReply, AudioDestination.LocalDefault, false, false) == privateReply, "default local behavior unchanged");
Check(OutputPolicy.ReplyFor(privateReply, selectedSpeaker, false, false).RequiresConfirmation, "review status retained");
Check(OutputPolicy.Gain(0) == 0f && OutputPolicy.Gain(50) == 0.5f && OutputPolicy.Gain(100) == 1f, "stream-only volume bounds");
try { OutputPolicy.Gain(101); throw new Exception("invalid gain accepted"); }
catch (ArgumentOutOfRangeException) { }
Console.WriteLine("Audio destination privacy and gain contract checks passed.");


Check(ListeningSession.SafeDeadline(100, 15000) == 14100, "conservative lease deadline");
try { ListeningSession.SafeDeadline(0, 1000); throw new Exception("short grant accepted"); }
catch (InvalidDataException) { }
var leaseHandler = new LeaseHandler();
using (var leaseClient = new ProtocolClient(leaseHandler))
{
    var listening = await ListeningSession.AcquireAsync(leaseClient, token, CancellationToken.None);
    Check(listening.Valid && listening.Identity.Source == "windows", "native lease acquired");
    var spoken = CommandEnvelope.Create("turn butterflies on");
    await listening.SendAsync(spoken, CancellationToken.None);
    await listening.EndAsync();
    Check(leaseHandler.Routes.SequenceEqual(new[] { "/api/listening/acquire", "/api/listening/command", "/api/listening/release" }), "speech route always leased");
    Check(leaseHandler.IdentityMatched, "same client and lease ID on speech and release");
}
Console.WriteLine("Native microphone lease transport checks passed.");

var conversationHandler = new ConversationHandler(token);
using (var conversationClient = new ProtocolClient(conversationHandler))
{
    var id = Guid.NewGuid();
    try { await conversationClient.ConversationAsync(token, Guid.Empty, "acquire", CancellationToken.None); throw new Exception("Empty reservation ID accepted"); }
    catch (ArgumentException) { }
    Check(conversationHandler.Actions.Count == 0, "invalid reservation rejected locally");
    var acquired = await conversationClient.ConversationAsync(token, id, "acquire", CancellationToken.None);
    Check(acquired.Requested && acquired.RemainingMs == 30000, "dedicated reservation accepted");
    var renewed = await conversationClient.ConversationAsync(token, id, "renew", CancellationToken.None);
    Check(renewed.Requested, "reservation renewed with original ID");
    var released = await conversationClient.ConversationAsync(token, id, "release", CancellationToken.None);
    Check(!released.Requested && released.RemainingMs == 0, "shared mode confirmed");
    Check(conversationHandler.Actions.SequenceEqual(new[] { "acquire", "renew", "release" }), "only explicit reservation operations");
    Check(conversationHandler.ClientId == id, "reservation identity retained");
    conversationHandler.BadGrant = true;
    try { await conversationClient.ConversationAsync(token, id, "acquire", CancellationToken.None); throw new Exception("Invalid reservation grant accepted"); }
    catch (InvalidDataException) { }
    conversationHandler.Conflict = true;
    try { await conversationClient.ConversationAsync(token, id, "renew", CancellationToken.None); throw new Exception("Conflict ignored"); }
    catch (LocalProtocolException e) when (e.Status == HttpStatusCode.Conflict) { }
    Check(conversationHandler.Actions.Last() == "renew", "no silent reacquisition");
}
Console.WriteLine("Native dedicated conversation protocol checks passed.");

// Confirmed queued receipts are followed by GET, never another command POST.
var replyHandler = new QueuedReplyHandler(token, command.RequestId);
using (var replyClient = new ProtocolClient(replyHandler))
{
    var initial = new VoiceReply("queued", "queued", false, null, TextJob: new(42, "queued"));
    Task NoWait(int _, CancellationToken ct) { ct.ThrowIfCancellationRequested(); return Task.CompletedTask; }
    var completed = await replyClient.FollowReplyAsync(token, command.RequestId, initial, CancellationToken.None, NoWait);
    Check(completed.TextJob?.State == "done" && completed.SpokenText == "completed answer", "terminal reply delivered");
    Check(replyHandler.Reads == 3, "transient error and queued receipt followed");
    var id = Guid.NewGuid();
    var grant = await replyClient.AcquirePlaybackAsync(token, id, CancellationToken.None);
    Check(grant.LeaseId != Guid.Empty && grant.RemainingMs == 60000, "exclusive typed playback grant");
    await replyClient.ReleasePlaybackAsync(token, id, grant.LeaseId, CancellationToken.None);
    Check(replyHandler.PlaybackReleased, "same playback lease released");
    replyHandler.WrongJob = true;
    try { await replyClient.FollowReplyAsync(token, command.RequestId, initial, CancellationToken.None, NoWait); throw new Exception("wrong job accepted"); }
    catch (InvalidDataException) { }
    replyHandler.WrongJob = false;
    replyHandler.Expired = true;
    try { await replyClient.FollowReplyAsync(token, command.RequestId, initial, CancellationToken.None, NoWait); throw new Exception("expired receipt accepted"); }
    catch (LocalProtocolException e) when (e.Status == HttpStatusCode.NotFound) { }
    using var canceled = new CancellationTokenSource();
    canceled.Cancel();
    int before = replyHandler.Reads;
    try { await replyClient.FollowReplyAsync(token, command.RequestId, initial, canceled.Token, NoWait); throw new Exception("cancellation ignored"); }
    catch (OperationCanceledException) { }
    Check(replyHandler.Reads == before, "canceled turn never reads");
    int speechCalls = speaker.Calls;
    Check(!await SpeechTurn.SpeakReceiptAsync(speaker, "Test voice", initial, CancellationToken.None), "queued acknowledgement is not spoken");
    Check(speaker.Calls == speechCalls, "no speech before completion");
    Check(!SpeechTurn.CanRearm(initial, true, true, true, false, true), "queued receipt cannot rearm");
    Check(!SpeechTurn.CanRearm(initial with { TextJob = new(42, "failed") }, true, true, true, false, true), "failed receipt cannot rearm");
}
Console.WriteLine("Native queued reply and playback ownership checks passed.");

sealed class QueuedReplyHandler(string token, Guid requestId) : HttpMessageHandler
{
    private readonly Guid playback = Guid.NewGuid();
    private Guid playbackClient;
    public int Reads { get; private set; }
    public bool WrongJob { get; set; }
    public bool Expired { get; set; }
    public bool PlaybackReleased { get; private set; }
    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancel)
    {
        if (request.RequestUri!.GetLeftPart(UriPartial.Authority) != "http://127.0.0.1:4173" ||
            request.Headers.Authorization?.ToString() != "Bearer " + token)
            throw new Exception("Wrong reply transport.");
        HttpResponseMessage Result(HttpStatusCode status, string body) => new(status)
        {
            Content = new StringContent(body, Encoding.UTF8, "application/json")
        };
        var path = request.RequestUri.AbsolutePath;
        if (path == "/api/replies/" + requestId.ToString("D") && request.Method == HttpMethod.Get)
        {
            Reads++;
            if (Expired) return Result(HttpStatusCode.NotFound, "{}");
            if (Reads == 1) return Result(HttpStatusCode.ServiceUnavailable, "{}");
            var state = Reads == 2 ? "queued" : "done";
            return Result(HttpStatusCode.OK, JsonSerializer.Serialize(new
            {
                spokenText = state == "done" ? "completed answer" : "waiting",
                transcriptText = state, requiresConfirmation = false,
                textJob = new { id = WrongJob ? 99 : 42, state }
            }));
        }
        if (request.Method != HttpMethod.Post ||
            path is not ("/api/playback/acquire" or "/api/playback/release"))
            throw new Exception("Unexpected route; reply follow must never enqueue.");
        using var json = JsonDocument.Parse(await request.Content!.ReadAsStringAsync(cancel));
        var data = json.RootElement;
        var id = data.GetProperty("clientId").GetGuid();
        if (path.EndsWith("acquire"))
        {
            playbackClient = id;
            return Result(HttpStatusCode.OK, JsonSerializer.Serialize(new { leaseId = playback, remainingMs = 60000 }));
        }
        if (id != playbackClient || data.GetProperty("leaseId").GetGuid() != playback)
            throw new Exception("Playback identity changed.");
        PlaybackReleased = true;
        return Result(HttpStatusCode.OK, """{"released":true}""");
    }
}

sealed class ConversationHandler(string token) : HttpMessageHandler
{
    public List<string> Actions { get; } = [];
    public Guid ClientId { get; private set; }
    public bool BadGrant { get; set; }
    public bool Conflict { get; set; }
    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancel)
    {
        if (request.RequestUri!.AbsoluteUri != "http://127.0.0.1:4173/api/conversation" ||
            request.Method != HttpMethod.Post || request.Headers.Authorization?.ToString() != "Bearer " + token)
            throw new Exception("Invalid reservation transport.");
        var payload = await request.Content!.ReadAsStringAsync(cancel);
        using var json = JsonDocument.Parse(payload);
        var action = json.RootElement.GetProperty("action").GetString()!;
        var id = json.RootElement.GetProperty("clientId").GetGuid();
        if (ClientId != Guid.Empty && ClientId != id) throw new Exception("Reservation identity changed.");
        if (json.RootElement.EnumerateObject().Count() != 2 || payload.Contains(token)) throw new Exception("Unexpected reservation fields.");
        ClientId = id;
        Actions.Add(action);
        var body = JsonSerializer.Serialize(new { requested = action != "release", model = "qwen3:4b", remainingMs = BadGrant ? 60000 : action == "release" ? 0 : 30000 });
        return new HttpResponseMessage(Conflict ? HttpStatusCode.Conflict : HttpStatusCode.OK)
        {
            Content = new StringContent(body, Encoding.UTF8, "application/json")
        };
    }
}

sealed class LeaseHandler : HttpMessageHandler
{
    private readonly Guid lease = Guid.NewGuid();
    private Guid clientId;
    public bool IdentityMatched { get; private set; } = true;
    public List<string> Routes { get; } = [];
    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancel)
    {
        var route = request.RequestUri!.AbsolutePath;
        Routes.Add(route);
        using var json = JsonDocument.Parse(await request.Content!.ReadAsStringAsync(cancel));
        var data = json.RootElement;
        if (route == "/api/listening/acquire") clientId = data.GetProperty("clientId").GetGuid();
        else IdentityMatched &= data.GetProperty("clientId").GetGuid() == clientId &&
            data.GetProperty("leaseId").GetGuid() == lease && data.GetProperty("source").GetString() == "windows";
        var body = route == "/api/listening/command"
            ? """{"spokenText":"ok","transcriptText":"ok","requiresConfirmation":false}"""
            : JsonSerializer.Serialize(new { leaseId = lease, source = "windows", remainingMs = 15000, bootId = "fixture" });
        return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
    }
}

sealed class DispatchHandler : HttpMessageHandler
{
    private string? previous;
    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancel)
    {
        string body;
        if (request.Method == HttpMethod.Get)
            body = """{"success":true,"data":{"userId":17,"count":0,"todos":[],"dispatchEnabled":true}}""";
        else
        {
            if (request.RequestUri!.AbsoluteUri != "https://kindrobots.org/api/serendipity/todos" ||
                request.Headers.Authorization?.ToString() != "Bearer fixture.header.signature")
                throw new Exception("Wrong private request destination.");
            var payload = await request.Content!.ReadAsStringAsync(cancel);
            if (previous is not null && payload != previous) throw new Exception("Retry body changed.");
            using var json = JsonDocument.Parse(payload);
            var id = json.RootElement.GetProperty("requestId").GetGuid();
            body = JsonSerializer.Serialize(new { success = true, data = new {
                userId = 17, requestId = id, todos = new[] { new { id = 91, status = "OPEN" } }, deduplicated = previous is not null
            }});
            previous = payload;
        }
        return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
    }
}

sealed class QueueHandler : HttpMessageHandler
{
    public int UserId { get; set; } = 17;
    public bool BadCount { get; set; }
    public HttpStatusCode Status { get; set; } = HttpStatusCode.OK;
    public List<(string Uri, HttpMethod Method, string? Auth)> Calls { get; } = [];
    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancel)
    {
        Calls.Add((request.RequestUri!.AbsoluteUri, request.Method, request.Headers.Authorization?.ToString()));
        var body = JsonSerializer.Serialize(new { success = true, data = new {
            userId = UserId, count = BadCount ? 7 : 2,
            todos = new[] {
                new { id = 81, title = "Fix layout", priority = "HIGH", dueDate = (string?)null, projectId = 4 },
                new { id = 80, title = "Improve tutorial", priority = "NORMAL", dueDate = (string?)null, projectId = 4 }
            }
        }});
        return Task.FromResult(new HttpResponseMessage(Status)
        {
            Content = new StringContent(body, Encoding.UTF8, "application/json")
        });
    }
}

sealed class RegistryHandler : HttpMessageHandler
{
    public string Mode { get; set; } = "ok";
    public List<string> Calls { get; } = [];
    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancel)
    {
        var uri = request.RequestUri!.AbsoluteUri;
        Calls.Add(uri);
        if (Mode == "denied" && uri.EndsWith("/commands"))
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.Forbidden));
        object body = uri.EndsWith("/todos")
            ? new { success = true, data = new { userId = 17, count = 0, todos = Array.Empty<object>() } }
            : new { success = true, data = new {
                userId = Mode == "other-account" ? 18 : 17,
                commands = new object[] {
                    new { phrase = "show work", action = "agent-queue", instruction = (string?)null },
                    new { phrase = "fix cards", action = "delegate", instruction = "Fix the card layout" },
                    new { phrase = Mode == "duplicate" ? "show work" : "party", action = Mode == "bad-action" ? "shell" : "butterflies-on", instruction = (string?)null },
                } } };
        return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json")
        });
    }
}

sealed class FakeSpeechOutput : ISpeechOutput
{
    public bool Finish { get; set; } = true;
    public int Calls { get; private set; }
    public string? Text { get; private set; }
    public IReadOnlyList<string> Voices() => ["Test voice"];
    public Task<bool> SpeakAsync(string voice, string text, CancellationToken cancel)
    {
        Calls++;
        Text = text;
        return Task.FromResult(Finish && !cancel.IsCancellationRequested);
    }
}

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
