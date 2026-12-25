const { newContext } = require("./harness.js");
const { test, ok, eq, deepEq } = require("./run.js");

function setup() {
  const ctx = newContext(); ctx.mountPage(); ctx.loadAll();
  ctx.run('__got = []; __ask = (q, o) => askPlayer(q, o).then((r) => __got.push(r))');
  return ctx;
}
const got = (ctx) => JSON.parse(ctx.run("JSON.stringify(__got)"));

test("a question answers true, or null when the player backs out", async () => {
  const ctx = setup();
  for (const [cls, want] of [[".ask-ok", true], [".ask-cancel", null], [".gump-close", null]]) {
    ctx.run('__got = []; __ask("Log out?", { ok: "Log out" })');
    ok(!ctx.document.querySelector(".ask-win .prompt-input"));
    ctx.document.querySelector(".ask-win " + cls).click(); await ctx.flush();
    deepEq(got(ctx), [want], cls);
  }
});

test("a second question takes the place of the first, which counts as cancelled", async () => {
  const ctx = setup();
  ctx.run('__ask("One", { value: "a" }); __ask("Two <b>", { value: "b" })'); await ctx.flush();
  deepEq(got(ctx), [null]);
  eq(ctx.document.querySelectorAll(".ask-win").length, 1);
  eq(ctx.document.querySelector(".ask-text").textContent, "Two <b>");
  ctx.document.querySelector(".ask-ok").click(); await ctx.flush();
  deepEq(got(ctx), [null, "b"]);
});

test("nothing in play stops the page with a browser prompt", () => {
  const fs = require("fs"), path = require("path"), dir = path.join(__dirname, "../js");
  for (const f of fs.readdirSync(dir).filter((f) => !f.startsWith("04-"))) {
    ok(!/window\.(prompt|confirm|alert)\(/.test(fs.readFileSync(path.join(dir, f), "utf8")), f);
  }
});
