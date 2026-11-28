// Veröffentlicht release/KIZUNA-Setup-x64.exe + .update.json als GitHub Release v<version>.
// Voraussetzungen: `pnpm dist` ist gelaufen (Installer + Ed25519-Manifest), GH_TOKEN ist nur in
// der aktuellen Shell gesetzt (Fine-grained Token, Repository "Contents: Read and write").
// Der Token wird nie gespeichert, geloggt oder in die App eingebaut.
const fs=require('node:fs');const path=require('node:path');
const root=path.resolve(__dirname,'..');
const {verify,hashFile}=require('../desktop/updates.cjs');
const {INSTALLER,MANIFEST,validGithub}=require('../desktop/github-updater.cjs');

async function main(){
 const token=process.env.GH_TOKEN;
 if(!token)throw Error('GH_TOKEN fehlt. In PowerShell nur für diese Sitzung setzen: $env:GH_TOKEN="…"');
 const channel=require('../desktop/release-channel.json').github;
 if(!validGithub(channel))throw Error('desktop/release-channel.json: github.owner/github.repo fehlen');
 const version=require('../package.json').version;
 const exe=path.join(root,'release',INSTALLER),manFile=path.join(root,'release',MANIFEST);
 const manifest=verify(JSON.parse(fs.readFileSync(manFile,'utf8')));
 if(manifest.version!==version)throw Error(`Manifest ${manifest.version} passt nicht zu package.json ${version}. Erst pnpm dist ausführen.`);
 if(fs.statSync(exe).size!==manifest.size||await hashFile(exe)!==manifest.sha256)throw Error('Installer passt nicht zum signierten Manifest. Erst pnpm dist ausführen.');
 const api=`https://api.github.com/repos/${channel.owner}/${channel.repo}`;
 const headers={'Authorization':'Bearer '+token,'Accept':'application/vnd.github+json','User-Agent':'KIZUNA-Release','X-GitHub-Api-Version':'2022-11-28'};
 const tag='v'+version;
 let res=await fetch(`${api}/releases/tags/${tag}`,{headers});
 if(res.ok)throw Error(`Release ${tag} existiert bereits. Version in package.json erhöhen.`);
 const notesFile=path.join(root,'release','RELEASE-NOTES.md');
 const body=fs.existsSync(notesFile)?fs.readFileSync(notesFile,'utf8').slice(0,20000):`KIZUNA ${version}`;
 res=await fetch(`${api}/releases`,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({tag_name:tag,name:`KIZUNA ${version}`,body,draft:true,prerelease:false,target_commitish:process.env.KIZUNA_RELEASE_BRANCH||undefined})});
 if(!res.ok)throw Error('Release anlegen fehlgeschlagen: HTTP '+res.status+' '+(await res.text()).slice(0,300));
 const release=await res.json();
 const upload=release.upload_url.replace(/\{.*$/,'');
 for(const [file,type] of [[manFile,'application/json'],[exe,'application/vnd.microsoft.portable-executable']]){
  const name=path.basename(file);console.log('Lade hoch:',name);
  const r=await fetch(`${upload}?name=${encodeURIComponent(name)}`,{method:'POST',headers:{...headers,'Content-Type':type,'Content-Length':String(fs.statSync(file).size)},body:fs.readFileSync(file)});
  if(!r.ok)throw Error(`Upload ${name} fehlgeschlagen: HTTP ${r.status}`);
 }
 // Erst nach vollständigem Upload veröffentlichen, damit Apps nie ein halbes Release sehen.
 res=await fetch(`${api}/releases/${release.id}`,{method:'PATCH',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({draft:false,make_latest:'true'})});
 if(!res.ok)throw Error('Veröffentlichen fehlgeschlagen: HTTP '+res.status);
 console.log(`Veröffentlicht: ${(await res.json()).html_url}`);
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
