using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace ShadAssistant
{
    internal static class Program
    {
        [STAThread]
        private static void Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            var testRoot = args.Length == 2 && args[0] == "--self-test" ? Path.GetFullPath(args[1]) : null;
            bool first;
            using (var instance = new Mutex(true, "ShadAssistant.Application.V1", out first))
            {
                if (!first && testRoot == null)
                {
                    MessageBox.Show("ثبت خودکار حضور در شاد از قبل باز است.", "ثبت خودکار حضور در شاد");
                    return;
                }
                Application.Run(new AssistantWindow(testRoot));
            }
        }
    }

    internal sealed class AssistantWindow : Form
    {
        private const string UiOrigin = "https://classes.assistant.invalid";
        private const string ShadOrigin = "https://web.shad.ir";
        private const string FixtureOrigin = "https://fixture.assistant.invalid";
        private readonly string testRoot;
        private readonly string profile;
        private readonly string assets = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "ui");
        private readonly Panel uiPanel = new Panel { Dock = DockStyle.Fill };
        private readonly Panel shadPanel = new Panel { Dock = DockStyle.Fill };
        private readonly Label status = new Label { Dock = DockStyle.Bottom, Padding = new Padding(10, 4, 10, 4),
            TextAlign = ContentAlignment.MiddleRight, AutoEllipsis = true, Visible = false, Height = 37 };
        private readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer { Interval = 12000 };
        private CoreWebView2Controller ui;
        private CoreWebView2Controller shad;
        private string inject;
        private AiClient ai;
        private long requestId;
        private string testNavigation = "pending";

        public AssistantWindow(string testRoot)
        {
            this.testRoot = testRoot;
            profile = testRoot ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ShadAssistant");
            Text = "ثبت خودکار حضور در شاد";
            BackColor = Color.FromArgb(238, 244, 241);
            ForeColor = Color.FromArgb(27, 48, 48);
            Font = new Font("Segoe UI", 10);
            Width = 1050;
            Height = 780;
            MinimumSize = new Size(490, 460);
            StartPosition = FormStartPosition.CenterScreen;
            if (testRoot != null)
            {
                ShowInTaskbar = false;
                Opacity = 0.01;
                StartPosition = FormStartPosition.Manual;
                var bounds = Screen.PrimaryScreen.WorkingArea;
                Location = new Point(bounds.Right + 100, bounds.Bottom + 100);
            }
            var content = new Panel { Dock = DockStyle.Fill };
            content.Controls.Add(shadPanel);
            content.Controls.Add(uiPanel);
            uiPanel.BringToFront();
            var menu = new FlowLayoutPanel { Dock = DockStyle.Top, Height = 50,
                FlowDirection = FlowDirection.RightToLeft, WrapContents = false, Padding = new Padding(5),
                BackColor = Color.FromArgb(216, 233, 226) };
            menu.Controls.Add(MenuButton("برنامه", () => ShowShad(false)));
            menu.Controls.Add(MenuButton("شاد", () => ShowShad(true)));
            menu.Controls.Add(MenuButton("ثبت گفتگو", () => { ShowShad(true); _ = RunUi("captureChat()"); }));
            menu.Controls.Add(MenuButton("ثبت دبیر", () => { ShowShad(true); _ = RunUi("captureTeacher()"); }));
            Controls.Add(content);
            Controls.Add(status);
            Controls.Add(menu);
            uiPanel.SizeChanged += (s, e) => ResizeController(ui, uiPanel);
            shadPanel.SizeChanged += (s, e) => ResizeController(shad, shadPanel);
            timer.Tick += (s, e) => { _ = RunUi("tick()"); };
            Shown += (s, e) => { _ = Initialize(); };
            FormClosed += (s, e) => {
                timer.Dispose();
                SetThreadExecutionState(0x80000000);
                ui?.Close();
                shad?.Close();
            };
        }

        private static Button MenuButton(string label, Action action)
        {
            var button = new Button { Text = label, Width = 100, Height = 34,
                BackColor = Color.FromArgb(245, 253, 249), FlatStyle = FlatStyle.Flat };
            button.FlatAppearance.BorderColor = Color.FromArgb(168, 200, 188);
            button.Click += (s, e) => action();
            return button;
        }

        private static void ResizeController(CoreWebView2Controller controller, Panel parent)
        {
            if (controller != null) controller.Bounds = parent.ClientRectangle;
        }

        private void ShowShad(bool visible)
        {
            if (visible) shadPanel.BringToFront();
            else { uiPanel.BringToFront(); SetHint(""); }
        }

        private void SetHint(string value)
        {
            status.Text = value;
            status.Visible = !string.IsNullOrEmpty(value);
        }

        private async Task Initialize()
        {
            try
            {
                Directory.CreateDirectory(profile);
                inject = File.ReadAllText(Path.Combine(assets, "core.js")) + "\n" +
                    File.ReadAllText(Path.Combine(assets, "shad.js"));
                ai = new AiClient(profile);
                var options = testRoot == null ? null : new CoreWebView2EnvironmentOptions("--disable-gpu");
                var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(profile, "Browser"), options);
                shad = await env.CreateCoreWebView2ControllerAsync(shadPanel.Handle);
                ui = await env.CreateCoreWebView2ControllerAsync(uiPanel.Handle);
                shad.IsVisible = true;
                ui.IsVisible = true;
                ResizeController(shad, shadPanel);
                ResizeController(ui, uiPanel);
                Harden(shad.CoreWebView2, false);
                Harden(ui.CoreWebView2, true);
                ServeLocal(env, ui.CoreWebView2, UiOrigin, assets, new Dictionary<string, string> {
                    { "index.html", "text/html" }, { "style.css", "text/css" },
                    { "core.js", "application/javascript" }, { "app.js", "application/javascript" }
                });
                ui.CoreWebView2.WebMessageReceived += HandleMessage;
                ui.CoreWebView2.Navigate(UiOrigin + "/index.html");
                if (testRoot == null)
                {
                    ui.CoreWebView2.ProcessFailed += ShowBrowserFailure;
                    shad.CoreWebView2.ProcessFailed += ShowBrowserFailure;
                    shad.CoreWebView2.Navigate(ShadOrigin + "/");
                }
                else
                {
                    ServeLocal(env, shad.CoreWebView2, FixtureOrigin, testRoot, new Dictionary<string, string> {
                        { "fixture.html", "text/html" }, { "fixture.js", "application/javascript" }
                    });
                    ShowShad(true);
                    shad.CoreWebView2.NavigationStarting += (s, e) =>
                        testNavigation += "; start=" + e.Uri + ",cancel=" + e.Cancel;
                    shad.CoreWebView2.ProcessFailed += (s, e) =>
                        testNavigation += "; process=" + e.ProcessFailedKind;
                    shad.CoreWebView2.NavigationCompleted += (s, e) =>
                        testNavigation += "; complete=" + (e.IsSuccess ? "success" : e.WebErrorStatus.ToString());
                    shad.CoreWebView2.Navigate(FixtureOrigin + "/fixture.html");
                    await SelfTest.Run(this, testRoot);
                    Close();
                    return;
                }
                ShowShad(false);
                timer.Start();
            }
            catch (Exception error)
            {
                if (testRoot != null)
                {
                    File.WriteAllText(Path.Combine(testRoot, "result.txt"), error.ToString());
                    Close();
                    return;
                }
                SetHint("راه‌اندازی انجام نشد. نصب بودن Microsoft Edge WebView2 Runtime را بررسی کنید.");
            }
        }

        private void Harden(CoreWebView2 view, bool local)
        {
            view.Settings.AreHostObjectsAllowed = false;
            view.Settings.IsWebMessageEnabled = local;
            view.Settings.AreDevToolsEnabled = false;
            view.Settings.AreDefaultContextMenusEnabled = false;
            view.Settings.AreBrowserAcceleratorKeysEnabled = false;
            view.NewWindowRequested += (s, e) => e.Handled = true;
            view.PermissionRequested += (s, e) => e.State = CoreWebView2PermissionState.Deny;
            view.NavigationStarting += (s, e) => {
                if (local) e.Cancel = !string.Equals(e.Uri, UiOrigin + "/index.html", StringComparison.Ordinal);
                else e.Cancel = !Allowed(e.Uri, testRoot == null ? ShadOrigin : FixtureOrigin);
            };
        }

        private void ShowBrowserFailure(object sender, CoreWebView2ProcessFailedEventArgs e)
        {
            if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited ||
                e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited)
                SetHint("مرورگر داخلی بسته شد. برنامه را ببندید و دوباره باز کنید.");
        }

        private static void ServeLocal(CoreWebView2Environment env, CoreWebView2 view, string origin,
            string folder, Dictionary<string, string> files)
        {
            view.AddWebResourceRequestedFilter(origin + "/*", CoreWebView2WebResourceContext.All);
            view.WebResourceRequested += (s, e) => {
                var key = e.Request.Uri.Substring(origin.Length + 1);
                string mime;
                if (!files.TryGetValue(key, out mime))
                {
                    e.Response = env.CreateWebResourceResponse(new MemoryStream(), 404, "Not Found", "Content-Type: text/plain");
                    return;
                }
                var bytes = File.ReadAllBytes(Path.Combine(folder, key));
                e.Response = env.CreateWebResourceResponse(new MemoryStream(bytes, false), 200, "OK",
                    "Content-Type: " + mime + "; charset=utf-8");
            };
        }

        private static bool Allowed(string uri, string origin)
        {
            Uri target;
            return Uri.TryCreate(uri, UriKind.Absolute, out target) && target.UserInfo.Length == 0 &&
                target.GetLeftPart(UriPartial.Authority) == origin;
        }

        private async Task RunUi(string trustedCall)
        {
            if (ui == null || IsDisposed) return;
            try { await ui.CoreWebView2.ExecuteScriptAsync("window.App && window.App." + trustedCall); }
            catch (Exception e) when (e is InvalidOperationException || e is COMException) { }
        }

        private async void HandleMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            if (e.Source != UiOrigin + "/index.html") return;
            object id = null;
            try
            {
                var message = Json.Map(Json.Parse(e.WebMessageAsJson));
                id = message["id"];
                var operation = Json.Get(message, "op");
                var args = Json.Map(message["args"]);
                var value = await Perform(operation, args);
                Reply(new { id, ok = true, value });
            }
            catch (Exception error)
            {
                if (id != null) Reply(new { id, ok = false, error = AiClient.UserError(error) });
            }
        }

        private void Reply(object response)
        {
            if (IsDisposed || ui?.CoreWebView2.Source != UiOrigin + "/index.html") return;
            ui.CoreWebView2.PostWebMessageAsJson(Json.Encode(response));
        }

        private async Task<object> Perform(string operation, Dictionary<string, object> args)
        {
            switch (operation)
            {
                case "view": ShowShad(Json.Bool(args, "visible")); return true;
                case "hint": SetHint(Json.Get(args, "text")); return true;
                case "keepAwake":
                    SetThreadExecutionState(Json.Bool(args, "active") ? 0x80000001 : 0x80000000);
                    return true;
                case "saveKey": ai.Save(Json.Get(args, "base"), Json.Get(args, "key")); return true;
                case "hasKey": return ai.Has(Json.Get(args, "base"));
                case "forgetKey": ai.Forget(); return true;
                case "saveReport":
                    var reportPath = Path.Combine(profile, "shad-dom-report.txt");
                    File.WriteAllText(reportPath, Json.Get(args, "text"));
                    return reportPath;
                case "answer": return await ai.Answer(args);
                case "voiceQuestion":
                    if (!ai.Has(Json.Get(args, "base"))) throw new DisplayException("کلید API این سرویس را وارد کنید.");
                    var media = await ReadShad("audio", new { group = args["group"], id = args["id"] }, true);
                    return media == null ? null : await ai.Transcribe(args, (Voice)media);
                case "shad":
                    var command = Json.Get(args, "command");
                    if (command == "audio") throw new DisplayException("مسیر دریافت صدا معتبر نیست.");
                    return await ReadShad(command, args["args"]);
                default: throw new DisplayException("درخواست برنامه شناخته نشد.");
            }
        }

        internal async Task<object> EvaluateShad(string script)
        {
            if (shad == null || !Allowed(shad.CoreWebView2.Source, testRoot == null ? ShadOrigin : FixtureOrigin))
                throw new DisplayException("نمای شاد هنوز بارگذاری نشده است.");
            return Json.Parse(await shad.CoreWebView2.ExecuteScriptAsync(script));
        }

        internal string TestNavigation => testNavigation + " / " + (shad?.CoreWebView2.Source ?? "") +
            " / UI " + (ui?.CoreWebView2.Source ?? "") + " / " + shadPanel.ClientSize;

        internal async Task<object> ReadShad(string command, object args, bool audio = false)
        {
            var token = (++requestId).ToString(System.Globalization.CultureInfo.InvariantCulture);
            var key = Json.Encode(token);
            var call = "window.__shadAssist.start(" + key + "," + Json.Encode(command) + "," + Json.Encode(args) + ")";
            var started = await EvaluateShad("window.__shadAssist ? " + call +
                " : (() => {" + inject + "\nreturn " + call + ";})()");
            if (!(started is bool) || !(bool)started) throw new DisplayException("فرمان شاد آماده نیست.");
            try
            {
                var deadline = DateTime.UtcNow.AddSeconds(command == "captureTeacher" ? 37 : audio ? 24 : 12);
                while (DateTime.UtcNow < deadline)
                {
                    var value = await EvaluateShad("window.__shadAssist?.take(" + key + ")");
                    if (value == null) { await Task.Delay(135); continue; }
                    var response = Json.Map(value);
                    if (!Json.Bool(response, "ok")) throw new DisplayException(Json.Get(response, "error"));
                    var outcome = response.ContainsKey("value") ? response["value"] : null;
                    if (!audio || outcome == null) return outcome;
                    var metadata = Json.Map(outcome);
                    var length = Convert.ToInt32(metadata["length"]);
                    if (length <= 0 || length > 7 * 1024 * 1024) return null;
                    using (var stream = new MemoryStream(length))
                    {
                        for (int position = 0; position < length; position += 24000)
                        {
                            var chunk = await EvaluateShad("window.__shadAssist?.chunk(" + key + "," + position + ")") as string;
                            var bytes = Convert.FromBase64String(chunk ?? "");
                            if (bytes.Length != Math.Min(24000, length - position)) return null;
                            stream.Write(bytes, 0, bytes.Length);
                        }
                        return new Voice(stream.ToArray(), Json.Get(metadata, "ext"));
                    }
                }
                throw new DisplayException("نمای شاد پاسخ نداد. اتصال و ورود به شاد را بررسی کنید.");
            }
            finally
            {
                try { await EvaluateShad("window.__shadAssist?.release(" + key + ")"); }
                catch (Exception e) when (e is DisplayException || e is COMException || e is InvalidOperationException) { }
            }
        }

        [DllImport("kernel32.dll")]
        private static extern uint SetThreadExecutionState(uint flags);
    }

    internal static class Json
    {
        private static JavaScriptSerializer Serializer() => new JavaScriptSerializer { MaxJsonLength = 2 * 1024 * 1024 };
        public static string Encode(object value) => Serializer().Serialize(value);
        public static object Parse(string value) => Serializer().DeserializeObject(value);
        public static Dictionary<string, object> Map(object value) => (Dictionary<string, object>)value;
        public static string Get(Dictionary<string, object> map, string key)
        {
            object value;
            return map.TryGetValue(key, out value) ? value as string ?? "" : "";
        }
        public static bool Bool(Dictionary<string, object> map, string key)
        {
            object value;
            return map.TryGetValue(key, out value) && value is bool && (bool)value;
        }
    }

    internal sealed class DisplayException : Exception
    {
        public DisplayException(string message) : base(message) { }
    }

    internal sealed class Voice
    {
        public byte[] Bytes { get; }
        public string Extension { get; }
        public Voice(byte[] bytes, string extension) { Bytes = bytes; Extension = extension; }
    }
}
