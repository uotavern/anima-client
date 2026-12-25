const { newContext } = require('./harness.js');
const { test, eq, ok, deepEq } = require('./run.js');
function setup(elements) {
  const ctx = newContext(); ctx.mountPage(); ctx.loadAll();
  ctx.run(`__win = buildGumpWindow(${JSON.stringify({serial:123,gumpId:9,w:500,h:300,elements})});`);
  return ctx;
}
const button = (extra={}) => ({t:'button',x:25,y:80,id:1,pageflag:1,page:1,...extra});
const label = (extra={}) => ({t:'text',x:60,y:80,s:'Accept',page:1,...extra});
test('gump reply names use sanitized visible labels with stable references', () => {
  const ctx=setup([button(),label({s:'<b>Accept</b>'})]);
  const btn=ctx.run('__win.nodes[0]'), text=ctx.run('__win.nodes[1]');
  eq(btn.getAttribute('aria-labelledby'),text.id);
  eq(text.textContent,'Accept');
  eq(btn.getAttribute('aria-label'),'Reply 1');
});
test('ambiguous, distant and cross-page labels retain neutral reply names', () => {
  for(const elements of [[button(),label(),label({s:'Decline'})], [button(),label({page:2})], [button(),label({x:200})], [button(),button({x:27,id:2}),label()]]) {
    const ctx=setup(elements);
    eq(ctx.run('__win.nodes[0].getAttribute("aria-labelledby")'),null);
  }
});
test('item-art controls are native buttons and page navigation stays local', () => {
  const ctx=setup([{t:'btnart',x:25,y:80,id:9,pf:0,param:2,page:1,art:1},label({s:'Next'}),label({page:2,s:'Second page'})]);
  const btn=ctx.run('__win.nodes[0]');
  eq(btn.tagName,'BUTTON'); eq(btn.type,'button');
  eq(btn.getAttribute('aria-label'),'Go to page 2');
  btn.click(); eq(ctx.run('__win.page'),2);
  eq(ctx.run('__win.nodes[0].style.display'),'none');
  eq(ctx.run('__win.nodes[2].style.display'),'');
});
test('labels in separate open gumps have unique ids', () => {
  const ctx=setup([button(),label()]);
  ctx.run(`__other = buildGumpWindow(${JSON.stringify({serial:124,gumpId:9,elements:[button(),label()]})})`);
  ok(ctx.run('__win.nodes[1].id !== __other.nodes[1].id'));
});
test('named item-art reply keeps exact server response identity', () => {
  const ctx=setup([{t:'btnart',x:25,y:80,id:21,pf:1,page:1,art:1},label({s:'Quick preparation'})]);
  const sent=[];
  ctx.setFetch((url, init) => { if(String(url)==='/input') sent.push(String(init.body)); return {}; });
  ctx.run('__win.nodes[0].click()');
  eq(sent.length,1);
  ok(sent[0].includes('gump:123:9:21'));
});
test('a list button is named by the box that ends where it starts', () => {
  const row=(y,id,s)=>[label({x:10,y,w:180,s}),button({x:190,y,id})];
  const ctx=setup([...row(20,1,'Ban'),...row(41,2,'Decorate')]);
  for(const i of [1,3]) eq(ctx.run(`__win.nodes[${i}]`).getAttribute('aria-labelledby'),ctx.run(`__win.nodes[${i-1}]`).id);
  eq(setup([label({x:10,w:100}),button({x:190})]).run('__win.nodes[1].getAttribute("aria-labelledby")'),null);
});
test('html boxes wrap and scroll, one-line text still runs on', () => {
  const html = (extra) => ({t:'text',x:50,y:55,w:300,h:140,s:'Do you wish to try?',page:0,...extra});
  const ctx=setup([html(),html({h:20}),html({h:30,sb:1,bg:1,c:'#ff0000'}),label({w:81})]);
  const node=(i)=>ctx.run(`__win.nodes[${i}]`), has=(i,c)=>node(i).classList.contains(c);
  ok(has(0,'dlg-html')&&has(0,'dlg-scroll')); eq(node(0).style.height,'140px');
  ok(has(1,'dlg-html')&&!has(1,'dlg-scroll')); eq(node(1).style.height,'12.5px','no half line below the first');
  ok(node(2).querySelector('.dlg-html-bg').classList.contains('dlg-scroll'));
  ok(has(2,'dlg-panel'),'on a panel of its own'); eq(node(2).style.color,'#ff0000');
  ok(!has(3,'dlg-html')&&has(3,'dlg-text-crop'));
});
test('words keep the server\'s color on its art and are lifted on our window', () => {
  const html = (extra) => ({t:'text',x:120,y:40,w:90,h:20,s:'Hi <basefont color=#000080>you',page:0,...extra});
  const seen=(ctx,i)=>{const n=ctx.run(`__win.nodes[${i}]`);return [n.style.color,n.querySelector('[data-gc]').style.color]};
  const panel=setup([{t:'bg',x:100,y:10,w:300,h:200,g:5054,page:0},html(),html({x:500})]);
  eq(panel.run('__win.nodes[0].children.length'),9);
  deepEq(seen(panel,1),['black','#000080']);
  ok(seen(panel,2)[1]!=='#000080'&&seen(panel,2)[0]==='','beside the panel');
  eq(panel.run('__win.nodes[0].style.left'),'0px','no empty strip before the first element');
  // A picture counts once its size is known.
  const book=setup([{t:'pic',x:100,y:10,g:2200,page:0},html()]);
  eq(seen(book,1)[0],'');
  book.run(`(()=>{const e=__win.els[0].element;e.pw=400;e.ph=220;paintGumpText(__win);})()`);
  deepEq(seen(book,1),['black','#000080']);
});
test('text colors meant for parchment stay readable on a dark window', () => {
  const ctx=setup([]), lift=(c)=>ctx.run(`gumpReadableColor(${JSON.stringify(c)})`);
  eq(lift('#ffffff'),'#ffffff'); eq(lift('black'),null); eq(lift(null),null);
  const navy=lift('#000080'); ok(navy!=='#000080'&&parseInt(navy.slice(5),16)>parseInt(navy.slice(1,3),16),navy);
});

test("a dialog is as wide as what shows, not as its emptiest text box", () => {
  const ctx = newContext(); ctx.mountPage(); ctx.loadAll();
  ctx.set("__g", { serial: 1, gumpId: 77, w: 520, h: 300, elements: [
    { t: "text", x: 5, y: 2, w: 50, s: "", page: 0 },
    { t: "tiled", x: 10, y: 100, w: 400, h: 150, g: 2624, page: 0 },
    { t: "text", x: 200, y: 110, w: 320, h: 20, s: "<b>SECURITY</b>", page: 0 }] });
  ctx.run("__w = buildGumpWindow(__g)");
  eq(ctx.run("__w.canvas.style.width"), "400px");
  eq(ctx.run("__w.canvas.style.height"), "200px");
});
