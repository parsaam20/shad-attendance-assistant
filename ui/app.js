(() => {
  "use strict";
  const core = StudyCore;
  const $ = id => document.getElementById(id);
  const days = ["یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه", "شنبه"];
  const order = [6, 0, 1, 2, 3, 4, 5];
  const modes = { auto: "نظرسنجی یا پیام", poll: "نظرسنجی", text: "پیام حاضر" };
  const reportTime = new Intl.DateTimeFormat("fa-IR", {
    timeZone: "Asia/Tehran", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit"
  });
  const storageKey = "shad-assistant-v1";
  const defaults = {
    classes: [], groups: {}, attempts: {}, log: [],
    profile: { name: "سید علی حسینی", aliases: "سید علی، سید علی حسینی",
      attendanceName: "سید علی حسینی",
      base: "https://api.openai.com/v1", text: "gpt-6-luna", audio: "gpt-transcribe", reply: "off" }
  };
  let state = defaults;
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || "null");
    if (saved) state = { ...defaults, ...saved, profile: { ...defaults.profile, ...saved.profile } };
  } catch { /* Continue with default settings when storage has no readable data. */ }
  let running = false;
  let runningSince = 0;
  let generation = 0;
  let busy = false;
  let aiBusy = false;
  let editing = null;
  let page = "schedule";
  let round = 0;
  let nextRequest = 0;
  const requests = new Map();
  const stagger = new Map();

  function receive(message) {
    const slot = message && requests.get(message.id);
    if (!slot) return;
    clearTimeout(slot.timeout);
    requests.delete(message.id);
    if (message.ok) slot.resolve(message.value);
    else slot.reject(new Error(message.error || "ارتباط با برنامه قطع شد."));
  }
  function native(op, args = {}) {
    return new Promise((resolve, reject) => {
      const id = ++nextRequest;
      const message = { id, op, args };
      if (!window.chrome?.webview && !window.ShadHost?.request) {
        reject(new Error("این صفحه را در ثبت خودکار حضور در شاد باز کنید."));
        return;
      }
      const timeout = setTimeout(() => {
        requests.delete(id);
        reject(new Error("پاسخی از برنامه دریافت نشد."));
      }, 100000);
      requests.set(id, { timeout, resolve, reject });
      if (window.chrome?.webview) window.chrome.webview.postMessage(message);
      else window.ShadHost.request(JSON.stringify(message));
    });
  }
  if (window.chrome?.webview) window.chrome.webview.addEventListener("message", e => receive(e.data));
  const remote = (command, args = {}) => native("shad", { command, args });
  function persist(next = state) {
    localStorage.setItem(storageKey, JSON.stringify(next));
    state = next;
  }
  const postStatus = text => native("hint", { text }).catch(() => {});
  const shadView = visible => native("view", { visible }).catch(() => {});

  function showNotice(text, bad = false) {
    $("notice").hidden = !text;
    $("notice").textContent = text;
    $("notice").classList.toggle("error", bad);
  }
  function record(title, result, throttle) {
    const now = Date.now();
    if (throttle && now - (stagger.get(throttle) || 0) < 120000) return;
    if (throttle) stagger.set(throttle, now);
    state.log.unshift({ time: now, title, result });
    state.log = state.log.slice(0, 100);
    persist();
    if (page === "log") renderLog();
  }
  function remember(key, status) {
    state.attempts[key] = { status, time: Date.now() };
    persist();
  }
  function node(tag, text, className) {
    const el = document.createElement(tag);
    if (String(text || "")) el.textContent = text;
    if (className) el.className = className;
    return el;
  }
  function button(label, action, css) {
    const el = node("button", label, css);
    el.type = "button";
    el.addEventListener("click", action);
    return el;
  }
  function empty(text) { return node("p", text, "empty"); }
  function switchPage(next) {
    page = next;
    for (const link of document.querySelectorAll("button[data-page]")) {
      if (link.dataset.page === next) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
      $(link.dataset.page).hidden = link.dataset.page !== next;
    }
    if (next === "log") renderLog();
  }
  function renderLog() {
    const list = $("entries");
    list.replaceChildren();
    if (!state.log.length) list.append(empty("هنوز فعالیتی ثبت نشده است."));
    for (const item of state.log) {
      const row = node("article", "", "entry");
      const body = node("div");
      body.append(node("strong", item.title), node("p", item.result));
      row.append(body, node("time", reportTime.format(item.time)));
      list.append(row);
    }
  }
  function renderSchedule() {
    const list = $("classes");
    list.replaceChildren();
    if (!state.classes.length) {
      list.append(empty("اول گروه را در شاد باز کنید و «ثبت گفتگو» را بزنید. سپس روز و ساعت کلاس را اضافه کنید."));
    }
    const sorted = [...state.classes].sort((a, b) => order.indexOf(a.day) - order.indexOf(b.day) || a.start - b.start);
    for (const item of sorted) {
      const row = node("article", "", "card");
      const body = node("div");
      const description = node("p");
      description.append(days[item.day] + " · ",
        node("span", core.faDigits(core.printTime(item.start) + " تا " + core.printTime(item.end)), "time"),
        " · " + modes[item.mode]);
      body.append(node("strong", item.name), description,
        node("p", state.groups[item.group]?.title || "گروه را دوباره ثبت کنید."));
      const actions = node("div", "", "actions");
      actions.append(button("ویرایش", () => editClass(item)),
        button("حذف", () => {
          if (!confirm("این کلاس از برنامهٔ هفتگی حذف شود؟")) return;
          state.classes = state.classes.filter(current => current.id !== item.id);
          persist();
          renderSchedule();
          if (editing === item.id) $("class-form").hidden = true;
        }, "plain danger"));
      row.append(body, actions);
      list.append(row);
    }
    const groups = $("groups");
    groups.replaceChildren();
    const savedGroups = Object.values(state.groups);
    $("group-count").textContent = "(" + core.faDigits(savedGroups.length) + ")";
    if (!savedGroups.length) groups.append(node("p", "گفت‌وگویی ثبت نشده است."));
    for (const group of savedGroups) {
      const row = node("div", "", "group");
      const body = node("div");
      body.append(node("strong", group.title),
        node("p", (group.teachers || []).map(person => person.name).join("، "), "hint"));
      const used = state.classes.some(c => c.group === group.id || c.privateChat === group.id);
      row.append(body);
      if (!used) row.append(button("حذف", () => {
        delete state.groups[group.id];
        persist();
        renderSchedule();
        refreshOptions();
      }, "plain danger"));
      groups.append(row);
    }
    renderRun();
  }
  function options(select, list, first, value) {
    select.replaceChildren(new Option(first, ""), ...list.map(item => new Option(item.label, item.value)));
    if ([...select.options].some(option => option.value === value)) select.value = value;
  }
  function refreshTeachers(wanted = $("class-teacher").value) {
    const group = state.groups[$("class-group").value];
    $("class-name").placeholder = group?.title || "پیش‌فرض نام گروه";
    options($("class-teacher"), (group?.teachers || []).map(person => ({
      label: person.name, value: person.key
    })), "انتخاب نشده", wanted);
    options($("class-private"), Object.values(state.groups).filter(g => g.id !== group?.id).map(g => ({
      label: g.title, value: g.id
    })), "ندارد", $("class-private").value);
  }
  function refreshOptions(wanted = $("class-group").value) {
    options($("class-group"), Object.values(state.groups).map(group => ({
      label: group.title, value: group.id
    })), "گروه شاد را انتخاب کنید", wanted);
    refreshTeachers();
  }
  function classError(message = "", field) {
    const error = $("class-error");
    error.textContent = message;
    error.hidden = !message;
    for (const input of $("class-form").querySelectorAll("[aria-invalid]")) {
      input.removeAttribute("aria-invalid");
      input.removeAttribute("aria-errormessage");
    }
    if (field) {
      $(field).setAttribute("aria-invalid", "true");
      $(field).setAttribute("aria-errormessage", "class-error");
    }
    if (message) error.scrollIntoView({ block: "nearest" });
  }
  function editClass(item, preferred = $("class-group").value) {
    editing = item?.id || null;
    $("class-form-title").textContent = editing ? "ویرایش کلاس" : "کلاس جدید";
    $("class-name").value = item?.name || "";
    $("class-student-name").value = item?.attendanceName || "";
    $("class-day").value = item?.day ?? new Date(core.tehran(new Date()).midnight).getUTCDay();
    $("class-start").value = core.faDigits(core.printTime(item?.start ?? 480));
    $("class-end").value = item ? core.faDigits(core.printTime(item.end)) : "";
    $("class-mode").value = item?.mode || "auto";
    $("class-private").value = "";
    const known = Object.keys(state.groups);
    refreshOptions(item?.group || preferred || (known.length === 1 ? known[0] : ""));
    refreshTeachers(item?.teacher || "");
    $("class-private").value = item?.privateChat || "";
    classError();
    $("class-form").hidden = false;
    $("class-form").scrollIntoView({ block: "nearest" });
  }
  function refreshProfile() {
    $("student-name").value = state.profile.name;
    $("student-aliases").value = state.profile.aliases;
    $("student-attendance-name").value = state.profile.attendanceName || "";
    $("api-url").value = state.profile.base;
    $("text-model").value = state.profile.text;
    $("audio-model").value = state.profile.audio;
    $("reply-mode").value = state.profile.reply;
  }
  function profileFromForm() {
    return {
      name: $("student-name").value.trim(), aliases: $("student-aliases").value.trim(),
      attendanceName: $("student-attendance-name").value.trim(),
      base: core.apiBase($("api-url").value.trim()), text: $("text-model").value.trim(),
      audio: $("audio-model").value.trim(), reply: $("reply-mode").value
    };
  }
  async function storeProfile() {
    const draft = profileFromForm();
    const key = $("api-key").value.trim();
    if (!draft.text || !draft.audio) throw new Error("نام هر دو مدل را وارد کنید.");
    if (key) await native("saveKey", { key, base: draft.base });
    if (draft.reply === "auto" && !await native("hasKey", { base: draft.base })) {
      throw new Error("کلید API این سرویس را وارد کنید.");
    }
    state.profile = draft;
    persist();
    $("api-key").value = "";
    refreshProfile();
    return draft;
  }
  function renderRun(now = new Date(), sessions = core.matchingSessions(state.classes, now)) {
    $("toggle").textContent = running ? "توقف خودکار" : "شروع خودکار";
    if (!running) { $("summary").textContent = "برنامهٔ هفتگی به وقت تهران"; return; }
    const due = sessions.find(session => session.elapsed < Math.min(15, session.duration) &&
      !state.attempts["attendance/" + session.key]);
    const next = core.nextClass(state.classes, now);
    $("summary").textContent = due ? "در حال بررسی حضور · " + due.classroom.name
      : next ? "حضور بعدی · " + next.name + " · " + days[next.day] + " ساعت " +
        core.faDigits(core.printTime(next.start)) + " به وقت تهران"
      : "کلاسی برای ثبت حضور در برنامه نیست.";
  }
  function halt() {
    generation++;
    running = false;
    renderRun();
    native("keepAwake", { active: false }).catch(() => {});
  }
  async function toggle() {
    if (running) { halt(); showNotice("بررسی خودکار متوقف شد."); return; }
    if (!state.classes.length) { showNotice("ابتدا یک کلاس به برنامه اضافه کنید.", true); return; }
    $("toggle").disabled = true;
    const requested = generation;
    try {
      await remote("connected");
      if (requested !== generation) return;
      await native("keepAwake", { active: true });
      if (requested !== generation) { halt(); return; }
      running = true;
      generation++;
      runningSince = Date.now();
      state.attempts = Object.fromEntries(Object.entries(state.attempts).filter(([, action]) =>
        runningSince - action.time < 14 * 86400000));
      persist();
      showNotice("ثبت حضور خودکار فعال شد. وضعیت کلاس در بالای صفحه دیده می‌شود.");
      renderRun();
      requestTick();
    } catch (error) { halt(); showNotice(error.message, true); }
    finally { $("toggle").disabled = false; }
  }
  const live = token => running && generation === token;
  const within = session => core.matchingSessions(state.classes, new Date())
    .find(item => item.classroom.id === session.classroom.id && item.key === session.key);
  async function capture(teacher) {
    if (running) halt();
    else generation++;
    try {
      if (teacher) postStatus("در ۳۰ ثانیه روی یک پیام دبیر بزنید.");
      const info = await remote(teacher ? "captureTeacher" : "captureChat");
      const old = state.groups[info.group.id];
      if (teacher && !old) throw new Error("ابتدا در همین گروه «ثبت گفتگو» را بزنید.");
      const teachers = [...(old?.teachers || [])];
      if (teacher && !teachers.some(person => person.key === info.teacher.key)) teachers.push(info.teacher);
      const groups = { ...state.groups, [info.group.id]: { ...info.group, teachers } };
      persist({ ...state, groups });
      renderSchedule();
      shadView(false);
      switchPage("schedule");
      if (!teacher && $("class-form").hidden) editClass(null, info.group.id);
      else refreshOptions($("class-group").value || (!teacher ? info.group.id : ""));
      if (teacher && $("class-group").value === info.group.id) refreshTeachers(info.teacher.key);
      showNotice(teacher ? "دبیر ثبت شد. در فرم کلاس او را انتخاب کنید." :
        "گفت‌وگوی «" + info.group.title + "» ثبت شد. روز و ساعت را وارد کنید.");
      postStatus("");
    } catch (error) { postStatus(error.message); showNotice(error.message, true); }
  }
  async function once(key, title, operation) {
    if (state.attempts[key]) return;
    remember(key, "pending");
    try {
      const value = await operation();
      if (value.state === "retry") {
        delete state.attempts[key];
        persist();
        if (value.note) record(title, value.note, key);
        return value;
      }
      remember(key, value.state);
      record(title, value.note);
      return value;
    } catch {
      // An action might have reached Shad before the connection was lost.
      const note = "نتیجهٔ ارسال مشخص نشد. این مورد را در شاد بررسی کنید.";
      record(title, note);
      return { state: "uncertain", note };
    }
  }
  async function markAttendance(session, token) {
    const classroom = session.classroom;
    const group = state.groups[classroom.group];
    if (!group || !live(token)) return;
    const key = "attendance/" + session.key;
    const title = "حضور · " + classroom.name;
    if (state.attempts[key]) return;
    const grace = Math.min(15, session.duration);
    if (session.elapsed >= grace) {
      remember(key, "expired");
      record(title, "مهلت ثبت حضور این جلسه گذشت.");
      return;
    }
    const canSend = () => live(token) && (within(session)?.elapsed ?? grace) < grace;
    await remote("open", { group });
    if (!canSend()) return;
    const range = { group, minTime: core.pollStart(session, state.classes), textStart: session.start };
    const display = outcome => {
      if (outcome?.note) showNotice(title + " · " + outcome.note, outcome.state !== "done");
    };
    if (classroom.mode !== "text") {
      const poll = await remote("poll", range);
      if (poll.state === "done") {
        remember(key, "done");
        const note = "گزینهٔ حاضر از قبل ثبت شده بود.";
        record(title, note);
        display({ state: "done", note });
        return;
      }
      if (!canSend()) return;
      if (poll.state === "ready") {
        display(await once(key, title, () => remote("vote", { ...range, id: poll.id })));
        return;
      }
      const wait = Math.min(2, grace - 1);
      if (poll.state === "waiting") {
        showNotice(title + " · منتظر آماده‌شدن گزینهٔ نظرسنجی.");
        return;
      }
      if (classroom.mode === "poll") {
        showNotice(title + (poll.state === "undated" ? " · زمان انتشار نظرسنجی در شاد مشخص نیست."
          : " · در انتظار نظرسنجی حضور."));
        return;
      }
      if (session.elapsed < wait) {
        showNotice(title + " · در دو دقیقهٔ اول منتظر نظرسنجی می‌ماند.");
        return;
      }
    }
    if (!canSend()) return;
    const attendanceName = (classroom.attendanceName || state.profile.attendanceName || "").trim();
    const attendanceBody = attendanceName ? ("سلام  " + attendanceName + " - حاضر") : "حاضر";
    const sendResult = await once(key, title, () => remote("send", { group, body: attendanceBody, after: range.textStart }));
    display(sendResult);
    // If shad.js returned "native" state, use a NATIVE trusted tap on the send button (Android).
    if (sendResult.state === "native") {
      if (!canSend()) return;
      const d = sendResult.data || {};
      // CRITICAL (verified on device): the WebView ignores native dispatchTouchEvent while it is
      // behind the schedule UI. Bring Shad to the front before the native tap.
      await shadView(true);
      await new Promise(r => setTimeout(r, 400));
      const tapSend = async () => {
        if (d.x && d.y) await native("nativeTap", { x: d.x, y: d.y, dpr: d.dpr || 1 }).catch(() => {});
        await new Promise(r => setTimeout(r, 1600));
        return (await remote("checkSent", { group, body: attendanceBody, after: range.textStart }).catch(() => null))?.sent;
      };
      // Primary: native trusted tap on the send button.
      if (await tapSend()) {
        remember(key, "done");
        record(title, "پیام حاضر ارسال شد (تپ native).");
        showNotice(title + " · پیام حاضر ارسال شد.");
        shadView(false);
        return;
      }
      // Fallback: native Enter, then tap again.
      await native("nativeEnter").catch(() => {});
      await new Promise(r => setTimeout(r, 1200));
      if (await tapSend()) {
        remember(key, "done");
        record(title, "پیام حاضر ارسال شد (native).");
        showNotice(title + " · پیام حاضر ارسال شد.");
      } else {
        record(title, "ارسال native هم نتیجه نداد. لطفاً در شاد بررسی کنید.");
      }
      shadView(false);
    }
  }
  function answerText(response) {
    const answer = (typeof response === "string" ? response : "")
      .trim().replace(/^["«]+|["»]+$/g, "").replace(/\s+/g, " ");
    return !answer || /^SKIP[.!]?$/i.test(answer) || answer.length > 600 ? "" : answer;
  }
  async function processQuestion(session, choice, token) {
    const { group, message, privateChat } = choice;
    const key = "answer/" + group.id + "/" + message.id;
    const title = "پاسخ دبیر · " + session.classroom.name;
    const profile = { ...state.profile };
    const aliases = core.names(profile.name, profile.aliases);
    const stillActive = () => live(token) && within(session) && state.profile.reply === "auto" &&
      state.profile.base === profile.base;
    if (state.attempts[key] || !stillActive()) return;
    let text = message.text;
    if (message.voice) {
      text = await native("voiceQuestion", { base: profile.base, model: profile.audio, group, id: message.id });
      if (!stillActive()) return;
      if (!text) {
        stagger.set("question/" + key, Date.now());
        record(title, "صدای این پیام هنوز از پخش‌کنندهٔ شاد قابل دریافت نیست.", key);
        return;
      }
    }
    if (!stillActive()) return;
    if (!core.targeted({ ...message, text: message.text + " " + text }, aliases, privateChat) ||
        !core.questionLike(text)) {
      remember(key, "skipped");
      return;
    }
    const answer = answerText(await native("answer", {
      base: profile.base, model: profile.text, question: core.redact(text, aliases).slice(0, 3500)
    }));
    if (!stillActive()) return;
    if (!answer) {
      remember(key, "skipped");
      record(title, "سرویس پاسخ قابل ارسال نداد.");
      return;
    }
    await remote("open", { group });
    if (!stillActive()) return;
    await once(key, title, () => remote("send", { group, body: answer, reply: message.id }));
  }
  async function scanQuestion(sessions, token) {
    const watches = new Map();
    const aliases = core.names(state.profile.name, state.profile.aliases);
    for (const session of sessions) {
      const c = session.classroom;
      const group = state.groups[c.group];
      const teacher = group?.teachers?.find(person => person.key === c.teacher);
      const direct = state.groups[c.privateChat];
      if (teacher) watches.set(group.id, { session, group, teacher, privateChat: false });
      if (direct) watches.set(direct.id, { session, group: direct, privateChat: true });
    }
    const turns = [...watches.values()];
    if (!turns.length || aiBusy) return;
    const turn = turns[round++ % turns.length];
    const { group, session } = turn;
    const title = "پاسخ دبیر · " + session.classroom.name;
    let key = group.id;
    aiBusy = true;
    try {
      await remote("open", { group });
      if (!live(token)) return;
      const messages = await remote("messages", {
        group, minTime: Math.max(session.start, runningSince - 10000, Date.now() - 15 * 60000)
      });
      const chosen = messages.find(message => {
        const questionKey = "answer/" + group.id + "/" + message.id;
        return !state.attempts[questionKey] &&
          Date.now() - (stagger.get("question/" + questionKey) || 0) > 120000 &&
          (turn.privateChat || core.samePerson(turn.teacher, message.sender)) &&
          (message.voice || (core.targeted(message, aliases, turn.privateChat) && core.questionLike(message.text)));
      });
      if (!chosen) return;
      key = "answer/" + group.id + "/" + chosen.id;
      // Start the AI job after yielding the web view to the attendance scheduler.
      void processQuestion(session, { ...turn, message: chosen }, token).catch(error => {
        stagger.set("question/" + key, Date.now());
        record(title, error.message, key);
      }).finally(() => { aiBusy = false; });
      return;
    } catch (error) { record(title, error.message, key); }
    finally { if (key === group.id) aiBusy = false; }
  }
  async function tick() {
    if (!running || busy) return;
    busy = true;
    const token = generation;
    try {
      const sessions = core.matchingSessions(state.classes, new Date());
      for (const session of sessions) {
        if (!live(token)) return;
        try { await markAttendance(session, token); }
        catch (error) {
          const title = "حضور · " + session.classroom.name;
          record(title, error.message, session.key);
          showNotice(title + " · " + error.message, true);
        }
      }
      if (live(token) && state.profile.reply === "auto") await scanQuestion(sessions, token);
    } finally {
      busy = false;
      renderRun();
    }
  }
  const requestTick = () => { void tick().catch(error => showNotice(error.message, true)); };
  async function inspectShad() {
    $("inspect").disabled = true;
    showNotice("در حال گرفتن ساختار واقعی صفحهٔ شاد… ابتدا گروه را در تب «شاد» باز کنید.");
    try {
      const report = await remote("inspect");
      const header = "گزارش ساختار شاد\n" +
        "تاریخ: " + new Date().toISOString() + "\n" +
        "این فایل را بدون تغییر برای پشتیبانی بفرستید.\n" +
        "----------------------------------------\n\n";
      const full = header + (report || "(خالی)");
      // Compact on-screen summary so the structure can be read from a phone screenshot.
      const lines = (report || "").split("\n");
      const grab = (re, n) => lines.filter(l => re.test(l)).slice(0, n).map(l => l.trim()).join(" | ");
      const summary = "COMPOSER> " + (grab(/composer\(\):/, 1) || "-") +
        " # SEND> " + (grab(/^\s*SEND /, 3) || "-") +
        " # POLL> " + (grab(/^\s*POLL /, 2) || "-");
      // Prefer the host app saving the file (works on Android where blob download is blocked).
      let savedPath = null;
      try { savedPath = await native("saveReport", { text: full }); } catch (e) { savedPath = null; }
      showNotice("عیب‌یابی: " + summary + (savedPath ? ("  ||  فایل: " + savedPath) : ""));
    } catch (error) {
      showNotice("گرفتن گزارش ناموفق بود: " + error.message, true);
    } finally {
      $("inspect").disabled = false;
    }
  }
  $("class-day").replaceChildren(...order.map(day => new Option(days[day], day)));
  $("class-group").addEventListener("change", () => refreshTeachers(""));
  $("class-form").addEventListener("input", () => classError());
  $("add").addEventListener("click", () => editClass());
  $("cancel-class").addEventListener("click", () => { $("class-form").hidden = true; });
  $("toggle").addEventListener("click", toggle);
  $("inspect").addEventListener("click", () => { void inspectShad(); });
  for (const item of document.querySelectorAll("button[data-page]")) {
    item.addEventListener("click", () => switchPage(item.dataset.page));
  }
  $("class-form").addEventListener("submit", event => {
    event.preventDefault();
    classError();
    const group = $("class-group").value;
    const day = Number($("class-day").value);
    if (!state.groups[group]) return classError("گروه شاد را انتخاب کنید.", "class-group");
    const start = core.readTime($("class-start").value);
    if (start === null) return classError("ساعت شروع را به شکل ۰۹:۰۰ وارد کنید.", "class-start");
    const endInput = $("class-end").value.trim();
    const end = endInput ? core.readTime(endInput) : (start + 60) % 1440;
    if (end === null || end === start) return classError("ساعت پایان را متفاوت از شروع وارد کنید یا خالی بگذارید.", "class-end");
    if (state.classes.some(c => c.id !== editing && c.group === group && c.day === day && c.start === start)) {
      return classError("این گروه در همین روز و ساعت، کلاس ثبت‌شده دارد.", "class-start");
    }
    const name = $("class-name").value.trim() || state.groups[group].title;
    const attendanceName = $("class-student-name").value.trim();
    const item = { id: editing || crypto.getRandomValues(new Uint32Array(3)).join("-"), name,
      group, day, start, end, mode: $("class-mode").value, teacher: $("class-teacher").value,
      privateChat: $("class-private").value, attendanceName };
    const classes = [...state.classes.filter(c => c.id !== editing), item];
    // The class student name also becomes the default name used for attendance messages.
    const profile = attendanceName ? { ...state.profile, attendanceName } : state.profile;
    try { persist({ ...state, classes, profile }); }
    catch { return classError("ذخیرهٔ کلاس روی این دستگاه ممکن نشد. اطلاعات فرم حفظ شده است."); }
    $("class-form").hidden = true;
    renderSchedule();
    refreshProfile();
    showNotice(attendanceName ? ("کلاس ذخیره شد. نام «" + attendanceName + "» برای پیام حضور تنظیم شد.") : "کلاس ذخیره شد.");
  });
  $("ai-form").addEventListener("submit", async event => {
    event.preventDefault();
    try { await storeProfile(); $("api-status").textContent = "تنظیمات ذخیره شد."; }
    catch (error) { $("api-status").textContent = error.message; }
  });
  $("test-api").addEventListener("click", async () => {
    $("test-api").disabled = true;
    try {
      const profile = await storeProfile();
      $("api-status").textContent = "در حال آزمایش اتصال…";
      const answer = answerText(await native("answer", {
        base: profile.base, model: profile.text, question: "حاصل جمع دو و سه چند است؟"
      }));
      $("api-status").textContent = answer ? "پاسخ نمونه از API دریافت شد. " + answer : "API پاسخ متنی قابل استفاده نداد.";
    } catch (error) { $("api-status").textContent = error.message; }
    finally { $("test-api").disabled = false; }
  });
  $("forget-key").addEventListener("click", async () => {
    try {
      await native("forgetKey");
      state.profile.reply = "off";
      $("api-key").value = "";
      refreshProfile();
      persist();
      $("api-status").textContent = "کلید پاک شد و پاسخ‌دهی خاموش شد.";
    } catch (error) { $("api-status").textContent = error.message; }
  });
  renderSchedule();
  refreshProfile();
  window.App = { receive, tick: requestTick,
    captureChat: () => { void capture(false); }, captureTeacher: () => { void capture(true); } };
})();
