using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Threading.Tasks;

namespace ShadAssistant
{
    internal static class SelfTest
    {
        private static void Require(bool condition, string check)
        {
            if (!condition) throw new InvalidOperationException("FAILED: " + check);
        }

        public static async Task Run(AssistantWindow app, string folder)
        {
            bool fixtureLoaded = false;
            for (int i = 0; i < 80; i++)
            {
                try
                {
                    fixtureLoaded = true.Equals(await app.EvaluateShad("Boolean(window.fixtureReady)"));
                    if (fixtureLoaded) break;
                }
                catch (DisplayException) { }
                await Task.Delay(200);
            }
            Require(fixtureLoaded, "local conversation loaded (" + app.TestNavigation + ")");
            Require(true.Equals(await app.ReadShad("connected", new { })), "rendered conversation connected");
            var captured = Json.Map(await app.ReadShad("captureChat", new { }));
            var group = Json.Map(captured["group"]);
            Require(Json.Get(group, "id") == "peer:g1", "group captured by stable identifier");
            var since = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - 180000;
            var poll = Json.Map(await app.ReadShad("poll", new { group, minTime = since }));
            Require(Json.Get(poll, "state") == "ready" && Json.Get(poll, "id") == "20", "fresh attendance poll found");
            var voted = Json.Map(await app.ReadShad("vote", new { group, minTime = since, id = "20" }));
            Require(Json.Get(voted, "state") == "done", "multi-choice poll sent and confirmed");
            var repeated = Json.Map(await app.ReadShad("vote", new { group, minTime = since, id = "20" }));
            Require(Json.Get(repeated, "state") == "done" && Convert.ToInt32(await app.EvaluateShad("window.voteClicks")) == 1,
                "repeat vote and stale poll skipped");
            var pendingTeacher = app.ReadShad("captureTeacher", new { });
            await Task.Delay(600);
            await app.EvaluateShad("document.querySelector('[data-mid=\"30\"] .message').click()");
            var teacher = Json.Map(Json.Map(await pendingTeacher)["teacher"]);
            Require(Json.Get(teacher, "key") == "peer:t1", "teacher captured with stable identity");
            var messages = (object[])await app.ReadShad("messages", new { group, minTime = since });
            Require(Array.Exists(messages, value =>
            {
                var item = Json.Map(value);
                return Json.Get(item, "id") == "30" && Json.Get(item, "text").Contains("چرا")
                    && Json.Get(Json.Map(item["sender"]), "key") == "peer:t1";
            }), "teacher message text extracted");
            var voice = await app.ReadShad("audio", new { group, id = "31" }, true) as Voice;
            Require(voice != null && voice.Extension == "wav" && voice.Bytes.Length == 60044 &&
                Encoding.ASCII.GetString(voice.Bytes, 0, 4) == "RIFF", "blob voice transferred across multiple chunks");
            var destination = new { id = "peer:g2", title = "اجتماعی", peer = "g2", route = "" };
            Require(true.Equals(await app.ReadShad("open", new { group = destination })), "second chat opened by identity");
            try
            {
                await app.ReadShad("send", new { group, body = "نمونه", reply = "30" });
                throw new InvalidOperationException("FAILED: send to wrong chat was allowed");
            }
            catch (DisplayException) { }
            var present = Json.Map(await app.ReadShad("send", new { group = destination, body = "حاضر", after = since }));
            Require(Json.Get(present, "state") == "done", "presence text sent to correct group");
            await app.ReadShad("send", new { group = destination, body = "حاضر", after = since });
            Require(Convert.ToInt32(await app.EvaluateShad("window.sendClicks")) == 1, "duplicate attendance text skipped");
            Require(true.Equals(await app.ReadShad("open", new { group })), "teacher's group reopened");
            var answered = Json.Map(await app.ReadShad("send", new { group, body = "چون گیاه برای رشد به نور نیاز داره.", reply = "30" }));
            Require(Json.Get(answered, "state") == "done" && Convert.ToInt32(await app.EvaluateShad("window.sendClicks")) == 2,
                "teacher reply sent and confirmed in original group");
            File.WriteAllText(Path.Combine(folder, "result.txt"), "PASS: rendered group capture, poll vote, duplicate prevention, teacher matching, audio chunks, chat safety, text attendance and reply.");
        }
    }
}
