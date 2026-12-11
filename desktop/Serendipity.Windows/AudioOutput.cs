using NAudio.CoreAudioApi;
using NAudio.Wave;
using NAudio.Wave.SampleProviders;

namespace Serendipity.Windows;

public sealed record AudioDestination(string? Id, string Name)
{
    public static AudioDestination LocalDefault { get; } = new(null, "Windows default output");
    public override string ToString() => Name;
}

public static class OutputPolicy
{
    public static float Gain(int percent)
        => percent is >= 0 and <= 100 ? percent / 100f : throw new ArgumentOutOfRangeException(nameof(percent));

    // An explicitly selected speaker may be shared. Even opt-in full speech
    // does not expose private queue titles, instructions or account receipts.
    public static VoiceReply ReplyFor(VoiceReply reply, AudioDestination destination,
        bool allowReplyText, bool privateResponse)
        => destination.Id is not null && (!allowReplyText || privateResponse)
            ? reply with { SpokenText = "A Serendipity response is ready on screen." }
            : reply;
}

public static class LocalAudioOutput
{
    public static IReadOnlyList<AudioDestination> Devices()
    {
        var results = new List<AudioDestination> { AudioDestination.LocalDefault };
        using var enumerator = new MMDeviceEnumerator();
        foreach (var device in enumerator.EnumerateAudioEndPoints(DataFlow.Render, DeviceState.Active))
        {
            using (device) results.Add(new AudioDestination(device.ID, device.FriendlyName));
        }
        return results;
    }

    // No endpoint-wide volume changes. Gain is applied to this stream only.
    // A missing/disconnected explicit endpoint fails closed; never replay
    // automatically through the default speaker after a partial playback.
    public static async Task<bool> PlayAsync(ISampleProvider source, TimeSpan duration,
        AudioDestination destination, int volume, CancellationToken cancel, Action started)
    {
        cancel.ThrowIfCancellationRequested();
        using var enumerator = destination.Id is null ? null : new MMDeviceEnumerator();
        using var device = destination.Id is null ? null : enumerator!.GetDevice(destination.Id);
        if (device is not null && (device.State != DeviceState.Active || device.DataFlow != DataFlow.Render ||
            !string.Equals(device.ID, destination.Id, StringComparison.Ordinal)))
            throw new InvalidOperationException("Selected output is unavailable.");
        using IWavePlayer player = device is null
            ? new WaveOutEvent()
            : new WasapiOut(device, AudioClientShareMode.Shared, true, 200);
        var samples = new VolumeSampleProvider(source) { Volume = OutputPolicy.Gain(volume) };
        var completion = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        void Completed(object? sender, StoppedEventArgs args)
        {
            if (args.Exception is not null) completion.TrySetException(args.Exception);
            else completion.TrySetResult(!cancel.IsCancellationRequested);
        }
        player.PlaybackStopped += Completed;
        try
        {
            player.Init(samples.ToWaveProvider());
            cancel.ThrowIfCancellationRequested();
            player.Play();
            using var registration = cancel.Register(() =>
            {
                try { player.Stop(); } catch (Exception error) { completion.TrySetException(error); }
            });
            started();
            return await completion.Task.WaitAsync(duration + TimeSpan.FromSeconds(30), cancel)
                && !cancel.IsCancellationRequested;
        }
        finally
        {
            player.PlaybackStopped -= Completed;
        }
    }
}
