const { newContext } = require("./harness.js");
const { test, ok, eq, deepEq } = require("./run.js");

function setup(book) {
  const ctx = newContext(); ctx.mountPage(); ctx.loadAll();
  ctx.run("__sent = []; sendInput = (c) => { __sent.push(c); }; playSfx = () => {};");
  ctx.set("__book", { serial: 5, openSeq: 1, title: "Log", author: "Me", writable: true, pageCount: 4, pages: [["one"], [], [], []], ...book });
  ctx.run("scene = { book: __book }; syncDialogs(scene)");
  return ctx;
}
const sync = (ctx, over) => { ctx.set("__o", over); ctx.run("scene = { book: Object.assign({}, scene.book, __o) }; syncDialogs(scene)"); };
const type = (ctx, side, text) => { ctx.set("__t", text); ctx.run(`(() => { const e = bookWin.sides[${side}].text; e.value = __t; e.selectionStart = __t.length; for (const s of bookWin.sides) s.text.setSelectionRange = () => {}; bookTyped(bookWin, ${side}); })()`); };
const page = (ctx, side) => ctx.run(`bookWin.sides[${side}].text.value`);
const sent = (ctx) => JSON.parse(ctx.run("JSON.stringify(__sent)"));

test("a closed book opens again when the server opens it again, and not before", () => {
  const ctx = setup();
  ok(ctx.run("!!bookWin"));
  ctx.run("closeBook()"); sync(ctx, {});
  ok(ctx.run("!bookWin"), "the book still in the scene is not a new opening");
  sync(ctx, { openSeq: 2 });
  ok(ctx.run("!!bookWin"));
});

test("what was written stays on its page, and is sent once", () => {
  const ctx = setup();
  type(ctx, 1, "mine|yours\nsecond");
  ctx.run("turnBook(bookWin, 1); turnBook(bookWin, 0)");
  eq(page(ctx, 1), "mine|yours\nsecond");
  ctx.run("closeBook()");
  deepEq(sent(ctx), ["bookpage:5:1:mine\u0001yours|second"]);
});

test("text past the eighth line goes on to the next page", () => {
  const ctx = setup({ pages: [[], ["old"], [], []] });
  type(ctx, 1, "1\n2\n3\n4\n5\n6\n7\n8\n9");
  eq(ctx.run("bookWin.spread"), 1, "the book turns with the writer");
  eq(page(ctx, 0), "9\nold");
  ctx.run("closeBook()");
  deepEq(sent(ctx).filter((s) => s.startsWith("bookpage")), ["bookpage:5:1:1|2|3|4|5|6|7|8", "bookpage:5:2:9|old"]);
});

test("a full book takes no more, and a long line is broken at a space", () => {
  const ctx = setup({ pageCount: 1, pages: [["1", "2", "3", "4", "5", "6", "7", "8"]] });
  type(ctx, 1, "1\n2\n3\n4\n5\n6\n7\n8\n9");
  eq(page(ctx, 1), "1\n2\n3\n4\n5\n6\n7\n8");
  ctx.run("closeBook()"); deepEq(sent(ctx).filter((s) => s.startsWith("bookpage")), []);
  const lines = JSON.parse(ctx.run('JSON.stringify(bookLines("the quick brown fox jumps over the lazy dog"))'));   // 26 characters fit
  deepEq(lines, ["the quick brown fox jumps", "over the lazy dog"]);
  deepEq(JSON.parse(ctx.run('JSON.stringify(bookLines("x".repeat(30)).map((l) => l.length))')), [26, 4]);
});

test("a board shows another player's subject as text, and opens again", () => {
  const ctx = newContext(); ctx.mountPage(); ctx.loadAll();
  ctx.run("sendInput = () => {}");
  const board = (openSeq) => { ctx.set("__b", { serial: 9, openSeq, name: "Board", message: null, summaries: [{ serial: 1, parent: 0, poster: "<b>P</b>", subject: "<img src=x>", datetime: "" }] }); ctx.run("scene = { bboard: __b }; syncDialogs(scene)"); };
  board(1);
  ok(!ctx.document.querySelector(".bb-row img")); ok(!ctx.document.querySelector(".bb-row b"));
  ctx.run("closeBBoard()"); board(1);
  ok(!ctx.document.querySelector(".bboard-win"));
  board(2);
  ok(ctx.document.querySelector(".bboard-win"));
});

test("a post stays in the boxes until the board shows it", () => {
  const ctx = newContext(); ctx.mountPage(); ctx.loadAll();
  ctx.run("__sent = []; sendInput = (c) => { __sent.push(c); }");
  const board = (summaries) => { ctx.set("__b", { serial: 9, openSeq: 1, name: "Board", message: null, summaries }); ctx.run("scene = { bboard: __b }; syncDialogs(scene)"); };
  const old = { serial: 1, parent: 0, poster: "P", subject: "Ship", datetime: "" };
  board([old]);
  ctx.run('document.querySelector(".bb-subject").value = "Ship"; document.querySelector(".bb-lines").value = "a|b"; document.querySelector(".bb-post").click()');
  ok(sent(ctx).includes("bbpost:9:0:Ship|a\u0001b"));
  const box = () => ctx.run('document.querySelector(".bb-lines").value');
  board([{ ...old, datetime: "x" }]); eq(box(), "a|b", "refused, or not there yet");
  board([old, { ...old, serial: 2 }]); eq(box(), "");
});
