// Guards for the 2026-12 UI/UX pass: palette, hero scrim, form-error
// visibility, CTA/length reduction and export discoverability.
// Everything here is a static assertion on the shipped files — no browser is
// launched, so nothing below claims visual or device-level verification.
const fs = require("node:fs");
const assert = require("node:assert/strict");
const read = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");

const html = read("index.html");
const portal = read("css/portal.css");
const publicMilk = read("css/public-milk.css");
const polish = read("css/rucuso-polish.css");
const usage = read("css/public-usage.css");
const home = read("css/home-2027.css");
const app = read("js/app.js");

// --- 1. Palette: navy + gold on white/milk, in both modes -------------------
assert.match(publicMilk, /--navy:\s*#15365d/, "public-milk light navy is navy, not olive");
assert.match(publicMilk, /--gold:\s*#e9b949/, "public-milk light gold is amber");
assert.match(polish, /--gold:\s*#e9b949/, "rucuso-polish keeps the amber accent");
assert.match(polish, /--brand-button:\s*#15365d/, "primary button is navy");
// Dark mode must stay in the same hue family as light mode.
assert.match(publicMilk, /:root\[data-theme="dark"\]\s*\.public-milk\s*\{[^}]*--bg:\s*#0d1520/s,
  "dark mode uses a navy-tinted background");
assert.doesNotMatch(publicMilk, /--bg:\s*#191b18/, "the old olive dark background is gone");

// --- 2. Hero scrim: one strong gradient, repeated so load order cannot weaken it
for (const [file, css] of [["rucuso-polish", polish], ["public-usage", usage]]) {
  assert.match(css, /linear-gradient\(90deg,rgba\(7,22,42,\.98\)[^)]*\)/,
    `${file}.css carries the strong hero scrim`);
}
assert.match(polish, /url\('\.\.\/assets\/rucu-campus-hero\.webp'\)/,
  "the photo is still referenced where the scrim is defined");

// --- 3. Form errors: red, uppercase, announced, and mirrored onto the field --
const errRule = portal.match(/\.err \{[^}]*\}/);
assert.ok(errRule, ".err rule exists");
assert.match(errRule[0], /text-transform:\s*uppercase/, "errors are uppercase");
assert.match(errRule[0], /color:\s*var\(--crit\)/, "errors are red");
assert.match(portal, /input\[aria-invalid="true"\][^}]*border-color:\s*var\(--crit\)/,
  "an invalid field is outlined in red too");
assert.match(app, /function setFieldInvalid\(/, "app.js marks invalid fields");
assert.match(app, /setFieldInvalid\(lastNameField, true\)/, "verification failure marks its field");
assert.match(app, /setFieldInvalid\(field, true\)/, "feedback validation marks its field");

// --- 4. Homepage length and duplicate CTAs ---------------------------------
assert.ok(!/<details class="home-disclosure" open/.test(html),
  "long sections stay collapsed behind disclosures");
const hero = html.slice(html.indexOf('<section class="hero"'), html.indexOf('id="home-priority"'));
assert.equal((hero.match(/data-ru-action="track"/g) || []).length, 0,
  "the hero no longer repeats the track CTA that the header, quick card, track view and footer carry");
assert.equal((hero.match(/data-ru-action=/g) || []).length, 1,
  "the hero keeps a single primary CTA instead of a redundant pair");
assert.match(html, /class="rv-simulated"/, "the simulated visitor display is labelled as simulated");
assert.ok(html.indexOf('class="rv-simulated"') < html.indexOf('id="ru-usage"'),
  "simulated display and measured analytics remain separate blocks");

// --- 5. Export is where a person would look for it -------------------------
const students = read("admin/students/index.html");
assert.equal((students.match(/id="downloadAllStudentsBtn"/g) || []).length, 1,
  "exactly one export button on the students console");
assert.ok(students.indexOf('id="downloadAllStudentsBtn"') < students.indexOf('<div class="tabbtns">'),
  "export sits in the page-level action bar, not behind the CSV tab");
assert.match(students, /data-act="delete"[^>]*link--danger|class="link link--danger"[^>]*data-act="delete"/,
  "the destructive row action is visually distinct");
assert.match(students, /aria-label="Futa kabisa /, "delete carries an accessible name");
assert.match(portal, /\.pagetools \{/, "the action bar has its own styling");

// --- 6. The dead inline handler is gone ------------------------------------
assert.doesNotMatch(html, /onclick\(/, "no unquoted onclick( attribute remains");

// --- 7. Mobile: the hero stats are shown, not deleted ----------------------
assert.doesNotMatch(home, /\.public-milk \.hero__panel\{display:none\}/,
  "small screens keep the hero statistics instead of hiding them");
assert.match(portal, /#recipientList \{ overflow-x: auto; \}/,
  "the SMS preview table scrolls inside its card");

console.log("UI consistency: navy/amber palette in light and dark, strong hero scrim, uppercase red errors with aria-invalid, collapsed long sections, one export button in a page-level action bar, no dead inline handler.");
