namespace Serendipity.Windows;

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        using var instance = new Mutex(true, "Local\\KindRobots.Serendipity.Windows", out var first);
        if (!first)
        {
            MessageBox.Show("Serendipity is already running in this Windows session.", "Serendipity");
            return;
        }
        ApplicationConfiguration.Initialize();
        Application.Run(new MainForm());
    }
}
