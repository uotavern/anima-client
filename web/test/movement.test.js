// Walking on a link with a round trip: the page predicts, the play server carries
// each numbered walk out, and the game server's confirms come later still.
const { newContext } = require("./harness.js");
const { test, ok, eq, deepEq, between } = require("./run.js");

const FRAME = 16;

// An open plain with a player at (100,100) facing east.
function plain(player = {}) {
  const ctx = newContext();
  ctx.loadAll();
  ctx.sent = [];
  ctx.setFetch((u, init) => { if (init) ctx.sent.push(init.body); return { ok: true, status: 200 }; });
  ctx.set("canWalk", (x, y, dir) => {
    const [dx, dy] = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]][dir];
    return { dir, x: x + dx, y: y + dy };
  });
  ctx.pose = { x: 100, y: 100, z: 0, dir: 2, id: 0 };
  ctx.player = { serial: 1, x: 100, y: 100, z: 0, dir: 2, stam: 50, stamMax: 50, equip: [], ...player };
  ctx.scene = (extra = {}) => {
    ctx.set("scene", {
      sessionId: "s", player: { ...ctx.player, walk: { ...ctx.pose } },
      map: { tiles: [] }, mobiles: [], items: [], stats: { confirms: 0, denies: 0 }, ...extra,
    });
    ctx.run("updateAnimStates(scene)");
  };
  ctx.now = 1000;
  ctx.setNow(ctx.now);
  ctx.scene();
  return ctx;
}
// Hold a direction (or null for none) for `ms`, one frame at a time.
async function hold(ctx, intent, ms) {
  ctx.set("moveIntent", intent);
  for (let t = 0; t < ms; t += FRAME) {
    ctx.setNow(ctx.now += FRAME);
    ctx.run(`enqueueSteps(${ctx.now}); processSteps(${ctx.now}, ${FRAME})`);
    await ctx.flush();
  }
}
const at = (ctx) => ctx.run("[pred.x, pred.y]");
const EAST = { dir: 2, run: true };

test("a mounted run is not pulled back while the confirmed tile trails far behind", async () => {
  const ctx = plain({ mounted: true });
  await hold(ctx, EAST, 900);
  const walks = ctx.sent.length;
  ok(walks >= 7, "ran most of a second at 100 ms a tile");
  deepEq(at(ctx), [100 + walks, 100]);
  // Every walk is carried out, but the shard has confirmed only the first.
  ctx.pose = { x: 100 + walks, y: 100, z: 0, dir: 2, id: walks };
  ctx.player.x = 101;
  const rx = ctx.run("pred.rx");
  ctx.scene();
  deepEq(at(ctx), [100 + walks, 100], "six tiles of lag is not a correction");
  eq(ctx.run("pred.rx"), rx);
});

test("a scene that predates our last steps is compared with where we were then", async () => {
  const ctx = plain();
  await hold(ctx, EAST, 900);
  const before = at(ctx);
  ok(ctx.sent.length >= 3);
  ctx.pose = { x: 102, y: 100, z: 0, dir: 2, id: 2 };
  ctx.scene();
  deepEq(at(ctx), before);
});

test("a refused step moves us by the difference, once", async () => {
  const ctx = plain();
  await hold(ctx, EAST, 900);
  const [x] = at(ctx), n = ctx.sent.length;
  ctx.pose = { x: 101, y: 100, z: 0, dir: 2, id: 2 };   // the second never happened
  ctx.scene({ stats: { denies: 1 } });
  deepEq(at(ctx), [x - 1, 100]);
  ctx.set("moveIntent", null);
  ctx.pose = { x: x - 1, y: 100, z: 0, dir: 2, id: n };
  ctx.scene({ stats: { denies: 1 } });
  deepEq(at(ctx), [x - 1, 100], "the steps behind it were already corrected");
});

test("a correction under a held key glides", async () => {
  const ctx = plain({ mounted: true });
  await hold(ctx, EAST, 650);
  const n = ctx.sent.length;
  ctx.pose = { x: 100 + n - 3, y: 100, z: 0, dir: 2, id: n };
  ctx.scene({ stats: { denies: 1 } });
  let last = ctx.run("pred.rx");
  for (let i = 0; i < 40; i++) {
    await hold(ctx, EAST, FRAME);
    const rx = ctx.run("pred.rx");
    ok(Math.abs(rx - last) < 1, `moved ${rx - last} tiles in one frame`);
    last = rx;
  }
});

test("a teleport jumps instead of gliding", () => {
  const ctx = plain();
  ctx.pose = { x: 500, y: 700, z: 20, dir: 4, id: 0 };
  ctx.scene();
  deepEq(ctx.run("[pred.rx, pred.ry, pred.rz, pred.dir]"), [500, 700, 20, 4]);
});

test("being walked by the server is drawn as walking and sends nothing", async () => {
  const ctx = plain();
  ctx.pose = { x: 102, y: 100, z: 0, dir: 2, id: 0 };
  ctx.scene();
  await hold(ctx, null, 100);
  between(ctx.run("pred.rx"), 100.2, 101, "part of the way through the first tile");
  ok(ctx.run("pred.moving"));
  await hold(ctx, null, 600);
  deepEq(at(ctx), [102, 100]);
  deepEq(ctx.sent, []);
});

test("a walk that never arrived is given up once we stand still", async () => {
  const ctx = plain();
  await hold(ctx, EAST, 250);
  await hold(ctx, null, 300);
  const [x] = at(ctx);
  ok(x > 100);
  ctx.scene();                               // the server has seen none of it
  deepEq(at(ctx), [x, 100], "it may still be on its way");
  await hold(ctx, null, 4000);
  ctx.scene();
  deepEq(at(ctx), [100, 100]);
});

test("prediction stops when the server stops taking steps", async () => {
  const ctx = plain({ mounted: true });
  await hold(ctx, EAST, 5000);
  between(ctx.sent.length, 10, 11);
});

test("a paralyzed player does not walk", async () => {
  const ctx = plain({ para: true });
  await hold(ctx, EAST, 1000);
  deepEq(ctx.sent, []);
  deepEq(at(ctx), [100, 100]);
});

test("speed follows the shard's rules, not only the mount", async () => {
  const slow = plain({ speedMode: 2 });
  await hold(slow, EAST, 900);
  ok(slow.sent.length && slow.sent.every((c) => /^walk:2:0:/.test(c)), "running is forbidden");
  const tired = plain({ stam: 0 });
  await hold(tired, EAST, 900);
  ok(tired.sent.every((c) => /^walk:2:0:/.test(c)), "no stamina, no running");
  const flying = plain({ fly: true });
  await hold(flying, EAST, 900);
  ok(flying.sent.length >= 7, "a flying gargoyle moves at the mounted rate");
});

test("a door is asked to open only once we stand before it, and only once per answer", async () => {
  const ctx = plain();
  const tiles = Array.from({ length: 49 * 49 }, () => ({ w: 1, sz: 0 }));
  tiles[24 * 49 + 26] = { w: 0, sz: 0, dr: 77 };       // (102,100)
  const map = { cx: 100, cy: 100, radius: 24, tiles };
  const fresh = newContext(); fresh.loadAll();
  ctx.set("canWalk", fresh.run("canWalk.toString()") && ctx.run(`(${fresh.run("canWalk.toString()")})`));
  ctx.scene({ map, net: { pingUs: 450000 } });
  await hold(ctx, EAST, 1500);
  deepEq(ctx.sent, ["walk:2:1:1", "opendoor"], "the step up to the door goes first");
  await hold(ctx, EAST, 900);
  eq(ctx.sent.length, 3, "nothing came of it: ask again");
});

test("steps and the door between them reach the server in order", async () => {
  const ctx = plain();
  const answer = [];
  ctx.setFetch((u, init) => { ctx.sent.push(init.body); return new Promise((done) => answer.push(() => done({}))); });
  ctx.run('sendInput("walk:2:1:1"); sendInput("opendoor"); sendInput("walk:2:1:2"); sendInput("say:hi")');
  deepEq(ctx.sent, ["walk:2:1:1", "say:hi"], "talking does not wait for walking");
  answer[0](); await ctx.flush();
  eq(ctx.sent[2], "opendoor");
  answer[2](); await ctx.flush();
  eq(ctx.sent[3], "walk:2:1:2");
});

test("a silent game server is announced, and the notice goes away with it", () => {
  const ctx = newContext();
  ctx.mountPage(); ctx.loadAll();
  const el = ctx.document.getElementById("server-silent");
  ctx.run("showServerSilence({ net: { silentMs: 1200 } })");
  ok(el.hidden, "a short stall is not worth a notice");
  ctx.run("showServerSilence({ net: { silentMs: 12400 } })");
  ok(!el.hidden);
  ok(/12 s/.test(el.textContent));
  ctx.run("showServerSilence({ net: { silentMs: 0 } })");
  ok(el.hidden);
});
