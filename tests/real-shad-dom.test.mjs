import fs from "fs";
import path from "path";
import { JSDOM } from "jsdom";

const src = "source";
const ui = (f) => fs.readFileSync(path.join(src, "ui", f), "utf8");

// Faithful replica of the real Shad Web DOM captured from the user's page.
const html = `<!doctype html><html lang="fa" dir="rtl"><body>
<div id="page-chats" class="whole page-chats">
  <div id="column-center" class="main-column">
    <tab-conversation class="page-component">
      <div class="sidebar-header topbar is-pinned-message-shown" data-chat-id="g0Dqh95018f4f50ca842be564787b768">
        <div class="chat-info-container">
          <div class="chat-info"><div class="person"><div class="content">
            <div class="top"><div class="user-title"><span class="peer-title">دفتر کلاس 105</span></div></div>
          </div></div></div>
        </div>
      </div>
      <div class="bubbles no-select scrolled-down"><div class="bubbles-inner has-rights is-chat">
        <div class="bubbles-date-group"><div class="bubble service is-date"><div class="bubble-content"><div class="service-msg"><span>شنبه، 21 آذر 1405</span></div></div></div>
          <div class="bubbles-group" data-msg-id="639711890214985">
            <div class="bubble poll-bubble is-group-first is-group-last is-in can-have-tail hide-name">
              <div rb-message-item class="bubble-content-wrapper"><div class="bubble-content"><div class="message">
                <div rb-message-poll><div class="poll-element">
                  <div class="poll-title">حضور و غیاب</div>
                  <div class="poll-desc"><div class="poll-type"><span>نظرسنجی</span></div></div>
                  <div class="poll-answer"><div class="circle-hover"></div><div class="poll-answer-text">هستم</div><div class="poll-line"><div class="poll-line-progress" style="width: 0%;"></div></div></div>
                  <div class="poll-answer"><div class="circle-hover"></div><div class="poll-answer-text">غایب</div><div class="poll-line"><div class="poll-line-progress" style="width: 0%;"></div></div></div>
                  <div class="poll-footer"><div>هنوز کسی رأی نداده</div></div>
                </div></div>
              </div></div></div>
            </div>
          </div>
        </div>
      </div></div>
      <div id="emoji-dropdown" rb-composer class="chat-input im-record-supported">
        <div class="chat-input-container"><div class="chat-input-content"><div class="rows-wrapper chat-input-wrapper">
          <div class="new-message-wrapper">
            <button class="btn-icon rbico-none toggle-emoticons"></button>
            <div class="input-message-container"><div class="input-message-input scrollable">
              <div class="composer_rich_textarea" contenteditable="true" dir="auto" placeholder="پیام بنویسید..."></div>
              <textarea name="draftMessage" class="input-message-input input-field-input-fake" style="display: none;"></textarea>
            </div></div>
            <button class="btn-icon rbico-scheduled btn-scheduled float hide show"></button>
            <div class="btn-send-container"><button class="btn-icon rbico-none btn-send animated-button-icon rp record">
              <span class="rbico rbico-send" hidden></span><span class="rbico rbico-microphone"></span>
            </button></div>
          </div>
        </div></div></div>
      </div>
    </tab-conversation>
  </div>
</div>
</body></html>`;

const dom = new JSDOM(html, { runScripts: "outside-only", pretendToBeVisual: true, url: "https://web.shad.ir/#c=g0dqh95018f4f50ca842be564787b768" });
const { window } = dom;
const { document } = window;
window.Element.prototype.getClientRects = () => [{ width: 100, height: 30 }];
window.Element.prototype.getBoundingClientRect = () => ({ width: 120, height: 34, left: 10, top: 20, right: 130, bottom: 54, x: 10, y: 20 });
window.document.execCommand = () => false;

window.eval(ui("core.js"));
window.eval(ui("shad.js"));

// Simulate Shad behaviors.
const pollEl = document.querySelector(".poll-element");
const answers = [...pollEl.querySelectorAll(".poll-answer")];
answers.forEach((a) => a.addEventListener("click", () => {
  a.classList.add("is-chosen");
  a.querySelector(".poll-line-progress").style.width = "100%";
}));
const composer = document.querySelector(".composer_rich_textarea");
const sendBtn = document.querySelector(".btn-send");
const sendIcon = sendBtn.querySelector(".rbico-send");
const micIcon = sendBtn.querySelector(".rbico-microphone");
let sent = 0, recordClicks = 0;

// Shad's AngularJS model: once the editor has text, the button flips to send-arrow mode.
function syncButton() {
  const has = composer.textContent.trim().length > 0;
  if (has) { sendIcon.hidden = false; micIcon.hidden = true; sendBtn.classList.remove("record"); }
  else { sendIcon.hidden = true; micIcon.hidden = false; sendBtn.classList.add("record"); }
}
composer.addEventListener("input", syncButton);
composer.addEventListener("keyup", syncButton);

function doSend() {
  const text = composer.textContent.trim();
  if (!text) return;
  const group = document.createElement("div");
  group.className = "bubbles-group";
  group.dataset.msgId = "own-" + (++sent);
  group.innerHTML = '<div class="bubble is-out hide-name is-read"><div class="bubble-content-wrapper"><div class="bubble-content"><div class="message"><div rb-message-text><div rb-copyable>' + text + '</div></div></div></div></div></div>';
  document.querySelector(".bubbles-inner").append(group);
  composer.textContent = "";
  syncButton();
}
// Enter sends (Telegram/Shad). Clicking while in microphone/record mode records, does not send.
composer.addEventListener("keydown", (e) => { if (e.key === "Enter") doSend(); });
sendBtn.addEventListener("click", () => {
  if (sendBtn.classList.contains("record")) { recordClicks++; return; }
  doSend();
});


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
      if (Date.now() - t0 > 8000) return reject(new Error("timeout " + command));
      setTimeout(poll, 40);
    })();
  });
}
let pass = 0, fail = 0;
const ok = (n, c, e = "") => { c ? (pass++, console.log("PASS:", n)) : (fail++, console.log("FAIL:", n, e)); };

const group = (await run("captureChat", {})).group;
ok("real header: group captured", group.title.includes("105"), JSON.stringify(group));
await run("open", { group });

const p = await run("poll", { group, minTime: Date.now() - 7200000 });
ok("real DOM: poll detected as ready (id from bubbles-group)", p.state === "ready", JSON.stringify(p));
ok("real DOM: poll id resolved", p.id === "639711890214985", "id=" + p.id);

const v = await run("vote", { group, minTime: Date.now() - 7200000, id: p.id });
ok("real DOM: vote done", v.state === "done", JSON.stringify(v));
ok("real DOM: FIRST option ticked regardless of label (هستم)", answers[0].classList.contains("is-chosen"), answers[0].textContent.trim());
ok("real DOM: second option NOT ticked", !answers[1].classList.contains("is-chosen"), answers[1].textContent.trim());

// Text-send path: remove poll, then send "حاضر" via composer + Enter (button stuck in mic mode).
pollEl.closest(".bubbles-group").remove();
const s = await run("send", { group, body: "حاضر", after: Date.now() - 60000 });
ok("real DOM: composer_rich_textarea found", s.state === "done", JSON.stringify(s));
ok("real DOM: message sent via Enter", sent === 1, "sent=" + sent);
ok("real DOM: mic/record button was NOT clicked", recordClicks === 0, "recordClicks=" + recordClicks);

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
