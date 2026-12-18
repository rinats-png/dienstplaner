#!/usr/bin/env node
/* Crystal-QA (c): visueller Vergleich Referenz | Implementierung | Differenz als lokal klickbare statische HTML-Seite (keine externen Ressourcen).
   Aufruf: node werkzeug/crystal-qa/vergleich-bauen.mjs <Referenzordner> <Bilderordner Implementierung> [--aus <Ordner>] [--schwelle 0.1] [--titel "…"]
   Ergebnis: <aus>/index.html (per Doppelklick/file:// öffnen), <aus>/ref|ist|diff/*.png (Verweise, sonst Kopien), <aus>/vergleich.json.
   Differenz: Pixel, deren Farbabstand (YIQ, wie pixelmatch) über der Schwelle liegt, rot; Kennzahl = abweichende Pixel / Gesamtfläche in %.
   Verschiedene Bildmaße: Fläche nur eines Bildes gilt als abweichend (gelb). Ohne Referenz (z. B. Modus dicht) wird nur die Implementierung gezeigt. */
import { existsSync, readFileSync, writeFileSync, readdirSync, linkSync, copyFileSync, mkdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { ZUORDNUNG, ANSICHTEN, THEMEN, VIEWPORTS, MODI, bildZerlegen, argumente } from "./matrix.mjs";
import { pngLesen, pngSchreiben, bilderVergleichen } from "./png.mjs";

function manifestLesen(ordner) { try { return JSON.parse(readFileSync(join(ordner, "manifest.json"), "utf8")); } catch { return null; } }
function bilderListe(ordner) { return existsSync(ordner) ? readdirSync(ordner).filter((d) => bildZerlegen(d)).sort() : []; }
function verweisen(von, nach) { try { rmSync(nach, { force: true }); linkSync(von, nach); } catch { copyFileSync(von, nach); } }

/** Vergleicht zwei Ordner; schreibt Differenzbilder und liefert die Daten der Seite. */
export function vergleichen({ refOrdner, istOrdner, aus, schwelle = 0.1 }) {
  for (const u of ["ref", "ist", "diff"]) mkdirSync(join(aus, u), { recursive: true });
  const refDateien = new Set(bilderListe(refOrdner)), istDateien = new Set(bilderListe(istOrdner));
  const alle = [...new Set([...refDateien, ...istDateien])];
  const reihenfolge = (d) => { const z = bildZerlegen(d); return ((THEMEN.indexOf(z.thema) * MODI.length + MODI.indexOf(z.modus)) * VIEWPORTS.length + VIEWPORTS.indexOf(z.viewport)) * ANSICHTEN.length + ANSICHTEN.indexOf(z.ansicht); };
  alle.sort((a, b) => reihenfolge(a) - reihenfolge(b));
  const zellen = [];
  alle.forEach((datei, nr) => {
    const z = bildZerlegen(datei);
    const zelle = { id: nr, datei, ...z, ref: null, ist: null, diff: null, prozent: null, abweichend: null, einseitig: null, masse: null, fehler: null };
    try {
      const a = refDateien.has(datei) ? pngLesen(readFileSync(join(refOrdner, datei))) : null;
      const b = istDateien.has(datei) ? pngLesen(readFileSync(join(istOrdner, datei))) : null;
      if (a) { verweisen(join(refOrdner, datei), join(aus, "ref", datei)); zelle.ref = "ref/" + datei; }
      if (b) { verweisen(join(istOrdner, datei), join(aus, "ist", datei)); zelle.ist = "ist/" + datei; }
      zelle.masse = { ref: a && [a.breite, a.hoehe], ist: b && [b.breite, b.hoehe] };
      if (a && b) {
        const r = bilderVergleichen(a, b, { schwelle });
        writeFileSync(join(aus, "diff", datei), pngSchreiben(r.diff));
        zelle.diff = "diff/" + datei; zelle.prozent = Math.round(r.prozent * 1000) / 1000; zelle.abweichend = r.abweichend; zelle.einseitig = r.einseitig;
      }
    } catch (e) { zelle.fehler = String(e.message || e).slice(0, 200); }
    zellen.push(zelle);
  });
  /* Die zehn größten Abweichungen je Thema markieren. */
  for (const t of THEMEN) {
    const m = zellen.filter((z) => z.thema === t && z.prozent !== null).sort((a, b) => b.prozent - a.prozent).slice(0, 10);
    m.forEach((z, i) => { z.top10 = i + 1; });
  }
  return zellen;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/** Reine Funktion: Daten -> HTML-Text (alles eingebettet, keine externe Ressource). */
export function seiteErzeugen({ titel, schwelle, refManifest, istManifest, zellen }) {
  const daten = {
    titel, schwelle, zellen,
    namen: { themen: Object.fromEntries(THEMEN.map((t) => [t, ZUORDNUNG.themen[t].titel])), viewports: Object.fromEntries(VIEWPORTS.map((v) => [v, ZUORDNUNG.viewports[v].titel])),
      modi: Object.fromEntries(MODI.map((m) => [m, ZUORDNUNG.modi[m].titel])), ansichten: Object.fromEntries(ANSICHTEN.map((a) => [a, ZUORDNUNG.ansichten[a].titel])) },
    bemerkung: Object.fromEntries(ANSICHTEN.map((a) => [a, ZUORDNUNG.ansichten[a].bemerkung || ""])),
    quelle: { ref: refManifest && { erzeugt: refManifest.erzeugt, chromium: refManifest.chromium, quelle: refManifest.quelle }, ist: istManifest && { erzeugt: istManifest.erzeugt, chromium: istManifest.chromium, quelle: istManifest.quelle } },
  };
  const json = JSON.stringify(daten).replace(/</g, "\\u003c").replace(/[\u2028\u2029]/g, " ");
  return `<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(titel)}</title>
<style>
:root{--bg:#f4f1ec;--tx:#1d1a17;--mu:#6b645c;--ka:#fff;--li:#d9d2c8;--ok:#1f7a45;--wa:#a86500;--sc:#b3261e;--ak:#8a3b12}
*{box-sizing:border-box}body{margin:0;font:14px/1.45 system-ui,sans-serif;background:var(--bg);color:var(--tx)}
header{position:sticky;top:0;z-index:5;background:#fffdf9;border-bottom:1px solid var(--li);padding:10px 16px}
h1{font-size:18px;margin:0 0 4px}small,.mu{color:var(--mu)}
.leiste{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;margin-top:8px}
.leiste label{display:flex;gap:6px;align-items:center}
select,input,button{font:inherit;padding:4px 8px;border:1px solid var(--li);border-radius:6px;background:#fff;color:inherit}
button{cursor:pointer}button[aria-pressed=true]{background:var(--ak);color:#fff;border-color:var(--ak)}
main{padding:14px 16px;display:grid;gap:14px}
.karte{background:var(--ka);border:1px solid var(--li);border-radius:10px;padding:10px}
.kopf{display:flex;flex-wrap:wrap;gap:8px;align-items:baseline;margin-bottom:8px}
.kopf b{font-size:15px}.kz{margin-left:auto;font-weight:700;padding:1px 10px;border-radius:12px;color:#fff;background:var(--mu)}
.kz.ok{background:var(--ok)}.kz.wa{background:var(--wa)}.kz.sc{background:var(--sc)}
.bilder{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.bilder figure{margin:0;min-width:0}.bilder figcaption{font-size:12px;color:var(--mu);margin-bottom:3px}
.bilder img{width:100%;height:auto;display:block;border:1px solid var(--li);cursor:zoom-in;background:#ccc}
.leer{border:1px dashed var(--li);padding:20px;text-align:center;color:var(--mu);font-size:12px}
#zusammen{display:flex;flex-wrap:wrap;gap:6px 18px}
#licht{position:fixed;inset:0;background:#000d;z-index:20;display:none;overflow:auto;padding:12px}
#licht.an{display:block}#licht .bar{position:sticky;top:0;z-index:2;display:flex;gap:8px;flex-wrap:wrap;align-items:center;color:#fff;background:#000;padding:6px 4px;margin-bottom:8px}#licht .bar button{color:#1d1a17}#licht .bar button[aria-pressed=true]{color:#fff}
#licht .stapel{position:relative;display:inline-block;max-width:none}#licht img{display:block;max-width:none}
#licht .stapel img+img{position:absolute;left:0;top:0}
@media(max-width:900px){.bilder{grid-template-columns:1fr}}
</style>
<body><header><h1>${esc(titel)}</h1><div id="meta" class="mu"></div>
<div class="leiste">
<span>Thema <span id="thema"></span></span>
<label>Viewport <select id="vp"></select></label>
<label>Modus <select id="mo"></select></label>
<label>Ansicht <select id="an"></select></label>
<label>Sortierung <select id="so"><option value="abw">nach Abweichung (größte zuerst)</option><option value="mat">Matrixreihenfolge</option><option value="name">nach Name</option></select></label>
<label>ab <input id="ab" type="number" min="0" max="100" step="0.5" value="0" style="width:64px"> %</label>
<label><input id="t10" type="checkbox"> nur die 10 größten je Thema</label>
</div><div id="zusammen" class="mu" style="margin-top:6px"></div></header>
<main id="liste"></main>
<div id="licht" role="dialog" aria-label="Bildvergleich groß"><div class="bar"><span id="lt"></span>
<span id="lm"></span><label>Überblendung <input id="lr" type="range" min="0" max="100" value="50"></label><button id="lz">Schließen</button></div><div class="stapel" id="ls"></div></div>
<script>
const D=${json};
const $=(i)=>document.getElementById(i);
const st={themen:new Set(Object.keys(D.namen.themen)),vp:"",mo:"",an:"",so:"abw",ab:0,t10:false};
function opt(sel,obj,alle){sel.innerHTML="<option value=''>"+alle+"</option>"+Object.entries(obj).map(([k,v])=>"<option value='"+k+"'>"+v.replace(/</g,"&lt;")+"</option>").join("")}
opt($("vp"),D.namen.viewports,"alle");opt($("mo"),D.namen.modi,"alle");opt($("an"),D.namen.ansichten,"alle");
for(const [k,v] of Object.entries(D.namen.themen)){const b=document.createElement("button");b.textContent=v;b.type="button";b.setAttribute("aria-pressed","true");b.onclick=()=>{st.themen.has(k)?st.themen.delete(k):st.themen.add(k);b.setAttribute("aria-pressed",st.themen.has(k));zeige()};$("thema").append(b," ")}
for(const [i,k] of [["vp","vp"],["mo","mo"],["an","an"],["so","so"],["ab","ab"]])$(i).oninput=()=>{st[k]=$(i).value;if(k==="ab")st.ab=Number($(i).value)||0;zeige()};
$("t10").onchange=()=>{st.t10=$("t10").checked;zeige()};
const q=(s)=>s&&s.erzeugt?(s.quelle&&(s.quelle.anwendungsstand||s.quelle.commit||s.quelle.paket)||"")+" · Chromium "+s.chromium+" · "+s.erzeugt.slice(0,16).replace("T"," "):"unbekannt";
$("meta").textContent="Differenzschwelle "+D.schwelle+" (YIQ, 0 = jede Abweichung, 1 = nichts) · Referenz: "+q(D.quelle.ref)+" · Implementierung: "+q(D.quelle.ist);
const klasse=(p)=>p===null?"":p<1?"ok":p<5?"wa":"sc";
function karte(z){
 const k=document.createElement("section");k.className="karte";
 const kz=z.prozent===null?"–":z.prozent.toFixed(2).replace(".",",")+" %";
 const mass=(m)=>m?m[0]+"×"+m[1]:"–";
 k.innerHTML="<div class='kopf'><b>"+D.namen.ansichten[z.ansicht]+"</b>"+(z.top10?"<span class='kz sc' title='eine der zehn größten Abweichungen dieses Themas'>Top 10 · Rang "+z.top10+"</span>":"")+"<span>"+D.namen.themen[z.thema]+" · "+D.namen.viewports[z.viewport]+" · "+D.namen.modi[z.modus]+"</span><small>"+z.datei+"</small><span class='kz "+klasse(z.prozent)+"' title='abweichende Pixel: "+(z.abweichend===null?"–":z.abweichend)+(z.einseitig?" (davon nur in einem Bild: "+z.einseitig+")":"")+"'>"+kz+"</span></div>"+
 (z.fehler?"<p class='leer'>Fehler: "+z.fehler.replace(/</g,"&lt;")+"</p>":"")+
 "<div class='bilder'>"+[["Referenz",z.ref,z.masse&&z.masse.ref,"keine Referenz"+(z.modus==="dicht"?" (die Vorschau hat keinen Dichte-Modus)":"")],["Implementierung",z.ist,z.masse&&z.masse.ist,"kein Bild der Implementierung"],["Differenz",z.diff,z.masse&&(z.masse.ref&&z.masse.ist)&&[Math.max(z.masse.ref[0],z.masse.ist[0]),Math.max(z.masse.ref[1],z.masse.ist[1])],"nicht vergleichbar"]].map(([t,s,m,l])=>"<figure><figcaption>"+t+" · "+mass(m)+"</figcaption>"+(s?"<img loading='lazy' src='"+s+"' alt='"+t+" "+z.datei+"' data-id='"+z.id+"'>":"<div class='leer'>"+l+"</div>")+"</figure>").join("")+"</div>"+
 (D.bemerkung[z.ansicht]?"<small class='mu'>"+D.bemerkung[z.ansicht].replace(/</g,"&lt;")+"</small>":"");
 return k}
function zeige(){
 let l=D.zellen.filter(z=>st.themen.has(z.thema)&&(!st.vp||z.viewport===st.vp)&&(!st.mo||z.modus===st.mo)&&(!st.an||z.ansicht===st.an)&&(st.ab<=0||(z.prozent!==null&&z.prozent>=st.ab))&&(!st.t10||z.top10));
 if(st.so==="abw")l.sort((a,b)=>(b.prozent===null)-(a.prozent===null)?(a.prozent===null)-(b.prozent===null):(b.prozent||0)-(a.prozent||0));
 if(st.so==="name")l.sort((a,b)=>a.datei<b.datei?-1:1);
 if(st.so==="mat")l.sort((a,b)=>a.id-b.id);
 const m=l.filter(z=>z.prozent!==null);const mw=m.length?m.reduce((s,z)=>s+z.prozent,0)/m.length:0;
 $("zusammen").innerHTML="<span>"+l.length+" Zellen</span><span>"+m.length+" mit Vergleich</span><span>Mittel "+mw.toFixed(2).replace(".",",")+" %</span><span>Maximum "+(m.length?Math.max(...m.map(z=>z.prozent)).toFixed(2).replace(".",","):"–")+" %</span><span>unter 1 %: "+m.filter(z=>z.prozent<1).length+"</span><span>1 bis 5 %: "+m.filter(z=>z.prozent>=1&&z.prozent<5).length+"</span><span>ab 5 %: "+m.filter(z=>z.prozent>=5).length+"</span><span>ohne Referenz/Bild: "+(l.length-m.length)+"</span>";
 const ziel=$("liste");ziel.replaceChildren(...l.slice(0,400).map(karte));
}
let lz=null;
document.addEventListener("click",e=>{const i=e.target.closest&&e.target.closest("img[data-id]");if(!i)return;lz=D.zellen[Number(i.dataset.id)];licht("ref")});
function licht(m){const z=lz;$("licht").className="an";$("lt").textContent=z.datei;
 $("lm").innerHTML="";for(const [k,t,s] of [["ref","Referenz",z.ref],["ist","Implementierung",z.ist],["diff","Differenz",z.diff],["ueber","Überblendung",z.ref&&z.ist]]){if(!s)continue;const b=document.createElement("button");b.type="button";b.textContent=t;b.setAttribute("aria-pressed",k===m);b.onclick=()=>licht(k);$("lm").append(b," ")}
 const r=Number($("lr").value)/100;
 $("ls").innerHTML=m==="ueber"?"<img src='"+z.ref+"'><img src='"+z.ist+"' style='opacity:"+r+"'>":"<img src='"+z[m]+"'>";$("ls").dataset.m=m}
$("lr").oninput=()=>{if($("ls").dataset.m==="ueber")licht("ueber")};
$("lz").onclick=()=>{$("licht").className=""};document.addEventListener("keydown",e=>{if(e.key==="Escape")$("licht").className=""});
zeige();
</script></html>
`;
}

export function vergleichBauen({ refOrdner, istOrdner, aus, schwelle = 0.1, titel = "CENTRIC Crystal 1.5: Referenz gegen Implementierung" }) {
  mkdirSync(aus, { recursive: true });
  const zellen = vergleichen({ refOrdner, istOrdner, aus, schwelle });
  const refManifest = manifestLesen(refOrdner), istManifest = manifestLesen(istOrdner);
  writeFileSync(join(aus, "index.html"), seiteErzeugen({ titel, schwelle, refManifest, istManifest, zellen }));
  const m = zellen.filter((z) => z.prozent !== null);
  const top10 = Object.fromEntries(THEMEN.map((t) => [t, zellen.filter((z) => z.thema === t && z.top10).sort((a, b) => a.top10 - b.top10).map((z) => ({ datei: z.datei, prozent: z.prozent }))]));
  const zusammenfassung = { top10, erzeugt: new Date().toISOString(), schwelle, refOrdner, istOrdner, zellen: zellen.length, verglichen: m.length,
    mittelProzent: m.length ? m.reduce((s, z) => s + z.prozent, 0) / m.length : null, maximumProzent: m.length ? Math.max(...m.map((z) => z.prozent)) : null,
    unter1: m.filter((z) => z.prozent < 1).length, von1bis5: m.filter((z) => z.prozent >= 1 && z.prozent < 5).length, ab5: m.filter((z) => z.prozent >= 5).length,
    ohneReferenz: zellen.filter((z) => !z.ref && z.ist).length, ohneBild: zellen.filter((z) => z.ref && !z.ist).length, fehler: zellen.filter((z) => z.fehler).length };
  writeFileSync(join(aus, "vergleich.json"), JSON.stringify({ zusammenfassung, zellen }, null, 1) + "\n");
  return zusammenfassung;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const arg = argumente(process.argv.slice(2), { aus: "wert", schwelle: "wert", titel: "wert" });
  if (arg.fehler.length || arg._.length !== 2) { console.error(arg.fehler.join("\n") || "Aufruf: vergleich-bauen.mjs <Referenzordner> <Implementierungsordner> [--aus <Ordner>] [--schwelle 0.1]"); process.exit(2); }
  const [refOrdner, istOrdner] = arg._.map((p) => resolve(p));
  const schwelle = arg.schwelle === undefined ? 0.1 : Number(arg.schwelle);
  if (!(schwelle >= 0 && schwelle <= 1)) { console.error("--schwelle muss zwischen 0 und 1 liegen"); process.exit(2); }
  const aus = resolve(arg.aus || join(istOrdner, "..", "vergleich"));
  const z = vergleichBauen({ refOrdner, istOrdner, aus, schwelle, titel: arg.titel });
  console.log(`Vergleich: ${z.zellen} Zellen, ${z.verglichen} verglichen (Mittel ${z.mittelProzent === null ? "–" : z.mittelProzent.toFixed(2)} %, Maximum ${z.maximumProzent === null ? "–" : z.maximumProzent.toFixed(2)} %), unter 1 %: ${z.unter1}, 1 bis 5 %: ${z.von1bis5}, ab 5 %: ${z.ab5}, ohne Referenz: ${z.ohneReferenz}, ohne Bild: ${z.ohneBild}, Fehler: ${z.fehler}`);
  console.log(`Seite: file://${join(aus, "index.html")}`);
}
