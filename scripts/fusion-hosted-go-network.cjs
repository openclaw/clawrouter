const fs=require('fs'),cp=require('child_process'),assert=require('assert');
const status=Object.fromEntries(fs.readFileSync('/proc/self/status','utf8').split('\n').filter(x=>x.includes(':')).map(x=>[x.split(':')[0],x.split(':').slice(1).join(':').trim()]));
assert.equal(process.getuid(),Number(process.env.FIXTURE_UID));assert.equal(process.getgid(),Number(process.env.FIXTURE_GID));assert.equal(status.Groups,'');
for(const k of ['CapInh','CapPrm','CapEff','CapBnd','CapAmb'])assert(/^0+$/.test(status[k]),k);assert.equal(status.NoNewPrivs,'1');
const ip=(...args)=>JSON.parse(cp.execFileSync('ip',['-j',...args],{encoding:'utf8'}));
const links=ip('link','show');assert.deepEqual(links.map(x=>x.ifname).sort(),['dummy0','lo']);
const addr=ip('addr','show','dev','dummy0');assert(addr[0].flags.includes('UP'));assert(addr[0].addr_info.some(x=>x.family==='inet'&&x.local==='192.0.2.1'&&x.prefixlen===32));
for(const family of ['-4','-6']){const routes=ip(family,'route','show','table','all');assert(!routes.some(x=>x.dst==='default'));assert(routes.every(x=>['lo','dummy0'].includes(x.dev)));}
console.error(JSON.stringify({uid:process.getuid(),gid:process.getgid(),capabilitiesCleared:true,noNewPrivileges:true,links:links.map(x=>x.ifname),address:'192.0.2.1/32',defaultRoutes:0}));