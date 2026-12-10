using NAudio.Wave;

namespace Serendipity.Windows;

public static class MusicPath
{
    // The approved folder must be local and exactly match the runtime root.
    // Reject junctions/symlinks, device paths, traversal and alternate streams.
    public static string Resolve(string approvedRoot, MusicOffer offer)
    {
        if (string.IsNullOrWhiteSpace(approvedRoot) || string.IsNullOrWhiteSpace(offer.LibraryRoot) ||
            string.IsNullOrWhiteSpace(offer.RelativePath) || string.IsNullOrWhiteSpace(offer.Title))
            throw new ArgumentException("Select the approved local music library first.");
        var root = Path.TrimEndingDirectorySeparator(Path.GetFullPath(approvedRoot));
        var offered = Path.TrimEndingDirectorySeparator(Path.GetFullPath(offer.LibraryRoot));
        if (!Path.IsPathFullyQualified(approvedRoot) || !Path.IsPathFullyQualified(offer.LibraryRoot) ||
            root.StartsWith(@"\\") || offered.StartsWith(@"\\") ||
            !root.Equals(offered, StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("Runtime library does not match the approved local folder.");
        var drive = new DriveInfo(Path.GetPathRoot(root)!);
        if (drive.DriveType != DriveType.Fixed && drive.DriveType != DriveType.Removable)
            throw new ArgumentException("Only local drives are supported.");
        // Validate ancestors too: an approved directory may itself sit below a junction.
        for (DirectoryInfo? dir = new(root); dir is not null; dir = dir.Parent)
        {
            if (!dir.Exists || (dir.Attributes & FileAttributes.ReparsePoint) != 0)
                throw new ArgumentException("Library must be an existing non-linked local directory.");
        }
        var parts = offer.RelativePath.Split(['\\', '/']);
        if (Path.IsPathRooted(offer.RelativePath) || parts.Any(p =>
            p.Length == 0 || p == "." || p == ".." || p.EndsWith(' ') || p.EndsWith('.') ||
            p.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || p.Contains(':')))
            throw new ArgumentException("Invalid music path.");
        var file = Path.GetFullPath(Path.Combine(root, offer.RelativePath));
        var prefix = root.EndsWith(Path.DirectorySeparatorChar) ? root : root + Path.DirectorySeparatorChar;
        if (!file.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("Track is outside the approved folder.");
        string current = root;
        foreach (var part in parts)
        {
            current = Path.Combine(current, part);
            if ((File.GetAttributes(current) & FileAttributes.ReparsePoint) != 0)
                throw new ArgumentException("Linked tracks and folders are not supported.");
        }
        if (!File.Exists(file) || !new[] { ".wav", ".mp3", ".m4a", ".aac", ".flac" }
            .Contains(Path.GetExtension(file), StringComparer.OrdinalIgnoreCase))
            throw new ArgumentException("Track is missing or not a supported local audio format.");
        return file;
    }
}

public sealed class MusicPlayback
{
    public async Task<bool> PlayAsync(string approvedRoot, MusicOffer offer, CancellationToken cancel, Action started)
    {
        cancel.ThrowIfCancellationRequested();
        var file = MusicPath.Resolve(approvedRoot, offer);
        // No shell, URL, external player or process. Windows decoder availability varies.
        using var reader = new AudioFileReader(file);
        using var output = new WaveOutEvent();
        var completed = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        output.PlaybackStopped += (_, args) =>
        {
            if (args.Exception is not null) completed.TrySetException(args.Exception);
            else completed.TrySetResult(!cancel.IsCancellationRequested);
        };
        output.Init(reader);
        output.Volume = 0.5f;
        cancel.ThrowIfCancellationRequested();
        output.Play();
        using var registration = cancel.Register(() =>
        {
            try { output.Stop(); } catch (Exception error) { completed.TrySetException(error); }
        });
        started();
        // A lost driver callback must not leave playback controls stuck forever.
        var maxWait = reader.TotalTime + TimeSpan.FromSeconds(30);
        return await completed.Task.WaitAsync(maxWait) && !cancel.IsCancellationRequested;
    }
}
