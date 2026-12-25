// ---- the rest of ClassicUO's profile options and macros ---------------------
//
// Each block names the ClassicUO setting it follows (Configuration/Profile.cs).
// The settings themselves live in 00-state.js; defaults keep this client's
// earlier behaviour. See docs/CLASSICUO_GAPS.md, "Second pass (2026-12-25)".

// ---- once per poll ---------------------------------------------------------
let profileSession = null;       // the session the server-side options were sent to
function profileTick(s) {
  if (!s || !s.player) return;
  const session = s.sessionId || "";
  if (profileSession !== session) {
    profileSession = session;
    seenMobiles = seenCorpses = null;
    viewRangeNow = VIEW_RANGE_DEFAULT;
    for (const mode of Object.keys(SPEECH_HUES)) if (settings[SPEECH_HUES[mode]] !== SPEECH_HUE_DEFAULT) sendSpeechHue(mode);
    if (settings.showHouse) sendInput("publichouse:1");
  }
  announceIncoming(s);
  recordJournal(s);
  noteDeath(s);
  noteHouses(s);
  if (wmOn && !wmImages.has(facetShown())) loadWorldmap();   // walked through a gate with the map open
  paintOptionHues();
  paintTipHue();
  if (!targetingActive()) hideMouseAura();
}

// ---- colours ---------------------------------------------------------------
// SpeechHue, WhisperHue, … go out with the message, so the session keeps them.
const SPEECH_HUE_DEFAULT = 0x34;
const SPEECH_HUES = { say: "hueSay", whisper: "hueWhisper", emote: "hueEmote", yell: "hueYell", guild: "hueGuild", alliance: "hueAlliance" };
function sendSpeechHue(mode) { sendInput(`speechhue:${mode}:${settings[SPEECH_HUES[mode]]}`); }
// InnocentHue … MurdererHue; 0 keeps the built-in colour.
const NOTO_HUES = { 1: "hueInnocent", 2: "hueFriend", 3: "hueAttackable", 4: "hueCriminal", 5: "hueEnemy", 6: "hueMurderer" };
function notoOverride(n) {
  return hueTint(NOTO_HUES[n] ? settings[NOTO_HUES[n]] : 0);
}
function hueTint(hue) {
  const hex = hue ? hueHex(hue) : null;
  return hex ? parseInt(hex.slice(1), 16) : null;
}
function paintOptionHues() {
  for (const el of document.querySelectorAll("#opt-body .opt-hue-sw")) {
    const hue = settings[el.dataset.for] | 0;
    el.style.background = (hue && hueHex(hue)) || "transparent";
  }
}

// ---- spell words (EnabledSpellFormat / EnabledSpellHue) --------------------
// "words|name|H(armful), B(eneficial) or N(eutral)" from ClassicUO's spell tables.
const SPELL_WORDS = new Map((
  "Expor Flamus|Cleanse by Fire|B;Obsu Vulni|Close Wounds|B;Consecrus Arma|Consecrate Weapon|N;" +
  "Dispiro Malas|Dispel Evil|N;Divinum Furis|Divine Fury|N;Forul Solum|Enemy of One|N;" +
  "Augus Luminos|Holy Light|H;Dium Prostra|Noble Sacrifice|B;Extermo Vomica|Remove Curse|B;" +
  "Sanctum Viatas|Sacred Journey|N;Uus Jux|Clumsy|H;In Mani Ylem|Create Food|N;" +
  "Rel Wis|Feeblemind|H;In Mani|Heal|B;In Por Ylem|Magic Arrow|H;In Lor|Night Sight|B;" +
  "Flam Sanct|Reactive Armor|B;Des Mani|Weaken|H;Ex Uus|Agility|B;Uus Wis|Cunning|B;" +
  "An Nox|Cure|B;An Mani|Harm|H;In Jux|Magic Trap|N;An Jux|Magic Untrap|N;" +
  "Uus Sanct|Protection|B;Uus Mani|Strength|B;Rel Sanct|Bless|B;Vas Flam|Fireball|H;" +
  "An Por|Magic Lock|N;In Nox|Poison|H;Ort Por Ylem|Telekinesis|N;Rel Por|Teleport|N;" +
  "Ex Por|Unlock|N;In Sanct Ylem|Wall of Stone|N;Vas An Nox|Arch Cure|B;" +
  "Vas Uus Sanct|Arch Protection|B;Des Sanct|Curse|H;In Flam Grav|Fire Field|N;" +
  "In Vas Mani|Greater Heal|B;Por Ort Grav|Lightning|H;Ort Rel|Mana Drain|H;" +
  "Kal Ort Por|Recall|N;In Jux Hur Ylem|Blade Spirits|N;An Grav|Dispel Field|N;" +
  "Kal In Ex|Incognito|N;In Jux Sanct|Magic Reflection|B;Por Corp Wis|Mind Blast|H;" +
  "An Ex Por|Paralyze|H;In Nox Grav|Poison Field|N;Kal Xen|Summon Creature|N;An Ort|Dispel|N;" +
  "Corp Por|Energy Bolt|H;Vas Ort Flam|Explosion|H;An Lor Xen|Invisibility|B;" +
  "Kal Por Ylem|Mark|N;Vas Des Sanct|Mass Curse|H;In Ex Grav|Paralyze Field|N;Wis Quas|Reveal|N;" +
  "Vas Ort Grav|Chain Lightning|H;In Sanct Grav|Energy Field|N;Kal Vas Flam|Flamestrike|H;" +
  "Vas Rel Por|Gate Travel|N;Ort Sanct|Mana Vampire|H;Vas An Ort|Mass Dispel|N;" +
  "Flam Kal Des Ylem|Meteor Swarm|H;Vas Ylem Rel|Polymorph|N;In Vas Por|Earthquake|H;" +
  "Vas Corp Por|Energy Vortex|N;An Corp|Resurrection|B;Kal Vas Xen Hur|Air Elemental|N;" +
  "Kal Vas Xen Corp|Summon Daemon|N;Kal Vas Xen Ylem|Earth Elemental|N;" +
  "Kal Vas Xen Flam|Fire Elemental|N;Kal Vas Xen An Flam|Water Elemental|N;Uus Por|Inspire|B;" +
  "An Zu|Invigorate|B;Kal Mani Tym|Resilience|B;Uus Jux Sanct|Perseverance|B;" +
  "In Jux Hur Rel|Tribulation|H;Kal Des Mani Tym|Despair|H;In Grav Corp|Death Ray|H;" +
  "Uus Ort Grav|Ethereal Burst|B;In Vas Xen Por|Nether Blast|H;Vas Ylem Wis|Mystic Weapon|N;" +
  "In Corp Xen Por|Command Undead|N;Uus Corp Grav|Conduit|H;Faerkulggen|Mana Shield|B;" +
  "Lartarisstree|Summon Reaper|N;In Corp Ylem|Nether Bolt|H;Kal In Mani|Healing Stone|N;" +
  "An Ort Sanct|Purge Magic|B;In Ort Ylem|Enchant|N;In Zu|Sleep|H;Kal Por Xen|Eagle Strike|H;" +
  "In Jux Por Ylem|Animated Weapon|N;In Rel Ylem|Stone Form|N;In Vas Ort Ex|Spell Trigger|N;" +
  "Vas Zu|Mass Sleep|H;In Vas Mani Hur|Cleansing Winds|B;Corp Por Ylem|Bombard|H;" +
  "Vas Rel Jux Ort|Spell Plague|H;Kal Des Ylem|Hail Storm|H;Grav Hur|Nether Cyclone|H;" +
  "Kal Vas Xen Corp Ylem|Rising Colossus|N;Uus Corp|Animate Dead|N;In Jux Mani Xen|Blood Oath|H;" +
  "In Agle Corp Ylem|Corpse Skin|H;An Sanct Gra Char|Curse Weapon|N;" +
  "Pas Tym An Sanct|Evil Omen|H;Rel Xen Vas Bal|Horrific Beast|N;Rel Xen Corp Ort|Lich Form|N;" +
  "Wis An Ben|Mind Rot|H;In Sar|Pain Spike|H;In Vas Nox|Poison Strike|H;In Bal Nox|Strangle|H;" +
  "Kal Xen Bal|Summon Familiar|N;Rel Xen An Sanct|Vampiric Embrace|N;" +
  "Kal Xen Bal Beh|Vengeful Spirit|H;Kal Vas An Flam|Wither|H;Rel Xen Um|Wraith Form|N;" +
  "Ort Corp Grav|Exorcism|N;Myrshalee|Arcane Circle|N;Olorisstra|Gift of Renewal|B;" +
  "Thalshara|Immolating Weapon|N;Haeldril|Attunement|H;Erelonia|Thunderstorm|H;" +
  "Rauvvrae|Nature's Fury|N;Alalithra|Summon Fey|N;Nylisstra|Summon Fiend|N;" +
  "Tarisstree|Reaper Form|N;Haelyn|Wildfire|H;Anathrae|Essence of Wind|H;Rathril|Dryad Allure|N;" +
  "Orlavdra|Ethereal Voyage|N;Nyraxle|Word of Death|H;Illorae|Gift of Life|B;" +
  "Aslavdra|Arcane Empowerment|B"
).split(";").map((row) => { const [words, name, kind] = row.split("|"); return [words, { name, kind }]; }));
const SPELL_HUES = { H: "hueHarmful", B: "hueBeneficial", N: "hueNeutral" };
function spellLine(type, text) {
  const spell = type === 10 && settings.spellText !== "words" ? SPELL_WORDS.get(text.trim()) : null;
  return !spell ? text : settings.spellText === "name" ? spell.name : `${text.trim()} [${spell.name}]`;
}
// The hue a line is drawn in: the server's, unless an option replaces it.
function lineHue(type, text, hue) {
  if (type === 7 && settings.hueParty) return settings.hueParty;   // 7 is party speech here
  const spell = type === 10 && settings.spellColors ? SPELL_WORDS.get(text.trim()) : null;
  return spell ? settings[SPELL_HUES[spell.kind]] : hue;
}
// SpeechDelay / ScaleSpeechDelay.
function speechLife(text) {
  return (settings.speechScale ? Math.min(8000, 3000 + text.length * 70) : 4000) * settings.speechDelay / 100;
}

// ---- names of arrivals (ShowNewMobileNameIncoming / …CorpseNameIncoming) ---
let seenMobiles = null, seenCorpses = null;   // null = first scene, announce nothing
function announceIncoming(s) {
  const me = s.player.serial >>> 0;
  const mobiles = new Set((s.mobiles || []).map((m) => m.serial >>> 0));
  if (seenMobiles && settings.nameMobiles) {
    for (const serial of mobiles) {
      if (serial === me || seenMobiles.has(serial)) continue;
      sendInput("click:" + serial);
      showNameOverhead(serial);
    }
  }
  seenMobiles = mobiles;
  const corpses = new Map((s.items || []).filter((i) => (i.g | 0) === CORPSE_GRAPHIC).map((i) => [i.serial >>> 0, i]));
  if (seenCorpses && settings.nameCorpses) {
    for (const serial of corpses.keys()) {
      if (seenCorpses.has(serial)) continue;
      if (!oplReq.has(serial)) { oplReq.add(serial); sendInput("oplreq:" + serial); }
      showCorpseName(serial, 0);
    }
  }
  seenCorpses = new Set(corpses.keys());
}
function showCorpseName(serial, tries) {
  const it = ((scene && scene.items) || []).find((i) => (i.serial >>> 0) === serial);
  if (!it) return;
  const name = oplName(serial);
  if (!name) { if (tries < 3) setTimeout(() => showCorpseName(serial, tries + 1), 400); return; }
  addOverhead("c" + serial, name, 6, 0, performance.now());
  // A corpse has no animation state to hang the label on, so it carries its tile.
  overheads[overheads.length - 1].at = { rx: it.x, ry: it.y, rz: it.z | 0 };
}

// ---- journal file (SaveJournalToFile) --------------------------------------
// ClassicUO appends to a file as it goes. A page cannot, so the whole session is
// kept here and written when asked.
const JOURNAL_LOG_MAX = 20000;
const journalLog = [];
let journalLogSeq = 0;
const journalLogged = new WeakSet();
function recordJournal(s) {
  const day = new Date().toLocaleDateString("sv");
  for (const line of s.journal || []) {
    if (line.seq == null || line.seq <= journalLogSeq) continue;
    journalLogSeq = line.seq;
    if (line.text) journalLog.push(`[${day} ${journalStamp(line).trim()}] ${line.name ? line.name + ": " : ""}${line.text}`);
  }
  for (const line of localJournal) {
    if (journalLogged.has(line)) continue;
    journalLogged.add(line);
    journalLog.push(`[${day} ${journalStamp(line).trim()}] ${line.text}`);
  }
  if (journalLog.length > JOURNAL_LOG_MAX) journalLog.splice(0, journalLog.length - JOURNAL_LOG_MAX);
}
function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob), link = document.createElement("a");
  link.href = url; link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
function saveJournalFile() {
  saveBlob(new Blob([journalLog.join("\n") + "\n"], { type: "text/plain" }), "anima-journal.txt");
  addSysMessage("Journal saved: anima-journal.txt");
}

// ---- combat music (EnableCombatMusic) --------------------------------------
const WAR_MUSIC = 38;            // GameActions.RequestWarMode: tracks 38 to 40
let warTrack = null;
function musicFor(s) {
  const id = s && s.music != null ? s.music | 0 : null;
  if (!s || !s.war || !settings.combatMusic || (s.player && s.player.dead)) { warTrack = null; return id; }
  if (warTrack == null) warTrack = WAR_MUSIC + Math.floor(Math.random() * 3);
  return warTrack;
}

// ---- zoom (SaveScaleAfterClose / RestoreScaleAfterUnpressCtrl) -------------
const ZOOM_KEY = "anima.zoom";
let zoomTimer = null;
function rememberZoom() {
  if (!settings.saveZoom) return;
  clearTimeout(zoomTimer);
  zoomTimer = setTimeout(() => preferenceStorage.setItem(ZOOM_KEY, JSON.stringify(camZoom)), 300);
}
preferenceStorage.json(ZOOM_KEY, (v) => (prefNumber(v, ZOOM_MIN, ZOOM_MAX) ? v : null));
if (settings.saveZoom) camZoom = JSON.parse(preferenceStorage.getItem(ZOOM_KEY) || "null") || camZoom;

// ---- looking toward the mouse (MacroType.LookAtMouse, Camera.CalculatePeek) -
const PEEK_DISTANCE = 250;
let peekMode = "";               // "" | "forward" | "back"
let peekAt = [0, 0];
function peekStep(dt) {
  let tx = 0, ty = 0;
  if (peekMode && app.canvas) {
    const w = app.canvas.clientWidth / 2, h = app.canvas.clientHeight / 2, sign = peekMode === "back" ? -1 : 1;
    const dx = (mouseX - w) * sign, dy = (mouseY - h) * sign, length = Math.hypot(dx, dy);
    if (length > 0) {
      const f = Math.min(length / h, 1), reach = f * (2 - f) * PEEK_DISTANCE;
      tx = dx / length * reach; ty = dy / length * reach;
    }
  }
  const dist = Math.hypot(tx - peekAt[0], ty - peekAt[1]);
  if (!dist) return peekAt;
  if (dist <= 1) peekAt = [tx, ty];
  else {
    const ease = 1 - Math.pow(1 - Math.min(dist / PEEK_DISTANCE, 1), 4);
    const k = Math.min(1, Math.max(ease * dt / 1000 * 5, 0.01));
    peekAt = [peekAt[0] + (tx - peekAt[0]) * k, peekAt[1] + (ty - peekAt[1]) * k];
  }
  markDirty();
  return peekAt;
}
for (const type of ["keyup", "mouseup", "blur"]) window.addEventListener(type, () => { peekMode = ""; });

// ---- keys ------------------------------------------------------------------
// HoldDownKeyTab: war mode lasts as long as the key.
let tabWar = false;
function tabDown(repeat) {
  if (settings.noTab || repeat && settings.holdTab) return;
  const war = !!(scene && scene.war);
  if (!settings.holdTab) { sendInput("war:" + (war ? "0" : "1")); return; }
  tabWar = true;
  if (!war) sendInput("war:1");
}
function tabUp() { if (tabWar) { tabWar = false; sendInput("war:0"); } }
window.addEventListener("keyup", (e) => {
  if (e.code === "Tab") tabUp();
  if (e.key === "Control" && settings.zoomReset && camZoom !== 1) zoomCamera("reset");
});
window.addEventListener("blur", tabUp);
// DisableDefaultHotkeys frees every built-in key except walking, Enter, Esc and Tab.
const KEEP_KEYS = new Set([...Object.keys(KEY_DIR), "Enter", "NumpadEnter", "Escape", "Tab"]);
function isReservedCode(code) { return settings.noHotkeys ? KEEP_KEYS.has(code) : RESERVED_CODES.has(code); }

const CHAT_KEYS = "!;:/\\,.[-";
function opensChat(e) { return !e.ctrlKey && !e.altKey && !e.metaKey && e.key.length === 1 && CHAT_KEYS.includes(e.key); }

// Right button held, then left: keep walking after both are released, until the
// next right click (ClassicUO _continueRunning / DisableAutoMove).
let autoWalk = false;
window.addEventListener("mousedown", (e) => {
  if (e.button === 2) autoWalk = false;
  else if (e.button === 0 && rightDown && settings.autoMove && e.target === app.canvas) autoWalk = true;
}, true);

// ---- pointer extras --------------------------------------------------------
const AURA_ON_MOUSE = { 1: "229,72,77", 2: "79,140,247" };   // harmful, beneficial; else gray
function hideMouseAura() { const el = document.getElementById("mouseaura"); if (el) el.style.display = "none"; }
function moveMouseAura(x, y) {
  if (!settings.auraOnMouse || !targetingActive()) { hideMouseAura(); return; }
  let el = document.getElementById("mouseaura");
  if (!el) { el = document.createElement("div"); el.id = "mouseaura"; document.body.appendChild(el); }
  const rgb = AURA_ON_MOUSE[targetCursorFlag()] || "180,186,194";
  el.style.background = `radial-gradient(ellipse, rgba(${rgb},.65), rgba(${rgb},0) 70%)`;
  el.style.left = x + "px"; el.style.top = y + "px"; el.style.display = "block";
}
// SallosEasyGrab: a press that began on empty ground lifts the item it crosses.
let easyPress = null, hoverSerial = 0;
window.addEventListener("pointerdown", (e) => {
  easyPress = e.button === 0 && settings.easyGrab && e.target === app.canvas && !hoverSerial
    && !cursorItem && !targetingActive() ? { x: e.clientX, y: e.clientY } : null;
}, true);
window.addEventListener("pointerup", () => { easyPress = null; }, true);
window.addEventListener("pointermove", (e) => {
  if (!easyPress || cursorItem || groundDrag || !hoverSerial) return;
  if (Math.max(Math.abs(e.clientX - easyPress.x), Math.abs(e.clientY - easyPress.y)) < 5) return;
  const it = ((scene && scene.items) || []).find((i) => (i.serial >>> 0) === hoverSerial);
  if (!it) return;
  easyPress = null;
  // The ordinary drag takes it from here, stack splitting included.
  groundDrag = { serial: hoverSerial, g: it.g | 0, amount: (it.amount | 0) || 1, st: !!it.st, hue: it.hue | 0,
                 sx: e.clientX - 100, sy: e.clientY, t: 0 };
}, true);
window.addEventListener("mousemove", (e) => moveMouseAura(e.clientX, e.clientY));

// CloseAllAnchoredGumpsInGroupWithRightClick.
document.addEventListener("contextmenu", (e) => {
  const el = settings.closeGroup && e.target.closest && e.target.closest(FLOAT_BUTTONS + ", .hb-win");
  if (!el) return;
  e.preventDefault();
  if (settings.closeGroupAlt && !e.altKey) return;
  for (const x of floatGroup(el, el.matches(".hb-win") ? ".hb-win" : FLOAT_BUTTONS)) {
    const closer = x.querySelector(".sg-close, .hb-close");
    if (closer) closer.click();
  }
});

// !CastSpellsByOneClick: spell and macro buttons wait for a second click.
function buttonReady(el) {
  const now = performance.now(), twice = now - (el._pressed ?? -Infinity) < 400;
  el._pressed = twice ? -Infinity : now;
  return !settings.castTwice || twice;
}
// FastSpellsAssign: open the macro editor with this spell as its first step.
// On the press: macOS turns Ctrl+click into a right-click, which never becomes a
// click and would close the book. The events after the press are swallowed.
for (const type of ["mousedown", "click", "contextmenu"]) {
  document.addEventListener(type, (e) => {
    if (!settings.spellMacro || !e.ctrlKey || !e.altKey || !e.target.closest) return;
    const el = e.target.closest("#spellbook [data-id], .spell-gump[data-id]");
    if (!el) return;
    e.preventDefault(); e.stopPropagation();
    if (type !== "mousedown") return;
    if (!macrosOn) toggleMacros();
    mcSteps = [{ t: "cast", id: +el.dataset.id }]; mcRowUsed = true;
    renderMacroSteps();
  }, true);
}

// ---- target frame (UseNewTargetSystem) -------------------------------------
// ClassicUO brackets the mobile last selected, attacked or (if human) used, with
// a badge in its notoriety's color.
const FRAME_BADGE = { 1: 0x7570, 2: 0x7571, 3: 0x7572, 4: 0x7572, 5: 0x7573, 6: 0x7577, 7: 0x7575 };
const HUMAN_BODIES = new Set([400, 401, 402, 403, 605, 606, 607, 608, 666, 667, 694, 695]);
let framedTarget = 0, frameParts = null, frameFit = null;
function noteFramed(name, serial) {
  if (name === "attack") framedTarget = serial;
  else if (name === "use" && ((scene && scene.mobiles) || []).some((m) => (m.serial >>> 0) === serial && HUMAN_BODIES.has(m.body | 0))) framedTarget = serial;
}
// The three gump ids for a mobile this wide: top bracket, badge, bottom bracket.
function frameGumps(width, noto) {
  const size = width >= 80 ? 0 : width >= 40 ? 1 : 2;
  return [0x756D + size, FRAME_BADGE[noto] || 0x7572, 0x756A + size];
}
function drawTargetFrame() {
  const m = settings.targetFrame && framedTarget && scene && (scene.mobiles || []).find((x) => (x.serial >>> 0) === framedTarget && !x.so);
  const st = m && anim.get("m" + m.serial);
  if (!st) {
    if (frameParts) { for (const sp of frameParts) { barLayer.removeChild(sp); sp.destroy(); } frameParts = null; markDirty(); }
    return;
  }
  const x = isoX(st.rx, st.ry), y = isoY(st.rx, st.ry, st.rz ?? st.z);
  // Every animation frame has its own size; keep the largest so the frame holds still.
  if (!frameFit || frameFit.serial !== m.serial || frameFit.body !== m.body) frameFit = { serial: m.serial, body: m.body, w: 0, h: 0 };
  for (const sp of mobPartSprites("m" + m.serial, "body")) {
    if (!sp || sp.destroyed || !sp.visible) continue;
    frameFit.w = Math.max(frameFit.w, sp.width);
    frameFit.h = Math.max(frameFit.h, y - (sp.y - sp.anchor.y * sp.height));
  }
  const ids = frameGumps(frameFit.w, m.noto | 0);
  if (!frameParts) {
    frameParts = ids.map(() => { const sp = new PIXI.Sprite(); sp.anchor.set(0.5, 0.5); barLayer.addChild(sp); return sp; });
    markDirty();
  }
  const head = (frameFit.h || BAR_HEAD) + 12;
  const topY = y - (settings.names ? Math.max(head, BAR_HEAD + 26) : head);   // clear of the name
  ids.forEach((id, i) => {
    const sp = frameParts[i], tex = texFor(`gump/${id}.png`);
    sp.visible = !!tex;
    if (tex && sp.texture !== tex) { sp.texture = tex; markDirty(); }
    sp.x = x; sp.y = i === 2 ? y + 9 : topY;
  });
}

// ---- damage per second (ShowDPSWithDamageNumbers) --------------------------
const DPS_WINDOW_MS = 15000;
const damageSeen = new Map();    // entity id -> [[time, amount], …]
function dpsText(id, amount, now) {
  const hits = (damageSeen.get(id) || []).filter(([t]) => now - t <= DPS_WINDOW_MS);
  hits.push([now, amount]);
  damageSeen.set(id, hits);
  if (damageSeen.size > 200) damageSeen.delete(damageSeen.keys().next().value);
  if (!settings.dps) return "";
  const total = hits.reduce((sum, [, n]) => sum + n, 0);
  return ` (DPS: ${Math.round(total / Math.max(1, (now - hits[0][0]) / 1000) * 10) / 10})`;
}

// ---- animated water (AnimatedWaterEffect) ----------------------------------
// Land with no slope texture is exactly the wet land (the sea); ponds and rivers
// are statics the server marks `wt`. ClassicUO draws a second, gently swelling
// copy over each.
function tickWater(now) {
  if (!settings.water && !tickWater.on) return;
  tickWater.on = settings.water;
  const sx = 1.1 + Math.sin(now / 1000) * 0.1, sy = 1.1 + Math.cos(now / 1000) * 0.05;
  let any = false;
  const sway = (sp, anchorY) => {
    any = true;
    let wave = sp._wave;
    if (!settings.water) { if (wave) { sp.removeChild(wave); wave.destroy(); sp._wave = null; } return; }
    if (!wave) {
      wave = sp._wave = new PIXI.Sprite(sp.texture);
      wave.anchor.set(0.5, anchorY);
      sp.addChild(wave);
    }
    wave.scale.set(sx, sy);
  };
  for (const e of tilePool.values()) if (e.wet) sway(e.sp, 0.5);
  for (const sp of staticPool.values()) if (sp._st && sp._st.wt) sway(sp, 1);
  if (any) markDirty();
}

// ---- containers ------------------------------------------------------------
// UseLargeContainerGumps and BackpackStyle swap the art; art this client's files
// lack falls back to what the server named.
const LARGE_BAGS = { 0x48: 0x06E8, 0x49: 0x9CDF, 0x51: 0x06E7, 0x3E: 0x06E9, 0x4D: 0x06EA, 0x4E: 0x06E6, 0x4F: 0x06E5, 0x4A: 0x9CDD, 0x44: 0x9CE3 };
const PACK_STYLES = { suede: 0x775E, polar: 0x7760, ghoul: 0x7762 };
const missingBagArt = new Set();
function containerArt(gump, serial) {
  const art = (settings.largeBags && LARGE_BAGS[gump])
    || (gump === 0x3C && (serial >>> 0) === backpackSerial() && PACK_STYLES[settings.packStyle]) || gump;
  return missingBagArt.has(art) ? gump : art;
}
// OverrideContainerLocation: beside the bag it came from, the top right corner,
// or its own remembered place. "last" is what windows already do.
const BAGPOS_KEY = "anima.bagpos";
preferenceStorage.json(BAGPOS_KEY, (v) => prefArray(v, (p) => prefObject(p) && prefInteger(p.serial, 1, 0xFFFFFFFF) && prefNumber(p.x, 0, 20000) && prefNumber(p.y, 0, 20000), 200));
function placeContainer(el, serial) {
  const put = (x, y) => {
    el.style.right = "auto";
    el.style.left = Math.max(0, Math.min(window.innerWidth - 40, Math.round(x))) + "px";
    el.style.top = Math.max(0, Math.min(window.innerHeight - 24, Math.round(y))) + "px";
  };
  if (settings.bagPos === "corner") { el.style.left = "auto"; el.style.right = "0px"; el.style.top = "0px"; }
  else if (settings.bagPos === "near") {
    const cell = document.querySelector(`.cont-item[data-serial="${serial}"]`);
    const it = ((scene && scene.items) || []).find((i) => (i.serial >>> 0) === serial);
    if (cell) { const r = cell.getBoundingClientRect(); put(r.right, r.bottom); }
    else if (it) {
      const kx = window.innerWidth / app.renderer.width, ky = window.innerHeight / app.renderer.height;
      put((app.stage.x + isoX(it.x, it.y) * camZoom) * kx + 24, (app.stage.y + isoY(it.x, it.y, it.z) * camZoom) * ky - 60);
    }
  } else if (settings.bagPos === "own") {
    const saved = JSON.parse(preferenceStorage.getItem(BAGPOS_KEY) || "[]");
    const at = saved.find((p) => p.serial === serial);
    if (at) put(at.x, at.y);
    el.addEventListener("mouseup", () => {
      const r = el.getBoundingClientRect();
      if (!r.width) return;
      const rest = JSON.parse(preferenceStorage.getItem(BAGPOS_KEY) || "[]").filter((p) => p.serial !== serial);
      preferenceStorage.setItem(BAGPOS_KEY, JSON.stringify([...rest, { serial, x: Math.max(0, Math.round(r.left)), y: Math.max(0, Math.round(r.top)) }].slice(-200)));
    });
  }
}
// HighlightContainerWhenSelected: pointing at a bag's window marks the bag.
let markedBag = null;
function markBag(serial, on) {
  for (const el of document.querySelectorAll(".cont-item.bag-here")) el.classList.remove("bag-here");
  if (markedBag) { if (!markedBag.sp.destroyed) markedBag.sp.tint = markedBag.tint; markedBag = null; markDirty(); }
  if (!on || !settings.markBag) return;
  for (const el of document.querySelectorAll(`.cont-item[data-serial="${serial}"]`)) el.classList.add("bag-here");
  const e = itemPool.get(serial) || itemPool.get(String(serial));
  if (e && e.sp) { markedBag = { sp: e.sp, tint: e.sp.tint }; e.sp.tint = TARGET_HL_TINT; markDirty(); }
}
// RelativeDragAndDropItems: hold the item where it was grabbed, not by its middle.
let grabOffset = { x: 0, y: 0 };
function noteGrabPoint(drag) {
  const r = settings.relativeDrag && drag.rect;
  grabOffset = r ? { x: drag.sx - (r.left + r.right) / 2, y: drag.sy - (r.top + r.bottom) / 2 } : { x: 0, y: 0 };
}

// ---- world map extras ------------------------------------------------------
// Sextant.FormatString. ClassicUO's facet-size test hides this on a 6144-wide
// Britannia; the maths is the same there.
function sextantText(x, y) {
  const lostLands = (scene.facet | 0) < 2 && x >= 5120;
  if (lostLands && (y < 2304 || x >= 6144)) return "";
  const [cx, cy] = lostLands ? [5936, 3112] : [1323, 1624];
  const wrap = (v) => (v > 180 ? -180 + v % 180 : v);
  const lon = wrap((x - cx) * 360 / 5120), lat = wrap((y - cy) * 360 / 4096);
  const part = (v) => `${Math.floor(Math.abs(v))}\u00b0 ${Math.floor(Math.abs(v) % 1 * 60)}'`;
  return `${part(lat)}${lat >= 0 ? "S" : "N"}, ${part(lon)}${lon >= 0 ? "E" : "W"}`;
}
let myCorpse = null;             // where we last died: { x, y, facet }
function noteDeath(s) {
  if (!s.player.dead) noteDeath.dead = false;
  else if (!noteDeath.dead) {
    noteDeath.dead = true;
    myCorpse = { x: s.player.x | 0, y: s.player.y | 0, facet: s.facet | 0 };
  }
}
function drawMapExtras(ctx, w, h, here = true) {
  if (wmOpts.grid && wmScale >= 4) {           // chunk lines, once they are far enough apart
    const corners = [[0, 0], [w, 0], [0, h], [w, h]].map(([x, y]) => wmScreenToWorld(x, y, w, h));
    const span = (i) => [Math.min(...corners.map((c) => c[i])), Math.max(...corners.map((c) => c[i]))];
    const [x0, x1] = span(0), [y0, y1] = span(1);
    ctx.strokeStyle = "rgba(255,255,255,.16)"; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = Math.ceil(x0 / 8) * 8; x <= x1; x += 8) { ctx.moveTo(...wmWorldToScreen(x, y0, w, h)); ctx.lineTo(...wmWorldToScreen(x, y1, w, h)); }
    for (let y = Math.ceil(y0 / 8) * 8; y <= y1; y += 8) { ctx.moveTo(...wmWorldToScreen(x0, y, w, h)); ctx.lineTo(...wmWorldToScreen(x1, y, w, h)); }
    ctx.stroke();
  }
  if (!here) return;
  const me = scene && scene.player;
  if (me && (wmOpts.selfName || wmOpts.selfBar)) {
    const [x, y] = wmWorldToScreen(me.x, me.y, w, h);
    if (wmOpts.selfName && me.name) {
      ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.font = "10px ui-monospace, monospace";
      ctx.lineWidth = 2.5; ctx.strokeStyle = "rgba(0,0,0,.85)"; ctx.fillStyle = "#fff";
      ctx.strokeText(me.name, x + 8, y); ctx.fillText(me.name, x + 8, y);
    }
    if (wmOpts.selfBar && me.hitsMax > 0) {
      const part = Math.max(0, Math.min(1, me.hits / me.hitsMax));
      ctx.fillStyle = "rgba(8,11,16,.75)"; ctx.fillRect(x - 8, y + 7, 16, 3);
      ctx.fillStyle = part > 0.5 ? "#5fd35f" : part > 0.2 ? "#e0c25f" : "#e05f5f"; ctx.fillRect(x - 8, y + 7, 16 * part, 3);
    }
  }
  if (wmOpts.corpse && myCorpse && scene && myCorpse.facet === (scene.facet | 0)) {
    const [x, y] = wmWorldToScreen(myCorpse.x, myCorpse.y, w, h);
    ctx.strokeStyle = "#e8ecf2"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, y - 7); ctx.lineTo(x, y + 6); ctx.moveTo(x - 4, y - 3); ctx.lineTo(x + 4, y - 3); ctx.stroke();
  }
}
// AllowPositionalTargeting: a map click answers the target cursor.
function mapTarget(sx, sy, w, h) {
  if (!wmOpts.target || !targetingActive()) return false;
  const [x, y] = wmScreenToWorld(sx, sy, w, h), z = tileSZ(x, y) || 0;
  rememberTargetTile(x, y, z, 0);
  sendInput(`targetxy:${x}:${y}:${z}:0`);
  endTargetUI();
  return true;
}

// ---- macros ----------------------------------------------------------------
function carriedItems() { return ((scene && scene.contItems) || []).filter((i) => isCarriedContainer(i.cont)); }
// MacroType.UseItem / "best potion". ClassicUO picks by the name's cliloc, best
// first; the names say the same thing: greater before plain before lesser.
const BEST_ITEMS = {
  heal: ["best heal potion", [0x0F0C]], cure: ["best cure potion", [0x0F07]],
  refresh: ["best refresh potion", [0x0F0B]], strength: ["best strength potion", [0x0F09]],
  agility: ["best agility potion", [0x0F08]], explosion: ["best explosion potion", [0x0F0D]],
  conflagration: ["best conflagration potion", [0x0F06], /conflagration/i],
  healstone: ["healing stone", [0x4078]], spellstone: ["spell stone", [0x4079]],
  apple: ["enchanted apple", [0x2FD8]], trinsic: ["petals of Trinsic", [0x1021], /trinsic/i],
  orange: ["orange petals", [0x1021], /orange/i], smokebomb: ["smoke bomb", [0x2808]],
  trapbox: ["trapped box", [0x09A9, 0x09AA, 0x0E7D, 0x1E80, 0x1E81]],
};
const potionRank = (name) => (/greater|total/i.test(name) ? 0 : /lesser/i.test(name) ? 2 : 1);
function useBest(kind, rt) {
  const [label, graphics, named] = BEST_ITEMS[kind];
  const found = carriedItems().filter((i) => graphics.includes(i.g | 0));
  const unknown = found.length > 1 || named ? found.filter((i) => !oplName(i.serial)) : [];
  if (unknown.length && rt) {
    if (!rt.waitUntil) {
      rt.waitUntil = performance.now() + 500;
      for (const i of unknown) sendInput("oplreq:" + (i.serial >>> 0));
    }
    if (performance.now() <= rt.waitUntil) return 1;
  }
  if (rt) rt.waitUntil = 0;
  const pick = found.map((i) => ({ i, name: oplName(i.serial) || "" }))
    .filter((e) => !named || named.test(e.name))
    .sort((a, b) => potionRank(a.name) - potionRank(b.name))[0];
  if (pick) sendInput("use:" + (pick.i.serial >>> 0));
  else addSysMessage(`You have no ${label.replace(/^best /, "")}.`);
  return 0;
}
// MacroType.TargetNext: step past the last target, whoever it was.
function targetNext() {
  const list = targetCandidates("mobile").sort((a, b) => (a.serial >>> 0) - (b.serial >>> 0));
  if (!list.length) { addSysMessage("Nothing to target."); return; }
  const last = lastTargetInfo && lastTargetInfo.serial;
  const next = list[(list.findIndex((m) => (m.serial >>> 0) === last) + 1) % list.length];
  framedTarget = next.serial >>> 0;
  rememberTargetEntity(next.serial);
  addOverhead("self", "Target: " + (next.name || oplName(next.serial) || "unnamed"), 0, 0, performance.now());
}
const VIEW_RANGE_MIN = 5, VIEW_RANGE_MAX = 24, VIEW_RANGE_DEFAULT = 18;
let viewRangeNow = VIEW_RANGE_DEFAULT;
function setViewRange(to) {
  const next = to === "up" ? viewRangeNow + 1 : to === "down" ? viewRangeNow - 1 : to === "max" ? VIEW_RANGE_MAX
    : to === "min" ? VIEW_RANGE_MIN : to === "default" ? VIEW_RANGE_DEFAULT : to;
  viewRangeNow = Math.max(VIEW_RANGE_MIN, Math.min(VIEW_RANGE_MAX, next));
  sendInput("viewrange:" + viewRangeNow);
  addSysMessage(`View range is now ${viewRangeNow}.`);
}
function pasteToChat() {
  if (!navigator.clipboard || !navigator.clipboard.readText) { addSysMessage("The clipboard is not available."); return; }
  navigator.clipboard.readText().then((text) => {
    const line = text.replace(/\s+/g, " ").trim();
    if (!line) return;
    openChat();
    document.getElementById("chatbar").value += line;
    chatLatchCheck();
  }).catch(() => addSysMessage("The clipboard could not be read."));
}
const CLOSE_FNS = {
  paperdoll: () => { if (paperdollOn) closePaperdoll(); },
  backpack: () => closeContainer(backpackSerial()),
  spellbook: () => { if (spellbookOn) closeSpellbook(); },
  skills: () => { if (skillsOn) closeSkills(); },
  worldmap: () => { if (wmOn) closeWorldmap(); },
  status: () => closeStatus(),
  party: () => { if (partyOn) closeParty(); },
  options: () => toggleOptions(false),
  macros: () => { if (macrosOn) closeMacros(); },
  chat: () => { if (chatting) closeChat(); },
};
const flipSetting = (key) => { settings[key] = !settings[key]; saveSettings(); renderOptions(); };
addMacroVerbs([
  simpleVerb("paste", "paste into chat", () => pasteToChat()),
  pickVerb("closewin", "close window", Object.keys(CLOSE_FNS).map((k) => [k, k]), (v) => { CLOSE_FNS[v](); }),
  simpleVerb("targetnext", "next last target", () => targetNext()),
  pickVerb("viewstep", "change view range", [["up", "farther"], ["down", "nearer"], ["max", "farthest"], ["min", "nearest"], ["default", "default"]],
    (v) => { setViewRange(v); }),
  simpleVerb("grayfar", "toggle gray out of range", () => { flipSetting("grayFar"); rebuildTiles(); rebuildStatics(); }),
  simpleVerb("targetframe", "toggle target frame", () => { flipSetting("targetFrame"); markDirty(); }),
  simpleVerb("seethrough", "toggle see-through", () => flipSetting("seeThrough")),
  pickVerb("look", "look (while held)", [["forward", "toward the mouse"], ["back", "away from the mouse"]], (v) => { peekMode = v; }),
  pickVerb("usebest", "use item", Object.entries(BEST_ITEMS).map(([k, [label]]) => [k, label]), (v, rt) => useBest(v, rt)),
  pickVerb("spellschool", "open spellbook", VISIBLE_SCHOOLS.map((s) => [s.key, s.label]), (v) => {
    spellSchool = v; spellPage = 0;
    if (spellbookOn) buildSpellbook(); else toggleSpellbook();
  }),
  simpleVerb("journalfile", "save journal to a file", () => saveJournalFile()),
]);
applyInterfaceSizes();

// TooltipTextHue. The hue table answers late, so this is asked again each poll.
let tipHueShown = 0;
function paintTipHue() {
  if (settings.tipHue === tipHueShown) return;
  const el = document.getElementById("tip"), hex = settings.tipHue ? hueHex(settings.tipHue) : "";
  if (!el || hex == null) return;
  el.classList.toggle("hued", !!hex);
  if (hex) el.style.setProperty("--tip-color", hex);
  tipHueShown = settings.tipHue;
}
// Sizes that are plain CSS: TooltipDisplayZoom, CounterBarCellSize.
function applyInterfaceSizes() {
  const root = document.documentElement;
  if (!root || !root.style || !root.style.setProperty) return;
  root.style.setProperty("--tip-zoom", settings.tipZoom / 100);
  root.classList.toggle("bars-black", settings.barsBlack);
  root.style.setProperty("--cb-size", settings.counterSize + "px");
}
