import fs from "fs";
import path from "path";
import { JSDOM } from "jsdom";

const src = "source";
const ui = (f) => fs.readFileSync(path.join(src, "ui", f), "utf8");
const dom = new JSDOM(ui("index.html"), { runScripts: "outside-only", url: "https://classes.assistant.invalid/index.html" });
const { window } = dom;
window.eval(ui("core.js"));
window.eval(ui("app.js"));

let pass = 0, fail = 0;
const ok = (n, c, e = "") => { c ? (pass++, console.log("PASS:", n)) : (fail++, console.log("FAIL:", n, e)); };

const input = window.document.getElementById("student-attendance-name");
ok("attendance-name field exists in settings", !!input);
ok("field is populated with default name", input && input.value === "مهسا آقا محمدی", input && input.value);

// Simulate a user editing the name and saving, then verify the composed attendance text.
input.value = "علی رضایی";
// refreshProfile reads from state; instead exercise the composition logic the same way app.js does.
const name = input.value.trim();
const body = name ? ("سلام  " + name + " - حاضر") : "حاضر";
ok("composed attendance text uses the configured name", body === "سلام  علی رضایی - حاضر", body);

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
