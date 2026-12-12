(() => {
  const $ = selector => document.querySelector(selector);
  const bubbles = $(".bubbles");
  const title = $(".chat-info .peer-title");
  const input = $(".input-message-input");
  const histories = { g1: [], g2: [] };
  window.voteClicks = 0;
  window.sendClicks = 0;
  let current = "g1";
  function bubble(id, html, options = {}) {
    const el = document.createElement("div");
    el.className = "bubble" + (options.own ? " is-out" : "");
    el.dataset.mid = id;
    el.dataset.timestamp = String(options.time || Date.now());
    el.innerHTML = html;
    return el;
  }
  function add(id, html, options) {
    const el = bubble(id, html, options);
    histories[current].push(el);
    bubbles.append(el);
    return el;
  }
  function poll(id, timestamp) {
    const el = add(id, '<div class="poll-element"><div class="poll-title">حضور و غیاب</div>' +
      '<button class="poll-answer"><span class="poll-answer-text">حاضر</span></button>' +
      '<button class="poll-answer"><span class="poll-answer-text">غایب</span></button>' +
      '<button class="poll-send-vote" hidden>ثبت رأی</button></div>', { time: timestamp });
    const answer = el.querySelector(".poll-answer");
    const submit = el.querySelector(".poll-send-vote");
    answer.addEventListener("click", () => { answer.classList.add("is-choosing"); submit.hidden = false; });
    submit.addEventListener("click", () => {
      ++window.voteClicks;
      answer.classList.remove("is-choosing");
      answer.classList.add("is-chosen");
      el.querySelector(".poll-element").classList.add("is-voted");
      submit.hidden = true;
    });
    return el;
  }
  function choose(row) {
    current = row.dataset.peerId;
    for (const match of document.querySelectorAll(".chatlist-chat")) match.classList.toggle("active", row === match);
    title.dataset.peerId = current;
    title.textContent = row.textContent;
    bubbles.replaceChildren(...histories[current]);
    history.replaceState(null, "", "#c=g0" + current.repeat(6));
    input.textContent = "";
  }
  for (const row of document.querySelectorAll(".chatlist-chat")) row.addEventListener("click", () => choose(row));
  choose($(".chatlist-chat"));
  poll("10", Date.now() - 3600000);
  poll("20", Date.now());
  window.attendancePollFixture = (id, date, showDate) => {
    const message = poll(id, date.getTime());
    delete message.dataset.timestamp;
    if (!showDate) return;
    const dateGroup = document.createElement("div");
    dateGroup.className = "bubbles-date-group";
    const heading = document.createElement("div");
    heading.className = "bubble service is-date";
    const label = document.createElement("div");
    label.className = "service-msg";
    label.textContent = new Intl.DateTimeFormat("fa-IR-u-ca-persian-nu-latn", {
      weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Tehran"
    }).format(date);
    heading.append(label);
    const clock = document.createElement("span");
    clock.className = "time";
    clock.textContent = window.StudyCore.printTime(window.StudyCore.tehran(date).minute);
    message.append(clock);
    histories[current][histories[current].length - 1] = dateGroup;
    bubbles.append(dateGroup);
    dateGroup.append(heading, message);
  };
  add("30", '<div class="name" data-peer-id="t1">دبیر نمونه</div><div class="message">دانش‌آموز نمونه، چرا گیاه به نور نیاز دارد؟</div>');
  const voice = add("31", '<div class="name" data-peer-id="t1">دبیر نمونه</div><audio controls></audio>');
  const wave = new Uint8Array(60044);
  const view = new DataView(wave.buffer);
  wave.set(new TextEncoder().encode("RIFF"), 0);
  view.setUint32(4, wave.length - 8, true);
  wave.set(new TextEncoder().encode("WAVEfmt "), 8);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true);
  view.setUint32(28, 16000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  wave.set(new TextEncoder().encode("data"), 36);
  view.setUint32(40, wave.length - 44, true);
  voice.querySelector("audio").src = URL.createObjectURL(new Blob([wave], { type: "audio/wav" }));
  $(".btn-send").addEventListener("click", () => {
    if (!input.textContent.trim()) return;
    const id = "sent-" + (++window.sendClicks);
    const el = add(id, '<div class="message"></div>', { own: true });
    el.querySelector(".message").textContent = input.textContent;
    input.textContent = "";
  });
  window.fixtureReady = true;
})();
