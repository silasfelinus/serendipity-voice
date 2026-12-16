using System.Net;

namespace Serendipity.Windows;

internal sealed class MainForm : Form
{
    private readonly ProtocolClient client = new();
    private readonly AgentQueueClient agentQueue = new();
    private readonly TextBox accountToken = new() { UseSystemPasswordChar = true, Dock = DockStyle.Fill, AccessibleName = "Kind Robots user session credential" };
    private readonly Button accountConnect = new() { Text = "Connect account", AutoSize = true };
    private readonly Button accountDisconnect = new() { Text = "Disconnect account", AutoSize = true };
    private readonly Label accountState = new() { Text = "Agent queue disconnected", AutoSize = true };
    private CancellationTokenSource? privateReadCancellation;
    private bool privateResponse;
    private AgentBatch? pendingDispatch;
    private int? dispatchOwner;
    private AgentDraft? delegation;
    private readonly Button submitWork = new() { Text = "Confirm agent work", AutoSize = true };
    private readonly CancellationTokenSource lifetime = new();
    private readonly NotifyIcon tray = new();
    private readonly System.Windows.Forms.Timer recordingTimer = new() { Interval = MicrophoneCapture.MaxSeconds * 1000 };
    private readonly ComboBox devices = new() { DropDownStyle = ComboBoxStyle.DropDownList, Dock = DockStyle.Fill };
    private readonly TextBox token = new() { UseSystemPasswordChar = true, Dock = DockStyle.Fill, AccessibleName = "Local client credential" };
    private readonly TextBox command = new() { Multiline = true, Dock = DockStyle.Fill, MaxLength = 2000, AccessibleName = "Command to review" };
    private readonly TextBox response = new() { Multiline = true, ReadOnly = true, ScrollBars = ScrollBars.Vertical, Dock = DockStyle.Fill, AccessibleName = "Runtime response" };
    private readonly Label connection = new() { AutoSize = true, Text = "Not connected" };
    private readonly Label micState = new() { AutoSize = true, Text = "Microphone stopped" };
    private readonly Button arm = new() { Text = "Start microphone", AutoSize = true };
    private readonly Button mute = new() { Text = "Mute", AutoSize = true };
    private readonly Button push = new() { Text = "Hold to talk", AutoSize = true };
    private readonly Button record = new() { Text = "Start recording", AutoSize = true };
    private readonly Button refresh = new() { Text = "Refresh devices", AutoSize = true };
    private readonly Button connect = new() { Text = "Check connection", AutoSize = true };
    private readonly Button dedicated = new() { Text = "Enable dedicated conversation", AutoSize = true };
    private readonly Label conversationState = new() { Text = "Shared GPU", AutoSize = true };
    private readonly System.Windows.Forms.Timer conversationTimer = new() { Interval = 10_000 };
    private Guid conversationClientId;
    private string? conversationToken;
    private bool conversationRequested, conversationBusy;
    private int conversationGeneration;
    private readonly Button send = new() { Text = "Send reviewed command", AutoSize = true };
    private readonly Button discard = new() { Text = "Discard pending retry", AutoSize = true };
    private readonly Button wake = new() { Text = "Listen for Serendipity", AutoSize = true };
    private readonly CheckBox routeWake = new() { Text = "Automatically route recognized wake commands", AutoSize = true };
    private readonly System.Windows.Forms.Timer wakeNoticeTimer = new() { Interval = (int)WakePhrase.FollowUpMilliseconds };
    private readonly LocalSpeechOutput speechOutput = new();
    private readonly ComboBox outputs = new() { DropDownStyle = ComboBoxStyle.DropDownList, Width = 230, AccessibleName = "Audio output destination" };
    private readonly Button refreshOutputs = new() { Text = "Refresh outputs", AutoSize = true };
    private readonly NumericUpDown outputVolume = new() { Minimum = 0, Maximum = 100, Value = 50, Width = 65, AccessibleName = "Playback volume percent" };
    private readonly CheckBox shareReplyText = new() { Text = "Speak non-private reply text on selected speaker", AutoSize = true };
    private readonly ComboBox voices = new() { DropDownStyle = ComboBoxStyle.DropDownList, Width = 210, AccessibleName = "Installed Windows voice" };
    private readonly CheckBox speakReplies = new() { Text = "Speak replies", AutoSize = true };
    private readonly CheckBox repeatWake = new() { Text = "Listen again after reply", AutoSize = true };
    private readonly Button stopSpeech = new() { Text = "Stop audio / turn", AutoSize = true };
    private readonly Label speechState = new() { AutoSize = true, Text = "Speech off" };
    private CancellationTokenSource? speakingCancellation;
    private CancellationTokenSource? replyCancellation;
    private readonly MusicPlayback musicPlayer = new();
    private readonly Button chooseLibrary = new() { Text = "Approve music folder", AutoSize = true };
    private readonly Button playMusic = new() { Text = "Play matched track", AutoSize = true };
    private readonly CheckBox autoMusic = new() { Text = "Auto-play matching music", AutoSize = true };
    private readonly Label musicState = new() { Text = "Music off", AutoSize = true };
    private string? approvedLibrary;
    private MusicOffer? musicOffer;
    private CancellationTokenSource? musicCancellation;
    private WakeListener? listener;
    private ListeningSession? microphoneLease;
    private CancellationTokenSource? microphoneOpening;
    private bool openingCapture;
    private bool releasingMicrophone;
    private MicrophoneCapture? capture;
    private bool armed, muted, transcribing, sending, exiting;
    private int generation;
    private CommandEnvelope? pending;
    private string? pendingBoot;

    public MainForm()
    {
        Text = "Serendipity | Kind Robots";
        MinimumSize = new Size(620, 640);
        Size = new Size(760, 800);
        StartPosition = FormStartPosition.CenterScreen;
        Font = new Font("Segoe UI", 10);
        BackColor = Color.FromArgb(247, 248, 252);

        var layout = new TableLayoutPanel { Dock = DockStyle.Fill, Padding = new Padding(16), ColumnCount = 1, RowCount = 17, AutoScroll = true };
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        for (int i = 0; i < 17; i++)
            layout.RowStyles.Add(i == 9 || i == 15 ? new RowStyle(SizeType.Percent, i == 9 ? 35 : 65) : new RowStyle(SizeType.AutoSize));

        layout.Controls.Add(new Label { Text = "SERENDIPITY", Font = new Font(Font, FontStyle.Bold), AutoSize = true }, 0, 0);
        layout.Controls.Add(new Label { Text = "Private Windows microphone • 127.0.0.1:4173 • no cloud listener", AutoSize = true }, 0, 1);
        layout.Controls.Add(Row(new Label { Text = "Local client credential:", AutoSize = true }, connect, connection, dedicated, conversationState), 0, 2);
        layout.Controls.Add(token, 0, 3);
        layout.Controls.Add(Row(new Label { Text = "Kind Robots user session (optional, private):", AutoSize = true }, accountConnect, accountDisconnect, accountState), 0, 4);
        layout.Controls.Add(accountToken, 0, 5);
        layout.Controls.Add(Row(refresh, arm, mute, push, record, wake), 0, 6);
        layout.Controls.Add(devices, 0, 7);
        layout.Controls.Add(Row(micState, routeWake), 0, 8);
        layout.Controls.Add(command, 0, 9);
        layout.Controls.Add(Row(send, discard, submitWork), 0, 10);
        layout.Controls.Add(new Label { Text = "Review speech or type a command before sending. No audio is saved.", AutoSize = true }, 0, 11);
        layout.Controls.Add(Row(speakReplies, voices, repeatWake, stopSpeech, speechState), 0, 12);
        layout.Controls.Add(Row(chooseLibrary, autoMusic, playMusic, musicState), 0, 13);
        layout.Controls.Add(Row(new Label { Text = "Audio output:", AutoSize = true }, outputs, refreshOutputs,
            new Label { Text = "Volume %", AutoSize = true }, outputVolume, shareReplyText), 0, 14);
        layout.Controls.Add(response, 0, 15);
        layout.Controls.Add(new Label { Text = "Closing hides the app and stops the microphone. Quit from the tray.", AutoSize = true }, 0, 16);
        Controls.Add(layout);

        tray.Icon = SystemIcons.Application;
        tray.Text = "Serendipity - microphone stopped";
        tray.Visible = true;
        var menu = new ContextMenuStrip();
        menu.Items.Add("Open", null, (_, _) => ShowWindow());
        menu.Items.Add("Stop microphone", null, (_, _) => Disarm());
        menu.Items.Add("Stop audio / turn", null, (_, _) => StopTurn());
        menu.Items.Add("Quit", null, (_, _) => { exiting = true; Close(); });
        tray.ContextMenuStrip = menu;
        tray.DoubleClick += (_, _) => ShowWindow();

        refresh.Click += (_, _) => RefreshDevices();
        arm.Click += (_, _) => { if (armed) Disarm(); else { armed = true; micState.Text = "Ready. Hold to talk or start recording."; UpdateControls(); } };
        mute.Click += (_, _) => { muted = !muted; if (muted) CancelCapture(); micState.Text = muted ? "Muted" : armed ? "Ready" : "Microphone stopped"; UpdateControls(); };
        push.MouseDown += (_, e) => { if (e.Button == MouseButtons.Left) BeginCapture(); };
        push.MouseUp += (_, e) => { if (e.Button == MouseButtons.Left) StopCapture(false); };
        push.KeyDown += (_, e) => { if (e.KeyCode == Keys.Space) { e.SuppressKeyPress = true; BeginCapture(); } };
        push.KeyUp += (_, e) => { if (e.KeyCode == Keys.Space) { e.SuppressKeyPress = true; StopCapture(false); } };
        record.Click += (_, _) => { if (capture is null && microphoneOpening is null) BeginCapture(); else StopCapture(false); };
        recordingTimer.Tick += (_, _) => StopCapture(false);
        wake.Click += (_, _) => { if (listener is not null || microphoneOpening is not null) CancelCapture(); else BeginWake(); };
        wakeNoticeTimer.Tick += (_, _) =>
        {
            wakeNoticeTimer.Stop();
            if (listener is not null && !muted && armed)
                micState.Text = "Listening locally for Serendipity.";
        };
        Deactivate += (_, _) => { if (capture is not null || (microphoneOpening is not null && openingCapture)) CancelCapture(); };
        connect.Click += async (_, _) => await CheckConnection();
        accountConnect.Click += async (_, _) => await ConnectAccount();
        accountDisconnect.Click += (_, _) => DisconnectAccount();
        submitWork.Click += async (_, _) => await SubmitAgentWork();
        send.Click += async (_, _) => await Send();
        stopSpeech.Click += (_, _) => StopTurn();
        chooseLibrary.Click += (_, _) => ApproveLibrary();
        playMusic.Click += async (_, _) => await PlayMatchedMusic();
        speakReplies.CheckedChanged += (_, _) => { if (!speakReplies.Checked) repeatWake.Checked = false; UpdateControls(); };
        routeWake.CheckedChanged += (_, _) => { if (!routeWake.Checked) repeatWake.Checked = false; UpdateControls(); };
        discard.Click += (_, _) => { pending = null; pendingBoot = null; response.Text = "Pending retry discarded. A new send will use a new command ID."; UpdateControls(); };
        token.TextChanged += (_, _) => { connection.Text = "Not connected"; StopConversation(); UpdateControls(); };
        dedicated.Click += async (_, _) => await ChangeConversation(conversationRequested ? "release" : "acquire");
        conversationTimer.Tick += async (_, _) => await ChangeConversation("renew");
        VisibleChanged += (_, _) => { if (!Visible && !IsDisposed) StopConversation(); };
        FormClosing += OnClosing;
        refreshOutputs.Click += (_, _) => RefreshAudioOutputs();
        outputs.SelectedIndexChanged += (_, _) => {
            shareReplyText.Checked = false;
            speakReplies.Checked = false;
            autoMusic.Checked = false;
            UpdateControls();
        };
        outputs.Items.Add(AudioDestination.LocalDefault);
        outputs.SelectedIndex = 0;
        Shown += (_, _) => { RefreshDevices(); RefreshVoices(); RefreshAudioOutputs(); };
        UpdateControls();
    }

    private static FlowLayoutPanel Row(params Control[] controls)
    {
        var row = new FlowLayoutPanel { Dock = DockStyle.Fill, AutoSize = true, WrapContents = true };
        row.Controls.AddRange(controls);
        return row;
    }

    private void ShowWindow()
    {
        Show(); WindowState = FormWindowState.Normal; Activate();
    }

    private void RefreshDevices()
    {
        devices.Items.Clear();
        try
        {
            foreach (var device in MicrophoneCapture.Devices()) devices.Items.Add(device);
            if (devices.Items.Count > 0) devices.SelectedIndex = 0;
            else micState.Text = "No microphone found. Typed input is available.";
        }
        catch { micState.Text = "Cannot enumerate microphones. Check Windows microphone privacy settings."; }
        UpdateControls();
    }

    private void RefreshVoices()
    {
        voices.Items.Clear();
        try
        {
            foreach (var voice in speechOutput.Voices()) voices.Items.Add(voice);
            if (voices.Items.Count > 0) voices.SelectedIndex = 0;
            else speechState.Text = "No installed speech voice. Text remains available.";
        }
        catch { speechState.Text = "Windows voices unavailable. Text remains available."; }
        UpdateControls();
    }

    private void RefreshAudioOutputs()
    {
        var previous = outputs.SelectedItem as AudioDestination;
        outputs.BeginUpdate();
        try
        {
            outputs.Items.Clear();
            foreach (var destination in LocalAudioOutput.Devices()) outputs.Items.Add(destination);
            if (previous is not null)
            {
                var match = outputs.Items.Cast<AudioDestination>().FirstOrDefault(d => d.Id == previous.Id);
                if (match is not null) outputs.SelectedItem = match;
                else speechState.Text = "Selected output unavailable. Choose a speaker explicitly.";
            }
        }
        catch
        {
            outputs.Items.Clear();
            outputs.Items.Add(AudioDestination.LocalDefault);
            speechState.Text = "Output enumeration unavailable. Choose Windows default explicitly.";
        }
        finally { outputs.EndUpdate(); UpdateControls(); }
    }

    private void UpdateControls()
    {
        bool recording = capture is not null;
        bool listening = listener is not null;
        bool playingMusic = musicCancellation is not null;
        bool available = microphoneOpening is null && !releasingMicrophone && microphoneLease is null && pendingDispatch is null && !playingMusic && armed && !muted && !transcribing && !sending && pending is null && !listening && devices.SelectedItem is MicrophoneDevice;
        wake.Text = listening || (microphoneOpening is not null && !openingCapture) ? "Stop wake listening" : "Listen for Serendipity";
        wake.Enabled = listening || (microphoneOpening is not null && !openingCapture) || (available && !recording);
        routeWake.Enabled = microphoneOpening is null && !releasingMicrophone && microphoneLease is null && !listening && !recording && !transcribing && !sending;
        bool idle = microphoneOpening is null && !releasingMicrophone && microphoneLease is null && !playingMusic && !listening && !recording && !transcribing && !sending;
        accountConnect.Enabled = idle && pending is null && (pendingDispatch is null || agentQueue.AccountId is null);
        submitWork.Enabled = idle && pending is null && agentQueue.AccountId is not null &&
            (pendingDispatch is not null || (delegation is not null && agentQueue.DispatchEnabled));
        submitWork.Text = pendingDispatch is null ? "Confirm agent work" : "Retry same agent request";
        accountDisconnect.Enabled = idle && agentQueue.AccountId is not null;
        accountToken.Enabled = idle && pending is null;
        bool outputSelected = outputs.SelectedItem is AudioDestination;
        outputs.Enabled = idle;
        refreshOutputs.Enabled = idle;
        outputVolume.Enabled = idle;
        shareReplyText.Enabled = idle && outputs.SelectedItem is AudioDestination { Id: not null };
        speakReplies.Enabled = idle && voices.Items.Count > 0 && outputSelected;
        voices.Enabled = idle && speakReplies.Checked;
        repeatWake.Enabled = idle && speakReplies.Checked && routeWake.Checked && voices.Items.Count > 0;
        stopSpeech.Enabled = sending || playingMusic;
        chooseLibrary.Enabled = idle;
        autoMusic.Enabled = idle && approvedLibrary is not null && outputSelected;
        playMusic.Enabled = idle && !muted && approvedLibrary is not null && musicOffer is not null && outputSelected;
        arm.Text = armed ? "Stop microphone" : "Start microphone";
        mute.Text = muted ? "Unmute" : "Mute";
        push.Enabled = available || recording || (microphoneOpening is not null && openingCapture);
        record.Enabled = available || recording || (microphoneOpening is not null && openingCapture);
        record.Text = recording || (microphoneOpening is not null && openingCapture) ? "Stop recording" : "Start recording";
        devices.Enabled = microphoneOpening is null && microphoneLease is null && !releasingMicrophone && !listening && !recording && !transcribing;
        refresh.Enabled = devices.Enabled;
        send.Enabled = microphoneOpening is null && !releasingMicrophone && microphoneLease is null && pendingDispatch is null && !playingMusic && !sending && !recording && !transcribing && !listening;
        connect.Enabled = idle;
        dedicated.Enabled = !conversationBusy && (conversationRequested || (Visible && token.Text.Length >= 32 && !token.Text.Any(char.IsWhiteSpace)));
        dedicated.Text = conversationRequested ? "Return to shared GPU" : "Enable dedicated conversation";
        discard.Enabled = !sending && pending is not null;
        token.Enabled = microphoneOpening is null && microphoneLease is null && !releasingMicrophone && !sending && pending is null && !listening;
        command.ReadOnly = sending || pending is not null || pendingDispatch is not null || listening;
        tray.Text = playingMusic ? "Serendipity - MUSIC PLAYBACK" : speakingCancellation is not null ? "Serendipity - SPEAKING" : muted ? "Serendipity - muted" : listening ? "Serendipity - LOCAL WAKE LISTENING" : recording ? "Serendipity - RECORDING" : armed ? "Serendipity - ready" : "Serendipity - microphone stopped";
    }

    private async Task<ListeningSession?> OpenMicrophone(bool forCapture)
    {
        if (microphoneLease is not null || microphoneOpening is not null || releasingMicrophone) return null;
        int turn = generation;
        using var cancel = CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token);
        microphoneOpening = cancel;
        openingCapture = forCapture;
        micState.Text = "Requesting exclusive microphone ownership...";
        UpdateControls();
        try
        {
            var lease = await ListeningSession.AcquireAsync(client, token.Text, cancel.Token);
            if (exiting || IsDisposed || cancel.IsCancellationRequested || turn != generation || muted || !armed)
            {
                await lease.EndAsync();
                return null;
            }
            microphoneLease = lease;
            return lease;
        }
        catch (LocalProtocolException error) when (error.Status == HttpStatusCode.Conflict)
        {
            if (!exiting && !IsDisposed && turn == generation)
                micState.Text = "Another microphone is listening. Pause the browser listener first.";
        }
        catch
        {
            if (!exiting && !IsDisposed && turn == generation)
                micState.Text = "Microphone ownership unavailable. Connect the relay or use typed input.";
        }
        finally
        {
            microphoneOpening = null;
            if (!exiting && !IsDisposed) UpdateControls();
        }
        return null;
    }

    private async Task ReleaseMicrophone(ListeningSession lease)
    {
        if (!ReferenceEquals(microphoneLease, lease) || releasingMicrophone) return;
        releasingMicrophone = true;
        if (!exiting && !IsDisposed) UpdateControls();
        try { await lease.EndAsync(); }
        finally
        {
            microphoneLease = null;
            releasingMicrophone = false;
            if (!exiting && !IsDisposed) UpdateControls();
        }
    }

    private async void BeginCapture()
    {
        if (musicCancellation is not null || !armed || muted || listener is not null || capture is not null || transcribing || sending || pending is not null || pendingDispatch is not null || devices.SelectedItem is not MicrophoneDevice device) return;
        var lease = await OpenMicrophone(true);
        if (lease is null) return;
        try
        {
            if (!lease.Valid) throw new InvalidOperationException("Microphone ownership lost.");
            capture = new MicrophoneCapture(device.Index, () => lease.Valid);
            recordingTimer.Start();
            micState.Text = "RECORDING - release or stop (20 second limit)";
            UpdateControls();
            _ = ObserveCapture(capture, generation, lease);
        }
        catch { micState.Text = "Microphone unavailable. Check permissions, device selection, and Windows privacy settings."; await ReleaseMicrophone(lease); }
    }

    private void StopCapture(bool discardAudio)
    {
        if (microphoneOpening is not null && openingCapture) microphoneOpening.Cancel();
        recordingTimer.Stop();
        capture?.Stop(discardAudio);
    }

    private void CancelCapture()
    {
        generation++;
        replyCancellation?.Cancel();
        microphoneOpening?.Cancel();
        privateReadCancellation?.Cancel();
        speakingCancellation?.Cancel();
        musicCancellation?.Cancel();
        musicOffer = null;
        wakeNoticeTimer.Stop();
        listener?.Stop();
        StopCapture(true);
        micState.Text = muted ? "Muted" : armed ? "Capture canceled" : "Microphone stopped";
    }

    private void StopTurn()
    {
        CancelCapture();
        privateReadCancellation?.Cancel();
        speakingCancellation?.Cancel();
        musicCancellation?.Cancel();
        musicOffer = null;
        speechState.Text = "Speech/music/automatic rearm stopped.";
        UpdateControls();
    }

    private void Disarm()
    {
        armed = false; CancelCapture(); UpdateControls();
    }

    private async Task ObserveCapture(MicrophoneCapture active, int captureGeneration, ListeningSession lease)
    {
        byte[] audio = [];
        using var leaseLoss = lease.Lost.Register(() => active.Stop(true));
        try
        {
            audio = await active.Completion;
            capture = null;
            recordingTimer.Stop();
            if (!lease.Valid || audio.Length == 0 || captureGeneration != generation || !armed || muted || exiting) return;
            transcribing = true;
            micState.Text = "Recognizing locally...";
            UpdateControls();
            var text = await Task.Run(() => LocalSpeech.Transcribe(audio));
            if (!lease.Valid || captureGeneration != generation || !armed || muted || exiting) return;
            if (string.IsNullOrWhiteSpace(text)) micState.Text = "No confident speech. Try again or type.";
            else
            {
                command.Text = text;
                micState.Text = "Speech captured. Review and send.";
            }
        }
        catch
        {
            capture = null;
            if (captureGeneration == generation && !exiting)
                micState.Text = "Local capture or speech recognition unavailable. Use typed input or check the Windows speech language.";
        }
        finally
        {
            Array.Clear(audio);
            active.Dispose();
            if (!lease.Valid && !exiting && !IsDisposed) micState.Text = "Microphone ownership lost. Listening paused.";
            leaseLoss.Dispose();
            await ReleaseMicrophone(lease);
            transcribing = false;
            if (!IsDisposed && !exiting) { recordingTimer.Stop(); UpdateControls(); }
        }
    }

    private async void BeginWake()
    {
        if (musicCancellation is not null || !armed || muted || listener is not null || capture is not null || transcribing || sending ||
            pending is not null || pendingDispatch is not null || devices.SelectedItem is not MicrophoneDevice device) return;
        bool autoRoute = routeWake.Checked;
        if (token.Text.Length < 32 || token.Text.Any(char.IsWhiteSpace))
        {
            micState.Text = "Enter the local credential before listening.";
            return;
        }
        var lease = await OpenMicrophone(false);
        if (lease is null) return;
        try
        {
            if (!lease.Valid) throw new InvalidOperationException("Microphone ownership lost.");
            int listeningGeneration = ++generation;
            var progress = new Progress<WakeNotice>(notice =>
            {
                if (exiting || listeningGeneration != generation || listener is null || !lease.Valid) return;
                wakeNoticeTimer.Stop();
                if (notice.ArmedUntil is long deadline)
                {
                    long remaining = deadline - Environment.TickCount64;
                    if (remaining <= 0)
                    {
                        micState.Text = "Wake window ended. Listening locally for Serendipity.";
                        return;
                    }
                    wakeNoticeTimer.Interval = (int)Math.Min(remaining, WakePhrase.FollowUpMilliseconds);
                    wakeNoticeTimer.Start();
                }
                micState.Text = notice.Message;
            });
            listener = new WakeListener(device.Index, progress, () => lease.Valid);
            micState.Text = "Listening locally for Serendipity. Stop or mute at any time.";
            UpdateControls();
            _ = ObserveWake(listener, listeningGeneration, autoRoute, lease);
        }
        catch
        {
            micState.Text = "Wake listening unavailable. Check microphone permissions or use typed input.";
            await ReleaseMicrophone(lease);
            UpdateControls();
        }
    }

    private async Task ObserveWake(WakeListener active, int listeningGeneration, bool autoRoute, ListeningSession lease)
    {
        string? recognized = null;
        bool failed = false;
        using var leaseLoss = lease.Lost.Register(active.Stop);
        try
        {
            try { recognized = await active.Completion; }
            catch { failed = true; }
            finally
            {
                listener = null;
                leaseLoss.Dispose();
                if (!exiting && !IsDisposed) { wakeNoticeTimer.Stop(); UpdateControls(); }
            }
            if (exiting || IsDisposed || listeningGeneration != generation || !armed || muted) return;
            if (!lease.Valid)
            {
                micState.Text = "Microphone ownership lost. Listening paused.";
                return;
            }
            if (failed)
            {
                micState.Text = "Local recognition unavailable. Check the installed Windows speech language.";
                return;
            }
            if (recognized is null)
            {
                micState.Text = "Wake listening stopped.";
                return;
            }
            command.Text = recognized;
            micState.Text = "Wake command captured. Microphone stopped.";
            if (autoRoute) await Send(fromWake: true, speechLease: lease);
            else micState.Text = "Wake command captured. Review and send.";
        }
        finally { await ReleaseMicrophone(lease); }
    }

    private void ApproveLibrary()
    {
        using var dialog = new FolderBrowserDialog { Description = "Select the same local music folder configured in the runtime" };
        if (dialog.ShowDialog(this) != DialogResult.OK) return;
        approvedLibrary = dialog.SelectedPath;
        musicOffer = null;
        autoMusic.Checked = false;
        musicState.Text = "Folder selected. Request a track.";
        UpdateControls();
    }

    private async Task PlayMatchedMusic()
    {
        if (musicCancellation is not null || muted || sending || listener is not null || capture is not null ||
            transcribing || speakingCancellation is not null || approvedLibrary is null || musicOffer is not MusicOffer offer ||
            outputs.SelectedItem is not AudioDestination destination) return;
        musicOffer = null; // Consume once; a fresh command is required to play again.
        using var stop = CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token);
        musicCancellation = stop;
        generation++;
        musicState.Text = "Opening matched audio...";
        UpdateControls();
        try
        {
            bool completed = await musicPlayer.PlayAsync(approvedLibrary, offer, destination, (int)outputVolume.Value, stop.Token,
                () => musicState.Text = "Playing " + offer.Title);
            if (!exiting && !IsDisposed) musicState.Text = completed ? "Playback ended" : "Playback stopped";
        }
        catch (OperationCanceledException) { if (!exiting && !IsDisposed) musicState.Text = "Playback stopped"; }
        catch { if (!exiting && !IsDisposed) musicState.Text = "Track unavailable, unsafe path or unsupported audio. Check the approved folder."; }
        finally
        {
            // No automatic rearm after music; explicitly start listening again.
            musicCancellation = null;
            if (!exiting && !IsDisposed) UpdateControls();
        }
    }

    private void DisconnectAccount()
    {
        privateReadCancellation?.Cancel();
        agentQueue.Disconnect();
        accountToken.Clear();
        accountState.Text = "Agent queue disconnected";
        if (privateResponse || delegation is not null || pendingDispatch is not null) { response.Clear(); command.Clear(); }
        if (pendingDispatch is not null) response.Text = "An unconfirmed submission was cleared from this session. Check the agent queue before issuing the same instruction again.";
        pendingDispatch = null; dispatchOwner = null; delegation = null;
        privateResponse = false;
        if (!exiting && !IsDisposed) UpdateControls();
    }

    private async Task ConnectAccount()
    {
        if (sending || listener is not null || capture is not null || transcribing ||
            musicCancellation is not null || pending is not null) return;
        if (pendingDispatch is null && delegation is not null)
        {
            delegation = null;
            command.Clear();
        }
        DisconnectPriorResponse();
        sending = true;
        using var cancel = CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token);
        privateReadCancellation = cancel;
        string tokenText = accountToken.Text.Trim();
        accountToken.Clear();
        accountState.Text = "Verifying account...";
        UpdateControls();
        try
        {
            var snapshot = await agentQueue.ConnectAsync(tokenText, cancel.Token);
            if (exiting || IsDisposed || cancel.IsCancellationRequested) { agentQueue.Disconnect(); return; }
            if (pendingDispatch is not null && dispatchOwner != snapshot.UserId)
            {
                pendingDispatch = null; dispatchOwner = null; delegation = null; command.Clear();
            }
            accountState.Text = "Agent queue: account #" + snapshot.UserId + (snapshot.DispatchEnabled ? " | dispatch ready" : " | dispatch off");
            response.Text = pendingDispatch is not null
                ? "Account reconnected. Retry the same agent request."
                : "Account connected. Say Serendipity: show agent queue or delegate an instruction.";
        }
        catch
        {
            agentQueue.Disconnect();
            if (!exiting && !IsDisposed) accountState.Text = "Account not connected. Check session credential or API availability.";
        }
        finally
        {
            privateReadCancellation = null;
            sending = false;
            if (!exiting && !IsDisposed) UpdateControls();
        }
    }

    private void DisconnectPriorResponse()
    {
        if (privateResponse) response.Clear();
        privateResponse = false;
    }

    private async Task<VoiceReply> ReadPrivateQueue()
    {
        using var cancel = CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token);
        privateReadCancellation = cancel;
        privateResponse = true;
        try
        {
            var snapshot = await agentQueue.RefreshAsync(cancel.Token);
            cancel.Token.ThrowIfCancellationRequested();
            return AgentQueueTurn.Reply(snapshot);
        }
        catch
        {
            if (!exiting && !IsDisposed && agentQueue.AccountId is null)
                accountState.Text = "Agent queue disconnected";
            return new VoiceReply("The private agent queue is unavailable.",
                "Connect a valid Kind Robots session and retry. No work order was created.", true, null);
        }
        finally { privateReadCancellation = null; }
    }

    private async Task<(MappedCommand? Command, VoiceReply? Failure)> ResolveRunAlias(string text)
    {
        static VoiceReply Unavailable(string detail) =>
            new("That saved command is unavailable.", detail + " Nothing was sent.", true, null);
        if (CommandAlias.MappedPhrase(text) is not string phrase)
            return (null, Unavailable("Use Serendipity: run followed by a saved phrase."));
        if (agentQueue.AccountId is null)
            return (null, Unavailable("Connect your Kind Robots account to use saved commands."));
        using var cancel = CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token);
        privateReadCancellation = cancel;
        privateResponse = true;
        try
        {
            var registry = await agentQueue.ReadCommandsAsync(cancel.Token);
            cancel.Token.ThrowIfCancellationRequested();
            return CommandAlias.Resolve(registry, phrase) is MappedCommand mapped
                ? (mapped, null)
                : (null, Unavailable("No saved command \"" + phrase + "\" in this account. Add it in Projects > Serendipity > Commands."));
        }
        catch
        {
            if (!exiting && !IsDisposed && agentQueue.AccountId is null)
                accountState.Text = "Agent queue disconnected";
            return (null, Unavailable("The command registry could not be read."));
        }
        finally { privateReadCancellation = null; }
    }

    private async Task SubmitAgentWork()
    {
        if (sending || listener is not null || capture is not null || transcribing || musicCancellation is not null || pending is not null) return;
        if (agentQueue.AccountId is not int owner) { response.Text = "Connect your Kind Robots account first."; return; }
        if (pendingDispatch is not null && dispatchOwner != owner) { response.Text = "The pending request belongs to a different account."; return; }
        if (pendingDispatch is null)
        {
            if (delegation is not AgentDraft draft || !agentQueue.DispatchEnabled) return;
            if (MessageBox.Show(this, "Queue this work for Conductor?\r\n\r\n" + draft.Description,
                "Confirm agent instruction", MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK) return;
            pendingDispatch = new AgentBatch(Guid.NewGuid(), true, [draft]);
            dispatchOwner = owner;
        }
        var batch = pendingDispatch;
        sending = true;
        privateResponse = true;
        using var cancel = CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token);
        privateReadCancellation = cancel;
        int turn = generation;
        UpdateControls();
        try
        {
            var receipt = await agentQueue.SubmitAsync(batch!, cancel.Token);
            if (exiting || IsDisposed || turn != generation || cancel.IsCancellationRequested) return;
            pendingDispatch = null; dispatchOwner = null; delegation = null; command.Clear();
            response.Text = (receipt.Deduplicated ? "Existing request recovered." : "Agent request confirmed.") +
                "\r\n" + string.Join("\r\n", receipt.Todos.Select(t => $"#{t.Id} | {t.Status}"));
        }
        catch
        {
            if (!exiting && !IsDisposed)
            {
                response.Text = "Submission not confirmed. Retry the same request; do not create a duplicate.";
                if (agentQueue.AccountId is null) accountState.Text = "Reconnect the same account to retry.";
            }
        }
        finally
        {
            privateReadCancellation = null;
            sending = false;
            if (!exiting && !IsDisposed) UpdateControls();
        }
    }

    private void StopConversation()
    {
        conversationGeneration++;
        conversationTimer.Stop();
        if (!conversationBusy && conversationToken is not null && !exiting && !IsDisposed)
            _ = ChangeConversation("release");
    }

    private async Task ChangeConversation(string action)
    {
        if (conversationBusy || exiting || IsDisposed) return;
        if (action == "acquire")
        {
            if (!Visible || conversationToken is not null) return;
            conversationClientId = Guid.NewGuid();
            conversationToken = token.Text;
        }
        if (conversationToken is not string credential) return;
        var id = conversationClientId;
        int turn = conversationGeneration;
        conversationBusy = true;
        conversationTimer.Stop();
        UpdateControls();

        async Task<bool> TryRelease()
        {
            try
            {
                using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(4));
                await client.ConversationAsync(credential, id, "release", timeout.Token);
                return true;
            }
            catch { return false; }
        }

        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token);
            timeout.CancelAfter(TimeSpan.FromSeconds(4));
            var grant = await client.ConversationAsync(credential, id, action, timeout.Token);
            if (exiting || IsDisposed) return;
            if (action == "release")
            {
                conversationRequested = false;
                conversationState.Text = "Shared mode requested; active inference finishes safely.";
            }
            else if (turn != conversationGeneration || !Visible || token.Text != credential)
            {
                conversationRequested = false;
                bool released = await TryRelease();
                if (!exiting && !IsDisposed)
                    conversationState.Text = released ? "Shared mode requested." : "Request will expire automatically.";
            }
            else
            {
                conversationRequested = grant.Requested;
                conversationState.Text = "Dedicated requested; awaiting safe GPU handoff.";
                conversationTimer.Start();
            }
        }
        catch
        {
            conversationRequested = false;
            if (!exiting && !IsDisposed)
            {
                bool released = action != "release" && await TryRelease();
                if (!exiting && !IsDisposed)
                    conversationState.Text = released ? "Dedicated request unavailable; shared mode requested." :
                        "Request not confirmed; any outstanding reservation expires automatically.";
            }
        }
        finally
        {
            if (!conversationRequested)
            {
                conversationToken = null;
                conversationClientId = Guid.Empty;
            }
            conversationBusy = false;
            if (!exiting && !IsDisposed) UpdateControls();
        }
    }

    private async Task CheckConnection()
    {
        if (sending) return;
        sending = true; UpdateControls();
        try
        {
            var health = await client.HealthAsync(token.Text, lifetime.Token);
            connection.Text = "Connected: " + health.Mode;
        }
        catch (ArgumentException e) { connection.Text = e.Message; }
        catch (LocalProtocolException e) { connection.Text = e.Message; }
        catch { connection.Text = "Local runtime unavailable"; }
        finally { sending = false; if (!exiting) UpdateControls(); }
    }

    private async Task Send(bool fromWake = false, ListeningSession? speechLease = null)
    {
        if (musicCancellation is not null || sending || listener is not null || capture is not null || transcribing) return;
        if (fromWake && (speechLease is null || !speechLease.Valid)) return;
        if (!fromWake && (microphoneOpening is not null || microphoneLease is not null || releasingMicrophone)) return;
        if (pendingDispatch is not null)
        {
            response.Text = "Resolve the pending agent request using Retry same agent request.";
            return;
        }
        musicOffer = null;
        delegation = null;
        DisconnectPriorResponse();
        int turnGeneration = generation;
        bool wantsRepeat = fromWake && repeatWake.Checked && routeWake.Checked && speakReplies.Checked;
        VoiceReply? receipt = null;
        bool playbackFinished = false;
        sending = true; UpdateControls();
        try
        {
            async Task<VoiceReply?> SendRelay(string text)
            {
                using var turn = speechLease is null
                    ? CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token)
                    : CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token, speechLease.Lost);
                replyCancellation = turn;
                try
                {
                    var credential = token.Text;
                    var health = await client.HealthAsync(credential, turn.Token);
                    if (turnGeneration != generation || exiting || IsDisposed || turn.IsCancellationRequested ||
                        (speechLease is not null && (!speechLease.Valid || speechLease.BootId != health.BootId))) return null;
                    connection.Text = "Connected: " + health.Mode;
                    if (pending is not null && (!pending.IsRetryable(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()) || pendingBoot != health.BootId))
                    {
                        response.Text = "Retry window expired or runtime restarted. The original result is unknown. Discard explicitly before sending again.";
                        return null;
                    }
                    pending ??= CommandEnvelope.Create(text);
                    pendingBoot ??= health.BootId;
                    var envelope = pending;
                    var relayed = speechLease is null
                        ? await client.SendAsync(credential, envelope, turn.Token)
                        : await speechLease.SendAsync(envelope, turn.Token);
                    pending = null; pendingBoot = null;
                    if (turnGeneration != generation || exiting || IsDisposed || turn.IsCancellationRequested ||
                        (speechLease is not null && !speechLease.Valid)) return null;
                    if (relayed.TextJob is not { State: "queued" } job) return relayed;
                    response.Text = $"Text job {job.Id} accepted. Waiting for the local worker; do not resend.";
                    speechState.Text = "Waiting for reply...";
                    try
                    {
                        var completed = await client.FollowReplyAsync(credential, envelope.RequestId, relayed, turn.Token);
                        if (turnGeneration != generation || exiting || IsDisposed || turn.IsCancellationRequested ||
                            (speechLease is not null && !speechLease.Valid)) return null;
                        speechState.Text = completed.TextJob?.State == "done" ? "Reply received" : "Text job did not complete";
                        return completed;
                    }
                    catch (Exception)
                    {
                        if (!exiting && !IsDisposed && turnGeneration == generation)
                        {
                            response.Text = $"Text job {job.Id} was accepted, but reply delivery ended. Check the Text queue; do not resend automatically.";
                            speechState.Text = "Reply unavailable";
                        }
                        return null;
                    }
                }
                finally { replyCancellation = null; }
            }
            VoiceReply DraftReply(AgentDraft draft)
            {
                delegation = draft;
                privateResponse = true;
                return new VoiceReply("Review the agent instruction on screen.", draft.Description +
                    (agentQueue.DispatchEnabled ? "\r\nConfirm agent work to queue it." : "\r\nConnect an account with dispatch enabled first."), true, null);
            }

            VoiceReply reply;
            if (pending is null && CommandAlias.IsRun(command.Text))
            {
                // Reusable command: fresh account registry read; unknown aliases never reach the relay.
                var mapped = await ResolveRunAlias(command.Text);
                if (turnGeneration != generation || exiting || IsDisposed) return;
                if (mapped.Failure is VoiceReply failure) reply = failure;
                else if (mapped.Command!.Kind == MappedKind.AgentQueue)
                {
                    reply = await ReadPrivateQueue();
                    if (turnGeneration != generation || exiting || IsDisposed) return;
                }
                else if (mapped.Command.Kind == MappedKind.Delegate) reply = DraftReply(mapped.Command.Draft!);
                else if (await SendRelay(mapped.Command.Text!) is VoiceReply relayed) reply = relayed;
                else return;
            }
            else if (pending is null && AgentQueueTurn.DelegateDraft(command.Text) is AgentDraft draft)
            {
                reply = DraftReply(draft);
            }
            else if (pending is null && AgentQueueTurn.IsQueueRead(command.Text))
            {
                reply = await ReadPrivateQueue();
                if (turnGeneration != generation || exiting || IsDisposed) return;
            }
            else if (await SendRelay(command.Text) is VoiceReply relayed) reply = relayed;
            else return;
            if (exiting || IsDisposed || turnGeneration != generation || (speechLease is not null && !speechLease.Valid)) return;
            receipt = reply;
            if (reply.BlockedReason is null && reply.RequiresConfirmation) musicOffer = reply.Music;
            response.Text = (reply.RequiresConfirmation ? "REVIEW REQUIRED\r\n" : "") +
                (reply.BlockedReason is null ? "" : "BLOCKED: " + reply.BlockedReason + "\r\n") +
                reply.SpokenText + "\r\n\r\n" + reply.TranscriptText;
            if (speakReplies.Checked && (reply.TextJob is null || reply.TextJob.State == "done") && turnGeneration == generation && !muted &&
                voices.SelectedItem is string voice && outputs.SelectedItem is AudioDestination destination)
            {
                using var stop = speechLease is null
                    ? CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token)
                    : CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token, speechLease.Lost);
                speakingCancellation = stop;
                speechState.Text = "Preparing local speech...";
                UpdateControls();
                var playbackClient = Guid.NewGuid();
                var playbackCredential = token.Text;
                PlaybackGrant? playbackGrant = null;
                try
                {
                    if (speechLease is null)
                    {
                        long started = Environment.TickCount64;
                        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(stop.Token);
                        timeout.CancelAfter(TimeSpan.FromSeconds(4));
                        playbackGrant = await client.AcquirePlaybackAsync(playbackCredential, playbackClient, timeout.Token);
                        long remaining = started + playbackGrant.RemainingMs - 1000 - Environment.TickCount64;
                        if (remaining <= 0) throw new InvalidOperationException("Playback lease expired.");
                        stop.CancelAfter(TimeSpan.FromMilliseconds(remaining));
                    }
                    if (stop.IsCancellationRequested || turnGeneration != generation || exiting || IsDisposed ||
                        (speechLease is not null && !speechLease.Valid)) return;
                    speechState.Text = "Speaking locally...";
                    speechOutput.Destination = destination;
                    speechOutput.Volume = (int)outputVolume.Value;
                    var audibleReply = OutputPolicy.ReplyFor(reply, destination, shareReplyText.Checked, privateResponse);
                    playbackFinished = await SpeechTurn.SpeakReceiptAsync(speechOutput, voice, audibleReply, stop.Token);
                    if (playbackFinished && wantsRepeat)
                    {
                        speechState.Text = "Quiet interval before listening...";
                        await Task.Delay(SpeechTurn.QuietMilliseconds, stop.Token);
                    }
                    if (!exiting && !IsDisposed)
                        speechState.Text = playbackFinished && !stop.IsCancellationRequested ? "Speech finished" : "Speech interrupted";
                    playbackFinished &= !stop.IsCancellationRequested;
                }
                catch (OperationCanceledException) { playbackFinished = false; if (!exiting && !IsDisposed) speechState.Text = "Speech interrupted"; }
                catch { playbackFinished = false; if (!exiting && !IsDisposed) speechState.Text = "Selected audio unavailable; transcript retained. Choose an output explicitly to retry."; }
                finally
                {
                    if (playbackGrant is not null)
                    {
                        try
                        {
                            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(3));
                            await client.ReleasePlaybackAsync(playbackCredential, playbackClient, playbackGrant.LeaseId, timeout.Token);
                        }
                        catch { /* The relay expires this exact playback reservation. */ }
                    }
                    speakingCancellation = null;
                }
            }
        }
        catch (OperationCanceledException) { if (!exiting && !IsDisposed && turnGeneration == generation) response.Text = "Turn canceled or connection lost. Check the queue before repeating."; }
        catch (ArgumentException e) { if (!exiting && !IsDisposed) response.Text = e.Message; }
        catch (LocalProtocolException e) when (e.Status is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden or HttpStatusCode.BadRequest)
        {
            if (!exiting && !IsDisposed) response.Text = e.Message;
            pending = null; pendingBoot = null;
        }
        catch
        {
            if (!exiting && !IsDisposed)
                response.Text = speechLease is not null ? "Speech routing unconfirmed. Do not repeat automatically; check the result before a new command." : pending is null ? "Local runtime unavailable." : "No confirmed response. Retry retains the original request ID.";
        }
        finally
        {
            if (speechLease is not null && pending is not null) { pending = null; pendingBoot = null; }
            bool mayRearm = speechLease?.Valid ?? true;
            if (speechLease is not null) await ReleaseMicrophone(speechLease);
            sending = false;
            if (!exiting && !IsDisposed)
            {
                UpdateControls();
                if (musicOffer is not null && autoMusic.Checked && !muted && turnGeneration == generation)
                    await PlayMatchedMusic();
                else if (musicOffer is null && SpeechTurn.CanRearm(receipt, playbackFinished, wantsRepeat && mayRearm, armed, muted, turnGeneration == generation))
                    BeginWake();
            }
        }
    }

    private void OnClosing(object? sender, FormClosingEventArgs e)
    {
        Disarm();
        DisconnectAccount();
        speakReplies.Checked = false; autoMusic.Checked = false; shareReplyText.Checked = false;
        outputs.SelectedIndex = -1;
        if (!exiting && e.CloseReason == CloseReason.UserClosing)
        {
            e.Cancel = true; Hide(); return;
        }
        exiting = true;
        conversationTimer.Stop();
        conversationTimer.Dispose();
        conversationToken = null;
        lifetime.Cancel();
        tray.Visible = false;
        tray.Dispose();
        wakeNoticeTimer.Dispose();
        recordingTimer.Dispose();
        client.Dispose();
        agentQueue.Dispose();
        lifetime.Dispose();
    }
}
