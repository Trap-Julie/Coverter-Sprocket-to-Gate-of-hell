using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: System.Reflection.AssemblyTitle("Sprocket to Gates of Hell Converter")]
[assembly: System.Reflection.AssemblyDescription("Portable Windows launcher for the Sprocket to Gates of Hell converter")]
[assembly: System.Reflection.AssemblyCompany("Sprocket to GoH Converter")]
[assembly: System.Reflection.AssemblyProduct("Sprocket to Gates of Hell Converter")]
[assembly: System.Reflection.AssemblyVersion("0.57.0.0")]
[assembly: System.Reflection.AssemblyFileVersion("0.57.0.0")]

namespace SprocketToGoH
{
    internal sealed class LauncherOptions
    {
        public int Port;
        public string ShutdownToken;
        public bool OpenBrowser = true;

        public static LauncherOptions Parse(string[] args)
        {
            LauncherOptions options = new LauncherOptions();
            for (int index = 0; index < args.Length; index++)
            {
                if (String.Equals(args[index], "--no-browser", StringComparison.OrdinalIgnoreCase))
                {
                    options.OpenBrowser = false;
                }
                else if (String.Equals(args[index], "--port", StringComparison.OrdinalIgnoreCase) && index + 1 < args.Length)
                {
                    int parsed;
                    if (Int32.TryParse(args[++index], out parsed) && parsed > 0 && parsed <= 65535)
                        options.Port = parsed;
                }
                else if (String.Equals(args[index], "--shutdown-token", StringComparison.OrdinalIgnoreCase) && index + 1 < args.Length)
                {
                    options.ShutdownToken = args[++index];
                }
            }
            return options;
        }
    }

    internal sealed class LauncherContext : ApplicationContext
    {
        private readonly string baseDirectory;
        private readonly string logDirectory;
        private readonly string logPath;
        private readonly string url;
        private readonly string shutdownToken;
        private readonly bool openBrowser;
        private readonly object logLock = new object();
        private readonly NotifyIcon trayIcon;
        private readonly System.Windows.Forms.Timer timer;
        private Process serverProcess;
        private DateTime startedAt;
        private DateTime shutdownDeadline;
        private bool ready;
        private bool shuttingDown;
        private bool exitHandled;
        private bool disposed;

        public LauncherContext(LauncherOptions options)
        {
            baseDirectory = AppDomain.CurrentDomain.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar);
            logDirectory = Path.Combine(baseDirectory, "logs");
            logPath = Path.Combine(logDirectory, "launcher.log");
            Directory.CreateDirectory(logDirectory);

            int port = options.Port > 0 ? options.Port : FindFreePort();
            shutdownToken = String.IsNullOrWhiteSpace(options.ShutdownToken)
                ? Guid.NewGuid().ToString("N")
                : options.ShutdownToken;
            openBrowser = options.OpenBrowser;
            url = "http://127.0.0.1:" + port.ToString();

            ContextMenuStrip menu = new ContextMenuStrip();
            menu.Items.Add("Ouvrir l'interface", null, delegate { OpenInterface(); });
            menu.Items.Add("Ouvrir les journaux", null, delegate { OpenLogs(); });
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("Quitter", null, delegate { BeginShutdown(); });

            trayIcon = new NotifyIcon();
            trayIcon.Icon = SystemIcons.Application;
            trayIcon.Text = "Sprocket vers Gates of Hell";
            trayIcon.ContextMenuStrip = menu;
            trayIcon.Visible = true;
            trayIcon.DoubleClick += delegate { OpenInterface(); };

            try
            {
                StartServer(port);
            }
            catch (Exception error)
            {
                Log("ERREUR lancement : " + error);
                trayIcon.Visible = false;
                trayIcon.Dispose();
                MessageBox.Show(
                    "Le convertisseur n'a pas pu démarrer.\n\n" + error.Message + "\n\nJournal : " + logPath,
                    "Sprocket vers Gates of Hell",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error);
                throw;
            }

            timer = new System.Windows.Forms.Timer();
            timer.Interval = 300;
            timer.Tick += OnTimer;
            timer.Start();
        }

        private static int FindFreePort()
        {
            TcpListener listener = new TcpListener(IPAddress.Loopback, 0);
            listener.Start();
            int port = ((IPEndPoint)listener.LocalEndpoint).Port;
            listener.Stop();
            return port;
        }

        private static string Quote(string value)
        {
            return "\"" + value.Replace("\"", "\\\"") + "\"";
        }

        private void StartServer(int port)
        {
            string nodePath = Path.Combine(baseDirectory, "runtime", "node", "node.exe");
            string serverPath = Path.Combine(baseDirectory, "app", "src", "gui", "server.js");
            string appDirectory = Path.Combine(baseDirectory, "app");
            string dotnetRoot = Path.Combine(baseDirectory, "runtime", "dotnet");

            if (!File.Exists(nodePath)) throw new FileNotFoundException("Runtime Node.js introuvable.", nodePath);
            if (!File.Exists(serverPath)) throw new FileNotFoundException("Serveur du convertisseur introuvable.", serverPath);
            if (!Directory.Exists(dotnetRoot)) throw new DirectoryNotFoundException("Runtime .NET introuvable : " + dotnetRoot);

            ProcessStartInfo info = new ProcessStartInfo();
            info.FileName = nodePath;
            info.Arguments = Quote(serverPath) + " --port " + port.ToString() + " --shutdown-token " + Quote(shutdownToken);
            info.WorkingDirectory = appDirectory;
            info.UseShellExecute = false;
            info.CreateNoWindow = true;
            info.WindowStyle = ProcessWindowStyle.Hidden;
            info.RedirectStandardOutput = true;
            info.RedirectStandardError = true;
            info.StandardOutputEncoding = Encoding.UTF8;
            info.StandardErrorEncoding = Encoding.UTF8;
            // ProcessStartInfo.EnvironmentVariables can throw on Windows hosts
            // containing both "Path" and "PATH". Updating this launcher's
            // process environment is case-safe and is inherited by Node and
            // AssetStudio without touching the user's persistent environment.
            Environment.SetEnvironmentVariable("DOTNET_ROOT", dotnetRoot, EnvironmentVariableTarget.Process);
            Environment.SetEnvironmentVariable("DOTNET_MULTILEVEL_LOOKUP", "0", EnvironmentVariableTarget.Process);
            Environment.SetEnvironmentVariable("S2G_PORTABLE", "1", EnvironmentVariableTarget.Process);
            Environment.SetEnvironmentVariable("S2G_APP_LOG_DIR", logDirectory, EnvironmentVariableTarget.Process);

            serverProcess = new Process();
            serverProcess.StartInfo = info;
            serverProcess.EnableRaisingEvents = true;
            serverProcess.OutputDataReceived += delegate(object sender, DataReceivedEventArgs args)
            {
                if (args.Data != null) Log("serveur: " + args.Data);
            };
            serverProcess.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs args)
            {
                if (args.Data != null) Log("serveur erreur: " + args.Data);
            };

            Log("Démarrage version 0.57.0 sur " + url);
            Log("Journal convertisseur : " + Path.Combine(logDirectory, "converter.log"));
            if (!serverProcess.Start()) throw new InvalidOperationException("Le processus serveur n'a pas démarré.");
            serverProcess.BeginOutputReadLine();
            serverProcess.BeginErrorReadLine();
            startedAt = DateTime.UtcNow;
        }

        private void OnTimer(object sender, EventArgs args)
        {
            if (disposed) return;

            if (serverProcess == null || serverProcess.HasExited)
            {
                if (exitHandled) return;
                exitHandled = true;
                timer.Stop();
                int code = serverProcess == null ? -1 : serverProcess.ExitCode;
                Log("Serveur arrêté, code " + code.ToString() + ".");
                if (!shuttingDown && code != 0)
                {
                    MessageBox.Show(
                        "Le serveur du convertisseur s'est arrêté.\n\nJournal : " + logPath,
                        "Sprocket vers Gates of Hell",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error);
                }
                DisposeAndExit();
                return;
            }

            if (shuttingDown)
            {
                if (DateTime.UtcNow >= shutdownDeadline)
                {
                    Log("Arrêt forcé du serveur après expiration du délai.");
                    try { serverProcess.Kill(); } catch { }
                    DisposeAndExit();
                }
                return;
            }

            if (!ready && ProbeServer())
            {
                ready = true;
                Log("Interface prête.");
                trayIcon.ShowBalloonTip(2500, "Convertisseur prêt", "L'interface locale est disponible.", ToolTipIcon.Info);
                if (openBrowser) OpenInterface();
            }
            else if (!ready && DateTime.UtcNow - startedAt > TimeSpan.FromSeconds(45))
            {
                Log("Le serveur n'a pas répondu dans le délai prévu.");
                MessageBox.Show(
                    "Le serveur ne répond pas. Consultez le journal :\n" + logPath,
                    "Sprocket vers Gates of Hell",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error);
                BeginShutdown();
            }
        }

        private bool ProbeServer()
        {
            try
            {
                HttpWebRequest request = (HttpWebRequest)WebRequest.Create(url + "/api/paths");
                request.Method = "GET";
                request.Timeout = 250;
                request.ReadWriteTimeout = 250;
                using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
                    return response.StatusCode == HttpStatusCode.OK;
            }
            catch { return false; }
        }

        private void OpenInterface()
        {
            try
            {
                ProcessStartInfo info = new ProcessStartInfo(url);
                info.UseShellExecute = true;
                Process.Start(info);
            }
            catch (Exception error)
            {
                Log("Impossible d'ouvrir le navigateur : " + error.Message);
                MessageBox.Show(url, "Adresse de l'interface", MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
        }

        private void OpenLogs()
        {
            try
            {
                ProcessStartInfo info = new ProcessStartInfo("explorer.exe", Quote(logDirectory));
                info.UseShellExecute = true;
                Process.Start(info);
            }
            catch (Exception error)
            {
                Log("Impossible d'ouvrir les journaux : " + error.Message);
            }
        }

        private void BeginShutdown()
        {
            if (shuttingDown || disposed) return;
            shuttingDown = true;
            shutdownDeadline = DateTime.UtcNow.AddSeconds(6);
            trayIcon.Text = "Arrêt du convertisseur...";
            Log("Arrêt demandé.");

            try
            {
                HttpWebRequest request = (HttpWebRequest)WebRequest.Create(url + "/api/shutdown");
                request.Method = "POST";
                request.ContentLength = 0;
                request.Timeout = 1200;
                request.Headers["x-s2g-shutdown-token"] = shutdownToken;
                using (HttpWebResponse response = (HttpWebResponse)request.GetResponse()) { }
            }
            catch (Exception error)
            {
                Log("Arrêt HTTP indisponible : " + error.Message);
            }
        }

        private void Log(string message)
        {
            lock (logLock)
            {
                File.AppendAllText(logPath, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff") + " " + message + Environment.NewLine, Encoding.UTF8);
            }
        }

        private void DisposeAndExit()
        {
            if (disposed) return;
            disposed = true;
            timer.Stop();
            timer.Dispose();
            trayIcon.Visible = false;
            trayIcon.Dispose();
            if (serverProcess != null) serverProcess.Dispose();
            ExitThread();
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing && !disposed) BeginShutdown();
            base.Dispose(disposing);
        }
    }

    internal static class Program
    {
        [STAThread]
        private static void Main(string[] args)
        {
            bool ownsMutex;
            using (Mutex mutex = new Mutex(true, "Local\\SprocketToGoHConverter", out ownsMutex))
            {
                if (!ownsMutex)
                {
                    MessageBox.Show(
                        "Le convertisseur est déjà lancé. Utilisez son icône dans la zone de notification.",
                        "Sprocket vers Gates of Hell",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Information);
                    return;
                }

                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                try
                {
                    Application.Run(new LauncherContext(LauncherOptions.Parse(args)));
                }
                catch (Exception error)
                {
                    MessageBox.Show(error.Message, "Sprocket vers Gates of Hell", MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
            }
        }
    }
}
