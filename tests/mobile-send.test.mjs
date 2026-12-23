import fs from "fs";
import path from "path";
import { JSDOM } from "jsdom";

const src = "source";
const ui = (f) => fs.readFileSync(path.join(src, "ui", f), "utf8");

// Mobile-style Shad composer: a distinct green send button that sends on TAP (click),
// NOT on Enter (Enter does nothing here). This mirrors the Android report.
const html = `<!doctype html><html lang="fa" dir="rtl"><body>
<div id="page-chats" class="whole page-chats">
  <tab-conversation class="page-component">
    <div class="sidebar-header topbar"><div class="chat-info-container"><div class="chat-info">
      <div class="person"><div class="content"><div class="top"><div class="user-title"><span class="peer-title">هوش مصنوعی-105</span></div></div></div></div>
    </div></div></div>
    <div class="bubbles no-select"><div class="bubbles-inner has-rights is-chat"></div></div>
    <div id="emoji-dropdown" class="chat-input">
      <div class="chat-input-container"><div class="new-message-wrapper">
        <div class="input-message-container"><div class="input-message-input">
          <div class="composer_rich_textarea" contenteditable="true" dir="auto"></div>
          <textarea name="draftMessage" style="display:none"></textarea>
        </div></div>
        <button class="send-button" aria-label="ارسال"><span class="rbico rbico-send"></span></button>
      </div></div>
    </div>
  </tab-conversation>
</div></body></html>`;

const dom = new JSDOM(html, { runScripts: "outside-only", pretendToBeVisual: true, url: "https://web.shad.ir/#c=g0dqh95018f4f50ca842be564787b768" });
const { window } = dom;
const { document } = window;
window.Element.prototype.getClientRects = () => [{ width: 100, height: 30 }];
window.Element.prototype.getBoundingClientRect = () => ({ width: 120, height: 34, left: 10, top: 20, right: 130, bottom: 54, x: 10, y: 20 });
window.document.execCommand = () => false;
// Force Android mobile detection.
Object.defineProperty(window.navigator, "userAgent", { value: "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36", configurable: true });
Object.defineProperty(window.navigator, "maxTouchPoints", { value: 5, configurable: true });

window.eval(ui("core.js"));
window.eval(ui("shad.js"));

const composer = document.querySelector(".composer_rich_textarea");
const sendBtn = document.querySelector(".send-button");
let sent = 0, enterSent = 0;
function doSend() {
  const text = composer.textContent.trim();
  if (!text) return;
  const group = document.createElement("div");
  group.className = "bubbles-group";
  group.dataset.msgId = "own-" + (++sent);
  group.innerHTML = '<div class="bubble is-out hide-name is-read"><div class="bubble-content-wrapper"><div class="bubble-content"><div class="message"><div rb-message-text><div rb-copyable>' + text + '</div></div></div></div></div></div>';
  document.querySelector(".bubbles-inner").append(group);
  composer.textContent = "";
}
// Mobile: only tapping the send button sends. Enter does nothing.
sendBtn.addEventListener("click", doSend);
composer.addEventListener("keydown", () => { enterSent++; }); // counts but never sends

const assist = window.__shadAssist;
let id = 0;
function run(command, args) {
  const key = String(++id);
  if (!assist.start(key, command, args)) throw new Error("not registered " + command);
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    (function poll() {
      const r = assist.take(key);
      if (r) { assist.release(key); return r.ok ? resolve(r.value) : reject(new Error(r.error)); }
      if (Date.now() - t0 > 9000) return reject(new Error("timeout " + command));
      setTimeout(poll, 40);
    })();
  });
}
let pass = 0, fail = 0;
const ok = (n, c, e = "") => { c ? (pass++, console.log("PASS:", n)) : (fail++, console.log("FAIL:", n, e)); };

const group = (await run("captureChat", {})).group;
ok("group captured", group.title.includes("105"), JSON.stringify(group));
await run("open", { group });

const s = await run("send", { group, body: "سلام  الياس ذاکری - حاضر", after: Date.now() - 60000 });
// NEW mobile contract: shad.js syncs the model and hands off a NATIVE trusted tap to the host.
ok("mobile: send returns native handoff", s.state === "native", JSON.stringify(s));
ok("mobile: native carries body", s.data && s.data.body === "سلام  الياس ذاکری - حاضر", JSON.stringify(s.data));
ok("mobile: native has button coords + dpr", s.data && s.data.x > 0 && s.data.y > 0 && s.data.dpr >= 1, JSON.stringify(s.data));
ok("mobile: composer text kept for native tap", composer.textContent.trim() === "سلام  الياس ذاکری - حاضر", composer.textContent);
// Simulate the host's native trusted tap on the send button (what MainActivity does).
sendBtn.click();
ok("mobile: host native tap sends message", sent === 1, "sent=" + sent);
ok("mobile: sent text matches", sent === 1 && document.querySelector(".bubble.is-out [rb-copyable]").textContent === "سلام  الياس ذاکری - حاضر");

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
