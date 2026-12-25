// Fonts, menu bar, skill groups, map files and other facets (web/js/16-extras.js).
const { newContext } = require("./harness.js");
const { test, ok, eq, deepEq } = require("./run.js");

function exCtx() {
  const ctx = newContext({ quiet: true });
  ctx.mountPage();
  ctx.loadAll();
  ctx.answerInputAtOnce();
  const sent = [];
  ctx.setFetch((u, init) => {
    if (String(u) === "/input") { sent.push(String(init && init.body)); return {}; }
    return { status: 404, ok: false, body: null };
  });
  ctx.sent = sent;
  ctx.set("__scene", {
    sessionId: "", facet: 0,
    player: { serial: 9, x: 1500, y: 1600, z: 0, stam: 5, stamMax: 20, body: 400, equip: [] },
    mobiles: [{ serial: 5, x: 1501, y: 1600, z: 3, body: 400 }, { serial: 6, x: 1502, y: 1600, z: 0, body: 402 }],
    items: [], statics: [], contItems: [], skills: [], party: { members: [], invite: 0 }, target: { active: 0, flag: 0 },
  });
  ctx.run("scene = __scene; drawWorldmap = () => {}; __said = []; addSysMessage = (t) => __said.push(t);");
  ctx.setNow(20000);
  return ctx;
}
const parse = (ctx, name, text) => JSON.parse(ctx.run(`JSON.stringify(parseMapFile(${JSON.stringify(name)}, ${JSON.stringify(text)}))`));

test("every ClassicUO marker format is read, and bad lines are skipped", () => {
  const ctx = exCtx();
  deepEq(parse(ctx, "a.csv", "100,200,0,My house,,red,3\n\nnot,a,line,x\n70000,1,0,far,,blue,3\n5,6,2,Gate\n").marks, [
    { x: 100, y: 200, map: 0, name: "My house", color: "#ff0000" },
    { x: 5, y: 6, map: 2, name: "Gate", color: "#ffffff" }]);
  deepEq(parse(ctx, "a.map", "3\n+shrine: 1458 844 0 Shrine of Chaos\n-gate: 10 20 1 A b\n").marks.map((m) => [m.x, m.y, m.map, m.name]),
    [[1458, 844, 0, "Shrine of Chaos"], [10, 20, 1, "A b"]]);
  deepEq(parse(ctx, "a.xml", '<Markers><Marker Name="A &amp; B" X="7" Y="8" Icon="x" Facet="3" /></Markers>').marks.map((m) => [m.x, m.y, m.map, m.name]),
    [[7, 8, 3, "A & B"]]);
});

test("zone files keep whole polygons only", () => {
  const ctx = exCtx();
  const f = parse(ctx, "x.zones.json", JSON.stringify({ MapIndex: 1, Zones: [
    { Label: "Town", Color: "green", Polygon: [[0, 0], [10, 0], [10, 10]] }, { Label: "Line", Color: "red", Polygon: [[0, 0], [1, 1]] }] }));
  deepEq(f.zones, [{ name: "Town", color: "#008000", map: 1, pts: [[0, 0], [10, 0], [10, 10]] }]);
  ctx.run('addMapFile("broken.json", "{")');
  eq(ctx.run("mapFiles.length"), 0);
  ok(ctx.run("__said[0]").includes("not a map file"));
});

test("a stored map file or skill group that is damaged is refused", () => {
  const ctx = exCtx();
  eq(ctx.run('cleanMapFiles([{ name: "a", on: true, zones: [], marks: [{ x: -1, y: 0, map: 0, name: "", color: "#fff" }] }])'), null);
  eq(ctx.run('cleanSkillGroups([{ name: "a", ids: ["1"] }])'), null);
  eq(ctx.run("cleanSkillGroups([])"), null);
});

test("moving a skill and deleting a group never lose a skill", () => {
  const ctx = exCtx();
  const total = () => ctx.run("skillGroups.reduce((n, g) => n + g.ids.length, 0)");
  eq(total(), 58);
  eq(ctx.run("new Set(skillGroups.flatMap((g) => g.ids)).size"), 58);
  ctx.run("moveSkill(25, skillGroups[1])");
  eq(ctx.run("skillGroupOf(25).name"), "Combat");
  ctx.run("removeSkillGroup(1)");
  eq(ctx.run("skillGroupOf(25).name"), "Miscellaneous");
  ctx.run("removeSkillGroup(0)");
  eq(ctx.run("skillGroups[0].name"), "Miscellaneous");
  eq(total(), 58);
});

test("the map follows the player's facet, or shows the one picked", () => {
  const ctx = exCtx();
  eq(ctx.run("mapIsHere()"), true);
  ctx.run("pickFacet(3)");
  deepEq(JSON.parse(ctx.run("JSON.stringify([facetShown(), mapIsHere(), wmFree])")), [3, false, { x: 1280, y: 1024 }]);
  ctx.run("pickFacet(0)");
  deepEq(JSON.parse(ctx.run("JSON.stringify([facetShown(), wmFacet, wmFree])")), [0, null, null]);
  ctx.run("scene.facet = 4");
  eq(ctx.run("facetShown()"), 4);
});

test("while tired on Felucca, only the living stand in the way", () => {
  const ctx = exCtx();
  const at = (x) => ctx.run(`peopleInTheWay(${x}, 1600).length`);
  eq(at(1501), 0, "off by default");
  ctx.run("settings.staminaCheck = true");
  eq(at(1501), 1);
  eq(at(1502), 0, "a ghost");
  ctx.run("tileWalkable = () => true");
  eq(ctx.run("canWalk(1500, 1600, 2)"), null, "the step itself is refused");
  eq(ctx.run("canWalk(1501, 1600, 2).x"), 1502);
  ctx.run("scene.mobiles[0].z = 20"); eq(at(1501), 0, "a floor up");
  ctx.run("scene.mobiles[0].z = 3");
  ctx.run("scene.player.stam = 20"); eq(at(1501), 0, "rested");
  ctx.run("scene.player.stam = 5; scene.facet = 1"); eq(at(1501), 0, "Trammel");
});

test("the old bandage way waits for the cursor", () => {
  const ctx = exCtx();
  ctx.run("bandageByCursor(77, 9)");
  deepEq(ctx.sent, ["use:77"]);
  ctx.advance(100); eq(ctx.sent.length, 1, "no cursor yet");
  ctx.run("scene.target.active = 1"); ctx.advance(300);
  deepEq(ctx.sent, ["use:77", "target:9"], "answered once");
});

test("a house seen in part does not shrink, and a boat that moved does move", () => {
  const ctx = exCtx();
  const see = (now, xs) => { ctx.setNow(now); ctx.run(`scene.statics = ${JSON.stringify(xs.map((x) => ({ x, y: 10, ms: 1 })))}; noteHouses(scene)`); return JSON.parse(ctx.run("JSON.stringify(seenHouses.get(1))")); };
  eq(see(30000, [5, 6, 7, 8]).x1, 8);
  eq(see(33000, [5, 6]).x1, 8);
  eq(see(36000, [50, 51]).x0, 50);
});

test("a container's own place is kept for real item serials", () => {
  const ctx = exCtx();
  const place = [{ serial: 0x40000123, x: 700, y: 300 }];
  ctx.set("__p", JSON.stringify(place));
  ctx.run("preferenceStorage.setItem(BAGPOS_KEY, __p)");
  deepEq(JSON.parse(ctx.run("preferenceStorage.getItem(BAGPOS_KEY)")), place);
});

test("the client files' skill groups are used until the player changes one", () => {
  const ctx = exCtx();
  const file = (name) => ctx.run(`useFileSkillGroups([{ id: 0, gi: 2, group: "${name}" }, { id: 1, gi: 0, group: "Miscellaneous" }, { id: 2 }])`);
  file("Trade");
  deepEq(JSON.parse(ctx.run("JSON.stringify(skillGroups)")), [{ name: "Miscellaneous", ids: [1] }, { name: "Trade", ids: [0] }]);
  ctx.run("moveSkill(1, skillGroups[1])");
  file("Other");
  eq(ctx.run("skillGroups[1].name"), "Trade");
});

test("boats jump when gliding is off", () => {
  const ctx = exCtx();
  const move = (seq) => `ingestBoatMoves({ boatMoves: [{ seq: ${seq}, speed: 3, entities: [{ serial: 7, from: { x: 1, y: 1, z: 0 }, to: { x: 2, y: 1, z: 0 } }] }] })`;
  ctx.run("settings.smoothBoats = false; lastBoatMoveSeq = 0;" + move(1));
  eq(ctx.run("boatGlides.size"), 0);
  ctx.run("settings.smoothBoats = true;" + move(2));
  eq(ctx.run("boatGlides.size"), 1);
});
