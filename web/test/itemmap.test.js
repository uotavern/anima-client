const { newContext } = require("./harness.js");
const { test, ok, eq, deepEq } = require("./run.js");

function setup(map) {
  const ctx = newContext(); ctx.mountPage(); ctx.loadAll();
  ctx.sent = []; ctx.set("__send", (c) => ctx.sent.push(c)); ctx.run("sendInput = __send");
  ctx.set("__m", { serial: 7, openSeq: 1, gumpArt: 5021, facet: 1, w: 300, h: 200, editable: false,
    bounds: { minX: 10, minY: 20, maxX: 310, maxY: 220 }, pins: [[5, 6], [50, 60]], ...map });
  ctx.run("scene = { maps: [__m] }; syncDialogs(scene)");
  return ctx;
}

test("a map item shows its own part of the world, with the pins joined in order", () => {
  const ctx = setup(), q = (s) => ctx.document.querySelector(".map-win " + s);
  eq(q(".map-bg").getAttribute("src"), "itemmap.png?facet=1&x1=10&y1=20&x2=310&y2=220&w=300&h=200");
  eq(q("polyline").getAttribute("points"), "5,6 50,60");
  deepEq([...ctx.document.querySelectorAll(".map-pin")].map((p) => [p.style.left, p.textContent]), [["5px", "1"], ["50px", "2"]]);
});

test("plotting is asked of the server, and shown when it agrees", () => {
  const ctx = setup(), panel = () => ctx.document.querySelector(".map-panel");
  ctx.document.querySelector(".map-edit").click();
  deepEq(ctx.sent, ["mapedit:7"]);
  ok(!panel().classList.contains("editing"));
  ctx.run("scene = { maps: [{ ...__m, editable: true }] }; syncDialogs(scene)");
  ok(panel().classList.contains("editing"));
});
