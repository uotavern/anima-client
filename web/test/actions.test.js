// Target selection, hands, grab, floating buttons and the ClassicUO options
// (web/js/14-actions.js and the places the options are read).
const { newContext } = require("./harness.js");
const { test, ok, eq, deepEq } = require("./run.js");

function actCtx({ atOnce = true } = {}) {
  const ctx = newContext({ quiet: true });
  ctx.loadAll();
  if (atOnce) ctx.answerInputAtOnce();
  const sent = [];
  ctx.setFetch((u, init) => {
    if (String(u) === "/input") { sent.push(String(init && init.body)); return {}; }
    return { status: 404, ok: false, body: null };
  });
  ctx.sent = sent;
  ctx.run(`
    app = { canvas: { style: {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) },
            renderer: { width: 800, height: 600, events: { cursorStyles: {} } },
            stage: { x: 0, y: 0, position: { x: 0, y: 0 } } };
    world = new PIXI.Container(); auraLayer = new PIXI.Container();
    macros = []; stopMacro();
  `);
  ctx.set("__scene", {
    player: { serial: 9, x: 10, y: 10, z: 0, noto: 1, name: "Me", equip: [{ serial: 0x40000001, layer: 21 }] },
    mobiles: [
      { serial: 3, x: 11, y: 10, noto: 1, name: "Friend" },
      { serial: 7, x: 18, y: 10, noto: 3, name: "Far Orc" },
      { serial: 5, x: 12, y: 10, noto: 6, name: "Near Red" },
      { serial: 8, x: 13, y: 10, noto: 7, name: "Vendor" },
    ],
    items: [], statics: [], contItems: [], party: { members: [{ serial: 3, name: "Friend" }] },
    target: { active: 0, flag: 0 },
  });
  ctx.run("scene = __scene;");
  ctx.setNow(20000);
  ctx.go = (actions) => { ctx.set("__m", { actions }); ctx.run("runMacro(__m)"); };
  return ctx;
}
const sys = (ctx) => ctx.run("localJournal.map((l) => l.text)");

test("nearest hostile skips friends, vendors and the farther enemy", () => {
  const ctx = actCtx();
  ctx.go([{ t: "selectnear", v: "hostile" }, { t: "attacksel" }]);
  deepEq(ctx.sent, ["attack:5"]);
});

test("next and previous wrap, whatever order the scene lists mobiles in", () => {
  const ctx = actCtx();
  const pick = (mode) => ctx.run(`selectTarget("hostile", "${mode}")`);
  eq(pick("next"), 5);
  ctx.run("scene.mobiles.reverse()");
  eq(pick("next"), 7);
  eq(pick("next"), 5, "past the last one comes the first");
  eq(pick("previous"), 7);
  eq(ctx.run('selectTarget("party", "nearest")'), 3);
});

test("nothing to select keeps the earlier selection and says so", () => {
  const ctx = actCtx();
  ctx.run('selectTarget("hostile", "nearest")');
  eq(ctx.run('selectTarget("object", "nearest")'), 0);
  eq(ctx.run("selectedTarget"), 5);
  ok(sys(ctx).includes("Nothing to target."));
});

test("a follower search asks for statuses, then uses the answers", () => {
  const ctx = actCtx();
  ctx.go([{ t: "selectnear", v: "follower" }, { t: "usesel" }]);
  eq(ctx.sent.filter((s) => s.startsWith("statusreq:")).length, 4);
  ctx.run("scene.mobiles[0].ren = 1");
  ctx.advance(700);
  eq(ctx.sent[ctx.sent.length - 1], "use:3");
  eq(ctx.run("macroRun"), null);
});

test("target selected waits for the cursor and never answers without one", () => {
  const ctx = actCtx();
  ctx.run('selectTarget("hostile", "nearest")');
  ctx.go([{ t: "targetsel" }]);
  deepEq(ctx.sent, []);
  ctx.run("scene.target = { active: 1, flag: 0 }");
  ctx.advance(200);
  deepEq(ctx.sent, ["target:5"]);
  ctx.run("scene.target = { active: 0, flag: 0 }");
  ctx.go([{ t: "targetsel" }]);
  ctx.advance(6000);
  deepEq(ctx.sent, ["target:5"], "gave up quietly");
});

test("a hand toggle takes the item off, then puts the same one back", () => {
  const ctx = actCtx();
  ctx.run("scene.player.equip.push({ serial: 77, layer: 1 })");
  ctx.go([{ t: "hand", v: "right" }]);
  deepEq(ctx.sent, ["pickup:77", "drop:77:65535:65535:0:1073741825"]);
  ctx.sent.length = 0;
  ctx.run("scene.player.equip.pop()");
  ctx.advance(1100);
  ctx.go([{ t: "hand", v: "right" }]);
  deepEq(ctx.sent, ["pickup:77", "equip:77:0"]);
});

test("repeat last spell, skill and object; using a mobile is not an object", () => {
  const ctx = actCtx();
  ctx.run('sendInput("cast:4"); sendInput("useskill:21"); sendInput("use:1073741830"); sendInput("use:5")');
  ctx.sent.length = 0;
  ctx.go([{ t: "lastspell" }, { t: "lastskill" }, { t: "lastobject" }]);
  deepEq(ctx.sent, ["cast:4", "useskill:21", "use:1073741830"]);
});

test("grab takes the next item clicked, into the chosen container", () => {
  const ctx = actCtx();
  ctx.run("scene.contItems = [{ serial: 1073741900, g: 0xE76, c: 1, cont: 1073741825 }]");
  ctx.run('armGrab("bag"); grabClicked(1073741900, true); armGrab("item"); grabClicked(1073742000, true)');
  deepEq(ctx.sent, ["pickup:1073742000", "drop:1073742000:65535:65535:0:1073741900"]);
  eq(ctx.run("grabClicked(5, false)"), false, "one click each");
  ctx.run("scene.contItems = []");
  eq(ctx.run("grabDestination()"), 1073741825, "a lost bag falls back to the backpack");
});

test("a carried bag is told apart from a chest", () => {
  const ctx = actCtx();
  ctx.run("scene.contItems = [{ serial: 60, c: 1, cont: 1073741825 }, { serial: 61, c: 1, cont: 60 }, { serial: 70, c: 1, cont: 71 }]");
  eq(ctx.run("isCarriedContainer(61)"), true);
  eq(ctx.run("isCarriedContainer(70)"), false);
});

test("a new verb with a bad value marks the saved macro invalid", () => {
  const ctx = actCtx();
  const valid = (a) => { ctx.set("__a", a); return ctx.run("validSavedMacroAction(__a)"); };
  for (const good of [{ t: "speak", v: "yell", text: "help" }, { t: "hand", v: "left" }, { t: "viewrange", n: 12 },
                      { t: "lastspell" }, { t: "a-later-version" }]) eq(valid(good), true, JSON.stringify(good));
  for (const bad of [{ t: "speak", v: "logout", text: "x" }, { t: "viewrange", n: 99 }, { t: "counterslot", n: 0 },
                     { t: "walk", v: "9" }, { t: "hand" }]) eq(valid(bad), false, JSON.stringify(bad));
});

test("a walk step releases itself but not a key the player holds", () => {
  const ctx = actCtx();
  ctx.go([{ t: "walk", v: "2" }]);
  eq(ctx.run("held.has(2)"), true);
  ctx.advance(100);
  eq(ctx.run("held.has(2)"), false);
  ctx.run("held.add(4)");
  ctx.go([{ t: "walk", v: "4" }]);
  ctx.advance(100);
  eq(ctx.run("held.has(4)"), true);
});

test("every new verb appears in the editor before the raw command", () => {
  const ctx = actCtx();
  const order = ctx.run("MACRO_VERBS.map((v) => v.t)");
  eq(order[order.length - 1], "send");
  eq(new Set(order).size, order.length, "no verb twice");
  eq(ctx.run("MACRO_VERBS.every((v) => MACRO_VERB.get(v.t) === v)"), true);
});

test("dropping beside another button lines it up, and the pair then moves together", () => {
  const ctx = actCtx();
  const box = (l, t) => `{ left: ${l}, top: ${t}, right: ${l + 50}, bottom: ${t + 20}, width: 50, height: 20 }`;
  deepEq(ctx.run(`floatSnap(${box(158, 104)}, ${box(100, 100)})`), [-8, -4]);
  eq(ctx.run(`floatSnap(${box(190, 104)}, ${box(100, 100)})`), null);
  eq(ctx.run(`floatTouching(${box(150, 100)}, ${box(100, 100)})`), true);
  eq(ctx.run(`floatTouching(${box(150, 130)}, ${box(100, 100)})`), false, "corner to corner is not joined");
});

test("a macro button survives a rename and leaves with its macro", () => {
  const ctx = actCtx();
  ctx.run('macros = [{ id: "a", code: "F9", name: "Heal", enabled: true, actions: [{ t: "say", text: "hi" }] }]');
  ctx.run("toggleMacroButton(macros[0])");
  eq(ctx.run("JSON.parse(preferenceStorage.getItem(MACROBTN_KEY))[0].id"), "a");
  ctx.run('macros[0].name = "Cure"; syncMacroButtons()');
  eq(ctx.run('macroButtons.get("a").querySelector(".sg-name").textContent'), "Cure");
  ctx.run("saveFloatingButtons()");
  eq(ctx.run('preferenceStorage.getItem("anima.skillbtns")'), "[]", "and is never saved as a skill button");
  ctx.run("macros = []; syncMacroButtons()");
  eq(ctx.run("macroButtons.size"), 0);
});

test("pinned bars come back only for the character that pinned them", () => {
  const ctx = actCtx();
  ctx.run("settings.saveBars = true; restoreHealthBars(scene); pinHealthBar(5, 40, 50)");
  ctx.run("pinnedBars.get(5).el.remove(); pinnedBars.clear(); barsRestoredFor = 0; restoreHealthBars(scene)");
  eq(ctx.run("pinnedBars.get(5) && pinnedBars.get(5).el.style.left"), "40px", "where it was left");
  ctx.run("pinnedBars.clear(); scene.player.serial = 10; restoreHealthBars(scene)");
  eq(ctx.run("pinnedBars.size"), 0);
});

test("pinned bars close by the chosen rule", () => {
  const ctx = actCtx();
  ctx.run('pinHealthBar(5); pinHealthBar(1234); settings.closeBars = "range"; refreshHealthBars(scene)');
  deepEq(ctx.run("[...pinnedBars.keys()]"), [5]);
  ctx.run('scene.mobiles[2].hits = 0; scene.mobiles[2].hitsMax = 25; settings.closeBars = "dead"; refreshHealthBars(scene)');
  eq(ctx.run("pinnedBars.size"), 0);
});

test("counter amounts shorten without ever overstating", () => {
  const ctx = actCtx();
  eq(ctx.run("cbText(1999, 0)"), "1999");
  ctx.run("settings.counterAbbrev = true");
  deepEq(ctx.run("[999, 1000, 1999, 1250000].map((n) => cbText(n, 0))"), ["999", "1K", "1.9K", "1.2M"]);
});

test("fields become a colored tile only when asked, and only fields do", () => {
  const ctx = actCtx();
  eq(ctx.run("fieldTile({ g: 0x398C })"), null);
  ctx.run('settings.fields = "tile"');
  deepEq(ctx.run("fieldTile({ g: 0x3920 })"), { g: 0x1826, hue: 0x44 });
  eq(ctx.run("fieldTile({ g: 0x0E75 })"), null);
});

test("stat changes are announced, a new character's numbers are not", () => {
  const ctx = actCtx();
  ctx.run("Object.assign(scene.player, { str: 50, dex: 40, int: 30 }); checkStatChanges(scene)");
  ctx.run("scene.player.str = 51; checkStatChanges(scene)");
  deepEq(sys(ctx), ["Your strength has changed by 1. It is now 51."]);
  ctx.run("scene.player.serial = 10; scene.player.str = 90; checkStatChanges(scene)");
  eq(sys(ctx).length, 1);
});

test("the aura follows its mode and cleans up after itself", () => {
  const ctx = actCtx();
  ctx.run('anim.set("m5", { rx: 12, ry: 10, rz: 0 }); drawAuras()');
  eq(ctx.run("auras.size"), 0, "off by default");
  ctx.run('settings.aura = "war"; scene.war = 1; drawAuras()');
  eq(ctx.run("auras.size"), 1);
  ctx.run("scene.war = 0; drawAuras()");
  eq(ctx.run("auraLayer.children.length"), 0);
});

test("guild and alliance chat can be hidden", () => {
  const ctx = actCtx();
  eq(ctx.run("isIgnoredLine({ type: 13, serial: 5, text: 'x' })"), false);
  ctx.run("settings.ignoreGuild = true");
  eq(ctx.run("isIgnoredLine({ type: 13, serial: 5, text: 'x' })"), true);
  eq(ctx.run("isIgnoredLine({ type: 14, serial: 5, text: 'x' })"), false);
});

test("a drop never overtakes its pickup, and other commands do not wait", async () => {
  const ctx = actCtx({ atOnce: false });
  const waiting = [];
  ctx.setFetch((u, init) => { ctx.sent.push(init.body); return new Promise((done) => waiting.push(() => done({}))); });
  ctx.run('grabItem(1073742000); sendInput("walk:2")');
  deepEq(ctx.sent, ["pickup:1073742000", "walk:2"], "the drop is held back");
  waiting[0]();
  await ctx.flush();
  eq(ctx.sent[2], "drop:1073742000:65535:65535:0:1073741825");
  ctx.run("grabItem(1073742001)");
  eq(ctx.sent.length, 3);
  ctx.advance(3100);                       // the drop's answer never comes
  await ctx.flush();
  eq(ctx.sent[3], "pickup:1073742001", "a lost answer does not block the next move");
});

test("grabbing a pile takes all of it", () => {
  const ctx = actCtx();
  ctx.run("scene.items = [{ serial: 1073742000, g: 0xEED, amount: 250, x: 11, y: 10 }]; grabItem(1073742000)");
  eq(ctx.sent[0], "pickup:1073742000:250");
});
