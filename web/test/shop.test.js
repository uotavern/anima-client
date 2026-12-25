const { newContext } = require("./harness.js");
const { test, ok, eq } = require("./run.js");

function shop(scene) {
  const ctx = newContext(); ctx.mountPage(); ctx.loadAll();
  ctx.sent = []; ctx.set("sendInput", (s) => { ctx.sent.push(s); });
  ctx.set("__scene", { player: { serial: 1, gold: 20 }, items: [], mobiles: [], ...scene });
  const sync = () => ctx.run('scene = __scene; syncDialogFamily(dialogFamily("shop"), scene)');
  sync(); ctx.setNow(10000);
  const row = (serial) => ctx.document.querySelector(`.shop-row[data-serial="${serial}"]`);
  return { ctx, sync, row, qty: (s) => row(s).querySelector(".shop-qty"), step: (s, i, init) => ctx.fire(row(s).querySelectorAll(".shop-step")[i], "click", { bubbles: true, ...init }),
    find: (sel) => ctx.document.querySelector(sel) };
}
const buying = () => ({
  contItems: [{ cont: 7, serial: 102, g: 2, amount: 3, x: 2, hue: 33 }],
  shop: { buy: { vendor: 57, cont: 7, prices: [{ price: 7, name: "a bottle of ale", serial: 101, graphic: 1, amount: 20 },
    { price: 2, name: "arrow", serial: 102, graphic: 2, amount: 3 }] }, sell: null },
});

test("several wares go to the vendor as one purchase, within the stock", () => {
  const { ctx, row, qty, step, find } = shop(buying());
  ok(find(".shop-accept").disabled, "nothing picked");
  step(101, 1); step(101, 1); step(101, 0); step(102, 1, { shiftKey: true });
  eq(qty(101).value, "1"); eq(qty(102).value, "3", "Shift takes all");
  eq(find(".shop-total").textContent, "Total 13gp · you have 20gp");
  qty(101).value = "21"; ctx.fire(qty(101), "input", { bubbles: true });
  eq(qty(101).value, "20"); ok(find(".shop-total").classList.contains("short"));
  ctx.fire(qty(101), "keydown", { code: "Enter", bubbles: true });
  eq(ctx.sent.join(), "buy:57:101x20,102x3");
  find(".shop-accept").click(); eq(ctx.sent.length, 1, "a second press does not buy twice");
  find(".shop-clear").click(); eq(qty(101).value, "0"); ok(!row(101).classList.contains("picked"));
});

test("picks survive a sort and follow the stock", () => {
  const { ctx, sync, qty, step, find } = shop(buying());
  step(102, 1, { shiftKey: true });
  ctx.document.querySelector('.shop-sortk[data-k="price"]').click(); eq(qty(102).value, "3");
  ctx.run("__scene.shop.buy.prices[1].amount = 2"); sync();
  eq(qty(102).value, "2");
});

test("closing the shop lets it open again", () => {
  const { ctx, sync, find } = shop(buying());
  find("#shop-win .gump-close").click(); eq(ctx.sent.join(), "buy:0:", "the client forgets the list");
  ctx.run("__kept = __scene.shop; __scene.shop = null"); sync(); ok(!find("#shop-win"));
  ctx.run("__scene.shop = __kept"); sync(); ok(find("#shop-win"));
});

test("selling offers what the vendor wants and sends it together", () => {
  const { ctx, step, find } = shop({ contItems: [], shop: { buy: null, sell: { vendor: 57, items: [{ serial: 5, g: 1, amount: 4, price: 3, name: "dagger" }, { serial: 6, g: 1, amount: 1, price: 9, name: "bow" }] } } });
  step(5, 1, { shiftKey: true }); step(6, 1); find(".shop-accept").click();
  eq(ctx.sent.join(), "sell:57:5x4,6x1");
});

test("each price keeps its own item, whatever the container listing holds", () => {
  const { row } = shop(buying());
  eq(row(101).querySelector(".shop-name").textContent, "a bottle of ale"); eq(row(101).dataset.price, "7");
  eq(row(102).querySelector(".shop-name").textContent, "arrow");
  ok(row(102).querySelector("img").getAttribute("src").includes("art/static/2.png?hue=33"));
});
