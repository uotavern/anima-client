// Player actions ClassicUO keeps in MacroManager and TargetManager and
// that need more than one `/input` command: picking a target from what is in
// view, swapping hands, grabbing, and on-screen buttons.

// ---- selected target (ClassicUO World.FindNearest / FindNext) --------------
// Selecting is local: it names a mobile or item for a later attack, use or
// cursor answer. Nothing is sent until one of those runs.
let selectedTarget = 0;
const TARGET_KINDS = [["hostile", "hostile"], ["party", "party member"], ["follower", "follower"],
  ["object", "item on the ground"], ["mobile", "any mobile"]];
function targetCandidates(kind) {
  if (!scene || !scene.player) return [];
  if (kind === "object") return (scene.items || []).slice();
  const me = scene.player.serial >>> 0;
  return (scene.mobiles || []).filter((m) => {
    const noto = m.noto | 0;
    if ((m.serial >>> 0) === me) return false;
    if (kind === "party") return !!hbPartyMember(scene, m.serial);
    // `ren` is the 0x11 name-change flag: the server lets us rename our pets.
    if (kind === "follower") return !!m.ren && noto !== NOTO_INVULNERABLE && noto !== 5;
    if (kind === "hostile") return noto !== 1 && noto !== 2 && noto !== NOTO_INVULNERABLE;
    return true;
  });
}
// The server only says which mobiles are our pets when asked for their status, so
// a follower search asks first and holds the macro briefly for the answers.
const statusAskedAt = new Map();
function awaitFollowers(rt) {
  const now = performance.now();
  if (rt && rt.waitUntil) {
    if (now <= rt.waitUntil) return true;
    rt.waitUntil = 0;
    return false;
  }
  let asked = 0;
  for (const m of (scene && scene.mobiles) || []) {
    const at = statusAskedAt.get(m.serial >>> 0);
    if (m.ren || (at != null && now - at < 10000)) continue;
    statusAskedAt.set(m.serial >>> 0, now);
    sendInput("statusreq:" + (m.serial >>> 0));
    asked++;
  }
  if (!asked || !rt) return false;
  rt.waitUntil = now + 500;
  return true;
}
function runSelect(kind, mode, rt) {
  if (kind === "follower" && awaitFollowers(rt)) return 1;
  selectTarget(kind, mode);
  return 0;
}
function selectTarget(kind, mode) {
  const list = targetCandidates(kind);
  // ClassicUO walks its dictionary in arrival order. The scene's order can change
  // between polls, so step by serial or "next" could bounce between two mobiles.
  list.sort((a, b) => (a.serial >>> 0) - (b.serial >>> 0));
  let pick = null;
  if (mode === "nearest") {
    for (const e of list) if (!pick || tileDistance(e.x, e.y) < tileDistance(pick.x, pick.y)) pick = e;
  } else if (list.length) {
    const at = list.findIndex((e) => (e.serial >>> 0) === selectedTarget);
    const step = mode === "previous" ? -1 : 1;
    pick = at < 0 ? list[step > 0 ? 0 : list.length - 1] : list[(at + step + list.length) % list.length];
  }
  if (!pick) { addSysMessage("Nothing to target."); return 0; }
  selectedTarget = pick.serial >>> 0;
  framedTarget = selectedTarget;
  rememberTargetEntity(selectedTarget);
  const name = pick.name || oplName(selectedTarget) || (kind === "object" ? itemPlateName(pick) : "") || "unnamed";
  addOverhead("self", "Target: " + name, 0, 0, performance.now());
  return selectedTarget;
}
function selectedEntity() {
  const same = (e) => (e.serial >>> 0) === selectedTarget;
  return !selectedTarget || !scene ? null
    : (scene.mobiles || []).find(same) || (scene.items || []).find(same) || null;
}

// ---- last spell / skill / object -------------------------------------------
// Every path that uses one ends in `sendInput`, so it is recorded there.
const lastUsed = { spell: "", skill: "", object: "" };
function rememberUse(cmd) {
  const name = cmd.split(":", 1)[0];
  if (name === "cast" || name === "castbook" || name === "tspell") lastUsed.spell = cmd;
  else if (name === "useskill") lastUsed.skill = cmd;
  // ClassicUO's LastObject holds items only; mobile serials are below 0x40000000.
  else if (name === "use" && Number(cmd.slice(4)) >= 0x40000000) lastUsed.object = cmd;
  noteFramed(name, Number(cmd.slice(name.length + 1)));
}
function repeatLast(kind) {
  if (lastUsed[kind]) sendInput(lastUsed[kind]);
  else addSysMessage(`No last ${kind}.`);
}

// ---- hands (MacroType.ArmDisarm / UseItemInHand) ---------------------------
const HAND_LAYER = { right: 1, left: 2 };     // OneHanded / TwoHanded
const handItem = { right: 0, left: 0 };       // what each toggle took off
function wornAt(layer) {
  return ((scene && scene.player && scene.player.equip) || []).find((e) => (e.layer | 0) === layer) || null;
}
// True when something was moved: the server needs a moment before the next lift.
function toggleHand(side) {
  if (cursorItem) return false;
  const worn = wornAt(HAND_LAYER[side]);
  if (worn) {
    const bp = backpackSerial();
    if (bp == null) return false;
    handItem[side] = worn.serial >>> 0;
    sendInput("pickup:" + handItem[side]);
    sendPlacement(`drop:${handItem[side]}:65535:65535:0:${bp}`, handItem[side]);
    return true;
  }
  if (!handItem[side]) { addSysMessage("Nothing to equip in that hand."); return false; }
  sendInput("pickup:" + handItem[side]);
  sendPlacement(`equip:${handItem[side]}:0`, handItem[side]);
  handItem[side] = 0;
  return true;
}
function useItemInHand() {
  const worn = wornAt(HAND_LAYER.right) || wornAt(HAND_LAYER.left);
  if (worn) sendInput("use:" + (worn.serial >>> 0));
  else addSysMessage("Your hands are empty.");
}

// ---- grab (CursorTarget.Grab / SetGrabBag) ---------------------------------
// A local pick, like the ignore list's: the next item clicked is the answer.
let grabPick = "";             // "" | "item" | "bag"
let grabBag = 0;               // this session's destination; 0 = the backpack
function armGrab(what) {
  grabPick = what;
  addSysMessage(what === "bag" ? "Click the container to grab items into." : "Click an item to grab it.");
}
// Returns true when the click was spent on a pending grab.
function grabClicked(serial, isItem) {
  if (!grabPick) return false;
  const what = grabPick;
  grabPick = "";
  if (!isItem) { addSysMessage("That is not an item."); return true; }
  if (what === "item") { grabItem(serial); return true; }
  const it = findSceneItem(serial);
  if (!it || !it.c) addSysMessage("That is not a container.");
  else { grabBag = serial >>> 0; addSysMessage("Grab container set."); }
  return true;
}
function findSceneItem(serial) {
  const same = (i) => (i.serial >>> 0) === (serial >>> 0);
  return ((scene && scene.contItems) || []).find(same) || ((scene && scene.items) || []).find(same) || null;
}
function grabDestination() {
  if (grabBag && !findSceneItem(grabBag)) {
    addSysMessage("Grab container not found; using your backpack.");
    grabBag = 0;
  }
  return grabBag || backpackSerial();
}
// Is this container somewhere on us? Used to tell our bags from a chest.
function isCarriedContainer(serial) {
  const worn = new Set(((scene && scene.player && scene.player.equip) || []).map((e) => e.serial >>> 0));
  const seen = new Set();
  for (let at = serial >>> 0; at && !seen.has(at);) {
    if (worn.has(at)) return true;
    seen.add(at);
    const it = ((scene && scene.contItems) || []).find((i) => (i.serial >>> 0) === at);
    at = it ? it.cont >>> 0 : 0;
  }
  return false;
}

// ---- windows and view ------------------------------------------------------
function closeCorpseWindows() {
  for (const serial of [...dialogWindows("containers").keys()]) if (isCorpseContainer(serial)) closeContainer(serial);
}
// Server dialogs are left alone: closing one is an answer the server acts on.
function closeAllWindows() {
  for (const serial of [...dialogWindows("containers").keys()]) closeContainer(serial);
  if (paperdollOn) closePaperdoll();
  if (spellbookOn) closeSpellbook();
  if (skillsOn) closeSkills();
  if (partyOn) closeParty();
  if (macrosOn) closeMacros();
  if (wmOn) closeWorldmap();
  toggleOptions(false);
}
// CloseHealthBarType / MacroType.CloseInactiveHealthBars.
function closeInactiveHealthBars() {
  for (const serial of [...pinnedBars.keys()]) {
    if (!hbMobile(scene, serial) && !hbPartyMember(scene, serial)) closeHealthBar(serial);
  }
}
function zoomCamera(dir) {
  const next = dir === "in" ? camZoom * 1.1 : dir === "out" ? camZoom / 1.1 : 1;
  camZoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, next));
  rememberZoom();
  markDirty();
}

// ---- distance beside the target cursor (ShowTargetRangeIndicator) ----------
function updateTargetRange(clientX, clientY) {
  let el = document.getElementById("targetrange");
  const on = settings.targetRange && scene && scene.player && targetingActive();
  if (!on) { if (el) el.style.display = "none"; return; }
  if (!el) { el = document.createElement("div"); el.id = "targetrange"; document.body.appendChild(el); }
  const gl = clientToGlobal(clientX, clientY), t = groundTileAt(gl.x, gl.y);
  el.textContent = String(tileDistance(t.x, t.y));
  el.style.left = clientX + 18 + "px";
  el.style.top = clientY - 22 + "px";
  el.style.display = "block";
}

// ---- stat changes (ShowStatsChangedMessage) --------------------------------
let statSeen = null;
function checkStatChanges(s) {
  const p = s && s.player;
  if (!p || !(p.str | 0)) return;
  // A new character's numbers are not a change.
  const now = { serial: p.serial >>> 0, strength: p.str | 0, dexterity: p.dex | 0, intelligence: p.int | 0 };
  if (statSeen && statSeen.serial === now.serial && settings.statMessages) {
    for (const k of ["strength", "dexterity", "intelligence"]) {
      const d = now[k] - statSeen[k];
      if (d) addSysMessage(`Your ${k} has changed by ${d}. It is now ${now[k]}.`);
    }
  }
  statSeen = now;
}

// ---- floating windows: drag, snap, move together (AnchorManager) -----------
// Dropping one beside another of its kind lines them up edge to edge, and a
// joined group then moves as one. Hold Alt to pull a single one out.
const FLOAT_BUTTONS = ".skill-gump, .spell-gump, .macro-gump";
const FLOAT_SNAP = 14, FLOAT_JOINED = 2;       // px
const overlaps = (a0, a1, b0, b1) => a0 < b1 && b0 < a1;
function floatTouching(a, b) {
  const near = (x, y) => Math.abs(x - y) <= FLOAT_JOINED;
  return ((near(a.right, b.left) || near(a.left, b.right)) && overlaps(a.top, a.bottom, b.top, b.bottom))
    || ((near(a.bottom, b.top) || near(a.top, b.bottom)) && overlaps(a.left, a.right, b.left, b.right));
}
function floatGroup(el, kind) {
  const rest = [...document.querySelectorAll(kind)].filter((x) => x !== el).map((x) => [x, x.getBoundingClientRect()]);
  const group = [[el, el.getBoundingClientRect()]];
  for (let i = 0; i < group.length; i++) {
    for (let j = rest.length - 1; j >= 0; j--) {
      if (floatTouching(group[i][1], rest[j][1])) group.push(rest.splice(j, 1)[0]);
    }
  }
  return group.map(([x]) => x);
}
// How far to shift `r` so it sits flush against `o`, or null when not close.
function floatSnap(r, o) {
  const near = (d) => Math.abs(d) <= FLOAT_SNAP;
  for (const dx of [o.right - r.left, o.left - r.right]) {
    if (near(dx) && near(o.top - r.top)) return [dx, o.top - r.top];
  }
  for (const dy of [o.bottom - r.top, o.top - r.bottom]) {
    if (near(dy) && near(o.left - r.left)) return [o.left - r.left, dy];
  }
  return null;
}
function dragFloating(el, handle, kind, onMoved, onClick) {
  handle.addEventListener("mousedown", (e) => {
    if (e.button !== 0 || (e.target.closest && e.target.closest(".sg-close, .hb-close"))) return;
    e.preventDefault(); e.stopPropagation();
    if (el.parentNode === document.body) bringToFront(el); else el.parentNode.appendChild(el);
    const group = (e.altKey ? [el] : floatGroup(el, kind)).map((x) => {
      const r = x.getBoundingClientRect();
      return { x, left: r.left, top: r.top };
    });
    const shift = (dx, dy) => {
      // One clamp for the whole group, so an edge cannot squash it together.
      const lefts = group.map((g) => g.left), tops = group.map((g) => g.top);
      dx = Math.max(-Math.min(...lefts), Math.min(window.innerWidth - 40 - Math.max(...lefts), dx));
      dy = Math.max(-Math.min(...tops), Math.min(window.innerHeight - 20 - Math.max(...tops), dy));
      for (const g of group) { g.x.style.left = Math.round(g.left + dx) + "px"; g.x.style.top = Math.round(g.top + dy) + "px"; }
      return [dx, dy];
    };
    let moved = false, at = [0, 0];
    const move = (ev) => {
      const dx = ev.clientX - e.clientX, dy = ev.clientY - e.clientY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
      if (moved) at = shift(dx, dy);
    };
    const up = (ev) => {
      window.removeEventListener("mousemove", move); window.removeEventListener("mouseup", up);
      if (!moved) { if (onClick) onClick(); return; }
      const mine = el.getBoundingClientRect(), own = new Set(group.map((g) => g.x));
      if (!ev.altKey) {
        for (const o of document.querySelectorAll(kind)) {
          const snap = own.has(o) ? null : floatSnap(mine, o.getBoundingClientRect());
          if (snap) { shift(at[0] + snap[0], at[1] + snap[1]); break; }
        }
      }
      onMoved();
    };
    window.addEventListener("mousemove", move); window.addEventListener("mouseup", up);
  });
}
function flashButton(el) {
  el.classList.add("flash");
  setTimeout(() => el.classList.remove("flash"), 160);
}
// A group can mix all three kinds, so a move saves all three.
function saveFloatingButtons() { saveSkillButtons(); saveSpellButtons(); saveMacroButtons(); }

// ---- remembered health bars (SaveHealthbars) -------------------------------
// Kept with the character that pinned them: serials mean nothing to another.
const HEALTHBAR_KEY = "anima.healthbars";
preferenceStorage.json(HEALTHBAR_KEY, (v) => {
  if (!prefObject(v) || !prefInteger(v.player, 0, 0xFFFFFFFF)) return null;
  const bars = prefArray(v.bars, (b) => prefObject(b) && prefInteger(b.serial, 0, 0xFFFFFFFF)
    && prefInteger(b.x, -100000, 100000) && prefInteger(b.y, -100000, 100000), 64);
  return bars && { player: v.player, bars };
});
let barsRestoredFor = 0;
function saveHealthBars() {
  if (!settings.saveBars) { preferenceStorage.setItem(HEALTHBAR_KEY, JSON.stringify({ player: 0, bars: [] })); return; }
  const player = scene && scene.player ? scene.player.serial >>> 0 : 0;
  if (!player || barsRestoredFor !== player) return;       // do not overwrite before restoring
  const bars = [...pinnedBars].slice(-64).map(([serial, rec]) =>
    ({ serial, x: parseInt(rec.el.style.left, 10) || 0, y: parseInt(rec.el.style.top, 10) || 0 }));
  preferenceStorage.setItem(HEALTHBAR_KEY, JSON.stringify({ player, bars }));
}
function restoreHealthBars(s) {
  const player = s && s.player ? s.player.serial >>> 0 : 0;
  if (!player || barsRestoredFor === player) return;
  const raw = settings.saveBars && preferenceStorage.getItem(HEALTHBAR_KEY);
  const saved = raw ? JSON.parse(raw) : null;
  if (saved && saved.player === player) {
    for (const b of saved.bars) { const p = clampPanel(b.x, b.y); pinHealthBar(b.serial, p.x, p.y); }
  }
  barsRestoredFor = player;
}

// ---- screenshot ------------------------------------------------------------
// The canvas only holds its pixels until the task ends, so render and copy here.
// Windows and labels are page elements, not canvas pixels, and are not included.
function takeScreenshot() {
  app.renderer.render(app.stage);
  app.canvas.toBlob((blob) => {
    if (!blob) { addSysMessage("Screenshot failed."); return; }
    saveBlob(blob, "anima-screenshot.png");
    if (settings.shotMessage) addSysMessage("Screenshot saved: anima-screenshot.png");
  }, "image/png");
}

// ---- macro buttons (MacroButtonGump) ---------------------------------------
// Each button names a saved macro by id, so editing the macro updates it and a
// deleted macro takes its button along.
const MACROBTN_KEY = "anima.macrobtns";
preferenceStorage.json(MACROBTN_KEY, (v) => prefArray(v, (b) => prefObject(b)
  && (prefText(b.id, 128) || prefInteger(b.id, 0, Number.MAX_SAFE_INTEGER))
  && prefInteger(b.x, -100000, 100000) && prefInteger(b.y, -100000, 100000), 64));
const macroButtons = new Map();   // macro id -> element
function saveMacroButtons() {
  preferenceStorage.setItem(MACROBTN_KEY, JSON.stringify([...macroButtons].map(([id, el]) =>
    ({ id, x: parseInt(el.style.left, 10) || 0, y: parseInt(el.style.top, 10) || 0 }))));
}
function removeMacroButton(id) {
  macroButtons.get(id)?.remove();
  macroButtons.delete(id);
}
function makeMacroButton(m, x, y) {
  const el = document.createElement("div");
  el.className = "macro-gump";
  el.setAttribute("role", "button");
  el.innerHTML = '<span class="sg-name"></span><span class="sg-close gump-close" title="remove">✕</span>';
  const n = macroButtons.size % 8;
  // Low in the middle: the corners start out covered by the journal and status.
  el.style.left = (x ?? Math.round(window.innerWidth / 2) - 160 + n * 16) + "px";
  el.style.top = (y ?? window.innerHeight - 260 + n * 16) + "px";
  dragFloating(el, el, FLOAT_BUTTONS, saveFloatingButtons, () => {
    const live = macros.find((x) => x.id === m.id);
    if (live && buttonReady(el)) { runMacro(live); flashButton(el); }
  });
  el.querySelector(".sg-close").addEventListener("click", () => { removeMacroButton(m.id); saveMacroButtons(); });
  document.body.appendChild(el);
  macroButtons.set(m.id, el);
  return el;
}
function toggleMacroButton(m) {
  if (macroButtons.has(m.id)) removeMacroButton(m.id);
  else makeMacroButton(m);
  syncMacroButtons();
  saveMacroButtons();
}
// Follow edits to the macros themselves.
function syncMacroButtons() {
  for (const [id, el] of macroButtons) {
    const m = macros.find((x) => x.id === id);
    if (!m) { removeMacroButton(id); continue; }
    el.querySelector(".sg-name").textContent = m.name || macroSummary(m);
    el.title = macroSummary(m);
  }
}
function loadMacroButtons() {
  for (const b of JSON.parse(preferenceStorage.getItem(MACROBTN_KEY) || "[]")) {
    const m = macros.find((x) => x.id === b.id);
    if (!m || macroButtons.has(b.id)) continue;
    const p = clampPanel(b.x, b.y);
    makeMacroButton(m, p.x, p.y);
  }
  syncMacroButtons();
}

const WALK_DIRS = [["0", "north"], ["1", "northeast"], ["2", "east"], ["3", "southeast"],
  ["4", "south"], ["5", "southwest"], ["6", "west"], ["7", "northwest"]];
const WALK_TAP_MS = 60;

// ---- the verbs -------------------------------------------------------------
const simpleVerb = (t, label, run) => ({ t, label, text: () => label, run: () => { run(); return 0; } });
const pickVerb = (t, label, opts, run) => ({
  t, label, params: [{ kind: "select", opts }], build: ([v]) => ({ t, v }),
  text: (a) => `${label}: ${(opts.find(([v]) => v === a.v) || [0, a.v])[1]}`,
  valid: (a) => opts.some(([v]) => v === a.v),
  run: (a, rt) => run(a.v, rt) || 0,
});
addMacroVerbs([
  { t: "speak", label: "speak as",
    params: [{ kind: "select", opts: [["whisper", "whisper"], ["yell", "yell"], ["party", "party"], ["guild", "guild"], ["alliance", "alliance"]] },
             { kind: "text", ph: "text", max: 128 }],
    build: ([v, text]) => (text.trim() ? { t: "speak", v, text: text.trim() } : null),
    text: (a) => `${a.v} "${a.text}"`,
    valid: (a) => ["whisper", "yell", "party", "guild", "alliance"].includes(a.v) && prefText(a.text, 128),
    run: (a) => { sendInput(a.v + ":" + a.text); return 0; } },
  simpleVerb("lastspell", "repeat last spell", () => repeatLast("spell")),
  simpleVerb("lastskill", "repeat last skill", () => repeatLast("skill")),
  simpleVerb("lastobject", "use last object", () => repeatLast("object")),
  pickVerb("selectnext", "select next", TARGET_KINDS, (v, rt) => runSelect(v, "next", rt)),
  pickVerb("selectprev", "select previous", TARGET_KINDS, (v, rt) => runSelect(v, "previous", rt)),
  pickVerb("selectnear", "select nearest", TARGET_KINDS, (v, rt) => runSelect(v, "nearest", rt)),
  simpleVerb("attacksel", "attack selected", () => {
    const e = selectedEntity();
    if (e && (scene.mobiles || []).includes(e)) sendInput("attack:" + selectedTarget);
    else addSysMessage("No selected target.");
  }),
  simpleVerb("usesel", "use selected", () => {
    if (selectedEntity()) sendInput("use:" + selectedTarget);
    else addSysMessage("No selected target.");
  }),
  // MacroType.CurrentTarget waits for the cursor before answering it.
  { t: "targetsel", label: "target selected", text: () => "target selected",
    run: (a, rt) => {
      if (!selectedEntity()) { addSysMessage("No selected target."); return 0; }
      if (!targetingActive() && rt) {
        if (!rt.waitUntil) rt.waitUntil = performance.now() + MACRO_WAIT_TARGET_MS;
        if (performance.now() <= rt.waitUntil) return 1;
      }
      if (rt) rt.waitUntil = 0;
      if (targetingActive()) {
        targetConsumedAt = performance.now();
        if (confirmCriminalTarget(selectedTarget, !(scene.mobiles || []).includes(selectedEntity()))) resolveObjectTarget(selectedTarget);
      }
      return 0;
    } },
  simpleVerb("targetself", "target self", () => targetSelf()),
  simpleVerb("bandagetarget", "bandage last target", () => bandageLastTarget()),
  pickVerb("hand", "arm / disarm hand", [["right", "right hand"], ["left", "left hand"]], (v, rt) => {
    if (toggleHand(v) && rt) rt.nextAt = performance.now() + 1000;
  }),
  simpleVerb("usehand", "use item in hand", () => useItemInHand()),
  simpleVerb("grab", "grab an item", () => armGrab("item")),
  simpleVerb("grabbag", "set grab container", () => armGrab("bag")),
  { t: "counterslot", label: "use counter bar slot", params: [{ kind: "int", ph: "slot number", min: 1 }],
    build: ([v]) => ({ t: "counterslot", n: v }), text: (a) => `counter bar slot ${a.n}`,
    valid: (a) => prefInteger(a.n, 1),
    run: (a) => { useCounterSlot(a.n - 1); return 0; } },
  pickVerb("zoom", "zoom", [["in", "in"], ["out", "out"], ["reset", "default"]], (v) => { zoomCamera(v); }),
  { t: "viewrange", label: "set view range", params: [{ kind: "int", ph: "5 to 24 tiles", min: 5 }],
    build: ([v]) => (v <= 24 ? { t: "viewrange", n: v } : null), text: (a) => `view range ${a.n}`,
    valid: (a) => prefInteger(a.n, 5, 24),
    run: (a) => { setViewRange(a.n); return 0; } },
  // One step (or one turn), through the same prediction as a held key.
  pickVerb("walk", "walk", WALK_DIRS, (v) => {
    if (held.has(Number(v))) return;              // the player is already walking that way
    held.add(Number(v));
    setTimeout(() => held.delete(Number(v)), WALK_TAP_MS);
  }),
  simpleVerb("screenshot", "save a screenshot", () => takeScreenshot()),
  simpleVerb("aura", "toggle aura", () => toggleAura()),
  simpleVerb("buffbar", "toggle buff bar", () => {
    settings.buffBar = !settings.buffBar; saveSettings(); renderOptions(); refreshBuffs(scene);
  }),
  simpleVerb("closeidle", "close inactive health bars", () => closeInactiveHealthBars()),
  simpleVerb("closecorpses", "close corpse windows", () => closeCorpseWindows()),
  simpleVerb("closeall", "close windows", () => closeAllWindows()),
  simpleVerb("nextwindow", "keyboard: next window", () => focusNextWindow()),
  simpleVerb("quit", "log out", () => requestLogout()),
]);
