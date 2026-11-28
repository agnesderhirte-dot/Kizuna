const test=require('node:test');const assert=require('node:assert/strict');
const {parse,analyze,prepare}=require('../desktop/wav.cjs');

function wav({rate=44100,channels=1,bits=16,seconds=1,format=1,signal=(t)=>0.5*Math.sin(2*Math.PI*440*t),silence=0}={}){
 const frames=Math.round(rate*(seconds+2*silence));const bps=bits/8;const out=Buffer.alloc(44+frames*channels*bps);
 out.write('RIFF',0,'ascii');out.writeUInt32LE(out.length-8,4);out.write('WAVEfmt ',8,'ascii');out.writeUInt32LE(16,16);
 out.writeUInt16LE(format,20);out.writeUInt16LE(channels,22);out.writeUInt32LE(rate,24);out.writeUInt32LE(rate*channels*bps,28);out.writeUInt16LE(channels*bps,32);out.writeUInt16LE(bits,34);
 out.write('data',36,'ascii');out.writeUInt32LE(frames*channels*bps,40);
 for(let f=0;f<frames;f++){const t=f/rate;const v=(t<silence||t>silence+seconds)?0:signal(t-silence);for(let c=0;c<channels;c++){const pos=44+(f*channels+c)*bps;if(bits===16)out.writeInt16LE(Math.round(v*32767),pos);else out.writeIntLE(Math.round(v*8388607),pos,3);}}
 return out;
}

test('real 16/24-bit PCM mono/stereo is accepted',()=>{
 assert.equal(parse(wav()).channels,1);assert.equal(parse(wav({channels:2,bits:24,rate:48000})).bits,24);
});
test('renamed MP3, compressed or float WAV and overlong clips are rejected with clear messages',()=>{
 assert.throws(()=>parse(Buffer.concat([Buffer.from('ID3'),Buffer.alloc(100)])),/Keine WAV/);
 assert.throws(()=>parse(wav({format:85})),/unkomprimierte PCM/);
 assert.throws(()=>parse(wav({format:3,bits:32})),/PCM/);
 assert.throws(()=>parse(wav({seconds:31,rate:8000})),/Maximal 30 s/);
 assert.throws(()=>parse(wav({seconds:0.01})),/kürzer/);
});
test('prepare trims silence, normalizes peak to about -1 dBFS and avoids clicks at the edges',()=>{
 const raw=wav({seconds:1,silence:0.5,signal:t=>0.2*Math.sin(2*Math.PI*440*t)});
 const before=parse(raw);const out=prepare(raw);const after=analyze(out);
 assert.ok(before.duration>1.9);assert.ok(after.duration<1.1&&after.duration>0.99,`Dauer ${after.duration}`);
 assert.ok(after.peakDb<=-0.9&&after.peakDb>=-1.2,`Peak ${after.peakDb}`);assert.equal(after.clipped,0);
 const first=out.readInt16LE(44),last=out.readInt16LE(out.length-2);
 assert.ok(Math.abs(first)<50&&Math.abs(last)<50,'Fade-in/-out fehlt');
});
test('clipped input is detected by analysis and silent input is refused',()=>{
 assert.ok(analyze(wav({signal:()=>1})).clipped>0);
 assert.throws(()=>prepare(wav({signal:()=>0})),/stumm/);
});
