import { PREISVERSION_BE02, preisversionImMonat, tarifImMonat, preisversion } from "./preise.mjs";
import { mitarbeiterZaehlen, istTarifpflichtigeBeschaeftigung } from "./mitarbeiter-zaehlung.mjs";
import { wachstumsschutzBewerten, wachstumsschutzSchluessel, wachstumsschutzZustandPruefen } from "./wachstumsschutz.mjs";

const istAbBe02 = (versionId) => typeof versionId === "string"
  && /^\d{4}-\d{2}-\d{2}$/.test(versionId)
  && versionId >= PREISVERSION_BE02;

const effektiverTarif = (tarifBasis, monat, istNeu) => {
  const roh = tarifImMonat(tarifBasis, monat);
  return istNeu && (roh === undefined || roh === null) ? "basis" : roh;
};

// Unter der vorhandenen Raumsperre vor Voll- und Teilübernahme. Keine Änderung
// am Preis, an Beschäftigten oder am gespeicherten Stand vor erfolgreichem PUT.
export async function pruefePersonalzuwachs(store, raum, alt, neu, stichtag) {
  const merken = [];
  const monat = stichtag.slice(0, 7);
  const altMap = new Map((alt?.mandanten ?? []).filter(Boolean).map((m) => [m.id, m]));
  for (const nachher of neu?.mandanten ?? []) {
    if (!nachher || !Array.isArray(nachher.personen)) continue;
    const vorher = altMap.get(nachher.id);
    const istNeu = !vorher;
    const tarifBasis = vorher ?? nachher;
    const altPersonen = new Map((vorher?.personen ?? []).filter(Boolean).map((p) => [p.id, p]));
    const aktiv = new Set((vorher?.personen ?? []).filter((p) => istTarifpflichtigeBeschaeftigung(p, stichtag)).map((p) => p.id));
    const kuenftig = nachher.personen.filter((p) => typeof p?.eintritt === "string"
      && /^\d{4}-\d{2}-\d{2}$/.test(p.eintritt)
      && p.eintritt > stichtag
      && p.eintritt !== altPersonen.get(p.id)?.eintritt);
    if (kuenftig.length) {
      // Nur den Zugang am Eintrittstag beurteilen. Keine Zukunftstage verbrauchen.
      const termine = new Set(kuenftig.map((p) => p.eintritt));
      let docGeladen = false;
      let doc = null;
      for (const tag of termine) {
        if (!kuenftig.some((p) => p.eintritt === tag && istTarifpflichtigeBeschaeftigung(p, tag))) continue;
        const entryMonat = tag.slice(0, 7);
        const entryVersionId = preisversionImMonat(tarifBasis, entryMonat);
        if (!istAbBe02(entryVersionId)) continue;
        if (!docGeladen) {
          doc = await store.get(wachstumsschutzSchluessel(raum, nachher.id), { type: "json" });
          if (!wachstumsschutzZustandPruefen(doc).ok) throw Error("Kulanz nicht lesbar");
          docGeladen = true;
        }
        const entryTarifId = effektiverTarif(tarifBasis, entryMonat, istNeu);
        if (!preisversion(entryVersionId).tarife.some((t) => t.id === entryTarifId)) {
          throw Error("Tarifdaten nicht lesbar");
        }
        const entryZaehlung = mitarbeiterZaehlen(nachher, tag);
        const wert = wachstumsschutzBewerten(doc ?? null, {
          versionId: entryVersionId,
          tarifId: entryTarifId,
          stichtag: tag,
          aktiveMitarbeiter: entryZaehlung.aktiveGesamt,
          override: doc?.override ?? null,
          antiUmgehungFlags: entryZaehlung.antiUmgehungFlags,
        });
        if (wert.sofortKlaerung) return { ok: false, code: "PERSONAL_GRENZE",
          fehler: "Zum Eintritt ist die Mitarbeitergrenze überschritten. Bitte die Kulanz oder den Tarif klären." };
      }
    }
    if (!nachher.personen.some((p) => p && !aktiv.has(p.id) && istTarifpflichtigeBeschaeftigung(p, stichtag))) continue;
    const versionId = preisversionImMonat(tarifBasis, monat);
    if (!istAbBe02(versionId)) continue;
    const tarifId = effektiverTarif(tarifBasis, monat, istNeu);
    const zaehlung = mitarbeiterZaehlen(nachher, stichtag);
    const aktiveMitarbeiter = zaehlung.aktiveGesamt;
    const key = wachstumsschutzSchluessel(raum, nachher.id);
    const altDoc = await store.get(key, { type: "json" });
    if (!wachstumsschutzZustandPruefen(altDoc).ok || !preisversion(versionId).tarife.some((t) => t.id === tarifId)) {
      throw Error("Tarifdaten nicht lesbar");
    }
    const wert = wachstumsschutzBewerten(altDoc ?? null, {
      versionId, tarifId, aktiveMitarbeiter, stichtag, override: altDoc?.override ?? null,
      antiUmgehungFlags: zaehlung.antiUmgehungFlags,
    });
    if (wert.sofortKlaerung) return { ok: false, code: "PERSONAL_GRENZE",
      fehler: "Eine weitere aktive Beschäftigung überschreitet die wirksame Grenze. Bitte Tarif oder Kulanz klären. Der bisherige Bestand bleibt erhalten." };
    if (wert.hinweisArt || wert.status === "wachstumsschutz_aktiv") {
      merken.push({ key, doc: { ...altDoc, ...wert.zustand, aktualisiertAm: stichtag } });
    }
  }
  return { ok: true, async nachSpeichern() {
    for (const { key, doc } of merken) await store.setJSON(key, doc);
  } };
}
