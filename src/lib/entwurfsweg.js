/* ==========================================================================
   P18-9b-2 — Planbearbeitung auf den Entwurf (WP-23 Option C, P18-7), dunkel
   --------------------------------------------------------------------------
   setzeAbweichung und loescheAbweichung (plan.js) gehen im aktivierten Betrieb (Marke) mit Version des Monats (gespiegelt
   in `freigaben[ym].stand`) nicht mehr über den PUT (die Sperre wiese ihn ab):
   - Tage nach heute: POST /api/plan-entwurf mit der undurchsichtigen Entwurfsmarke `entwuerfe[ym].marke` (P18-10a; kein
     Entwurf im Monat: null). Der veröffentlichte Plan bleibt; kein Änderungsprotokoll, keine Mitteilung — wirksam erst
     mit der Veröffentlichung. Danach Stand nachladen; steht lokal etwas aus, nur die neue Marke spiegeln.
   - Heute und gestern: der Sofortweg (sofortweg.js, Art „einzel“); gestern bei „vergangen“ der PUT (9a-1).
   - Vorgestern und früher, Monat ohne Version, Betrieb nicht aktiviert: der bisherige Weg.
   loescheAbweichung („zurück zur Schichtfolge“) setzt im Entwurf den Wert der Schichtfolge ohne Abweichung; ist er der
   Oberfläche unbekannt (Teilrolle außerhalb des Fensters), der bisherige Weg (der Server entscheidet).
   Antworten: keine-version → bisheriger Weg; vergangen (Mitternacht dazwischen) → Sofortweg; entwurf-geaendert und
   veroeffentlichung-geaendert → nachladen und Hinweis; Netzfehler → nachladen und „Ausgang unklar“.
   Bei ENTWURFSMODELL_AN = false ruft zelleSetzen nur den bisherigen Weg, synchron, ohne den Stand zu lesen.
   ========================================================================== */
import { ENTWURFSMODELL_AN, betriebMarkiert } from "../../server/lib/entwurfsmodell.mjs";
import { betriebstag } from "../../server/lib/betriebszeit.mjs";
import { einheitAm, einheitDienst, schichtfolgeAm, schichtfolgeOffen } from "../../server/lib/fachpruefung.mjs";
import { darfEinheit } from "./fachlogik.js";
import { sofortOderKlassisch, betriebDer } from "./sofortweg.js";
import * as SP from "../speicher.js";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/**
 * Geht diese Änderung in den Entwurf? (rein) — { ym, basisVersion, marke } oder null.
 * @param {any} m Betrieb (Sicht der Oberfläche) @param {Array<{person: string, tag: string, wert: any}>} zellen
 * @param {Date} jetzt @param {any} [an] Schalter — nur für Prüfungen
 */
export function entwurfswegFuer(m, zellen, jetzt, an = ENTWURFSMODELL_AN) {
  if (an !== true || !istObjekt(m) || !betriebMarkiert(m) || !Array.isArray(zellen) || !zellen.length) return null;
  const heute = betriebstag(jetzt);
  const ym = String(zellen[0].tag).slice(0, 7);
  if (!zellen.every((z) => istObjekt(z) && typeof z.tag === "string" && z.tag.startsWith(`${ym}-`) && z.tag > heute)) return null;
  const f = istObjekt(m.freigaben) ? m.freigaben[ym] : null;
  const basisVersion = istObjekt(f) && Number.isInteger(f.stand) && f.stand >= 1 ? f.stand : null;
  if (!basisVersion) return null;
  const e = istObjekt(m.entwuerfe) && istObjekt(m.entwuerfe[ym]) ? m.entwuerfe[ym] : null;
  return { ym, basisVersion, marke: e && typeof e.marke === "string" ? e.marke : null };
}

/* Wert der Schichtfolge ohne Abweichung (wie setzeAbweichung rechnet); undefined, wenn der Oberfläche unbekannt. */
function folgeWert(m, p, d) {
  if (schichtfolgeOffen(p, d)) return undefined;
  const eid = einheitAm(p, d);
  return schichtfolgeAm(m, p, d, () => (eid ? einheitDienst(m, eid, d) : null)) || "-";
}

const TEXTE = {
  "entwurf-geaendert": () => "Der Entwurf wurde inzwischen geändert. Der aktuelle Stand ist geladen — bitte erneut versuchen.",
  "veroeffentlichung-geaendert": () => "Der Plan wurde inzwischen veröffentlicht oder geändert. Der aktuelle Stand ist geladen — bitte erneut versuchen.",
  "einrichtung-fehlt": () => "Der Entwurf ist auf diesem Server nicht eingerichtet. Bitte den Betreiber informieren.",
  "keine-berechtigung": () => "Dafür fehlt die Berechtigung.",
  "monat-abgeschlossen": () => "Dieser Monat ist abgeschlossen.",
};
const UNKLAR = "Ausgang unklar: Möglicherweise wurde gespeichert. Der Stand ist neu geladen — bitte prüfen, bevor du es erneut versuchst.";

function gespeichertText(h) {
  if (!istObjekt(h)) return "Im Entwurf gespeichert — wirksam erst mit der Veröffentlichung. Die Prüfung ist noch offen.";
  const teile = [];
  if (h.sperrend > 0) teile.push(`${h.sperrend} sperrende${h.sperrend === 1 ? "r Befund" : " Befunde"}`);
  if (h.warnend > 0) teile.push(`${h.warnend} Warnung${h.warnend === 1 ? "" : "en"}`);
  return `Im Entwurf gespeichert — wirksam erst mit der Veröffentlichung.${teile.length ? ` Die Prüfung meldet ${teile.join(" und ")}.` : ""}`;
}

/**
 * Eine Zelle der Planbearbeitung setzen: `{ pid, d, wert }` (Dienstart oder "-") oder `{ pid, d, zurueck: true }`
 * (zurück zur Schichtfolge). Im aktivierten Betrieb Entwurf oder Sofortweg, sonst `klassisch()`.
 * @param {any} k Kontext der Aktionen @param {{ pid: string, d: string, wert?: string, zurueck?: boolean }} args
 * @param {() => any} klassisch @param {any} [an] Schalter — nur für Prüfungen
 */
export function zelleSetzen(k, args, klassisch, an = ENTWURFSMODELL_AN) {
  if (an !== true) return klassisch();
  const m = betriebDer(k);
  const p = m && Array.isArray(m.personen) ? m.personen.find((x) => x.id === args.pid) : null;
  if (!p || typeof args.d !== "string") return klassisch();
  /* Bereich wie im bisherigen Weg (er meldet „Keine Berechtigung“); der Server prüft ohnehin. */
  if (!darfEinheit({ db: k.ref.current, mandant: m, person: k.sitz.person, rolle: "kunde" }, einheitAm(p, args.d))) return klassisch();
  const wert = args.zurueck ? folgeWert(m, p, args.d) : args.wert;
  if (typeof wert !== "string") return klassisch();
  const einzel = { pid: args.pid, d: args.d, wert };
  const zellen = [{ person: args.pid, tag: args.d, wert }];
  const weg = entwurfswegFuer(m, zellen, new Date(), an);
  if (!weg) return sofortOderKlassisch(k, "einzel", einzel, klassisch, an);
  return entwurfSenden(k, m.id, { ...weg, zellen }, () => sofortOderKlassisch(k, "einzel", einzel, klassisch, an), klassisch);
}

async function entwurfSenden(k, mandantId, rumpf, sofort, klassisch) {
  let r;
  try { r = await SP.planEntwurfSenden(rumpf); }
  catch {
    await k.serverstandNachladen((s) => s);
    k.melde(UNKLAR);
    return;
  }
  const d = r && istObjekt(r.daten) ? r.daten : {};
  if (r.status === 200 && d.ok === true) {
    const marke = typeof d.marke === "string" ? d.marke : null;
    await k.serverstandNachladen((s) => ({ ...s, mandanten: s.mandanten.map((x) => {
      if (x.id !== mandantId) return x;
      const entwuerfe = { ...(istObjekt(x.entwuerfe) ? x.entwuerfe : {}) };
      if (marke) entwuerfe[rumpf.ym] = { ...(istObjekt(entwuerfe[rumpf.ym]) ? entwuerfe[rumpf.ym] : {}), status: "offen", basisVersion: rumpf.basisVersion, marke };
      else delete entwuerfe[rumpf.ym];
      return { ...x, entwuerfe };
    }) }));
    k.melde(gespeichertText(d.hinweise));
    return;
  }
  if (r.status === 409 && d.code === "keine-version") { klassisch(); return; }
  if (r.status === 409 && d.code === "vergangen") { await sofort(); return; }
  if (d.neuAnmelden === true) { k.melde(String(d.text || d.fehler || "Bitte neu anmelden.")); return; }
  if (d.code === "entwurf-geaendert" || d.code === "veroeffentlichung-geaendert") await k.serverstandNachladen((s) => s);
  const t = TEXTE[d.code];
  k.melde(t ? t() : String(d.text || d.fehler || "Die Änderung wurde nicht gespeichert."));
}
