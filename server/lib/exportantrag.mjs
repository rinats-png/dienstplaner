import { kuendigungsVorgangId, EXPORT_VERLAENGERUNG_STATUS, genehmigteExportVerlaengerungTage } from "./vertragsstatus.mjs";
import { EXPORT_BIS_TAG } from "./vertragsfristen.mjs";
import { heuteBerlin } from "./zeiterfassung.mjs";
import { vertragsBenachrichtigungenLesen, vertragsBenachrSchluessel } from "./vertrags-benachrichtigung.mjs";
import { unterRaumsperre } from "./raumsperre.mjs";

const TAG_RE = /^\d{4}-\d{2}-\d{2}$/;
function exportEndeFuerVertrag(v) {
  if (!v || typeof v.vertragsendeAm !== "string" || !TAG_RE.test(v.vertragsendeAm)) return null;
  const endeMs = Date.parse(`${v.vertragsendeAm}T00:00:00Z`);
  if (!Number.isFinite(endeMs)) return null;
  const exportEndeDate = new Date(endeMs + (EXPORT_BIS_TAG + genehmigteExportVerlaengerungTage(v)) * 86400000);
  if (exportEndeDate.getUTCFullYear() > 9999) return null;
  return exportEndeDate.toISOString().slice(0, 10);
}

// Antrag am bestehenden Vorgang. Entscheidung bleibt ausschließlich in der verankerten Vertragskette.
export async function exportantragStand(store, v, heute = heuteBerlin()) {
  const vorgangId = kuendigungsVorgangId(v);
  if (!vorgangId) return null;
  const stand = await vertragsBenachrichtigungenLesen(store,v.raum,v.mandantId);
  const a = stand.antraege?.find(e => e.vorgangId === vorgangId);
  const e = v.exportVerlaengerung;
  const exportEnde = exportEndeFuerVertrag(v);
  const abgelaufen = !exportEnde || typeof heute !== "string" || !TAG_RE.test(heute) || heute > exportEnde;
  return { vorgangId, erlaubt: EXPORT_VERLAENGERUNG_STATUS.includes(v.status) && !abgelaufen,
    exportEnde, abgelaufen,
    antrag: a ? {tage:a.tage,grund:a.grund,am:a.am} : null,
    entscheidung: e?.vorgangId === vorgangId ? {tage:e.tage,am:e.genehmigtAm} : null };
}

const hatSteuerzeichen = (s) => {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) return true;
  }
  return false;
};

// Aufruf unter betreiber:vertrag und mit serverseitig bestimmter Identität.
export async function exportantragEinreichen(store,v,a,person) {
  if (!a || !v || !Number.isInteger(a.tage) || a.tage < 1 || a.tage > 14
      || typeof a.grund !== "string" || a.grund.trim().length < 5 || a.grund.length > 300
      || hatSteuerzeichen(a.grund) || Object.keys(a).some(k => !["tage","grund","vorgangId"].includes(k))) {
    return {fehler:"Bitte 1 bis 14 Tage und einen kurzen Grund ohne sensible Daten angeben."};
  }
  return unterRaumsperre("@vertragsbenachr:"+v.raum+":"+v.mandantId, async () => {
    const stand = await exportantragStand(store,v);
    if (!stand?.erlaubt || stand.entscheidung || stand.vorgangId !== a.vorgangId) {
      return {fehler:"Der Vorgang ist nicht mehr offen. Bitte neu laden."};
    }
    if (stand.antrag) return stand.antrag.tage === a.tage && stand.antrag.grund === a.grund.trim()
      ? {ok:true} : {fehler:"Ein Antrag liegt bereits vor. Bitte neu laden."};
    const plan = await vertragsBenachrichtigungenLesen(store,v.raum,v.mandantId);
    const eintrag = { vorgangId:stand.vorgangId, person, am:new Date().toISOString(), tage:a.tage, grund:a.grund.trim() };
    await store.setJSON(vertragsBenachrSchluessel(v.raum,v.mandantId),
      {...plan, antraege:[...(plan.antraege ?? []),eintrag]});
    return {ok:true};
  });
}
