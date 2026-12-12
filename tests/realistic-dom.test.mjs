import fs from "fs";
import path from "path";
import { JSDOM } from "jsdom";

const src = "source";
const ui = (f) => fs.readFileSync(path.join(src, "ui", f), "utf8");

// A harder, more realistic Shad/Telegram-Web-K-style layout where the OLD selectors fail.
const html = `<!doctype html><html lang="fa" dir="rtl"><body>
  <div class="sidebar"><div class="im_dialog_peer active" data-peer-id="g1"><span class="peer-title">کلاس علوم</span></div></div>
  <div class="chat-view">
    <div class="topbar"><div class="chat-info"><span class="peer-title">کلاس علوم</span></div></div>
    <div class="im_history_wrap"><div class="bubbles">
      <div class="im_message_wrap" data-mid="p1" data-timestamp="${Date.now()}">
        <div class="im_message_body"><div class="message-poll">
          <div class="poll-question">حضور و غیاب امروز</div>
          <label class="poll-option" role="checkbox" aria-checked="false"><span>حاضر</span></label>
          <label class="poll-option" role="checkbox" aria-checked="false"><span>غایب</span></label>
        </div></div>
      </div>
    </div></div>
    <div class="im-send-wrapper">
      <div class="composer_rich_textarea" contenteditable="true" role="textbox"></div>
      <button class="send-button" aria-label="ارسال"></button>
    </div>
  </div>
</body></html>`;

const dom = new JSDOM(html, { runScripts: "outside-only", pretendToBeVisual: true, url: "https://web.shad.ir/" });
const { window } = dom;
const { document } = window;
window.Element.prototype.getClientRects = () => [{ width: 100, height: 30 }];
window.Element.prototype.getBoundingClientRect = () => ({ width: 120, height: 34, left: 10, top: 20, right: 130, bottom: 54, x: 10, y: 20 });
window.document.execCommand = () => false;

window.eval(ui("core.js"));
window.eval(ui("shad.js"));

// Wire behaviors so we can prove the adapter clicks the right nodes.
const pollEl = document.querySelector(".message-poll");
const options = [...pollEl.querySelectorAll(".poll-option")];
options.forEach((opt) => opt.addEventListener("click", () => {
  opt.setAttribute("aria-checked", "true");
  opt.classList.add("is-chosen");
}));
const composer = document.querySelector(".composer_rich_textarea");
const sendBtn = document.querySelector(".send-button");
let sentCount = 0;
sendBtn.addEventListener("click", () => {
  const text = composer.textContent.trim();
  if (!text) return;
  const wrap = document.createElement("div");
  wrap.className = "im_message_wrap is-out";
  wrap.dataset.mid = "own-" + (++sentCount);
  wrap.dataset.timestamp = String(Date.now());
  wrap.innerHTML = '<div class="im_message_body"><div class="message-text"></div></div>';
  wrap.querySelector(".message-text").textContent = text;
  document.querySelector(".bubbles").append(wrap);
  composer.textContent = "";
});

const assist = window.__shadAssist;
let id = 0;
function run(command, args) {
  const key = String(++id);
  if (!assist.start(key, command, args)) throw new Error("not registered: " + command);
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    (function poll() {
      const r = assist.take(key);
      if (r) { assist.release(key); return r.ok ? resolve(r.value) : reject(new Error(r.error)); }
      if (Date.now() - t0 > 8000) return reject(new Error("timeout " + command));
      setTimeout(poll, 40);
    })();
  });
}
let pass = 0, fail = 0;
const ok = (n, c, e = "") => { c ? (pass++, console.log("PASS:", n)) : (fail++, console.log("FAIL:", n, e)); };

const group = (await run("captureChat", {})).group;
ok("group captured", group.title === "کلاس علوم", JSON.stringify(group));

const p = await run("poll", { group, minTime: Date.now() - 7200000 });
ok("realistic poll detected as ready", p.state === "ready", JSON.stringify(p));

const v = await run("vote", { group, minTime: Date.now() - 7200000, id: p.id });
ok("realistic vote done", v.state === "done", JSON.stringify(v));
ok("حاضر checkbox chosen", options[0].classList.contains("is-chosen"), options[0].className);

// Now test the text-send path on a chat with no poll: remove the poll, then send.
pollEl.remove();
const s = await run("send", { group, body: "حاضر", after: Date.now() - 60000 });
ok("composer found without .chat-input/.im_send_panel", s.state === "done", JSON.stringify(s));
ok("message actually sent", sentCount === 1, "sent=" + sentCount);

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
