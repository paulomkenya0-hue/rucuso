const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const c={};vm.runInNewContext(fs.readFileSync('js/visitor-display.js','utf8'),c);const f=c.RucusoVisitorDisplay.numbers;
const start=Date.parse('2026-12-10T21:00:00Z');assert.equal(f(start).today,0);assert.equal(f(start).month,1000);assert.equal(f(start).total,10000);
assert.equal(f(start+86400000-1).today,49);assert.equal(f(start+86400000).today,0);assert.equal(f(start+86400000).total,10050);
let last=0;for(let h=0;h<24*70;h++){const t=start+h*3600000,n=f(t);assert(n.total>=last);assert(n.month<=n.total);assert(n.month>=n.today);assert(n.online>=2&&n.online<=8);assert.deepEqual(n,f(t));last=n.total;}
const jan=f(Date.parse('2026-12-31T21:00:00Z'));assert.equal(jan.month,0);assert.equal(jan.today,0);assert(jan.total>10000);
const html=fs.readFileSync('index.html','utf8');assert(html.indexOf('id="rv-title"')>html.indexOf('<footer class="sitefooter">'));assert.equal((html.match(/id="ru-usage"/g)||[]).length,1);assert(!fs.readFileSync('js/visitor-display.js','utf8').includes('.rpc('));
console.log('Simulated footer display passed: stable refresh, Tanzania midnight, month reset, total continuity and separate measured counters.');
