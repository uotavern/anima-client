// The last ClassicUO options: fonts, frame rate, menu bar, skill groups, map files
// and maps of other facets, rolled-up windows. See docs/CLASSICUO_GAPS.md.

// ---- fonts (ChatFont, TooltipFont, OverrideAllFonts) ----------------------
const TEXT_FONTS = {
  sans: 'system-ui, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif',
  serif: 'Georgia, "AppleMyungjo", Batang, serif',
  round: 'ui-rounded, "Arial Rounded MT Bold", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif',
};
function applyLook() {
  const root = document.documentElement;
  if (!root || !root.style || !root.style.setProperty) return;
  const font = (name, value) => { root.classList.toggle(name, !!TEXT_FONTS[value]); root.style.setProperty("--" + name, TEXT_FONTS[value] || ""); };
  font("all-font", settings.allFont);
  font("tip-font", settings.tipFont);
  root.classList.toggle("chat-clear", settings.chatClear);
  root.classList.toggle("status-short", settings.statusShort);
  if (app && app.canvas && app.canvas.style) app.canvas.style.imageRendering = settings.smoothPicture ? "auto" : "pixelated";
  applyTopBar();
}

// ---- frame rate (FPS, ReduceFPSWhenInactive) ------------------------------
const INACTIVE_FRAME_MS = 217;       // ClassicUO's own rate for an inactive window
function frameGapMs() {
  return settings.slowIdle && !document.hasFocus() ? INACTIVE_FRAME_MS : 1000 / (+settings.maxFps || 45);
}

function toggleFullscreen() {
  const root = document.documentElement;
  const done = document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen && root.requestFullscreen();
  if (done && done.catch) done.catch(() => addSysMessage("Full screen is not available here."));
  else if (!done && !document.fullscreenElement) addSysMessage("Full screen is not available here.");
}

// ---- menu bar (TopBarGump) ------------------------------------------------
const TOP_BAR = [
  ["Map", () => toggleMinimap()], ["Paperdoll", () => togglePaperdoll()], ["Inventory", () => openBackpack()],
  ["Journal", () => toggleJournal()], ["Chat", () => openChat()], ["Skills", () => toggleSkills()],
  ["World map", () => toggleWorldmap()], ["Options", () => toggleOptions()], ["Network", () => toggleNetStats()],
  ["Store", () => sendInput("uostore")], ["Help", () => sendInput("help")],
];
function applyTopBar() {
  let el = document.getElementById("topbar");
  if (!settings.topBar) { if (el) el.remove(); return; }
  if (!el) {
    el = document.createElement("div");
    el.id = "topbar";
    const fold = document.createElement("span");
    fold.className = "tb-fold"; fold.title = "Fold or drag";
    el.appendChild(fold);
    for (const [label, run] of TOP_BAR) {
      const b = document.createElement("button");
      b.type = "button"; b.textContent = label;
      b.addEventListener("click", () => { b.blur(); run(); });
      el.appendChild(b);
    }
    document.body.appendChild(el);
    dragFloating(el, fold, "#topbar", () => saveWinPos(el), () => { settings.topBarFolded = !settings.topBarFolded; saveSettings(); applyTopBar(); });
    restoreWinPos(el);
  }
  el.classList.toggle("folded", settings.topBarFolded);
  el.firstChild.textContent = settings.topBarFolded ? "▸" : "◂";
}

// ---- roll windows up (MacroType.Minimize / Maximize) ----------------------
const ROLL_WINDOWS = {
  paperdoll: "#paperdoll", spellbook: "#spellbook", skills: "#skills", party: "#party", macros: "#macros", options: "#options", journal: ".journal-win",
};
function rollWindow(name, up) {
  if (name === "status") {        // ClassicUO swaps the sheet for your own health bar
    const me = scene && scene.player && scene.player.serial >>> 0;
    if (!me || up !== statusOn) return;
    if (up) { pinHealthBar(me); closeStatus(); } else { closeHealthBar(me); toggleStatus(); }
    return;
  }
  if (name === "backpack") {
    const serial = backpackSerial(), win = serial && dialogWindow("containers", serial);
    if (!win || !!win.minimized === up) return;
    win.minimized = up; win._sig = null;
    refreshContainer(serial);
    return;
  }
  const el = document.querySelector(ROLL_WINDOWS[name]);
  if (el) el.classList.toggle("rolled", up);
}
// StatusGumpBarMutuallyExclusive: your status sheet and your own health bar.
function keepOneStatus(opened) {
  const me = scene && scene.player && scene.player.serial >>> 0;
  if (!settings.oneStatus || !me) return;
  if (opened === "sheet") { if (pinnedBars.has(me)) closeHealthBar(me); }
  else if (statusOn) closeStatus();
}

// BandageSelfOld: use the bandage, then answer the cursor it brings up.
let bandageWait = 0;
function bandageByCursor(bandage, target) {
  clearInterval(bandageWait);
  sendInput("use:" + bandage);
  const until = performance.now() + MACRO_WAIT_TARGET_MS;
  bandageWait = setInterval(() => {
    const up = scene && scene.target && scene.target.active === 1;
    if (up) sendInput("target:" + target);
    if (up || performance.now() > until) clearInterval(bandageWait);
  }, 50);
}

// ---- about (CreditsGump) --------------------------------------------------
let aboutWin = null;
function toggleAbout() {
  if (aboutWin) { aboutWin.remove(); aboutWin = null; return; }
  const { el, body } = makeWindowFrame({ cls: "about-win", title: "ABOUT", pos: { left: 260, top: 120 }, onClose: toggleAbout });
  for (const line of [
    "Anima, an open-source Ultima Online client. MIT or Apache-2.0.",
    "Its behavior follows ClassicUO, by Karasho' and contributors (github.com/ClassicUO/ClassicUO).",
    "No game files are included; they come from your own copy of the game.",
    "Ultima Online is a trademark of Electronic Arts Inc. Anima is not affiliated with it.",
  ]) { const p = document.createElement("p"); p.textContent = line; body.appendChild(p); }
  aboutWin = el;
}

// !IgnoreStaminaCheck: on Felucca nobody pushes past anyone while tired.
function peopleInTheWay(x, y) {
  const p = scene && scene.player;
  if (!settings.staminaCheck || !p || (scene.facet | 0) !== 0 || isGhostBody(p.body) || (p.stam | 0) >= (p.stamMax | 0)) return [];
  const z = pred ? pred.z : p.z | 0; // someone a floor up or down is not in the way
  return (scene.mobiles || []).filter((m) => (m.x | 0) === x && (m.y | 0) === y && Math.abs((m.z | 0) - z) < 16 && !(typeof m.dead === "boolean" ? m.dead : isGhostBody(m.body)));
}

// ---- skill groups (StandardSkillsGump, SkillsGroupManager) ----------------
const SKILL_GROUPS_KEY = "anima.skillgroups";
const defaultSkillGroups = () => [
  { name: "Miscellaneous", ids: [3, 4, 6, 10, 12, 19, 36] },
  { name: "Combat", ids: [1, 5, 17, 27, 31, 40, 41, 42, 43, 50, 51, 52, 53, 57] },
  { name: "Trade Skills", ids: [0, 7, 8, 11, 13, 23, 34, 37, 44, 45] },
  { name: "Magic", ids: [16, 25, 26, 32, 46, 49, 54, 55, 56] },
  { name: "Wilderness", ids: [2, 18, 20, 35, 38, 39] },
  { name: "Thieving", ids: [14, 21, 24, 28, 30, 33, 47, 48] },
  { name: "Bard", ids: [9, 15, 22, 29] },
];
function cleanSkillGroups(v) {
  if (!Array.isArray(v) || !v.length || v.length > 64) return null;
  if (!v.every((g) => prefObject(g) && prefText(g.name, 64) && Array.isArray(g.ids) && g.ids.length <= 256 && g.ids.every((id) => prefInteger(id, 0, 255)))) return null;
  return v.map((g) => ({ name: g.name, ids: g.ids, ...(g.shut === true ? { shut: true } : {}) }));
}
preferenceStorage.json(SKILL_GROUPS_KEY, cleanSkillGroups);
let skillGroups = defaultSkillGroups(), skillGroupsKept = false;
try {
  const kept = cleanSkillGroups(JSON.parse(preferenceStorage.getItem(SKILL_GROUPS_KEY) || "null"));
  if (kept) { skillGroups = kept; skillGroupsKept = true; }
} catch (e) {}
// The client files' own groups (skillgrp.mul), until the player changes any.
function useFileSkillGroups(skills) {
  if (skillGroupsKept || !skills.some((s) => s.group)) return;
  const groups = [];
  for (const s of skills) {
    if (!prefInteger(s.gi, 0, 63) || !prefInteger(s.id, 0, 255)) continue;
    (groups[s.gi] ||= { name: String(s.group).slice(0, 64), ids: [] }).ids.push(s.id);
  }
  skillGroups = groups.filter(Boolean);
  const win = document.getElementById("skills"); if (win) win._sig = null;
  refreshSkills();
}
function changeSkillGroups(change) {
  change();
  skillGroupsKept = true;
  try { preferenceStorage.setItem(SKILL_GROUPS_KEY, JSON.stringify(skillGroups)); } catch (e) {}
  const win = document.getElementById("skills"); if (win) win._sig = null;
  refreshSkills();
}
// A skill in no group (a newer client's) belongs to the first, as in ClassicUO.
const skillGroupOf = (id) => skillGroups.find((g) => g.ids.includes(id)) || skillGroups[0];
function moveSkill(id, to) {
  changeSkillGroups(() => { for (const g of skillGroups) g.ids = g.ids.filter((x) => x !== id); to.ids.push(id); });
}
function removeSkillGroup(i) {
  if (!i) { addSysMessage("The first group cannot be deleted."); return; }
  changeSkillGroups(() => { const [gone] = skillGroups.splice(i, 1); skillGroups[0].ids.push(...gone.ids); });
}
function skillGroupsHtml(skills, rows) {
  return skillGroups.map((g, i) => {
    const own = skills.filter((s) => skillGroupOf(s.id | 0) === g);
    const sum = own.reduce((n, s) => n + (s.b | 0), 0) / 10;
    return `<div class="sk-group" data-group="${i}"><span class="skg-fold">${g.shut ? "▸" : "▾"} ${esc(g.name)}</span> <span class="skg-sum">${sum.toFixed(1)}</span>`
      + `<span class="skg-act" data-act="rename" title="rename">✎</span>${i ? '<span class="skg-act" data-act="delete" title="delete">✕</span>' : ""}</div>`
      + (g.shut ? "" : rows(own));
  }).join("") + '<div class="skg-new" data-act="new">+ new group</div>';
}
function wireSkillGroups() {
  const list = document.getElementById("sk-list");
  if (!list || list._groups) return;
  list._groups = true;
  list.addEventListener("click", async (e) => {
    if (!settings.skillGroups) return;
    const act = e.target.dataset && e.target.dataset.act, head = e.target.closest(".sk-group");
    if (act === "new") {
      const name = await askPlayer("Group name", { value: "", ok: "Add" });
      if (name && name.trim() && skillGroups.length < 64) changeSkillGroups(() => skillGroups.push({ name: name.trim().slice(0, 64), ids: [] }));
      return;
    }
    if (!head) return;
    const i = +head.dataset.group, g = skillGroups[i];
    if (!g) return;
    if (act === "delete") removeSkillGroup(i);
    else if (act === "rename") {
      const name = await askPlayer("Group name", { value: g.name, ok: "Rename" });
      if (name && name.trim() && skillGroups.includes(g)) changeSkillGroups(() => { g.name = name.trim().slice(0, 64); });
    } else changeSkillGroups(() => { g.shut = !g.shut; });
  });
  // Right-click a skill to move it. It must not reach the "close window" handler.
  list.addEventListener("contextmenu", (e) => {
    const row = settings.skillGroups && e.target.closest(".sk-row");
    if (!row) return;
    e.preventDefault(); e.stopPropagation();
    const id = row.dataset.id | 0;
    openClientMenu(e.clientX, e.clientY, skillGroups.map((g) => ({ label: g.name, checked: () => skillGroupOf(id) === g, run: () => moveSkill(id, g) })));
  });
}

// ---- world map: other facets ----------------------------------------------
const FACET_SIZE = [[7168, 4096], [7168, 4096], [2304, 1600], [2560, 2048], [1448, 1448], [1280, 4096]];
let wmFacet = null;               // the facet picked in the menu, or null = where we are
const wmImages = new Map();       // facet -> image, "missing" or "loading"
const facetHere = () => (scene && scene.facet | 0) || 0;
const facetShown = () => (wmFacet == null ? facetHere() : wmFacet);
const mapIsHere = () => facetShown() === facetHere();
function pickFacet(facet) {
  wmFacet = facet === facetHere() ? null : facet;
  wmPan = { x: 0, y: 0 }; wmGoto = null;
  wmFree = wmFacet == null ? null : facet < 2 && facetHere() < 2 && scene && scene.player
    ? { x: scene.player.x | 0, y: scene.player.y | 0 }
    : { x: FACET_SIZE[facet][0] >> 1, y: FACET_SIZE[facet][1] >> 1 };
  loadWorldmap(); drawWorldmap();
}

// ---- world map: marker and zone files -------------------------------------
const MAP_FILES_KEY = "anima.mapfiles";
const MAP_FILE_MAX = 2e6, MAP_ITEMS_MAX = 5000;
const MAP_COLORS = { red: "#ff0000", green: "#008000", blue: "#0000ff", purple: "#800080", black: "#000000", yellow: "#ffff00", white: "#ffffff", none: "transparent" };
const mapColor = (name) => MAP_COLORS[String(name || "").trim().toLowerCase()] || "#ffffff";
const okTile = (v) => prefInteger(v, 0, 65535);
function cleanMapFiles(v) {
  if (!Array.isArray(v) || v.length > 32) return null;
  const good = v.every((f) => prefObject(f) && prefText(f.name, 128) && typeof f.on === "boolean"
    && Array.isArray(f.marks) && f.marks.length <= MAP_ITEMS_MAX && Array.isArray(f.zones) && f.zones.length <= MAP_ITEMS_MAX
    && f.marks.every((m) => prefObject(m) && okTile(m.x) && okTile(m.y) && prefInteger(m.map, 0, 255) && prefText(m.name, 128) && prefText(m.color, 16))
    && f.zones.every((z) => prefObject(z) && prefText(z.name, 128) && prefText(z.color, 16) && prefInteger(z.map, 0, 255) && Array.isArray(z.pts) && z.pts.length <= 4096
      && z.pts.every((p) => Array.isArray(p) && p.length === 2 && okTile(p[0]) && okTile(p[1]))));
  return good ? v : null;
}
preferenceStorage.json(MAP_FILES_KEY, cleanMapFiles);
let mapFiles = [];
try { mapFiles = cleanMapFiles(JSON.parse(preferenceStorage.getItem(MAP_FILES_KEY) || "[]")) || []; } catch (e) {}

// ClassicUO's four marker formats (.csv/.usr, UOAM .map, Ultima Mapper .xml) and
// its .zones.json. A line that does not parse is skipped, not fatal.
function parseMapFile(name, text) {
  const marks = [], zones = [];
  const mark = (x, y, map, label, color) => {
    const m = { x: parseInt(x, 10), y: parseInt(y, 10), map: parseInt(map, 10), name: String(label || "").trim().slice(0, 128), color: mapColor(color) };
    if (okTile(m.x) && okTile(m.y) && prefInteger(m.map, 0, 255) && marks.length < MAP_ITEMS_MAX) marks.push(m);
  };
  if (/\.json$/i.test(name)) {
    const file = JSON.parse(text);
    for (const z of (file && file.Zones) || []) {
      const pts = ((z && z.Polygon) || []).filter((p) => Array.isArray(p) && okTile(p[0]) && okTile(p[1])).map((p) => [p[0], p[1]]);
      if (pts.length > 2 && pts.length <= 4096 && zones.length < MAP_ITEMS_MAX) zones.push({ name: String(z.Label || "").slice(0, 128), color: mapColor(z.Color), map: file.MapIndex & 255, pts });
    }
  } else if (/\.xml$/i.test(name)) {
    const attr = (tag, key) => { const m = new RegExp(`\\b${key}\\s*=\\s*"([^"]*)"`).exec(tag); return m ? m[1] : ""; };
    const plain = (s) => s.replace(/&(lt|gt|quot|apos|amp);/g, (_, k) => ({ lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" })[k]);
    for (const [tag] of text.matchAll(/<Marker\b[^>]*>/g)) mark(attr(tag, "X"), attr(tag, "Y"), attr(tag, "Facet"), plain(attr(tag, "Name")), "white");
  } else if (/\.map$/i.test(name)) {
    for (const line of text.split(/\r?\n/)) {
      const m = /^[+-][^:]*:\s*(\d+)\s+(\d+)\s+(\d+)\s*(.*)$/.exec(line);
      if (m) mark(m[1], m[2], m[3], m[4], "white");
    }
  } else {
    for (const line of text.split(/\r?\n/)) {
      const c = line.split(",");
      if (c.length > 3) mark(c[0], c[1], c[2], c[3], c[5]);
    }
  }
  return { name: name.slice(0, 128), on: true, marks, zones };
}
function saveMapFiles() {
  try { preferenceStorage.setItem(MAP_FILES_KEY, JSON.stringify(mapFiles)); }
  catch (e) { addSysMessage("The map files are too large to keep; they last until you reload."); }
}
function addMapFile(name, text) {
  let file;
  try { file = parseMapFile(name, text); } catch (e) { addSysMessage(`${name}: not a map file.`); return; }
  const n = file.marks.length + file.zones.length;
  if (!n) { addSysMessage(`${name}: nothing to show.`); return; }
  mapFiles = mapFiles.filter((f) => f.name !== file.name).slice(-31).concat(file);
  saveMapFiles();
  addSysMessage(`${name}: ${n} loaded.`);
  drawWorldmap();
}
function chooseMapFiles() {
  const input = document.createElement("input");
  input.type = "file"; input.multiple = true; input.accept = ".csv,.usr,.map,.xml,.json";
  input.addEventListener("change", async () => {
    for (const f of input.files) {
      if (f.size > MAP_FILE_MAX) { addSysMessage(`${f.name}: over 2 MB.`); continue; }
      addMapFile(f.name, await f.text());
    }
  });
  input.click();
}
function mapFilesMenu(x, y) {
  openClientMenu(x, y, [
    { label: "Add marker or zone files…", run: chooseMapFiles },
    ...mapFiles.map((f) => ({ label: f.name, checked: () => f.on, run: () => { f.on = !f.on; saveMapFiles(); drawWorldmap(); } })),
    ...(mapFiles.length ? [{ label: "Remove hidden files", run: () => { mapFiles = mapFiles.filter((f) => f.on); saveMapFiles(); drawWorldmap(); } }] : []),
  ]);
}
function facetMenu(x, y) {
  openClientMenu(x, y, FACET_NAMES.map((label, facet) => ({ label, checked: () => facetShown() === facet, run: () => pickFacet(facet) })));
}

// ---- world map: houses and boats (ShowMultis) -----------------------------
// Only the ones we have come near: nothing tells a client about the rest.
const seenHouses = new Map();     // multi serial -> { facet, x0, y0, x1, y1 }
let housesAt = 0, housesSession = "";
function noteHouses(s) {
  const session = s.sessionId || "";
  if (session !== housesSession) { housesSession = session; seenHouses.clear(); }
  const now = performance.now();
  if (now < housesAt) return;
  housesAt = now + 2000;
  const near = new Map();
  for (const st of s.statics || []) {
    if (st.ms == null) continue;
    const h = near.get(st.ms);
    if (!h) near.set(st.ms, { facet: s.facet | 0, x0: st.x, y0: st.y, x1: st.x, y1: st.y });
    else { h.x0 = Math.min(h.x0, st.x); h.y0 = Math.min(h.y0, st.y); h.x1 = Math.max(h.x1, st.x); h.y1 = Math.max(h.y1, st.y); }
  }
  for (const [serial, h] of near) {
    // A house at the edge of view arrives in part; a boat arrives somewhere else.
    const old = seenHouses.get(serial);
    const same = old && old.facet === h.facet && h.x0 <= old.x1 && h.x1 >= old.x0 && h.y0 <= old.y1 && h.y1 >= old.y0;
    if (same && h.x1 - h.x0 <= old.x1 - old.x0 && h.y1 - h.y0 <= old.y1 - old.y0) continue;
    seenHouses.set(serial, h);
  }
  while (seenHouses.size > 500) seenHouses.delete(seenHouses.keys().next().value);
}
function drawMapFiles(ctx, w, h) {
  const facet = facetShown();
  const outline = (pts) => { ctx.beginPath(); pts.forEach(([x, y], i) => { const at = wmWorldToScreen(x, y, w, h); if (i) ctx.lineTo(...at); else ctx.moveTo(...at); }); ctx.closePath(); };
  ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.font = "11px ui-monospace, monospace";
  const label = (text, x, y) => { ctx.lineWidth = 2.5; ctx.strokeStyle = "rgba(0,0,0,.85)"; ctx.strokeText(text, x, y); ctx.fillStyle = "#fff"; ctx.fillText(text, x, y); };
  const files = mapFiles.filter((f) => f.on);
  for (const f of files) for (const z of f.zones) {
    if (z.map !== facet) continue;
    outline(z.pts);
    ctx.globalAlpha = 0.25; ctx.fillStyle = z.color; ctx.fill();
    ctx.globalAlpha = 1; ctx.strokeStyle = z.color; ctx.lineWidth = 1.5; ctx.stroke();
    if (z.name && wmScale >= 0.6) label(z.name, ...wmWorldToScreen(z.pts[0][0], z.pts[0][1], w, h));
  }
  if (wmOpts.houses) for (const b of seenHouses.values()) {
    if (b.facet !== facet) continue;
    outline([[b.x0, b.y0], [b.x1 + 1, b.y0], [b.x1 + 1, b.y1 + 1], [b.x0, b.y1 + 1]]);
    ctx.fillStyle = "rgba(170,170,170,.7)"; ctx.fill();
    ctx.strokeStyle = "#e8ecf2"; ctx.lineWidth = 1; ctx.stroke();
  }
  if (wmOpts.markers) for (const f of files) for (const m of f.marks) {
    if (m.map !== facet) continue;
    const [x, y] = wmWorldToScreen(m.x, m.y, w, h);
    if (x < -20 || y < -20 || x > w + 20 || y > h + 20) continue;
    ctx.fillStyle = m.color; ctx.strokeStyle = "#04121a"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(x, y, 3, 0, 7); ctx.fill(); ctx.stroke();
    if (wmOpts.markerNames && m.name && wmScale >= 1.2) label(m.name, x + 6, y);
  }
}

const ROLL_CHOICES = ["backpack", "status", ...Object.keys(ROLL_WINDOWS)].map((k) => [k, k]);
addMacroVerbs([
  pickVerb("minimize", "minimize window", ROLL_CHOICES, (v) => { rollWindow(v, true); }),
  pickVerb("maximize", "restore window", ROLL_CHOICES, (v) => { rollWindow(v, false); }),
  simpleVerb("fullscreen", "toggle full screen", () => toggleFullscreen()),
]);
applyLook();
