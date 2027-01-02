// What a player sees before touching anything: where the journal sits, how far
// the map reaches, and what the status panel says.
const { newContext } = require("./harness.js");
const { test, ok, eq } = require("./run.js");

function client(opts) {
  const ctx = newContext(opts);
  ctx.mountPage(); ctx.loadAll();
  ctx.run("buildJournalWindow()");
  return ctx;
}
const place = (ctx) => ["left", "top"].map((k) => parseFloat(ctx.run(`journalWin.style.${k}`)));

test("the journal opens in the bottom right, and signing in leaves it there", async () => {
  const ctx = client({ width: 1280, height: 800 });
  const [x, y] = place(ctx);
  ok(x > 640 && y > 400, `opened at ${x},${y}`);
  const size = ctx.run("journalWin.querySelector('.gump-body').style.width");
  await ctx.run('bindCharacterGeometry({ player: { serial: 7 }, layoutIdentity: "shard" })');
  eq(place(ctx).join(), [x, y].join());
  eq(ctx.run("journalWin.querySelector('.gump-body').style.width"), size);
});

test("the journal keeps to the corner until the player moves it", () => {
  const ctx = client({ width: 1280, height: 800 });
  const [x] = place(ctx);
  ctx.run("window.innerWidth = 1600; reseatJournal()");
  eq(place(ctx)[0], x + 320);
  ctx.run('saveWinGeom(winKey(journalWin), { left: 40, top: 50 }); journalWin.style.left = "40px"; reseatJournal()');
  eq(place(ctx)[0], 40);
});

test("the page asks for the map its window shows", () => {
  const at = (width, height, zoom) => {
    const ctx = client({ width, height });
    return ctx.run(`camZoom = ${zoom}; landNeeded() + landQuery()`);
  };
  eq(at(800, 600, 1), "24", "a small window needs no more than the server's least");
  eq(at(1280, 800, 1), "27&land=27");
  eq(at(1280, 800, 0.6), "43&land=43");
  eq(at(1280, 800, 2), "24");
});

test("a notice stays four seconds, then the line is empty", () => {
  const ctx = client();
  ctx.run('setStatus("No bandages."); statusTick()');
  eq(ctx.document.getElementById("status").textContent, "No bandages.");
  ctx.advance(4100); ctx.run("statusTick()");
  eq(ctx.document.getElementById("status").textContent, "");
});

test("the line from the page's start goes with the first scene", () => {
  const ctx = client();
  eq(ctx.document.getElementById("status").textContent, "connecting…");
  ctx.run("statusTick()");
  eq(ctx.document.getElementById("status").textContent, "");
});

test("the key list is folded until asked for", () => {
  const ctx = client();
  const help = ctx.document.getElementById("hud-help"), button = ctx.document.getElementById("helpbtn");
  ok(/<div id="hud-help" hidden>/.test(require("fs").readFileSync(require("path").join(__dirname, "../index.html"), "utf8")));
  help.hidden = true;   // the fake DOM does not read the attribute
  ctx.run("toggleHudHelp()"); ok(!help.hidden); eq(button.getAttribute("aria-expanded"), "true");
  ctx.run("toggleHudHelp()"); ok(help.hidden); eq(button.getAttribute("aria-expanded"), "false");
});
