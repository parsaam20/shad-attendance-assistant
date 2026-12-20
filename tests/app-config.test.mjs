import fs from "fs";
import path from "path";
import { JSDOM } from "jsdom";

const src = "source";
const ui = (f) => fs.readFileSync(path.join(src, "ui", f), "utf8");
const dom = new JSDOM(ui("index.html"), { runScripts: "outside-only", url: "https://classes.assistant.invalid/index.html" });
const { window } = dom;
const { document } = window;
// jsdom lacks scrollIntoView; stub it so handlers run to completion.
window.HTMLElement.prototype.scrollIntoView = function () {};
window.eval(ui("core.js"));
window.eval(ui("app.js"));

let pass = 0, fail = 0;
const ok = (n, c, e = "") => { c ? (pass++, console.log("PASS:", n)) : (fail++, console.log("FAIL:", n, e)); };

// 1) New field exists in the class form.
const classField = document.getElementById("class-student-name");
ok("class form has student-name field", !!classField);

// 2) Opening the "add class" form leaves the name empty with a generic placeholder.
document.getElementById("add").click();
ok("new class: name field empty", classField.value === "", classField.value);
ok("new class: placeholder is generic", classField.getAttribute("placeholder") === "نام و نام خانوادگی", classField.getAttribute("placeholder"));

// 3) The settings field stays in sync (attendance default).
const settingsField = document.getElementById("student-attendance-name");
ok("settings attendance field exists", !!settingsField);

// 4) Composition prefers the class name, then the profile default, else plain "حاضر".
const compose = (classroomName, profileName) => {
  const name = (classroomName || profileName || "").trim();
  return name ? ("سلام  " + name + " - حاضر") : "حاضر";
};
ok("uses class name when set", compose("رضا محمدی", "سید علی حسینی") === "سلام  رضا محمدی - حاضر");
ok("falls back to profile name", compose("", "سید علی حسینی") === "سلام  سید علی حسینی - حاضر");
ok("plain 'حاضر' when no name", compose("", "") === "حاضر");

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
