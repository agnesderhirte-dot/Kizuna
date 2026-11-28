// Echte PCM-WAV prüfen und für das Soundboard aufbereiten.
// - parse: akzeptiert nur unkomprimiertes PCM (16/24 Bit, auch WAVE_FORMAT_EXTENSIBLE/PCM), keine umbenannten MP3s.
// - prepare: Stille am Anfang/Ende kürzen, Spitzenpegel angleichen, kurze Ein-/Ausblendung gegen Knackser,
//   Ausgabe als 16-Bit-PCM in gleicher Abtastrate/Kanalzahl.
const MAX_SECONDS=30;
const PCM_GUID_TAIL='000000001000800000aa00389b71';

function parse(buffer){
 const b=Buffer.isBuffer(buffer)?buffer:Buffer.from(buffer);
 if(b.length<44||b.toString('ascii',0,4)!=='RIFF'||b.toString('ascii',8,12)!=='WAVE')throw Error('Keine WAV-Datei (RIFF/WAVE fehlt).');
 let fmt=null,data=null;
 for(let pos=12;pos+8<=b.length;){
  const id=b.toString('ascii',pos,pos+4),size=b.readUInt32LE(pos+4),body=pos+8;
  if(body+size>b.length&&id!=='data')throw Error('WAV-Datei ist beschädigt (Abschnitt zu lang).');
  if(id==='fmt '){
   if(size<16)throw Error('WAV-Formatangaben fehlen.');
   let format=b.readUInt16LE(body);
   if(format===0xfffe&&size>=40)format=b.toString('hex',body+24,body+40).endsWith(PCM_GUID_TAIL)?b.readUInt16LE(body+24):-1;
   fmt={format,channels:b.readUInt16LE(body+2),sampleRate:b.readUInt32LE(body+4),bits:b.readUInt16LE(body+14)};
  }else if(id==='data'){data={offset:body,length:Math.min(size,b.length-body)};break;}
  pos=body+size+(size&1);
 }
 if(!fmt||!data)throw Error('WAV-Datei enthält keine Audiodaten.');
 if(fmt.format!==1)throw Error('Nur unkomprimierte PCM-WAV-Dateien werden unterstützt (keine komprimierte oder umbenannte Datei).');
 if(![16,24].includes(fmt.bits))throw Error('Nur 16- oder 24-Bit-PCM wird unterstützt.');
 if(fmt.channels<1||fmt.channels>2)throw Error('Nur Mono oder Stereo wird unterstützt.');
 if(fmt.sampleRate<8000||fmt.sampleRate>96000)throw Error('Abtastrate außerhalb von 8–96 kHz.');
 const frameBytes=fmt.channels*fmt.bits/8;const frames=Math.floor(data.length/frameBytes);
 if(frames<fmt.sampleRate*0.05)throw Error('Sound ist kürzer als 50 ms.');
 const duration=frames/fmt.sampleRate;
 if(duration>MAX_SECONDS)throw Error(`Sound ist ${duration.toFixed(0)} s lang. Maximal ${MAX_SECONDS} s.`);
 return {...fmt,dataOffset:data.offset,frames,duration,frameBytes};
}

function samples(b,info){
 const out=new Float32Array(info.frames*info.channels);const step=info.bits/8;
 for(let i=0,pos=info.dataOffset;i<out.length;i++,pos+=step)
  out[i]=info.bits===16?b.readInt16LE(pos)/32768:b.readIntLE(pos,3)/8388608;
 return out;
}
function analyze(buffer){
 const b=Buffer.from(buffer);const info=parse(b);const s=samples(b,info);
 let peak=0,sum=0,clipped=0;for(const v of s){const a=Math.abs(v);if(a>peak)peak=a;sum+=v*v;if(a>=0.999)clipped++;}
 const db=x=>x>0?20*Math.log10(x):-Infinity;
 return {...info,peakDb:db(peak),rmsDb:db(Math.sqrt(sum/s.length)),clipped};
}
function encode16(s,channels,sampleRate){
 const out=Buffer.alloc(44+s.length*2);
 out.write('RIFF',0,'ascii');out.writeUInt32LE(out.length-8,4);out.write('WAVEfmt ',8,'ascii');out.writeUInt32LE(16,16);
 out.writeUInt16LE(1,20);out.writeUInt16LE(channels,22);out.writeUInt32LE(sampleRate,24);out.writeUInt32LE(sampleRate*channels*2,28);
 out.writeUInt16LE(channels*2,32);out.writeUInt16LE(16,34);out.write('data',36,'ascii');out.writeUInt32LE(s.length*2,40);
 for(let i=0;i<s.length;i++){
  // TPDF-Dither beim Herunterrechnen auf 16 Bit
  const d=(Math.random()-Math.random())/32768;
  out.writeInt16LE(Math.max(-32768,Math.min(32767,Math.round((s[i]+d)*32767))),44+i*2);
 }
 return out;
}
/** Stille kürzen, auf Ziel-Spitzenpegel normalisieren, 8 ms Fades. */
function prepare(buffer,{peakDb=-1,silenceDb=-48,padMs=30,fadeMs=8}={}){
 const b=Buffer.from(buffer);const info=parse(b);const s=samples(b,info);const ch=info.channels;
 const threshold=10**(silenceDb/20);
 const loud=f=>{for(let c=0;c<ch;c++)if(Math.abs(s[f*ch+c])>threshold)return true;return false;};
 let start=0,end=info.frames-1;while(start<end&&!loud(start))start++;while(end>start&&!loud(end))end--;
 const pad=Math.round(info.sampleRate*padMs/1000);start=Math.max(0,start-pad);end=Math.min(info.frames-1,end+pad);
 const frames=end-start+1;const out=new Float32Array(frames*ch);
 let peak=0;for(let i=0;i<out.length;i++){out[i]=s[start*ch+i];peak=Math.max(peak,Math.abs(out[i]));}
 if(peak<1e-4)throw Error('Sound ist praktisch stumm.');
 const gain=10**(peakDb/20)/peak;const fade=Math.max(1,Math.round(info.sampleRate*fadeMs/1000));
 for(let f=0;f<frames;f++){const env=Math.min(1,f/fade,(frames-1-f)/fade);for(let c=0;c<ch;c++)out[f*ch+c]*=gain*env;}
 return encode16(out,ch,info.sampleRate);
}
module.exports={parse,analyze,prepare,MAX_SECONDS};
