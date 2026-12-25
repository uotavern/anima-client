// The second pass over ClassicUO's profile options and macros (web/js/15-profile.js).
const { newContext } = require("./harness.js");
const { test, ok, eq, deepEq } = require("./run.js");

function profCtx() {
  const ctx = newContext({ quiet: true });
  ctx.loadAll();
  ctx.answerInputAtOnce();
  const sent = [];
  ctx.setFetch((u, init) => {
    if (String(u) === "/input") { sent.push(String(init && init.body)); return {}; }
    return { status: 404, ok: false, body: null };
  });
  ctx.sent = sent;
  ctx.run(`
    app = { canvas: { style: {}, clientWidth: 800, clientHeight: 600, getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) },
            renderer: { width: 800, height: 600, events: { cursorStyles: {} } },
            stage: { x: 0, y: 0, position: { x: 0, y: 0 } } };
    world = new PIXI.Container(); auraLayer = new PIXI.Container();
    macros = []; stopMacro();
  `);
  ctx.set("__scene", {
    sessionId: "", facet: 0,
    player: { serial: 9, x: 10, y: 10, z: 0, noto: 1, name: "Me", equip: [{ serial: 0x40000001, layer: 21 }] },
    mobiles: [{ serial: 5, x: 12, y: 10, noto: 6, name: "Red" }, { serial: 3, x: 11, y: 10, noto: 1, name: "Friend" }],
    items: [], statics: [], contItems: [], opl: {}, party: { members: [] }, target: { active: 0, flag: 0 },
  });
  ctx.run("scene = __scene;");
  ctx.setNow(20000);
  ctx.go = (actions) => { ctx.set("__m", { actions }); ctx.run("runMacro(__m)"); };
  return ctx;
}

test("spell words can show the name, and take the colour of their kind", () => {
  const ctx = profCtx();
  eq(ctx.run('spellLine(10, "In Mani")'), "In Mani");
  ctx.run('settings.spellText = "both"');
  eq(ctx.run('spellLine(10, "In Mani")'), "In Mani [Heal]");
  eq(ctx.run('spellLine(0, "In Mani")'), "In Mani", "ordinary speech is left alone");
  eq(ctx.run('spellLine(10, "Xyzzy")'), "Xyzzy", "an unknown spell keeps its words");
  eq(ctx.run('lineHue(10, "Vas Flam", 77)'), 77);
  ctx.run("settings.spellColors = true");
  eq(ctx.run('lineHue(10, "Vas Flam", 77)'), ctx.run("settings.hueHarmful"));
  eq(ctx.run('lineHue(10, "In Mani", 77)'), ctx.run("settings.hueBeneficial"));
});

test("a new session is told the changed speech hues, once", () => {
  const ctx = profCtx();
  ctx.run("settings.hueYell = 33; settings.showHouse = true; profileTick(scene); profileTick(scene);");
  deepEq(ctx.sent, ["speechhue:yell:33", "publichouse:1"]);
});

test("every option is a known kind with a valid default", () => {
  const ctx = profCtx();
  const bad = ctx.run(`OPTIONS.filter((o) => o.kind !== "button").filter((o) => {
    const v = SETTINGS_DEFAULTS[o.key];
    return !(o.kind === "checkbox" ? typeof v === "boolean" : o.kind === "range" ? prefNumber(v, 0, 1)
      : o.kind === "intRange" ? prefInteger(v, o.min, o.max) : o.kind === "hue" ? prefInteger(v, 0, 3000)
      : o.kind === "select" && o.opts.some(([k]) => k === v));
  }).map((o) => o.key)`);
  deepEq(bad, []);
  eq(ctx.run("new Set(OPTIONS.filter((o) => o.key).map((o) => o.key)).size"), ctx.run("OPTIONS.filter((o) => o.key).length"), "no key twice");
});

test("arrivals are named only when asked, and never the ones already here", () => {
  const ctx = profCtx();
  ctx.run("settings.nameMobiles = true; profileTick(scene);");
  deepEq(ctx.sent, []);
  ctx.run('scene.mobiles.push({ serial: 11, x: 13, y: 10, noto: 1, name: "New" }); profileTick(scene); profileTick(scene);');
  deepEq(ctx.sent, ["click:11"]);
});

test("war music plays only in war mode and gives the old track back", () => {
  const ctx = profCtx();
  eq(ctx.run("musicFor({ music: 9, war: true })"), 9, "off by default");
  ctx.run("settings.combatMusic = true");
  const track = ctx.run("musicFor({ music: 9, war: true })");
  ok(track >= 38 && track <= 40);
  eq(ctx.run("musicFor({ music: 9, war: true })"), track, "one track per fight");
  eq(ctx.run("musicFor({ music: 9, war: false })"), 9);
});

test("the best potion is the greater one, named from its tooltip", () => {
  const ctx = profCtx();
  ctx.run(`scene.contItems = [{ serial: 21, g: 0x0F0C, cont: 0x40000001 }, { serial: 22, g: 0x0F0C, cont: 0x40000001 },
                              { serial: 23, g: 0x0F0C, cont: 0x40000099 }];
           scene.opl = { 21: ["Lesser Heal potion"], 22: ["Greater Heal potion"], 23: ["Greater Heal potion"] };`);
  ctx.go([{ t: "usebest", v: "heal" }]);
  deepEq(ctx.sent, ["use:22"], "and not the one in somebody's chest");
  ctx.go([{ t: "usebest", v: "smokebomb" }]);
  eq(ctx.sent.length, 1);
});

test("next last target steps through mobiles and is what gets targeted", () => {
  const ctx = profCtx();
  ctx.go([{ t: "targetnext" }]);
  eq(ctx.run("lastTargetInfo.serial"), 3);
  ctx.go([{ t: "targetnext" }]);
  eq(ctx.run("lastTargetInfo.serial"), 5);
  ctx.go([{ t: "targetnext" }]);
  eq(ctx.run("lastTargetInfo.serial"), 3);
});

test("view range steps stay inside what the server accepts", () => {
  const ctx = profCtx();
  ctx.go([{ t: "viewstep", v: "up" }, { t: "viewstep", v: "max" }, { t: "viewstep", v: "up" }, { t: "viewstep", v: "default" }]);
  deepEq(ctx.sent, ["viewrange:19", "viewrange:24", "viewrange:24", "viewrange:18"]);
});

test("holding Tab is war mode only while it is down", () => {
  const ctx = profCtx();
  ctx.run("settings.holdTab = true; tabDown(false); scene.war = true; tabDown(true); tabUp(); tabUp();");
  deepEq(ctx.sent, ["war:1", "war:0"]);
  ctx.run("settings.noTab = true; tabDown(false); tabUp();");
  eq(ctx.sent.length, 2);
});

test("turning the letter shortcuts off frees them for macros", () => {
  const ctx = profCtx();
  eq(ctx.run('isReservedCode("KeyM")'), true);
  ctx.run("settings.noHotkeys = true");
  eq(ctx.run('isReservedCode("KeyM")'), false);
  for (const code of ["KeyW", "ArrowUp", "Enter", "Escape", "Tab"]) eq(ctx.run(`isReservedCode("${code}")`), true, code);
});

test("damage per second averages the last fifteen seconds", () => {
  const ctx = profCtx();
  ctx.run("settings.dps = true");
  eq(ctx.run('dpsText("m5", 10, 1000)'), " (DPS: 10)");
  eq(ctx.run('dpsText("m5", 20, 4000)'), " (DPS: 10)");
  eq(ctx.run('dpsText("m5", 5, 30000)'), " (DPS: 5)", "old hits drop out");
});

test("sextant: the throne room's meridian, and south-east of it", () => {
  const ctx = profCtx();
  eq(ctx.run("sextantText(1323, 1624)"), "0\u00b0 0'S, 0\u00b0 0'E");
  eq(ctx.run("sextantText(2603, 600)"), "90\u00b0 0'N, 90\u00b0 0'E");
  eq(ctx.run("sextantText(5936, 3112)"), "0\u00b0 0'S, 0\u00b0 0'E", "the Lost Lands have their own centre");
});

test("art these files lack falls back to the bag the server named", () => {
  const ctx = profCtx();
  eq(ctx.run("containerArt(0x3C, 0x40000001)"), 0x3C);
  ctx.run('settings.packStyle = "suede"');
  eq(ctx.run("containerArt(0x3C, 0x40000001)"), 0x775E);
  eq(ctx.run("containerArt(0x3C, 77)"), 0x3C, "only our own backpack");
  ctx.run("missingBagArt.add(0x775E)");
  eq(ctx.run("containerArt(0x3C, 0x40000001)"), 0x3C);
});

test("the journal file holds each line once", () => {
  const ctx = profCtx();
  ctx.run(`scene.journal = [{ seq: 1, name: "Red", text: "hello" }]; addSysMessage("local"); profileTick(scene); profileTick(scene);`);
  const log = ctx.run("journalLog.slice()");
  eq(log.length, 2);
  ok(/^\[\d{4}-\d\d-\d\d \d\d:\d\d\] Red: hello$/.test(log[0]), log[0]);
});

test("a map click answers the target cursor only when that is on", () => {
  const ctx = profCtx();
  ctx.run("scene.target.active = 1;");
  eq(ctx.run("mapTarget(400, 300, 800, 600)"), false);
  eq(ctx.run("wmOpts.target = true, mapTarget(400, 300, 800, 600)"), true);
  deepEq(ctx.sent, ["targetxy:10:10:0:0"]);
});

test("screen buttons can ask for a double-click", () => {
  const ctx = profCtx();
  const press = () => ctx.run("buttonReady(__b)");
  ctx.run("globalThis.__b = {}");
  eq(press(), true, "one click is enough by default");
  ctx.run("settings.castTwice = true; __b = {}");
  ctx.setNow(30000); eq(press(), false);
  ctx.setNow(30200); eq(press(), true);
  ctx.setNow(30300); eq(press(), false, "a third quick click starts over");
});

test("only the listed characters open chat, and not with Ctrl", () => {
  const ctx = profCtx();
  const opens = (key, ctrlKey) => ctx.run(`opensChat({ key: ${JSON.stringify(key)}, ctrlKey: ${!!ctrlKey} })`);
  for (const key of ["[", "/", ".", "\\"]) eq(opens(key), true, key);
  eq(opens("a"), false); eq(opens("Enter"), false); eq(opens("/", true), false);
});

test("the target frame follows the last attacked, selected or used person", () => {
  const ctx = profCtx();
  ctx.run('sendInput("attack:5")'); eq(ctx.run("framedTarget"), 5);
  ctx.run('scene.mobiles[1].body = 400; sendInput("use:3")'); eq(ctx.run("framedTarget"), 3);
  ctx.run('sendInput("attack:5"); scene.mobiles[1].body = 200; sendInput("use:3")');
  eq(ctx.run("framedTarget"), 5, "using an animal does not move it");
  deepEq([...ctx.run("frameGumps(30, 6)")], [0x756F, 0x7577, 0x756C]);
  deepEq([...ctx.run("frameGumps(90, 1)")], [0x756D, 0x7570, 0x756A]);
});
