const fs=require('node:fs');
const path=require('node:path');

/** Transforms TS with the Oxc transformer that Vite already ships (via rolldown).
 *  Node 26 removed stripTypeScriptTypes({mode:'transform'}) and strip-only mode
 *  rejects parameter properties, which the sources use. */
const {transformSync}=require(require.resolve('rolldown/experimental',{paths:[require.resolve('vite')]}));
function transformTs(src,file='module.ts'){
 const result=transformSync(file,src,{lang:'ts'});
 if(result.errors?.length)throw new Error(`${file}: ${result.errors.map(e=>e.message).join('; ')}`);
 return result.code;
}
const cache=new Map();
function asDataUrl(rel){
 if(cache.has(rel))return cache.get(rel);
 const file=path.join(__dirname,'..',rel);
 let src=fs.readFileSync(file,'utf8');
 // Lokale Wertimporte (z. B. './reactions', './codecs') als Data-URL einbetten; reine Typimporte entfernt der Transformer.
 src=src.replace(/^import\s+(?!type\b)([^;]*?)\s+from\s+'\.\/([A-Za-z0-9_-]+)';/gm,(whole,what,name)=>{
  const dep=path.posix.join(path.posix.dirname(rel.replace(/\\/g,'/')),name+'.ts');
  return fs.existsSync(path.join(__dirname,'..',dep))?`import ${what} from ${JSON.stringify(asDataUrl(dep))};`:whole;
 });
 const url='data:text/javascript;base64,'+Buffer.from(transformTs(src,file)).toString('base64');
 cache.set(rel,url);return url;
}
async function loadTs(rel){return import(asDataUrl(rel));}
module.exports={loadTs,transformTs};
