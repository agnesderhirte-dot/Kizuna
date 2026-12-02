const test=require('node:test');const assert=require('node:assert/strict');
const {loadTs}=require('./load-ts.cjs');
const codecs=()=>loadTs('src/codecs.ts');
const all=['video/VP8','video/rtx','video/VP9','video/H264','video/AV1','video/red','video/ulpfec'];

test('preferred codecs move to the front, helper codecs stay last, unknown keep order',async()=>{
 const {orderCodecs}=await codecs();
 const caps=[{mimeType:'video/VP8',clockRate:90000},{mimeType:'video/rtx',clockRate:90000},{mimeType:'video/H264',clockRate:90000,sdpFmtpLine:'a'},{mimeType:'video/VP9',clockRate:90000},{mimeType:'video/H264',clockRate:90000,sdpFmtpLine:'b'},{mimeType:'video/red',clockRate:90000}];
 const out=orderCodecs(caps,['video/VP9','video/H264']).map(c=>c.mimeType+(c.sdpFmtpLine||''));
 assert.deepEqual(out,['video/VP9','video/H264a','video/H264b','video/VP8','video/rtx','video/red']);
});
test('hardware encoder wins: AV1 when power efficient',async()=>{
 const {chooseVideoOrder}=await codecs();
 const info=async c=>({supported:true,powerEfficient:c.video.contentType==='video/AV1'});
 const order=await chooseVideoOrder({width:2560,height:1440,fps:60,bitrate:12e6},all,info);
 assert.equal(order[0],'video/AV1');assert.equal(order.at(-1),'video/VP8');
});
test('without hardware: 1440p60 prefers light H.264, 1440p30 prefers efficient VP9',async()=>{
 const {chooseVideoOrder}=await codecs();
 const none=async()=>({supported:true,powerEfficient:false});
 assert.equal((await chooseVideoOrder({width:2560,height:1440,fps:60,bitrate:12e6},all,none))[0],'video/H264');
 assert.equal((await chooseVideoOrder({width:2560,height:1440,fps:30,bitrate:8e6},all,none))[0],'video/VP9');
 assert.equal((await chooseVideoOrder({width:1920,height:1080,fps:30,bitrate:4e6},all,undefined))[0],'video/VP9');
});
test('only codecs the device offers are preferred; failing capability queries fall back safely',async()=>{
 const {chooseVideoOrder}=await codecs();
 const order=await chooseVideoOrder({width:1920,height:1080,fps:30,bitrate:4e6},['video/VP8','video/H264'],async()=>{throw Error('unsupported');});
 assert.deepEqual(order,['video/H264','video/VP8']);
});
test('screen uses hardware H.265 when it is the only hardware codec; cameras never get H.265',async()=>{
 const {chooseVideoOrder}=await codecs();
 const withH265=[...all,'video/H265'];
 const onlyH265=async c=>({supported:true,powerEfficient:c.video.contentType==='video/H265'});
 const screen=await chooseVideoOrder({width:2560,height:1440,fps:60,bitrate:18e6},withH265,onlyH265,{allowH265:true});
 assert.equal(screen[0],'video/H265');assert.equal(screen.filter(c=>c==='video/H265').length,1);assert.equal(screen.at(-1),'video/VP8');
 const camera=await chooseVideoOrder({width:1920,height:1080,fps:30,bitrate:4e6},withH265,onlyH265);
 assert.ok(!camera.includes('video/H265'));
 const avOne=async c=>({supported:true,powerEfficient:['video/AV1','video/H265'].includes(c.video.contentType)});
 assert.equal((await chooseVideoOrder({width:2560,height:1440,fps:60,bitrate:18e6},withH265,avOne,{allowH265:true}))[0],'video/AV1');
 assert.equal((await chooseVideoOrder({width:2560,height:1440,fps:60,bitrate:18e6},all,onlyH265,{allowH265:true}))[0],'video/H264');
});
test('each sender picks its own codec from the negotiated list, regardless of the remote order',async()=>{
 const {pickSendCodec}=await codecs();
 // Reihenfolge so, wie die Gegenseite sie auf einer geteilten Leitung festgelegt hat (AV1 zuerst).
 const negotiated=[{mimeType:'video/AV1'},{mimeType:'video/rtx'},{mimeType:'video/VP8'},{mimeType:'video/VP9'},{mimeType:'video/H264',sdpFmtpLine:'x'},{mimeType:'video/H265'},{mimeType:'video/red'}];
 assert.equal(pickSendCodec(negotiated,['video/H265','video/AV1','video/VP9','video/H264','video/VP8'],true).mimeType,'video/H265');
 assert.equal(pickSendCodec(negotiated,['video/H265','video/VP9','video/VP8'],false).mimeType,'video/VP9');
 assert.equal(pickSendCodec(negotiated.filter(c=>c.mimeType!=='video/H265'),['video/H265','video/H264'],true).sdpFmtpLine,'x');
 assert.equal(pickSendCodec([{mimeType:'video/rtx'}],['video/rtx'],true),undefined);
 assert.equal(pickSendCodec([],['video/VP9'],true),undefined);
});
test('voice gets priority and clear bitrate; game/system audio gets music quality',async()=>{
 const {audioEncoding}=await codecs();
 assert.deepEqual(audioEncoding('voice'),{maxBitrate:64000,priority:'high',networkPriority:'high'});
 assert.equal(audioEncoding('screen').maxBitrate,128000);
});
