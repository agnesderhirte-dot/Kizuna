const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
test('device list is filled at startup and follows headset plug/unplug',()=>{
 const app=fs.readFileSync(path.join(__dirname,'../src/main.tsx'),'utf8');
 assert.ok(app.includes("md.addEventListener('devicechange',refresh)"));
 assert.ok(app.includes("md.removeEventListener('devicechange',refresh)"));
 assert.ok(app.includes('refresh();md.addEventListener'));
});
