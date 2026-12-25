const { newContext } = require("./harness.js");
const { test, ok, eq } = require("./run.js");

function fixture() {
  const ctx = newContext(); ctx.mountPage();
  // Order matters here, so give the window its two phases around the document's.
  ctx.document.documentElement.__eventParent = ctx.document;
  const phases = { true: [], false: [] };
  ctx.window.addEventListener = (type, fn, capture) => phases[!!(capture && capture.capture !== false)].push([type, fn]);
  ctx.loadAll();
  const send = (target, type, init) => {
    const ev = ctx.event(type, { bubbles: true, ...init }); ev.target = target;
    const run = (list) => { for (const [t, fn] of list) if (t === type) fn.call(ctx.window, ev); };
    run(phases.true); if (!ev.propagationStopped) target.dispatchEvent(ev); if (!ev.propagationStopped) run(phases.false);
    return ev;
  };
  ctx.set("app", { canvas: ctx.document.createElement("canvas") });
  ctx.run('setupInput(); scene = { player: { serial: 1 }, items: [], mobiles: [] }');
  // The page's stylesheet hides these until they get `.on`; here styles are inline only.
  for (const el of ctx.document.querySelectorAll(".gump-win, #worldmap")) el.style.display = "none";
  ctx.sent = []; ctx.set("sendInput", (s) => { ctx.sent.push(s); });
  const el = (id) => ctx.document.getElementById(id);
  const show = (id) => { el(id).style.display = ""; ctx.set("__w", el(id)); ctx.run("bringToFront(__w)"); };
  const key = (code, target, extra) => send(target || ctx.document.body, "keydown", { code, ...extra });
  const press = (target) => { send(target, "mousedown", { button: 0 }); target.focus(); send(target, "click"); };
  return { ctx, el, show, key, press, send, active: () => ctx.document.activeElement };
}

test("a button or checkbox pressed with the mouse gives the keys back to the game", () => {
  const { ctx, el, press, send, key, active } = fixture();
  const button = ctx.document.createElement("button"), box = ctx.document.createElement("input"), text = ctx.document.createElement("input");
  box.type = "checkbox"; box.setAttribute("type", "checkbox"); text.setAttribute("type", "text");
  for (const n of [button, box, text]) el("options").appendChild(n);
  press(button); eq(active(), ctx.document.body);
  press(box); eq(active(), ctx.document.body);
  press(text); eq(active(), text, "a text field keeps the focus");
  text.blur(); button.focus(); key("Enter", button); send(button, "click");
  eq(active(), button, "pressed from the keyboard it stays, so Tab goes on from there");
});

test("Esc cancels the target cursor first, then closes the front panel", () => {
  const { ctx, el, show, key } = fixture();
  const closed = [];
  for (const id of ["skills", "party"]) { show(id); el(id).querySelector(".gump-close").addEventListener("click", () => { closed.push(id); el(id).style.display = "none"; }); }
  show("skills");                                  // brought to the front last
  show("statusbar");                               // never closed from the game
  ctx.run("scene.target = { active: 1, flag: 0 }; targetUIHidden = false");
  key("Escape"); ok(ctx.sent.includes("targetcancel")); eq(closed.join(), "");
  ctx.run("scene.target = null");
  key("Escape"); eq(closed.join(), "skills");
  key("Escape"); eq(closed.join(), "skills,party");
  key("Escape"); eq(el("statusbar").style.display, "");
});

test("F6 goes through the windows, Tab stays inside one and Esc closes it", () => {
  const { ctx, el, show, key, active } = fixture();
  show("skills"); show("statusbar");
  key("F6"); eq(active(), el("statusbar"), "the front one first");
  eq(active().getAttribute("role"), "dialog"); ok(active().getAttribute("aria-label"));
  key("F6", active()); eq(active(), el("skills"));
  key("F6", active()); eq(active(), el("statusbar"));
  ctx.document.querySelectorAll(".gump-close").forEach((c) => { c.style.cursor = "pointer"; });
  el("statusbar").appendChild(ctx.document.createElement("button"));
  const first = active(); key("Tab", first); ok(active() !== first && first.contains(active()));
  ok(!active().matches(".gump-close"), "the first Tab does not land on the close button");
  key("Tab", active(), { shiftKey: true }); ok(active().matches(".gump-close"), "and it goes round");
  eq(ctx.sent.length, 0, "no war mode from inside a window");
  key("F6", active(), { shiftKey: true }); eq(active(), ctx.document.body); eq(el("statusbar").style.display, "");
  let closed = 0; el("statusbar").querySelector(".gump-close").addEventListener("click", () => closed++);
  key("F6"); key("Escape", active()); eq(closed, 1); eq(active(), ctx.document.body);
});

test("rows with a hand cursor can be reached and pressed, and a redraw keeps the place", () => {
  const { ctx, el, show, key, send, active } = fixture();
  show("skills"); const list = ctx.document.createElement("div"); el("skills").appendChild(list);
  const presses = [];
  const draw = () => { list.innerHTML = '<div style="cursor:pointer" data-n="1"></div><div style="cursor:pointer" data-n="2"></div>';
    for (const r of list.children) r.addEventListener("click", () => { presses.push(r.dataset.n); draw(); }); };
  draw(); key("F6");
  const row = list.children[1]; eq(row.tabIndex, 0); eq(row.getAttribute("role"), "button");
  row.click = () => send(row, "click");               // as a browser does, through the window first
  row.focus(); key("Space", row); eq(presses.join(), "2"); eq(ctx.sent.length, 0, "Space did not attack");
  ctx.document.activeElement = ctx.document.body;     // the removed row took the focus with it
  ctx.clock.advance(1); eq(active(), list.children[1]);
});

test("Esc in a text field leaves the field and keeps the window", () => {
  const { ctx, el, show, key, active } = fixture();
  show("statusbar"); const text = ctx.document.createElement("textarea"); el("statusbar").appendChild(text);
  let closed = 0; el("statusbar").querySelector(".gump-close").addEventListener("click", () => closed++);
  text.focus(); key("Escape", text); eq(closed, 0); eq(active(), el("statusbar"));
});

test("a macro on F6 wins over the window key", () => {
  const { ctx, el, show, key, active } = fixture();
  show("skills"); ctx.run("macroFor = () => ({ id: 1, steps: [] }); runMacro = () => { __ran = true; }"); ctx.set("__ran", false);
  key("F6"); eq(active() === el("skills"), false); eq(ctx.get("__ran"), true);
});

test("an item on a shard without property lists is named after its tile", () => {
  const { ctx } = fixture();
  ctx.run('scene.contItems = [{ serial: 77, g: 3821, amount: 1000 }]; scene.mobiles = [{ serial: 5, name: "a horse" }]; settings.tooltips = true; settings.tipDelay = 0');
  ctx.run('staticNameCache.set(3821, "gold coin"); hoverEntity(77)');
  eq(ctx.document.getElementById("tip").textContent, "1000 gold coin");
  ctx.run("hoverEntity(5)"); eq(ctx.document.getElementById("tip").textContent, "a horse");
  ctx.run('scene.opl = { 5: ["Shadow", "tame"] }; refreshTip()'); eq(ctx.document.getElementById("tip").textContent, "Shadowtame");
});

test("a panel opens in front of the windows already up", () => {
  const { ctx, el, show } = fixture();
  ctx.setFetch(() => ({}));
  for (const [id, open] of [["options", "toggleOptions()"], ["paperdoll", "togglePaperdoll()"], ["skills", "toggleSkills()"],
    ["spellbook", "toggleSpellbook()"], ["party", "toggleParty()"], ["ignorelist", "toggleIgnoreList()"]]) {
    show("statusbar"); ctx.run(open);
    eq(ctx.document.body.children.at(-1) === el(id), true, id);
  }
});
