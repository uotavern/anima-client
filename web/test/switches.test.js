// The server's art on dialog switches, and the hover tooltip's text and place.
const { newContext } = require("./harness.js");
const { test, ok, eq } = require("./run.js");

function page() { const ctx = newContext(); ctx.mountPage(); ctx.loadAll(); return ctx; }

test("a dialog switch wears the server's art for both states and stays a real control", () => {
  const ctx = page();
  ctx.run(`scene = { gumps: [{ serial: 9, gumpId: 1, x: 0, y: 0, w: 100, h: 100, elements: [
    { t: "radio", x: 1, y: 1, id: 4, on: 1, g: 0, page: 0, up: 208, dn: 209 },
    { t: "check", x: 1, y: 30, id: 5, on: 0, page: 0, up: 0, dn: 0 }] }] }; syncDialogs(scene)`);
  const all = [...ctx.document.querySelectorAll(".dialog-win input[data-swid]")];
  eq(all.length, 2);
  const [radio, plain] = all.map((i) => i.parentNode);
  ok(radio.classList.contains("dlg-switch"));
  ok(radio.querySelector(".sw-off").src.endsWith("gump/208.png"));
  ok(radio.querySelector(".sw-on").src.endsWith("gump/209.png"));
  ok(all[0].checked);
  ok(!plain.classList.contains("dlg-switch"), "no art sent: the browser's own control");
});

test("markup in a property line is drawn, not printed, and cannot add elements of its own", () => {
  const ctx = page(), tip = ctx.document.getElementById("tip");
  ctx.run(`showTipLines(["katana", '<br>Seller:<br>"sharp"', '<img src=x>5 < 6'])`);
  ok(!tip.textContent.includes("<br>"));
  ok(tip.textContent.includes("sharp"));
  ok(tip.textContent.includes("5 < 6"));
  eq(tip.querySelectorAll("img").length, 0);
});

test("a tooltip that opens late is beside the resting pointer, and never off the screen", () => {
  const ctx = page(), tip = ctx.document.getElementById("tip");
  ctx.run("hideTip(); placeTip(100, 50); showTip('dagger')");
  eq(tip.style.left, "114px"); eq(tip.style.top, "60px");
  ctx.run("placeTip(innerWidth, innerHeight)");
  ok(parseFloat(tip.style.left) <= ctx.run("innerWidth") - 4);
});
