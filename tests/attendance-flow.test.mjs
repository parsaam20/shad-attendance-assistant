import fs from "fs";
import path from "path";
import { JSDOM } from "jsdom";

const src = "source";
const ui = (f) => fs.readFileSync(path.join(src, "ui", f), "utf8");
const fixtureHtml = fs.readFileSync(path.join(src, "tests", "fixture.html"), "utf8");
const fixtureJs = fs.readFileSync(path.join(src, "tests", "fixture.js"), "utf8");

const dom = new JSDOM(fixtureHtml, { runScripts: "outside-only", pretendToBeVisual: true, url: "https://web.shad.ir/" });
const { window } = dom;
const { document } = window;

// jsdom has no layout; fake visibility so all()/visible() work.
window.Element.prototype.getClientRects = function () { return [{ width: 100, height: 30 }]; };
window.Element.prototype.getBoundingClientRect = function () {
  return { width: 120, height: 34, left: 10, top: 20, right: 130, bottom: 54, x: 10, y: 20 };
};
window.document.execCommand = function () { return false; };
window.URL.createObjectURL = () => "blob:fake";

// Load core, then the fixture (needs StudyCore), then the adapter.
window.eval(ui("core.js"));
window.eval(fixtureJs);
window.eval(ui("shad.js"));

const assist = window.__shadAssist;
let id = 0;
function run(command, args) {
  const key = String(++id);
  const started = assist.start(key, command, args);
  if (!started) throw new Error("command not registered: " + command);
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const poll = () => {
      const r = assist.take(key);
      if (r) {
        assist.release(key);
        if (r.ok) resolve(r.value);
        else reject(new Error(r.error));
        return;
      }
      if (Date.now() - t0 > 8000) return reject(new Error("timeout: " + command));
      setTimeout(poll, 40);
    };
    poll();
  });
}

let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { if (cond) { pass++; console.log("PASS:", name); } else { fail++; console.log("FAIL:", name, extra); } };

const now = Date.now();
const chat = await run("captureChat", {});
const group = chat.group;
ok("captureChat found group", group && group.title === "علوم", JSON.stringify(group));

await run("open", { group });
ok("open returned", true);

// attendancePoll: the fixture has a fresh poll (id "20" at Date.now()).
const poll = await run("poll", { group, minTime: now - 7200000 });
ok("poll state ready", poll.state === "ready", JSON.stringify(poll));

const vote = await run("vote", { group, minTime: now - 7200000, id: poll.id });
ok("vote done", vote.state === "done", JSON.stringify(vote));
ok("fixture voteClicks>0", window.voteClicks > 0, "clicks=" + window.voteClicks);

// send "حاضر" (new chat / no poll path): open g2 which has no poll.
const chat2 = await (async () => {
  // switch to g2 by clicking its row
  const rows = [...document.querySelectorAll(".chatlist-chat")];
  rows.find(r => r.dataset.peerId === "g2").click();
  return run("captureChat", {});
})();
const g2 = chat2.group;
ok("g2 title", g2.title === "اجتماعی", JSON.stringify(g2));
await run("open", { group: g2 });
const sent = await run("send", { group: g2, body: "حاضر", after: now - 60000 });
ok("send done", sent.state === "done", JSON.stringify(sent));
ok("fixture sendClicks>0", window.sendClicks > 0, "clicks=" + window.sendClicks);

// inspect should not throw and should mention composer.
const report = await run("inspect", {});
ok("inspect returns text", typeof report === "string" && report.includes("composer():"), (report || "").slice(0, 120));

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
