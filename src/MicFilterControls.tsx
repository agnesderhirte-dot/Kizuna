import {useEffect,useState} from 'react';
import type {Settings} from './types';
import {subscribeMicLevel,type MicLevel} from './mic-filter';
import {GATE_MAX_DB,GATE_MIN_DB,describeChain,micFilterOptions} from './mic-filter-options';

type Change=<K extends keyof Settings>(key:K,value:Settings[K])=>void;
/** KIZUNA's own microphone filter. Changes apply immediately, also during a call. */
export function MicFilterControls({settings,onChange}:{settings:Settings;onChange:Change}){
 const o=micFilterOptions(settings);
 const [level,setLevel]=useState<MicLevel|null>(null);
 useEffect(()=>{
  let last=0;
  const off=subscribeMicLevel(l=>{const now=performance.now();if(now-last>=200){last=now;setLevel(l);}});
  const idle=setInterval(()=>{if(performance.now()-last>1500)setLevel(null);},1000);
  return()=>{off();clearInterval(idle);};
 },[]);
 return <div className="mic-filter" aria-label="KIZUNA-Mikrofonfilter">
  <label className="check"><input type="checkbox" checked={o.aiNoise} onChange={e=>onChange('aiNoise',e.target.checked)}/>KI-Rauschfilter (RNNoise)</label>
  <small className="muted">Entfernt Lüfter, 3D-Drucker und Tastaturklackern aus deinem Mikrofon, bevor es zu deinen Freunden geht. Läuft lokal auf deinem PC und wirkt sofort, auch im laufenden Gespräch.</small>
  <label className="check"><input type="checkbox" checked={o.gate} onChange={e=>onChange('gate',e.target.checked)}/>Noise Gate</label>
  <label>Gate-Schwelle {o.gateDb} dB<input type="range" aria-label="Gate-Schwelle" min={GATE_MIN_DB} max={GATE_MAX_DB} step="1" value={o.gateDb} disabled={!o.gate} onChange={e=>onChange('gateDb',Number(e.target.value))}/></label>
  <small className="muted" role="status">{level
   ?`Pegel nach KI-Filter: ${level.db<=-100?'Stille':level.db+' dB'}${o.gate?(level.open?' · Gate offen':' · Gate zu'):''}.`
   :'Pegel erscheint, sobald der Mikrofontest oder dein Mikrofon im Raum läuft.'} Das Gate schaltet alles unter der Schwelle stumm: tippe ohne zu sprechen und stelle die Schwelle knapp über den angezeigten Wert.</small>
  <small className="muted">Signalweg: {describeChain(o)}</small>
 </div>;
}
