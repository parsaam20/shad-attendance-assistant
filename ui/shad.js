/* Adapter for the rendered Shad Web conversation. No session credentials are read. */
(() => {
  "use strict";
  if (window.__shadAssist) return;
  const core = StudyCore;
  const slots = new Map();
  const bodyClass = ".bubble,[data-message-id].message,.im_message_wrap";
  const rowClass = ".chatlist-chat,.im_dialog_peer";
  const voiceClass = "audio, audio-element, .audio.is-voice, .voice-message";
  const pollClass = ".poll-element,[data-poll],[class*=poll]:not([class*=answer]):not([class*=option])";
  const choiceClass = ".poll-answer,[data-option],[role=checkbox],[role=radio],[class*=answer-option],[class*=poll-item]";
  const optionTextClass = ".poll-answer-text,[data-option-label],[class*=answer-text],[class*=option-text]";
  const chatRoute = /^#(?:-?\d+|im\?p=[\w@-]+|@[\w.]+|(?:c=)?[gucbs][a-z0-9_-]{8,80})$/i;
  const calendar = new Intl.DateTimeFormat("en-US-u-ca-persian-nu-latn", {
    year: "numeric", month: "numeric", day: "numeric", timeZone: "UTC"
  });
  const months = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور",
    "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const selected = (root, selectors) => [...(root || document).querySelectorAll(selectors)];
  const visible = el => Boolean(el?.getClientRects().length && getComputedStyle(el).visibility !== "hidden");
  const all = (root, selectors) => selected(root, selectors).filter(visible);
  const text = el => (el?.innerText || el?.textContent || "").trim().slice(0, 4000);
  const attr = (el, ...names) => names.map(name => el?.getAttribute(name)).find(Boolean) || "";
  const peer = el => attr(el, "data-peer-id", "data-peer", "peer-id");
  const idOf = el => attr(el, "data-mid", "data-message-id", "data-msg-id", "data-id") ||
    attr(el?.closest?.(".bubbles-group,[data-message-id],[data-msg-id],[data-mid]"), "data-msg-id", "data-message-id", "data-mid", "data-id");
  const shortText = (el, limit = 140) => text(el).replace(/\s+/g, " ").slice(0, limit);
  const isOwn = el => el.matches(".is-out,.outgoing,.own,.im_message_out,[data-outgoing=true]");
  const enabled = el => visible(el) && !el.matches(":disabled,[aria-disabled=true],.disabled");
  const result = (state, note, data) => ({ state, note, data: data || null });

  function rowTitle(row) {
    return shortText(row.querySelector(".peer-title,.dialog-title,.im_dialog_peer_name,.peer_name,.row-title"));
  }
  function rowPeer(row) {
    return peer(row) || peer(row.querySelector("[data-peer-id], [data-peer], [peer-id]"));
  }
  function active() {
    const headers = all(document, ".topbar .chat-info, .topbar .chat-info-container, tab-conversation .im_page_peer");
    for (const header of headers) {
      const titleNode = header.querySelector(".peer-title,.peer_name,.im_page_peer_name,.person-name");
      const title = shortText(titleNode);
      if (!title) continue;
      const root = header.closest(".chat,tab-conversation") ||
        header.closest(".topbar")?.parentElement ||
        header.parentElement;
      if (!root || !root.querySelector(".bubbles,.chat-input,.im_history_wrap,.im_send_panel")) continue;
      const activeRow = all(document, rowClass).find(row =>
        row.matches(".active,.is-active,.selected,[aria-selected=true],[aria-current=true]") &&
        core.words(rowTitle(row)) === core.words(title));
      const groupPeer = peer(titleNode) || peer(header) || peer(root) || (activeRow ? rowPeer(activeRow) : "");
      const route = chatRoute.test(location.hash) ? location.hash : "";
      const id = groupPeer ? "peer:" + groupPeer : route ? "route:" + route : "title:" + core.words(title);
      return { root, group: { id, title, peer: groupPeer, route } };
    }
    return null;
  }
  function matches(current, saved) {
    if (!current || !saved) return false;
    if (saved.peer) return current.peer === saved.peer;
    const title = core.words(saved.title);
    if (core.words(current.title) !== title) return false;
    if (saved.route) return current.route === saved.route;
    return all(document, rowClass).filter(row => core.words(rowTitle(row)) === title).length <= 1;
  }
  function checked(group) {
    const current = active();
    if (!matches(current?.group, group)) throw new Error("گفت‌وگوی موردنظر در شاد باز نیست.");
    return current;
  }
  async function waitFor(check, timeout = 4200) {
    const limit = Date.now() + timeout;
    do {
      const value = check();
      if (value) return value;
      await sleep(100);
    } while (Date.now() < limit);
    return null;
  }
  async function open(group) {
    if (matches(active()?.group, group)) return true;
    const rows = all(document, rowClass);
    const known = group.peer ? rows.filter(row => rowPeer(row) === group.peer) : [];
    const sameTitle = rows.filter(row => core.words(rowTitle(row)) === core.words(group.title));
    const candidates = known.length ? known : sameTitle.filter(row => !group.peer || !rowPeer(row));
    const distinct = candidates.filter((row, i) => !candidates.some((parent, j) => i !== j && parent.contains(row)));
    if (distinct.length === 1) distinct[0].click();
    else if (!distinct.length && group.route && chatRoute.test(group.route)) location.hash = group.route;
    else throw new Error(distinct.length ? "بیش از یک گفت‌وگو با همین نام پیدا شد." :
      "گفت‌وگو در فهرست شاد پیدا نشد. گروه را در شاد سنجاق کنید.");
    if (!await waitFor(() => matches(active()?.group, group))) {
      throw new Error("هویت گفت‌وگو پس از باز شدن تأیید نشد.");
    }
    return true;
  }
  function bubbles(ctx) {
    const history = ctx.root.querySelector(".bubbles,.im_history_wrap");
    if (!history) return [];
    return all(history, bodyClass)
      .filter(el => !el.parentElement.closest(bodyClass) && !el.matches(".service,.is-service"));
  }
  function messageById(ctx, id) { return bubbles(ctx).find(message => idOf(message) === id); }
  function senderOf(message) {
    const label = [...message.querySelectorAll(".name,.sender,[data-sender-name],.im_message_author")]
      .find(el => !el.closest(".reply,.forwarded,.message_forwarded_message"));
    const name = shortText(label) || attr(message, "data-sender-name");
    const stable = attr(message, "data-sender-id", "data-from-id", "data-author-id") ||
      peer(label) || peer(label?.querySelector("[data-peer-id],[peer-id]"));
    return name || stable ? { name, key: stable ? "peer:" + stable : "name:" + core.words(name) } : null;
  }
  function dateValue(value) {
    value = core.asciiDigits(value).trim();
    if (/^\d{10,13}$/.test(value)) {
      const n = Number(value);
      return n < 100000000000 ? n * 1000 : n;
    }
    if (/^\d{4}-\d{2}-\d{2}T/.test(value)) return Date.parse(value) || 0;
    return 0;
  }
  function displayedDay(value, local) {
    const label = core.words(value);
    if (/^(امروز|today)$/.test(label)) return local.midnight;
    if (/^(دیروز|yesterday)$/.test(label)) return local.midnight - 86400000;
    const date = /(?:^|[،,\s])(\d{1,2})\s+([^\s،,]+)(?:\s+(\d{4}))?(?=$|[،,\s])/.exec(label);
    const month = date ? months.indexOf(date[2]) + 1 : 0;
    if (!month) return 0;
    for (const offset of [0, -1]) {
      const midnight = local.midnight + offset * 86400000;
      const parts = Object.fromEntries(calendar.formatToParts(new Date(midnight))
        .map(part => [part.type, Number(part.value)]));
      if (parts.day === Number(date[1]) && parts.month === month &&
          (!date[3] || parts.year === Number(date[3]))) return midnight;
    }
    return 0;
  }
  function timeOf(message) {
    const clock = message.querySelector("time,.time,.message-time,.im_message_date_text");
    const clockTitle = attr(clock, "title", "aria-label");
    const exact = [attr(message, "data-timestamp"), attr(message, "data-date"), attr(message, "data-time"),
      attr(message, "datetime"), attr(clock, "datetime"), attr(clock, "data-timestamp"), clockTitle]
      .map(dateValue).find(Boolean);
    if (exact) return exact;
    const timePattern = /(?:^|\D)([0-2]?\d):([0-5]\d)(?:\D|$)/;
    const time = timePattern.exec(core.asciiDigits(text(clock))) || timePattern.exec(core.asciiDigits(clockTitle));
    if (!time || Number(time[1]) > 23) return 0;
    const group = message.closest(".bubbles-date-group,.im_history_messages_group");
    const labels = group ? selected(group,
      ".bubble.date,.bubble.is-date,.date,.sticky-date,.bubbles-date-group-date,.bubble.service .service-msg,.im_service_message") : [];
    const calendarDate = dateValue(attr(group, "data-timestamp", "data-date")) ||
      dateValue(attr(labels[0], "data-timestamp", "data-date", "datetime"));
    const today = new Date();
    const local = core.tehran(today);
    const midnight = calendarDate ? core.tehran(new Date(calendarDate)).midnight
      : displayedDay(clockTitle, local) || labels.map(label => displayedDay(shortText(label), local)).find(Boolean);
    if (!midnight) return 0;
    const minute = Number(time[1]) * 60 + Number(time[2]);
    return Math.floor(today.getTime() / 60000) * 60000 - local.minute * 60000 + (midnight - local.midnight) + minute * 60000;
  }
  function messageText(message) {
    const body = message.querySelector(".message-text,.translatable-message,.text-content,.message,.im_message_text");
    if (!body) return "";
    const copy = body.cloneNode(true);
    for (const node of selected(copy, ".time,.message-time,.reply,.name,.sender,.message-status")) node.remove();
    return text(copy);
  }
  function voiceIn(message) {
    return message.querySelector(voiceClass);
  }
  function readMessages(ctx, minTime) {
    const list = bubbles(ctx);
    return list.slice(-45).flatMap(message => {
      const id = idOf(message), timestamp = timeOf(message);
      const body = messageText(message), voice = Boolean(voiceIn(message));
      if (!id || !timestamp || timestamp < minTime || timestamp > Date.now() + 90000 ||
          isOwn(message) || message.matches(".forwarded,.is-forwarded") ||
          message.querySelector(".forwarded,.message_forwarded_message") || (!body && !voice)) return [];
      const reply = message.querySelector(".reply");
      const parentId = attr(reply, "data-mid", "data-message-id", "data-reply-to") || attr(message, "data-reply-to");
      const parent = parentId ? list.find(item => idOf(item) === parentId) : null;
      return [{ id, timestamp, sender: senderOf(message), text: body.slice(0, 3500), voice,
        replyTo: shortText(reply?.querySelector(".reply-title,.peer-title")),
        replyToMe: Boolean(parent && isOwn(parent)) }];
    }).sort((a, b) => a.timestamp - b.timestamp);
  }
  function captureChat() {
    const current = active();
    if (!current) throw new Error("ابتدا وارد شاد شوید و یک گفتگو را باز کنید.");
    if (!current.group.peer && !current.group.route) {
      const matches = all(document, rowClass).filter(row => core.words(rowTitle(row)) === core.words(current.group.title));
      if (matches.length > 1) throw new Error("نام این گفتگو در فهرست شاد یکتا نیست.");
    }
    return { group: current.group };
  }
  function captureTeacher() {
    const { group } = captureChat();
    return new Promise((resolve, reject) => {
      const hint = document.createElement("div");
      hint.dir = "rtl";
      hint.textContent = "روی یکی از پیام‌های دبیر بزنید.";
      Object.assign(hint.style, { position: "fixed", top: "7px", left: "50%", transform: "translateX(-50%)",
        padding: "8px 14px", background: "#173d34", color: "#fff", zIndex: "2147483647",
        font: "14px sans-serif", pointerEvents: "none", borderRadius: "8px" });
      document.body.append(hint);
      function done(error, value) {
        clearTimeout(timeout);
        document.removeEventListener("click", pick, true);
        hint.remove();
        if (error) reject(new Error(error)); else resolve(value);
      }
      function pick(event) {
        const message = event.target.closest(bodyClass);
        if (!message) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!matches(active()?.group, group)) { done("گفت‌وگو عوض شد. دوباره تلاش کنید."); return; }
        const teacher = !isOwn(message) && senderOf(message);
        if (!teacher?.name) { hint.textContent = "روی پیامی بزنید که نام دبیر بالای آن دیده می‌شود."; return; }
        done(null, { group, teacher });
      }
      const timeout = setTimeout(() => done("زمان انتخاب پیام دبیر تمام شد."), 30000);
      document.addEventListener("click", pick, true);
    });
  }
  function attendancePoll(group, minTime) {
    const ctx = checked(group);
    let undated = false;
    for (const message of bubbles(ctx).slice(-35).reverse()) {
      const poll = message.querySelector(pollClass);
      if (!poll || !visible(poll) || poll.matches(".is-quiz")) continue;
      const choices = all(poll, choiceClass);
      if (!choices.length) continue;
      const name = choice => core.words(shortText(choice.querySelector(optionTextClass) || choice));
      const title = shortText(poll.querySelector(".poll-title,[data-poll-title]"));
      // Recognize an attendance poll by its title or by a present/absent style option,
      // then tick the FIRST option regardless of how it is labeled.
      const attendance = /حضور|غیاب|حاضری/.test(core.words(title)) ||
        choices.some(choice => /حاضر|غایب|هستم|نیستم/.test(name(choice)));
      if (!attendance) continue;
      const time = timeOf(message);
      if (time && (time < minTime || time > Date.now() + 90000)) continue;
      const choice = choices[0], id = idOf(message);
      const checkedOption = ".is-chosen,.is-selected,.is-voted,[aria-checked=true],[aria-pressed=true],:checked";
      const chosen = opt => {
        if (!opt || opt.matches(checkedOption)) return Boolean(opt);
        const bar = opt.querySelector(".poll-line-progress");
        return Boolean(bar && parseFloat(bar.style.width) > 0);
      };
      if (chosen(choice)) {
        if (time) return { state: "done", id };
        if (!poll.matches(".is-closed")) return { state: "waiting" };
      }
      if (poll.matches(".is-voted,.is-closed,[aria-disabled=true]")) continue;
      if (!id) { undated = true; continue; }
      if (!enabled(choice) || choices.some(item => item.matches(".is-choosing," + checkedOption))) return { state: "waiting" };
      return { state: "ready", id, choice, poll };
    }
    return { state: undated ? "undated" : "none" };
  }
  async function vote(args) {
    const current = attendancePoll(args.group, args.minTime);
    if (current.state === "done" && current.id === args.id) return result("done", "گزینهٔ حاضر ثبت شده است.");
    if (current.state !== "ready" || current.id !== args.id) return result("retry", "");
    current.choice.click();
    const choiceState = () => {
      const context = active();
      if (!matches(context?.group, args.group)) return null;
      const poll = messageById(context, args.id)?.querySelector(pollClass);
      return { poll, choice: [...(poll?.querySelectorAll(choiceClass) || [])][0] };
    };
    const chosen = opt => {
      if (!opt) return false;
      if (opt.matches(".is-chosen,.is-selected,.is-voted,[aria-checked=true],[aria-pressed=true]")) return true;
      const bar = opt.querySelector(".poll-line-progress");
      return Boolean(bar && parseFloat(bar.style.width) > 0);
    };
    const submit = await waitFor(() => {
      const current = choiceState();
      if (chosen(current?.choice) || current?.poll?.matches(".is-voted")) return "done";
      const button = current?.poll?.querySelector(".poll-send-vote,.poll-vote,button[class*=vote],[class*=send-vote]");
      return (current?.choice?.matches(".is-choosing") || current?.poll?.querySelector(".poll-footer")) && enabled(button) ? button : null;
    }, 1600);
    if (submit === "done") return result("done", "گزینهٔ حاضر ثبت شد.");
    if (submit && matches(active()?.group, args.group)) {
      submit.click();
      if (await waitFor(() => chosen(choiceState()?.choice) || choiceState()?.poll?.matches(".is-voted"), 3000)) {
        return result("done", "گزینهٔ حاضر ثبت شد.");
      }
    }
    return result("uncertain", "انتخاب حاضر انجام شد. نتیجه را در شاد بررسی کنید.");
  }
  function draftValue(el) {
    return (typeof el.value === "string" ? el.value : text(el)).replace(/[\s\u200b\u200c]/g, "");
  }
  function composer(ctx) {
    const scope = ctx?.root || document;
    const hidden = el => el.closest(".popup,.modal,.menu,.dropdown,.is-chat-input-hidden,.confirm-modal");
    const sized = el => { const r = el.getBoundingClientRect(); return r.width > 40 && r.height > 12; };
    // Exact selectors first (covers the known Shad / Telegram Web A and K layouts).
    const known = all(scope,
      ".chat-input .input-message-input[contenteditable=true]," +
      ".chat-input [contenteditable=true][role=textbox]," +
      ".im_send_panel .composer_rich_textarea[contenteditable=true]," +
      ".composer_rich_textarea[contenteditable=true]," +
      ".chat-input textarea," +
      ".composer textarea,.composer__input textarea,.field textarea," +
      ".composer [contenteditable=true],.composer__input [contenteditable=true]");
    const fromKnown = known.find(el => !hidden(el));
    if (fromKnown) return fromKnown;
    // Fallback: any visible editable field that lives inside the message-send region of this chat.
    const candidates = all(scope, "[contenteditable=true],textarea,[role=textbox],input[type=text]")
      .filter(el => !hidden(el) && sized(el) &&
        el.closest(".chat-input,.im_send_panel,.im-send-wrapper,.send-form,.composer,.composer__input,.field,[class*=send],[class*=composer],[class*=input]"));
    if (candidates[0]) return candidates[0];
    // Mobile fallback: any visible textarea/input in the lower 25% of the screen (chat footer area).
    const vh = window.innerHeight;
    const mobileInput = all(document, "textarea,[contenteditable=true],input[type=text]")
      .find(el => { const r = el.getBoundingClientRect(); return !hidden(el) && sized(el) && r.top > vh * 0.7; });
    return mobileInput || null;
  }
  function sendCandidates(ctx) {
    // Controls that are never the plain "send text" button in Shad / Telegram Web.
    const bad = ".btn-menu-toggle,.attach-file,.toggle-emoticons,.btn-scheduled,.btn-record-cancel," +
      ".btn-corner,.bubbles-go-down,.sidebar-close-button,.is-edit,.is-forward,.is-schedule," +
      "[data-edit],[data-attach],[data-record-cancel]";
    // Unambiguous send controls first. Shad's button is .btn-send and also carries .record
    // (it toggles microphone/send), so .record must NOT be excluded here.
    const primary = all(ctx.root,
      ".chat-input .btn-send,.btn-send-container .btn-send,[data-send-message]," +
      ".send-button,.im_send_button,button[class*=send],.send," +
      ".composer__send button,.composer button.send,.circle-button.ripple[aria-label]")
      .filter(el => !el.matches(bad));
    if (primary.length) return primary;
    // Broader search including mobile-specific selectors.
    return all(ctx.root, ".chat-input button,.composer button,.composer__send button," +
      "[aria-label*=ارسال],[title*=ارسال],button[class*=circle],button")
      .filter(el => !el.matches(bad + ",.edit,.forward,.schedule") &&
        (/(^|[^a-z])send([^a-z]|$)|ارسال|submit|circle-button/i.test((typeof el.className === "string" ? el.className : "") + " " +
          (el.getAttribute("aria-label") || "") + " " + (el.getAttribute("title") || "") + " " + shortText(el)) ||
         // Also match buttons that contain a send-like SVG/icon
         el.querySelector("svg[class*=send],svg[class*=arrow],i[class*=send],[class*=rbico-send],[class*=ic_send]")));
  }
  // Put text into the Shad editor so its AngularJS model actually registers it.
  // On Android WebView, Telegram Web listens for composition events (not just input),
  // because real mobile typing goes through the IME/composition pipeline.
  function typeInto(input, body) {
    input.focus();
    // --- Method A: Paste event (Telegram Web K updates model on paste) ---
    try {
      const dt = new DataTransfer();
      dt.setData("text/plain", body);
      const pasteEvt = new ClipboardEvent("paste", {
        bubbles: true, cancelable: true, clipboardData: dt
      });
      input.dispatchEvent(pasteEvt);
    } catch { /* ClipboardEvent/DataTransfer may not be constructable */ }
    // --- Method B: childList mutation via appendChild (triggers MutationObserver) ---
    try {
      input.textContent = "";
      const span = document.createElement("span");
      span.setAttribute("data-shad-assist", "1");
      span.textContent = body;
      input.appendChild(span);
    } catch { input.textContent = body; }
    // --- Method C: execCommand + composition (original approach, kept as fallback) ---
    try {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(input);
      range.collapse(false);
      selection.removeAllRanges();
      selection.addRange(range);
    } catch { }
    try {
      input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
      input.dispatchEvent(new CompositionEvent("compositionupdate", { bubbles: true, data: body }));
      document.execCommand("insertText", false, body);
      input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: body }));
    } catch { }
    // --- Method D: textarea/input native setter (for non-contenteditable) ---
    if (typeof input.value === "string" && !input.isContentEditable) {
      try {
        const proto = input instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
        if (setter) setter.call(input, body); else input.value = body;
      } catch { input.value = body; }
    }
    // --- Dispatch input events on multiple levels (event delegation) ---
    const levels = [input];
    let p = input.parentElement;
    for (let i = 0; i < 5 && p; i++) { levels.push(p); p = p.parentElement; }
    for (const el of levels) {
      el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: body }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
    input.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: body.slice(-1) || "a" }));
    // --- Mirror textarea sync ---
    const mirror = input.closest(".chat-input,.composer,.new-message-wrapper,.chat-input-wrapper,[class*=composer],[class*=input]")?.querySelector("textarea[name],textarea");
    if (mirror && typeof mirror.value === "string") {
      mirror.value = body;
      mirror.dispatchEvent(new Event("input", { bubbles: true }));
      mirror.dispatchEvent(new Event("change", { bubbles: true }));
    }
    // --- Force Angular digest + Ctrl pattern ---
    forceDigest(input, body);
  }
  // Force AngularJS digest so the model/view (including send button state) updates immediately.
  // Targets Telegram Web K patterns: Ctrl.draftText, Ctrl.send(), scope-level properties.
  function forceDigest(el, body) {
    try {
      if (typeof angular === "undefined") return;
      const elem = angular.element(el);
      // ngModel controller approach (standard AngularJS)
      const ngCtrl = elem.controller("ngModel");
      if (ngCtrl) {
        const val = body || (typeof el.value === "string" ? el.value : (el.textContent || ""));
        if (val) { ngCtrl.$setViewValue(val); ngCtrl.$render(); }
      }
      // Get scope — try multiple elements for best coverage
      const scopeSources = [el, el.closest("tab-conversation"), el.closest("[ng-controller]"),
        el.closest(".chat-input-wrapper"), el.closest(".new-message-wrapper"), document.body];
      let scope = null;
      for (const src of scopeSources) {
        if (!src) continue;
        try {
          scope = angular.element(src).scope() || angular.element(src).isolateScope();
          if (scope) break;
        } catch { }
      }
      if (!scope) return;
      const textVal = body || (typeof el.value === "string" ? el.value : (el.textContent || ""));
      if (!textVal) return;
      // Walk scope chain looking for Telegram Web K's Ctrl pattern and draft text properties
      let s = scope;
      for (let d = 0; d < 10 && s; d++) {
        // --- Telegram Web K: $scope.Ctrl.draftText ---
        if (s.Ctrl && typeof s.Ctrl === "object") {
          const ctrl = s.Ctrl;
          // Set draft text on Ctrl (Telegram Web K pattern)
          for (const prop of ["draftText", "text", "draft", "message", "inputText", "newMessage", "value"]) {
            if (prop in ctrl || typeof ctrl[prop] === "string" || ctrl[prop] === undefined || ctrl[prop] === null || ctrl[prop] === "") {
              try { ctrl[prop] = textVal; } catch {}
            }
          }
          // Also check Ctrl.draft (object pattern: Ctrl.draft.text)
          if (ctrl.draft && typeof ctrl.draft === "object") {
            for (const sub of ["text", "message", "body", "value", "content"]) {
              if (sub in ctrl.draft) { try { ctrl.draft[sub] = textVal; } catch {} }
            }
          }
        }
        // --- Direct scope properties ---
        for (const k of Object.keys(s)) {
          if (k.startsWith("$") || k === "Ctrl") continue;
          const v = s[k];
          if ((typeof v === "string" || v === "" || v === null || v === undefined) &&
              /draft|text|message|input|composing/i.test(k)) {
            try { s[k] = textVal; } catch {}
          }
          // Nested objects with text-like properties
          if (v && typeof v === "object" && !Array.isArray(v) && /draft|text|message|compos/i.test(k)) {
            for (const sub of Object.keys(v)) {
              if (/text|value|content|body|message/i.test(sub) && (typeof v[sub] === "string" || v[sub] === "" || v[sub] == null)) {
                try { v[sub] = textVal; } catch {}
              }
            }
          }
        }
        // --- Check Ctrl.send() existence (we'll call it later from send()) ---
        s = s.$parent;
      }
      // Trigger $apply to run digest
      if (scope && !scope.$$phase && !scope.$root?.$$phase) {
        try { scope.$apply(); } catch {}
      } else if (scope?.$root && !scope.$root.$$phase) {
        try { scope.$root.$apply(); } catch {}
      }
    } catch { }
    // Also try via injector on body
    try {
      if (typeof angular === "undefined") return;
      const inj = angular.element(document.body).injector();
      const $rootScope = inj && inj.get("$rootScope");
      if ($rootScope && !$rootScope.$$phase) $rootScope.$apply();
    } catch { }
  }
  // Try to invoke the AngularJS send function directly (bypasses button tap entirely).
  function angularSend(input, btn) {
    try {
      if (typeof angular === "undefined") return false;
      // KEY FIX: triggerHandler invokes the element's ng-click handler directly,
      // without needing a trusted/native event. This is how Angular apps respond to
      // programmatic sends in WebView where synthetic events are ignored.
      if (btn) {
        try { angular.element(btn).triggerHandler("click"); } catch {}
        try { angular.element(btn).triggerHandler("tap"); } catch {}
        // Evaluate the ng-click expression directly on the element's scope.
        try {
          const expr = btn.getAttribute("ng-click") || btn.getAttribute("data-ng-click");
          const s = angular.element(btn).scope();
          if (expr && s && !s.$$phase) { s.$eval(expr); s.$apply(); return true; }
        } catch {}
      }
      const elem = angular.element(input);
      // Walk up looking for a controller with a send method (Telegram Web K uses Ctrl.send()).
      let current = elem;
      for (let depth = 0; depth < 15 && current.length; depth++) {
        const scope = current.scope?.() || current.isolateScope?.();
        if (scope) {
          // Telegram Web K pattern: scope.Ctrl.send()
          if (scope.Ctrl && typeof scope.Ctrl.send === "function") {
            try { scope.Ctrl.send(); return true; } catch {}
          }
          // Direct scope methods
          const fn = scope.send || scope.sendMessage || scope.submitMessage ||
            scope.onSend || scope.sendText || scope.sendMsg || scope.sendCurrentMessage;
          if (typeof fn === "function") { try { fn.call(scope); return true; } catch {} }
        }
        const ctrl = current.controller?.();
        if (ctrl) {
          if (typeof ctrl.send === "function") { try { ctrl.send(); return true; } catch {} }
          const fn = ctrl.sendMessage || ctrl.submitMessage || ctrl.onSend || ctrl.sendText;
          if (typeof fn === "function") { try { fn.call(ctrl); return true; } catch {} }
        }
        current = current.parent();
      }
      // Also try from the button's scope
      if (btn) {
        try {
          const btnScope = angular.element(btn).scope();
          if (btnScope?.Ctrl?.send) { btnScope.Ctrl.send(); return true; }
          if (typeof btnScope?.send === "function") { btnScope.send(); return true; }
        } catch {}
      }
    } catch { }
    return false;
  }
  // Nuclear option: call Telegram Web's internal service to send a message directly,
  // bypassing all DOM/button interactions. This works even when the model is out of sync.
  function serviceSend(body) {
    try {
      if (typeof angular === "undefined") return false;
      const inj = angular.element(document.body).injector();
      if (!inj) return false;
      // Get current peer ID from the URL hash or active tab
      const hashMatch = location.hash.match(/[#&]c=([^&]+)/);
      const peerID = hashMatch ? hashMatch[1] : null;
      if (!peerID) return false;
      // Try known Telegram Web service names for sending text
      const serviceNames = ["MsgsModel", "MsgsManager", "ApiFactory", "MessagesModel", "MsgsActions"];
      for (const name of serviceNames) {
        try {
          const svc = inj.get(name);
          if (!svc) continue;
          // Try various method names
          const methods = ["sendText", "sendMessage", "send", "sendPlainMessage"];
          for (const m of methods) {
            if (typeof svc[m] === "function") {
              try { svc[m](peerID, body); return true; } catch {}
              try { svc[m](peerID, { message: body }); return true; } catch {}
            }
          }
        } catch { /* service not registered */ }
      }
      // Also try via window globals that Telegram Web sometimes exposes
      if (window.app && typeof window.app.sendText === "function") {
        try { window.app.sendText(peerID, body); return true; } catch {}
      }
      if (window.MsgsModel && typeof window.MsgsModel.sendText === "function") {
        try { window.MsgsModel.sendText(peerID, body); return true; } catch {}
      }
    } catch { }
    return false;
  }
  // Find the send button by its expected position (bottom-right corner of viewport).
  function findSendByPosition() {
    const vw = window.innerWidth, vh = window.innerHeight;
    // Telegram Web A mobile: send button is ~30-50px from bottom-right.
    const pts = [
      [vw - 28, vh - 28], [vw - 35, vh - 35], [vw - 22, vh - 40],
      [vw - 45, vh - 25], [vw - 30, vh - 50], [vw - 50, vh - 45]
    ];
    for (const [x, y] of pts) {
      const el = document.elementFromPoint(x, y);
      if (!el) continue;
      const btn = el.closest("button,[role=button],a.btn,.send,.send-button,.circle-button") || el;
      if (btn && enabled(btn) && (btn.tagName === "BUTTON" || btn.getAttribute("role") === "button" ||
          /send|ارسال|circle|submit/i.test(btn.className || "") ||
          btn.querySelector("svg,path,i,[class*=send],[class*=arrow],[class*=plane]") ||
          /▶|➤|➔|↑|⬆/.test(text(btn)))) {
        return btn;
      }
    }
    return null;
  }
  function pressEnter(input) {
    ["keydown", "keypress", "keyup"].forEach(type =>
      input.dispatchEvent(new KeyboardEvent(type, { bubbles: true, cancelable: true,
        key: "Enter", code: "Enter", keyCode: 13, which: 13 })));
  }
  // A full touch + pointer + mouse "tap" — mobile Shad sends on a real tap sequence, where
  // a bare .click() (and often Enter) does nothing.
  function tap(el) {
    if (!el) return;
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const hasPointer = typeof window.PointerEvent === "function";
    const hasTouch = typeof window.TouchEvent === "function";
    const touch = () => {
      try {
        const t = new Touch({ identifier: 1, target: el, clientX: x, clientY: y });
        el.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, cancelable: true, touches: [t], targetTouches: [t], changedTouches: [t] }));
        el.dispatchEvent(new TouchEvent("touchend", { bubbles: true, cancelable: true, touches: [], targetTouches: [], changedTouches: [t] }));
      } catch { /* Touch API unavailable */ }
    };
    if (hasTouch) touch();
    if (hasPointer) {
      el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, isPrimary: true }));
      el.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, isPrimary: true }));
    }
    el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }));
    el.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }));
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }));
    try { el.click(); } catch { /* click may be unavailable on non-HTMLElement */ }
  }
  // True once Shad switched its send button from microphone/record to send-arrow mode.
  function inSendMode(ctx, input, body) {
    if (!matches(active()?.group, ctx.group) ||
        core.words(typeof input.value === "string" ? input.value : text(input)) !== core.words(body)) return false;
    const button = sendCandidates(ctx)[0];
    if (!button) return false;
    const sendIcon = button.querySelector(".rbico-send");
    const micIcon = button.querySelector(".rbico-microphone");
    const arrowShown = sendIcon && !sendIcon.hasAttribute("hidden") && sendIcon.offsetParent !== null;
    const micHidden = micIcon && micIcon.hasAttribute("hidden");
    return Boolean(arrowShown || micHidden || !button.classList.contains("record"));
  }
  function clearDraft(input, body, group) {
    if (!input.isConnected || !matches(active()?.group, group)) return;
    if (core.words(text(input) || input.value) !== core.words(body)) return;
    if (typeof input.value === "string") input.value = "";
    else input.textContent = "";
    input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "deleteContentBackward" }));
  }
  async function send({ group, body, after, reply }) {
    const ctx = checked(group);
    if (typeof body !== "string" || !body.trim() || body.length > 600) throw new Error("متن ارسالی معتبر نیست.");
    if (reply && !messageById(ctx, reply)) return result("retry", "پیام دبیر دیگر در نمای گروه پیدا نشد.");
    if (after && bubbles(ctx).slice(-45).some(message => {
      if (!isOwn(message) || core.words(messageText(message)) !== core.words(body)) return false;
      const sentAt = timeOf(message);
      return sentAt >= after && sentAt <= Date.now() + 90000;
    })) {
      return result("done", "پیام حاضر از قبل در این جلسه ثبت شده بود.");
    }
    const input = composer(ctx);
    if (!input) return result("retry", "کادر ارسال پیام در شاد پیدا نشد.");
    if (draftValue(input) || all(ctx.root, ".chat-input .reply-wrapper,.chat-input .reply-markup").some(el =>
      Boolean(el.querySelector(".reply-cancel,.reply-title")))) {
      return result("retry", "پیش‌نویس یا پاسخ دستی در شاد باز است.");
    }
    const old = new Set(bubbles(ctx).map(idOf));
    const sent = () => {
      const current = active();
      if (!matches(current?.group, group)) return null;
      return bubbles(current).slice(-18).find(message => isOwn(message) && idOf(message) &&
        !old.has(idOf(message)) && !message.matches(".is-sending,.is-error,.is-failed") &&
        !message.querySelector(".rbico-sending,.rbico-sendingerror") &&
        core.words(messageText(message)) === core.words(body));
    };
    typeInto(input, body);
    // Re-dispatch input events until Angular model syncs (button switches to send mode).
    for (let i = 0; i < 5 && !inSendMode(ctx, input, body) && !sent(); i++) {
      input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: body }));
      input.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: body.slice(-1) }));
      forceDigest(input, body);
      await sleep(200);
    }
    await waitFor(() => inSendMode(ctx, input, body) || sent(), 1800);
    const mobile = /android|iphone|ipad|mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints || 0) > 0;
    const done = () => result("done", reply ? "پاسخ در گفت‌وگو ارسال شد." : "پیام حاضر ارسال شد.");
    const findButton = () => sendCandidates(ctx).find(enabled) ||
      sendCandidates({ root: document }).find(enabled) ||
      findSendByPosition();
    // Strategy order: mobile → triggerHandler (Angular native), tap button, Enter, angularSend, position tap.
    //                desktop → Enter, tap button, angularSend.
    const ngTrigger = () => { const b = findButton(); if (b) angularSend(input, b); };
    const tapSend = () => { const b = findButton(); if (b) tap(b); };
    const enterSend = () => { input.focus(); pressEnter(input); };
    const ngSend = () => angularSend(input, findButton());
    const posTap = () => { const b = findSendByPosition(); if (b) tap(b); };
    const svcSend = () => serviceSend(body);
    // Ctrl.send(): Telegram Web K pattern — find scope.Ctrl and call .send() directly
    const ctrlSend = () => {
      try {
        if (typeof angular === "undefined") return;
        const sources = [input, input.closest("tab-conversation"), input.closest(".chat-input-wrapper"),
          input.closest(".new-message-wrapper"), findButton()];
        for (const src of sources) {
          if (!src) continue;
          let s = angular.element(src).scope();
          for (let d = 0; d < 10 && s; d++) {
            if (s.Ctrl && typeof s.Ctrl.send === "function") {
              // Make sure Ctrl has the text
              for (const prop of ["draftText", "text", "draft", "message"]) {
                if (prop in s.Ctrl) { try { s.Ctrl[prop] = body; } catch {} }
              }
              s.Ctrl.send();
              return;
            }
            // Also check scope-level send
            if (typeof s.send === "function") { s.send(); return; }
            s = s.$parent;
          }
        }
      } catch {}
    };
    const triggers = mobile
      ? [ctrlSend, ngTrigger, tapSend, svcSend, enterSend, ngSend, posTap]
      : [enterSend, ctrlSend, ngTrigger, tapSend, svcSend, ngSend, posTap];
    for (const run of triggers) {
      if (sent()) return done();
      run();
      if (await waitFor(sent, 2200)) return done();
      if (!draftValue(input)) return result("uncertain", "پیام ارسال شد، اما تأیید دقیق ممکن نشد. لطفاً در شاد بررسی کنید.");
    }
    // If still not sent, try one more forceful approach: paste + Ctrl.send + triggerHandler
    // Re-paste (Telegram Web K's paste handler directly updates its internal model)
    input.focus();
    try {
      const dt2 = new DataTransfer();
      dt2.setData("text/plain", body);
      input.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt2 }));
    } catch {}
    await sleep(400);
    ctrlSend();
    await sleep(300);
    if (await waitFor(sent, 1500)) return done();
    forceDigest(input, body);
    await sleep(300);
    const btn = findButton();
    if (btn) {
      // triggerHandler invokes ng-click without needing a trusted event
      try { if (typeof angular !== "undefined") angular.element(btn).triggerHandler("click"); } catch {}
      if (await waitFor(sent, 1500)) return done();
      btn.click();
      if (await waitFor(sent, 2600)) return done();
      return result("uncertain", "دکمهٔ ارسال زده شد. نتیجه را در شاد بررسی کنید.");
    }
    // Absolute last: click every button near the input area
    const nearby = all(document, "button")
      .filter(b => { const r = b.getBoundingClientRect(); return r.bottom > window.innerHeight - 120 && r.right > window.innerWidth - 120; });
    for (const b of nearby) { tap(b); if (await waitFor(sent, 1200)) return done(); }
    // If text is still in DOM but not sent, signal app.js to use native Enter/Tap (Android WebView trusted events)
    if (draftValue(input) && core.words(draftValue(input)) === core.words(body)) {
      const btn = findButton();
      const r = btn ? btn.getBoundingClientRect() : null;
      return result("native", "متن آماده است، ارسال native لازم است.",
        r ? { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } : null);
    }
    clearDraft(input, body, group);
    return result("retry", "دکمهٔ ارسال پیام در شاد آماده نبود یا پیدا نشد.");
  }
  function mediaFor(message, group, id) {
    const owns = audio => audio.dataset.mid === id && (!group.peer || audio.dataset.peerId === group.peer);
    const local = [...message.querySelectorAll("audio")];
    const scoped = [...local, ...selected(document, "audio[data-mid]").filter(owns)];
    for (const player of scoped) {
      const source = player.querySelector("source");
      const url = player.currentSrc || player.getAttribute("src") || source?.getAttribute("src");
      if (url) return { player, url, mime: source?.type || "" };
    }
    const custom = message.querySelector("audio-element[src]");
    return custom ? { url: custom.getAttribute("src"), mime: custom.getAttribute("type") || "" } : null;
  }
  async function audio({ group, id }, slot) {
    const context = checked(group);
    const message = messageById(context, id);
    if (!message || isOwn(message) || !voiceIn(message)) return null;
    let media = mediaFor(message, group, id);
    if (!media) {
      const play = all(message, ".audio-toggle,button[data-play-audio]").find(el => enabled(el) && !el.matches(".playing"));
      if (!play) return null;
      play.click();
      media = await waitFor(() => matches(active()?.group, group) && mediaFor(message, group, id), 5000);
      if (media?.player && !media.player.paused) media.player.pause();
    }
    if (!media || !matches(active()?.group, group)) return null;
    const u = new URL(media.url, location.href);
    if (!["https:", "blob:"].includes(u.protocol) || (u.protocol === "blob:" && u.origin !== location.origin)) return null;
    const control = new AbortController();
    const timeout = setTimeout(() => control.abort(), 12000);
    try {
      const response = await fetch(u.href, { credentials: "same-origin", signal: control.signal });
      if (!response.ok || !response.body) return null;
      const mime = (response.headers.get("content-type") || media.mime || "").split(";")[0].toLowerCase();
      const known = { "audio/ogg": "ogg", "application/ogg": "ogg", "audio/webm": "webm", "audio/mpeg": "mp3",
        "audio/wav": "wav", "audio/wave": "wav", "audio/x-wav": "wav", "audio/mp4": "m4a", "audio/x-m4a": "m4a",
        "audio/flac": "flac", "audio/aac": "aac", "video/webm": "webm", "video/mp4": "mp4" };
      const ext = known[mime] || /\.(ogg|webm|mp3|wav|m4a|flac|mp4|aac)$/i.exec(u.pathname)?.[1]?.toLowerCase();
      if (!ext || ext === "aac") return null;
      const reader = response.body.getReader();
      const chunks = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > 7 * 1024 * 1024) { await reader.cancel(); return null; }
        chunks.push(value);
      }
      if (!total) return null;
      const bytes = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
      slot.audio = bytes;
      return { length: total, ext };
    } finally { clearTimeout(timeout); }
  }
  function snippet(el, limit = 320) {
    if (!el) return "";
    return (el.outerHTML || "").replace(/\s+/g, " ").slice(0, limit);
  }
  function describe(el) {
    if (!el) return "";
    const cls = (typeof el.className === "string" ? el.className : "").trim().replace(/\s+/g, ".").slice(0, 160);
    const attrs = ["role", "contenteditable", "data-send-message", "data-peer-id", "aria-label", "type"]
      .map(name => el.hasAttribute(name) ? name + "=" + JSON.stringify(el.getAttribute(name)) : "")
      .filter(Boolean).join(" ");
    return el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (cls ? "." + cls : "") +
      (attrs ? " {" + attrs + "}" : "");
  }
  function chain(el, depth = 7) {
    const path = [];
    let node = el;
    for (let i = 0; i < depth && node && node !== document.body; i++, node = node.parentElement) {
      const cls = (typeof node.className === "string" ? node.className : "").trim().replace(/\s+/g, ".").slice(0, 90);
      path.push(node.tagName.toLowerCase() + (node.id ? "#" + node.id : "") + (cls ? "." + cls : ""));
    }
    return path.join(" < ");
  }
  function rect(el) {
    const r = el.getBoundingClientRect();
    return Math.round(r.width) + "x" + Math.round(r.height) + "@" + Math.round(r.left) + "," + Math.round(r.top);
  }
  function inspect() {
    const lines = [];
    const push = (...parts) => lines.push(parts.join(" "));
    const current = active();
    push("URL:", location.href);
    push("hash:", location.hash || "(none)");
    push("active context:", current ? "FOUND" : "NOT FOUND");
    push("active title:", current?.group?.title || "(none)");
    push("active peer:", current?.group?.peer || "(none)");
    push("composer():", current ? (describe(composer(current)) || "null") : "(no context)");

    const headers = all(document, ".topbar .chat-info, .topbar .chat-info-container, tab-conversation .im_page_peer, .chat-info, .peer-title, .im_page_peer_name, .conversation-title, .chat-header");
    push("\n== header candidates (" + headers.length + ") ==");
    headers.slice(0, 6).forEach(el => push("  HEADER", describe(el), "rect=" + rect(el), "| html=" + snippet(el, 200)));

    const inputs = all(document, "[contenteditable=true], textarea, [role=textbox]");
    push("\n== editable candidates (" + inputs.length + ") ==");
    inputs.slice(0, 14).forEach(el => push("  INPUT", describe(el), "rect=" + rect(el), "| chain=" + chain(el, 5), "| html=" + snippet(el, 220)));

    const clickable = all(document, 'button, [role=button], a, [data-send-message]');
    const sendLike = clickable.filter(el => /(^|[^a-z])send([^a-z]|$)|ارسال|submit/i.test(
      (typeof el.className === "string" ? el.className : "") + " " +
      (el.getAttribute("aria-label") || "") + " " + (el.getAttribute("data-send-message") || "") + " " + shortText(el)));
    push("\n== send-like buttons (" + sendLike.length + ") ==");
    sendLike.slice(0, 12).forEach(el => push("  SEND", describe(el), "rect=" + rect(el), "| html=" + snippet(el, 200)));

    const options = all(document, "*").filter(el => {
      const t = (el.textContent || "").trim();
      return (t === "حاضر" || t === "غایب" || t === "غایبم" || t === "حاضرم") && el.children.length === 0;
    });
    push("\n== present/absent option nodes (" + options.length + ") ==");
    options.slice(0, 12).forEach(el => push("  OPTION", describe(el), "rect=" + rect(el), "| chain=" + chain(el, 8), "| html=" + snippet(el.parentElement, 240)));

    const polls = all(document, ".poll-element, [data-poll], [class*=poll]:not([class*=answer]):not([class*=option]), [class*=Poll]");
    push("\n== poll containers (" + polls.length + ") ==");
    polls.slice(0, 5).forEach(el => push("  POLL", describe(el), "| html=" + snippet(el, 900)));

    if (current?.root) push("\n== chat root html ==\n" + snippet(current.root, 2500));
    return lines.join("\n").slice(0, 24000);
  }
  const actions = {
    connected() {
      if (!active() && !all(document, rowClass).length) throw new Error("ابتدا از نوار شاد وارد حساب شوید.");
      return true;
    },
    captureChat, captureTeacher, inspect,
    open: ({ group }) => open(group),
    poll: ({ group, minTime }) => {
      const { state, id } = attendancePoll(group, minTime);
      return { state, id };
    },
    vote, send, audio,
    checkSent: ({ group, body, after }) => {
      const ctx = checked(group);
      const found = bubbles(ctx).slice(-18).some(message => isOwn(message) &&
        !message.matches(".is-sending,.is-error,.is-failed") &&
        core.words(messageText(message)) === core.words(body) &&
        timeOf(message) >= (after || 0));
      return { sent: found };
    },
    messages: ({ group, minTime }) => readMessages(checked(group), minTime)
  };
  window.__shadAssist = Object.freeze({
    start(id, command, args) {
      if (!Object.hasOwn(actions, command)) return false;
      for (const [key, slot] of slots) if (Date.now() - slot.time > 90000) slots.delete(key);
      const slot = { time: Date.now() };
      slots.set(id, slot);
      Promise.resolve().then(() => actions[command](args, slot)).then(
        value => { slot.result = { ok: true, value }; },
        error => { slot.result = { ok: false, error: error.message || "خواندن یا ثبت در شاد ممکن نشد." }; }
      );
      return true;
    },
    take(id) {
      const slot = slots.get(id);
      if (!slot?.result) return null;
      if (!slot.audio) slots.delete(id);
      return slot.result;
    },
    chunk(id, start) {
      const bytes = slots.get(id)?.audio;
      if (!bytes || start < 0 || start >= bytes.length) return "";
      return btoa(String.fromCharCode(...bytes.subarray(start, start + 24000)));
    },
    release(id) { slots.delete(id); }
  });
})();
