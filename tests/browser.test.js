(() => {
  "use strict";
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const checks = [];
  const output = document.getElementById("result");
  function require(condition, check) {
    if (!condition) throw new Error(check);
    checks.push("PASS: " + check);
    output.textContent = checks.join("\n");
  }
  async function until(check, label, timeout = 7500) {
    const stop = Date.now() + timeout;
    while (Date.now() < stop) {
      const value = check();
      if (value) return value;
      await pause(45);
    }
    throw new Error(label + " timed out");
  }
  async function addScript(frame, source) {
    const node = frame.document.createElement("script");
    node.src = new URL(source, location.href);
    await new Promise((resolve, reject) => {
      node.onload = resolve;
      node.onerror = reject;
      frame.document.head.append(node);
    });
  }

  async function run() {
    const shad = document.getElementById("test-fixture").contentWindow;
    const ui = document.getElementById("test-ui").contentWindow;
    await until(() => shad.fixtureReady && ui.App, "fixture and UI loading");
    await addScript(shad, "../ui/core.js");
    await addScript(shad, "../ui/shad.js");
    const adapter = shad.__shadAssist;
    let sequence = 0;
    async function call(command, args = {}, audio = false) {
      const token = String(++sequence);
      require(adapter.start(token, command, args), command + " accepted");
      try {
        const result = await until(() => adapter.take(token), command);
        if (!result.ok) throw new Error(result.error);
        if (!audio || !result.value) return result.value;
        const { length, ext } = result.value;
        let count = 0;
        let prefix = "";
        for (let position = 0; position < length; position += 24000) {
          const piece = shad.atob(adapter.chunk(token, position));
          if (!position) prefix = piece.slice(0, 4);
          count += piece.length;
        }
        return { length, ext, count, prefix };
      } finally { adapter.release(token); }
    }
    const group = (await call("captureChat")).group;
    require(group.id === "peer:g1", "picked chat identity is stable");
    require(group.route.startsWith("#c=g0"), "current Shad chat URL is captured");
    require(await call("open", { group: { id: "title:علوم", peer: "", route: "", title: "علوم" } }),
      "a title-only chat saved by version 1 still opens");
    const since = Date.now() - 3 * 60000;
    const poll = await call("poll", { group, minTime: since });
    require(poll.state === "ready" && poll.id === "20", "fresh attendance poll selected");
    const voted = await call("vote", { group, minTime: since, id: poll.id });
    require(voted.state === "done", "confirmed multi-choice vote");
    await call("vote", { group, minTime: since, id: poll.id });
    require(shad.voteClicks === 1, "an already cast vote is skipped");
    const voice = await call("audio", { group, id: "31" }, true);
    require(voice.ext === "wav" && voice.count === 60044 && voice.prefix === "RIFF", "voice audio transferred across chunks");
    const other = { id: "peer:g2", title: "اجتماعی", peer: "g2", route: "" };
    await call("open", { group: other });
    let rejected = false;
    try { await call("send", { group, body: "حاضر" }); } catch { rejected = true; }
    require(rejected && shad.sendClicks === 0, "send to a different active chat is blocked");
    const sent = await call("send", { group: other, body: "حاضر", after: since });
    require(sent.state === "done", "attendance text sent and confirmed");
    await call("send", { group: other, body: "حاضر", after: since });
    require(shad.sendClicks === 1, "duplicate attendance text skipped");
    await call("open", { group });

    let samples = 0, voiceQuestions = 0;
    ui.ShadHost = { async request(raw) {
      const { id, op, args } = JSON.parse(raw);
      try {
        let value = true;
        if (op === "shad") value = await call(args.command, args.args);
        if (op === "answer") {
          samples++;
          if (args.question.includes("دانش‌آموز نمونه")) throw new Error("Student name was not redacted");
          value = "گیاه برای ساخت غذا به نور نیاز داره.";
        }
        if (op === "voiceQuestion") {
          const sample = await call("audio", args, true);
          if (sample.length !== sample.count) throw new Error("Incomplete audio");
          voiceQuestions++;
          value = "دانش آموز نمونه، چرا نور مهمه؟";
        }
        ui.App.receive({ id, ok: true, value });
      } catch (error) { ui.App.receive({ id, ok: false, error: error.message }); }
    } };
    const field = id => ui.document.getElementById(id);
    const saved = () => JSON.parse(ui.localStorage.getItem("shad-assistant-v1") || "{}");
    ui.App.captureChat();
    await until(() => saved().groups?.[group.id], "capture in schedule UI");
    ui.App.captureTeacher();
    await until(() => shad.document.body.innerText.includes("روی یکی از پیام‌های دبیر بزنید"), "teacher capture popup");
    shad.document.querySelector('[data-mid="30"] .message').click();
    await until(() => saved().groups?.[group.id]?.teachers.length, "teacher registered");
    require(saved().groups[group.id].teachers[0].key === "peer:t1", "teacher linked to class choices");

    const actualStart = Date.now();
    let simulated = Date.parse("2026-12-11T20:01:30Z");
    for (const frame of [shad, ui]) {
      const RealDate = frame.Date;
      frame.Date = class extends RealDate {
        constructor(...args) { super(...(args.length ? args : [frame.Date.now()])); }
        static now() { return simulated + RealDate.now() - actualStart; }
      };
    }
    for (const id of ["10", "20"]) {
      shad.document.querySelector('[data-mid="' + id + '"]').dataset.timestamp = String(shad.Date.now() - 7200000);
    }
    shad.attendancePollFixture("40", new shad.Date(shad.Date.now() - 40 * 60000), true);
    field("add").click();
    const now = new shad.Date();
    const local = shad.StudyCore.tehran(now);
    const earlier = shad.StudyCore.tehran(new Date(now.getTime() - 60000));
    field("class-name").value = "علوم نمونه";
    field("class-group").value = group.id;
    field("class-day").value = new Date(earlier.midnight).getUTCDay();
    field("class-start").value = shad.StudyCore.printTime(earlier.minute);
    field("class-end").value = shad.StudyCore.printTime((local.minute + 60) % 1440);
    field("class-teacher").value = "peer:t1";
    field("class-form").requestSubmit();
    await until(() => saved().classes?.length === 1, "class was saved");
    field("student-name").value = "دانش آموز نمونه";
    field("student-aliases").value = "";
    field("reply-mode").value = "auto";
    field("ai-form").dispatchEvent(new ui.Event("submit", { cancelable: true }));
    await until(() => saved().profile?.reply === "auto", "reply mode saved");
    for (const id of ["30", "31"]) {
      shad.document.querySelector('[data-mid="' + id + '"]').dataset.timestamp = String(shad.Date.now());
    }
    field("toggle").click();
    await until(() => saved().attempts?.["answer/" + group.id + "/30"]?.status === "done",
      "scheduled text question answered");
    await until(() => {
      ui.App.tick();
      return saved().attempts?.["answer/" + group.id + "/31"]?.status === "done";
    }, "scheduled voice question answered");
    field("toggle").click();
    require(samples === 2 && voiceQuestions === 1, "text and voice teacher questions each answered once with mock AI");
    require(shad.voteClicks === 2 && shad.document.querySelector('[data-mid="40"] .poll-answer').classList.contains("is-chosen"),
      "Start Automatic votes for the same-day poll posted forty minutes earlier with a Persian date heading");
    require(saved().log.some(entry => entry.result === "گزینهٔ حاضر ثبت شد."),
      "automatic vote is reported as confirmed");
    require(ui.document.documentElement.scrollWidth <= 390, "Persian settings fit the phone-width viewport");

    await call("open", { group: other });
    ui.App.captureChat();
    await until(() => saved().groups?.[other.id], "second chat registered");
    if (field("class-form").hidden) field("add").click();
    field("class-day").value = "3";
    field("class-start").value = "۰۹:۰۰";
    field("class-form").querySelector('button[type="submit"]').click();
    require(saved().classes.some(item =>
      item.group === other.id && item.name === other.title && item.day === 3 && item.start === 540 && item.end === 600),
    "registering the second chat and entering only day and time saves the class");

    field("add").click();
    field("class-start").value = "۲۵:۰۰";
    field("class-form").querySelector('button[type="submit"]').click();
    require(!field("class-form").hidden && field("class-error").textContent.includes("ساعت شروع") &&
      field("class-start").getAttribute("aria-invalid") === "true" && saved().classes.length === 2,
    "invalid time displays an error next to Save and keeps the draft");
    field("class-start").value = "۹٫۳۰";
    const write = ui.Storage.prototype.setItem;
    try {
      ui.Storage.prototype.setItem = () => { throw new ui.DOMException("mock write failure", "QuotaExceededError"); };
      field("class-form").querySelector('button[type="submit"]').click();
      require(!field("class-form").hidden && field("class-error").textContent.includes("روی این دستگاه") &&
        field("class-start").value === "۹٫۳۰" && saved().classes.length === 2,
      "storage errors preserve the form and show a visible error");
    } finally { ui.Storage.prototype.setItem = write; }
    field("class-form").querySelector('button[type="submit"]').click();
    require(saved().classes.length === 3, "corrected class saves after a storage retry");

    await call("open", { group: other });
    shad.document.querySelector('[data-mid="sent-1"]').dataset.timestamp = String(shad.Date.now() - 7200000);
    shad.attendancePollFixture("70", new shad.Date(), false);
    const undated = await call("poll", { group: other, minTime: shad.Date.now() - 3600000 });
    require(undated.state === "undated", "a truly undated poll is identified");
    field("add").click();
    const current = shad.StudyCore.tehran(new shad.Date());
    field("class-day").value = new Date(current.midnight).getUTCDay();
    field("class-start").value = shad.StudyCore.printTime(current.minute);
    field("class-mode").value = "auto";
    field("class-form").querySelector('button[type="submit"]').click();
    field("toggle").click();
    await until(() => field("notice").textContent.includes("در دو دقیقه"), "initial poll wait is displayed");
    require(shad.sendClicks === 3, "the fallback waits two minutes");
    simulated += 120000;
    await until(() => {
      ui.App.tick();
      return saved().log.some(entry => entry.result === "پیام حاضر ارسال شد.");
    }, "automatic text fallback with an undated poll");
    require(shad.sendClicks === 4, "one attendance text was sent after an undated poll");
    await until(() => field("summary").textContent.includes("حضور بعدی"), "the next class is displayed");
    field("toggle").click();

    document.getElementById("test-ui").src = "../ui/index.html?reloaded";
    await until(() => ui.location.search === "?reloaded" && ui.App, "schedule reloaded");
    require([...field("classes").querySelectorAll("article")].length === 4 &&
      field("classes").textContent.includes(other.title), "saved classes are restored after reload");
    output.textContent = "ALL CHECKS PASSED\n" + checks.join("\n");
  }
  run().catch(error => { output.textContent = "FAILED: " + error.message + "\n" + checks.join("\n"); });
})();
