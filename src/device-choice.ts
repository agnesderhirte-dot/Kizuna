// Gespeicherte Gerätewahl (Mikrofon, Ausgabe, Webcam).
// Gespeichert wird die Geräte-ID und zusätzlich der Name. Windows/Chromium vergeben manchmal eine neue ID
// (z. B. Funk-Headset an anderem USB-Port, Treiber-Update). Dann wird das Gerät über den Namen wiedergefunden.
export type DeviceKey='mic'|'output'|'cameraDevice';
export const LABEL_KEY={mic:'micLabel',output:'outputLabel',cameraDevice:'cameraLabel'} as const;
export const KIND:Record<DeviceKey,MediaDeviceKind>={mic:'audioinput',output:'audiooutput',cameraDevice:'videoinput'};
type DeviceLike={deviceId:string;kind:string;label:string};
type Choice={[K in DeviceKey]:string}&{micLabel?:string;outputLabel?:string;cameraLabel?:string};

/** Name ohne Windows-Zusätze („Default - “, „Communications - “, USB-Kennung „(1532:0a58)“). */
export function plainLabel(label:string):string{
 return label.replace(/^(Default|Communications|Standard|Kommunikation)\s*-\s*/i,'').replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i,'').trim();
}

/**
 * Prüft gespeicherte IDs gegen die aktuelle Geräteliste. Liefert nur die Felder, die sich ändern müssen:
 * eine neue ID, wenn das Gerät unter gleichem Namen mit anderer ID wieder da ist. Fehlt das Gerät ganz,
 * bleibt die Wahl unverändert (es wird nicht still auf ein anderes Gerät umgestellt).
 */
export function reconcileDevices(choice:Choice,devices:DeviceLike[]):Partial<Choice>{
 const patch:Partial<Choice>={};
 for(const key of Object.keys(KIND) as DeviceKey[]){
  const id=choice[key];const label=choice[LABEL_KEY[key]]||'';
  if(!id||id==='default'||id==='communications')continue;
  const list=devices.filter(d=>d.kind===KIND[key]&&d.deviceId!=='default'&&d.deviceId!=='communications');
  if(list.some(d=>d.deviceId===id))continue;
  const wanted=plainLabel(label);if(!wanted)continue;
  const match=list.find(d=>plainLabel(d.label)===wanted);
  if(match)(patch as any)[key]=match.deviceId;
 }
 return patch;
}

/** Name zum Speichern neben der ID. */
export function labelFor(devices:DeviceLike[],key:DeviceKey,id:string):string{
 if(!id)return '';
 return plainLabel(devices.find(d=>d.kind===KIND[key]&&d.deviceId===id)?.label||'');
}
