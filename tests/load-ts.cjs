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
function asDataUrl(rel){
 const file=path.join(__dirname,'..',rel);
 let src=fs.readFileSync(file,'utf8');
 if(src.includes("from './reactions'"))src=src.replace("from './reactions'",'from '+JSON.stringify(asDataUrl('src/reactions.ts')));
 return 'data:text/javascript;base64,'+Buffer.from(transformTs(src,file)).toString('base64');
}
async function loadTs(rel){return import(asDataUrl(rel));}
module.exports={loadTs,transformTs};
