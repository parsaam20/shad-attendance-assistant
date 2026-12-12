/* Shared schedule, Persian text handling, and boundaries for actions in Shad. */
(() => {
  "use strict";
  const dayMs = 86400000;
  const dateTime = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  });
  const faDigits = value => String(value).replace(/\d/g, digit => "۰۱۲۳۴۵۶۷۸۹"[digit]);
  const asciiDigits = value => String(value).replace(/[۰-۹٠-٩]/g, digit =>
    String(digit.charCodeAt(0) & 15));
  const words = value => asciiDigits(value || "").normalize("NFKC")
    .replace(/[يى]/g, "ی").replace(/ك/g, "ک")
    .replace(/[\u064b-\u065f\u0670\u0640\u200e\u200f\u202a-\u202e]/g, "")
    .replace(/[\u200c\u200d]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
  const namePattern = value => words(value).split(/[\s،,؛:!؟?.@#()[\]«»"'\/\\-]+/g)
    .filter(Boolean).join(" ");
  const nameIn = (text, aliases) => {
    const haystack = " " + namePattern(text) + " ";
    return aliases.some(alias => alias && haystack.includes(" " + alias + " "));
  };
  const names = (fullName, aliases) => [...new Set(
    [fullName, ...String(aliases).split(/[,،\n]/)].map(namePattern).filter(Boolean)
  )].sort((a, b) => b.length - a.length);
  function redact(text, aliases) {
    let result = text;
    for (const alias of aliases) {
      const parts = alias.split(" ").map(part => part.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&")
        .replace(/ی/g, "[یيى]").replace(/ک/g, "[کك]"));
      if (parts.length) result = result.replace(new RegExp(
        "(^|[^\\p{L}\\p{N}])" + parts.join("[\\s‌‍]+") + "(?=$|[^\\p{L}\\p{N}])", "giu"
      ), "$1دانش‌آموز");
    }
    return result;
  }
  function readTime(value) {
    const input = asciiDigits(value).normalize("NFKC").replace(/[\u200e\u200f\u061c]/g, "").trim();
    const match = /^(\d{1,2})(?:\s*[:∶٫.]\s*(\d{1,2}))?$/.exec(input);
    if (!match || Number(match[1]) > 23 || Number(match[2] || 0) > 59) return null;
    return Number(match[1]) * 60 + Number(match[2] || 0);
  }
  function printTime(minutes) {
    return String(Math.floor(minutes / 60)).padStart(2, "0") + ":" + String(minutes % 60).padStart(2, "0");
  }
  function tehran(date) {
    const parts = Object.fromEntries(dateTime.formatToParts(date)
      .filter(part => part.type !== "literal").map(part => [part.type, Number(part.value)]));
    return {
      midnight: Date.UTC(parts.year, parts.month - 1, parts.day),
      minute: parts.hour * 60 + parts.minute
    };
  }
  function matchingSessions(classes, now) {
    const local = tehran(now);
    const sessions = [];
    for (const classroom of classes) {
      for (const offset of [0, -1]) {
        const date = new Date(local.midnight + offset * dayMs);
        if (date.getUTCDay() !== classroom.day) continue;
        const elapsed = local.minute - classroom.start - 1440 * offset;
        const duration = (classroom.end + 1440 - classroom.start) % 1440;
        if (elapsed < 0 || elapsed >= duration) continue;
        const start = Math.floor(now.getTime() / 60000) * 60000 - elapsed * 60000;
        const key = [classroom.group, date.toISOString().slice(0, 10), classroom.start].join("/");
        const dayStart = start - classroom.start * 60000;
        sessions.push({ classroom, key, start, elapsed, duration, dayStart });
      }
    }
    return sessions;
  }
  function nextClass(classes, now) {
    const local = tehran(now);
    const day = new Date(local.midnight).getUTCDay();
    let next;
    let soonest = Infinity;
    for (const classroom of classes) {
      let minutes = ((classroom.day - day + 7) % 7) * 1440 + classroom.start - local.minute;
      if (minutes <= 0) minutes += 7 * 1440;
      if (minutes < soonest) { next = classroom; soonest = minutes; }
    }
    return next;
  }
  function pollStart(session, classes) {
    const { classroom, dayStart, start } = session;
    let earliest = Math.max(dayStart, start - 60 * 60000);
    for (const other of classes) {
      if (other.day !== classroom.day || other.group !== classroom.group || other.start >= classroom.start) continue;
      const duration = (other.end + 1440 - other.start) % 1440;
      const through = Math.min(other.start + duration, classroom.start);
      earliest = Math.max(earliest, dayStart + through * 60000);
    }
    return earliest;
  }
  function questionLike(text) {
    return /[؟?]/.test(text) || /(?:^|\s)(?:آیا|چه|چرا|چطور|چگونه|چند|کدام|کی|کجا|چیه|چیست|چی|بگو|بنویس|بخون|بخوان|توضیح بده|تعریف کن|حل کن|نام ببر|جواب بده|میشه|می شه)(?:\s|[،.:!؟?]|$)/.test(words(text));
  }
  const samePerson = (saved, sender) => Boolean(saved && sender && (saved.key
    ? saved.key === sender.key : words(saved.name) === words(sender.name)));
  function targeted(message, aliases, privateChat = false) {
    return privateChat || nameIn(message.text, aliases) || nameIn(message.replyTo, aliases) ||
      message.replyToMe === true;
  }
  function apiBase(value) {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
      throw new Error("آدرس پایهٔ API باید HTTPS و بدون نام کاربری، رمز یا پارامتر باشد.");
    }
    return url.href.replace(/\/+$/, "");
  }
  globalThis.StudyCore = { faDigits, asciiDigits, names, nameIn, words, redact,
    readTime, printTime, tehran, matchingSessions, nextClass, pollStart, questionLike, samePerson, targeted, apiBase };
})();
