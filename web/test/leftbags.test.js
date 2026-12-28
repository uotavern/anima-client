// Bags the player has walked away from (ClassicUO CloseBank / CloseRangedGumps).
const { newContext } = require("./harness.js");
const { test, eq, deepEq } = require("./run.js");

function setup() {
  const ctx = newContext(); ctx.mountPage(); ctx.loadAll();
  ctx.run(`sendInput = () => {}; containerSfx = () => {};
    __s = { player: { serial: 1, x: 10, y: 10, dir: 0, equip: [{ serial: 20, layer: 21 }, { serial: 29, layer: 29 }] },
      mobiles: [], items: [{ serial: 40, g: 0x2006, x: 11, y: 10 }],
      contItems: [{ serial: 20, cont: 1, g: 1 }, { serial: 29, cont: 1, g: 1 }, { serial: 30, cont: 29, g: 1 }, { serial: 41, cont: 40, g: 1 }],
      contGumps: { 20: 60, 29: 74, 30: 61, 40: 9, 41: 61 } };
    scene = __s; for (const n of [20, 29, 30, 40, 41]) openContainer(n);
    __open = () => [...dialogWindows("containers").keys()].sort((a, b) => a - b);
    __at = (o) => { Object.assign(__s.player, o); closeLeftContainers(__s); return __open(); };`);
  return ctx;
}

test("the bank shuts at the first step, a corpse past three tiles, the pack never", () => {
  const ctx = setup(), at = (o) => { ctx.set("__o", o); return ctx.run("__at(__o)"); };
  deepEq(at({}), [20, 29, 30, 40, 41], "standing still keeps all");
  deepEq(at({ x: 9 }), [20, 40, 41], "the bank and the pouch in it");
  deepEq(at({ x: 8 }), [20, 40, 41], "three tiles off is still in reach");
  deepEq(at({ x: 7 }), [20], "the corpse and the bag on it");
});

test("a bag opened from afar stays until the player moves, and one that is gone shuts", () => {
  const ctx = setup();
  ctx.run("__s.items[0].x = 30");
  eq(ctx.run("__at({}).includes(40)"), true);
  ctx.run("delete __s.contGumps[40]");
  eq(ctx.run("__at({}).includes(40)"), false);
});
