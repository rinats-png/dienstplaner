import { PREISVERSION_BE02, preisversionImMonat, tarifImMonat, preisversion } from "./preise.mjs";
import { mitarbeiterZaehlen, istTarifpflichtigeBeschaeftigung } from "./mitarbeiter-zaehlung.mjs";
import { wachstumsschutzBewerten, wachstumsschutzSchluessel, wachstumsschutzZustandPruefen } from "./wachstumsschutz.mjs";

// Unter der vorhandenen Raumsperre vor Voll- und Teilübernahme. Keine Änderung
// am Preis, an Beschäftigten oder am gespeicherten Stand vor erfolgreichem PUT.
export async function pruefePersonalzuwachs(store, raum, alt, neu, stichtag) {
  const merken = [];
  const monat = stichtag.slice(0,7);
  for (const vorher of alt?.mandanten ?? []) {
    const nachher = neu?.mandanten?.find(m => m.id === vorher.id);
    if (!nachher || !Array.isArray(nachher.personen)) continue;
    const aktiv = new Set((vorher.personen ?? []).filter(p => istTarifpflichtigeBeschaeftigung(p,stichtag)).map(p => p.id));
    if (!nachher.personen.some(p => !aktiv.has(p.id) && istTarifpflichtigeBeschaeftigung(p,stichtag))) continue;
    const versionId = preisversionImMonat(vorher, monat);
    if (versionId !== PREISVERSION_BE02) continue;
    const tarifId = tarifImMonat(vorher, monat);
    const zaehlung = mitarbeiterZaehlen(nachher, stichtag);
    const aktiveMitarbeiter = zaehlung.aktiveGesamt;
    const key = wachstumsschutzSchluessel(raum, vorher.id);
    const altDoc = await store.get(key,{type:"json"});
    if (!wachstumsschutzZustandPruefen(altDoc).ok || !preisversion(versionId).tarife.some(t => t.id === tarifId)) {
      throw Error("Tarifdaten nicht lesbar");
    }
    const wert = wachstumsschutzBewerten(altDoc ?? null, {
      versionId, tarifId, aktiveMitarbeiter, stichtag, override:altDoc?.override ?? null,
      antiUmgehungFlags:zaehlung.antiUmgehungFlags,
    });
    if (wert.sofortKlaerung) return { ok:false, code:"PERSONAL_GRENZE",
      fehler:"Eine weitere aktive Beschäftigung überschreitet die wirksame Grenze. Bitte Tarif oder Kulanz klären. Der bisherige Bestand bleibt erhalten." };
    if (wert.hinweisArt || wert.status === "wachstumsschutz_aktiv") {
      merken.push({key, doc:{...altDoc, ...wert.zustand, aktualisiertAm:stichtag}});
    }
  }
  return {ok:true, async nachSpeichern() {
    for (const {key,doc} of merken) await store.setJSON(key,doc);
  }};
}
