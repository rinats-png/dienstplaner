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
   P18-9b-3 — zellenSetzen (mehrfachDienst, begleitung.js): dieselbe Aufteilung für viele Zellen, je Monat mit Version:
   Tage nach heute in den Entwurf (Stücke zu höchstens 200 Zellen, die Marke der Antwort geht ins nächste Stück), heute
   und gestern über den Sofortweg (Stücke zu höchstens 31, gestern und heute getrennt; unveränderte Zellen nicht; die
   Version der Antwort geht ins nächste Stück und in den Entwurf des Monats; danach das Änderungsprotokoll; „vergangen“
   für gestern → PUT), alles andere über den PUT (nur diese Zellen). Scheitert ein Stück, hält der Monat an (auch sein
   Entwurf); am Ende nachladen und eine Meldung mit den Zahlen und dem Grund.
   P18-9b-4 — rundeUmleiten (rundeUebernehmen, planung.js): Der bisherige Rumpf speichert die Runde wie bisher (Status,
   nicht Übernommenes, aufgehobene Abwesenheiten, Bestätigungen), leitet aber übernommene Einträge in Monaten mit Version ab
   gestern um, statt sie in `abweichungen` zu schreiben. Nach dem Speichern (Muster L-8) gehen sie über zellenSetzen;
   scheitert das Speichern, wird nichts gesendet.
   Bei ENTWURFSMODELL_AN = false rufen zelleSetzen, zellenSetzen und rundeUmleiten nur den bisherigen Weg, synchron, ohne
   den Stand zu lesen.
   ========================================================================== */
import { ENTWURFSMODELL_AN, betriebMarkiert } from "../../server/lib/entwurfsmodell.mjs";
import { betriebstag } from "../../server/lib/betriebszeit.mjs";
import { einheitAm, einheitDienst, schichtfolgeAm, schichtfolgeOffen } from "../../server/lib/fachpruefung.mjs";
import { darfEinheit, personTag, vorlauf } from "./fachlogik.js";
import { uid } from "./format.js";
import { REGELSTAND } from "../regelwerk.js";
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
  "befund-sperrt": (d) => `Eine Regel sperrt: ${String(d.text || "").replace(/\.$/, "") || "Prüfung"}.`,
  "bestaetigung-noetig": () => "Die Prüfung verlangt eine Bestätigung — bitte diese Tage einzeln ändern und bestätigen.",
  "vergangen": () => "Der Tag ist inzwischen vorbei.",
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
  k.melde(grundText(d));
}

const grundText = (d) => { const t = TEXTE[d.code]; return t ? t(d) : String(d.text || d.fehler || "Die Änderung wurde nicht gespeichert."); };
const versionIm = (m, ym) => {
  const f = istObjekt(m.freigaben) ? m.freigaben[ym] : null;
  return istObjekt(f) && Number.isInteger(f.stand) && f.stand >= 1 ? f.stand : null;
};
const markeIm = (m, ym) => {
  const e = istObjekt(m.entwuerfe) && istObjekt(m.entwuerfe[ym]) ? m.entwuerfe[ym] : null;
  return e && typeof e.marke === "string" ? e.marke : null;
};
const schluessel = (z) => `${z.person}|${z.tag}`;
const stuecke = (liste, n) => Array.from({ length: Math.ceil(liste.length / n) }, (_, i) => liste.slice(i * n, (i + 1) * n));
const dazu = (map, key, z) => { if (!map.has(key)) map.set(key, []); map.get(key).push(z); };

const gesternVon = (heute) => new Date(Date.parse(`${heute}T12:00:00Z`) - 86400000).toISOString().slice(0, 10);
/** Geht diese Zelle im aktivierten Betrieb nicht über den PUT (Monat mit Version, ab gestern)? */
const umzuleiten = (m, tag, heute) => !!versionIm(m, tag.slice(0, 7)) && tag >= gesternVon(heute);

/* Warten, bis der Speicher-Effekt den Auftrag übergeben und geschrieben hat (wie erstAufheben, L-8). */
async function gespeichert() {
  for (let i = 0; i < 40 && !SP.schreibenAusstehend(); i++) await new Promise((ok) => setTimeout(ok, 50));
  await SP.schreibenAbschliessen();
  return !(SP.schreibenAusstehend() || SP.ausstehend());
}
const RUNDE_NICHT = "Die Runde ist nicht gespeichert — nichts in Entwurf oder Plan übernommen. Bitte nach dem Speichern erneut versuchen.";

/**
 * Übernahme einer Selbstplanungsrunde: `klassisch(umleiten)` ist der bisherige Rumpf; `umleiten(pid, tag, wert)` sagt, ob
 * ein übernommener Eintrag umgeleitet (nicht in `abweichungen` geschrieben) wird, und merkt ihn vor. Ohne Schalter oder
 * im nicht aktivierten Betrieb `klassisch(null)`, synchron.
 * @param {any} k @param {(umleiten: ((pid: string, tag: string, wert: string) => boolean) | null) => any} klassisch
 * @param {any} [an] Schalter — nur für Prüfungen
 */
export function rundeUmleiten(k, klassisch, an = ENTWURFSMODELL_AN) {
  if (an !== true) return klassisch(null);
  const m = betriebDer(k);
  if (!m || !betriebMarkiert(m)) return klassisch(null);
  const heute = betriebstag(new Date());
  /* Je Zelle einmal (der Rumpf kann im Zustands-Updater zweimal laufen). */
  const vorgemerkt = new Map();
  klassisch((pid, tag, wert) => {
    if (typeof tag !== "string" || !umzuleiten(m, tag, heute)) return false;
    vorgemerkt.set(`${pid}|${tag}`, { person: pid, tag, wert });
    return true;
  });
  return (async () => {
    if (!vorgemerkt.size) return;
    if (!(await gespeichert())) { k.melde(RUNDE_NICHT); return; }
    const zellen = [...vorgemerkt.values()];
    await zellenSetzen(k, zellen, (nur) => k.mUpd((x) => ({ ...x, abweichungen: { ...(x.abweichungen || {}),
      ...Object.fromEntries(zellen.filter((z) => !nur || nur.has(schluessel(z))).map((z) => [schluessel(z), z.wert])) } }), null), true);
  })();
}

/**
 * Viele Zellen setzen (mehrfachDienst): im aktivierten Betrieb aufgeteilt auf Entwurf, Sofortweg und PUT, sonst
 * `klassisch(null)` (alle Zellen, bisheriger Weg). `klassisch(nur)` schreibt nur die Zellen mit Schlüssel in `nur`.
 * @param {any} k @param {Array<{ person: string, tag: string, wert: string }>} zellen
 * @param {(nur: Set<string> | null) => any} klassisch @param {any} [an] Schalter — nur für Prüfungen
 */
export function zellenSetzen(k, zellen, klassisch, an = ENTWURFSMODELL_AN) {
  if (an !== true) return klassisch(null);
  const m = betriebDer(k);
  if (!m || !betriebMarkiert(m)) return klassisch(null);
  const jetzt = new Date();
  const heute = betriebstag(jetzt);
  const gestern = gesternVon(heute);
  /** @type {Map<string, any[]>} */ const entwurf = new Map();
  /** @type {Map<string, any[]>} */ const sofort = new Map();
  const rest = [];
  for (const z of zellen) {
    const ym = z.tag.slice(0, 7);
    if (!versionIm(m, ym) || z.tag < gestern) rest.push(z);
    else if (z.tag > heute) dazu(entwurf, ym, z);
    else dazu(sofort, `${ym}|${z.tag === heute ? "heute" : "gestern"}`, z);
  }
  if (!entwurf.size && !sofort.size) return klassisch(null);
  return zellenSenden(k, m, { entwurf, sofort, rest }, klassisch);
}

async function zellenSenden(k, m, { entwurf, sofort, rest }, klassisch) {
  const zahl = { entwurf: 0, sofort: 0, direkt: 0, nicht: 0 };
  const gruende = [];
  const angehalten = new Set();
  const version = new Map();
  const protokoll = [];
  const abw = {};
  const marken = new Map();
  let unklar = false;
  const direkt = (liste) => { if (liste.length) { klassisch(new Set(liste.map(schluessel))); zahl.direkt += liste.length; } };
  const personen = new Map((m.personen || []).map((p) => [p.id, p]));
  direkt(rest);

  /* Sofortweg: gestern vor heute (die Version läuft weiter). */
  const sofortGruppen = [...sofort.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([g, l]) => [g.split("|")[0], g.endsWith("gestern"), l]);
  for (const [ym, istGestern, liste] of sofortGruppen) {
    if (unklar || angehalten.has(ym)) { zahl.nicht += liste.length; continue; }
    const geaendert = liste.map((z) => ({ z, vorher: personen.get(z.person) ? personTag(m, personen.get(z.person), z.tag).dienstId || "-" : null }))
      .filter((x) => x.vorher !== null && x.vorher !== x.z.wert);
    for (const teil of stuecke(geaendert, 31)) {
      if (unklar || angehalten.has(ym)) { zahl.nicht += teil.length; continue; }
      const basis = version.get(ym) || versionIm(m, ym);
      let r;
      try { r = await SP.planSofortSenden({ ym, basisVersion: basis, zellen: teil.map((x) => x.z) }); }
      catch { unklar = true; continue; }
      const d = r && istObjekt(r.daten) ? r.daten : {};
      if (r.status === 200 && d.ok === true) {
        if (Number.isInteger(d.version)) version.set(ym, d.version);
        zahl.sofort += teil.length;
        for (const x of teil) { abw[schluessel(x.z)] = x.z.wert; protokoll.push(x); }
      } else if (r.status === 409 && d.code === "vergangen" && istGestern) direkt(teil.map((x) => x.z));
      else { angehalten.add(ym); zahl.nicht += teil.length; gruende.push(grundText(d)); }
    }
  }
  /* Entwurf: je Monat, Marke und Version aus der vorigen Antwort. */
  for (const [ym, liste] of entwurf) {
    let basis = version.get(ym) || versionIm(m, ym);
    let marke = markeIm(m, ym);
    for (const teil of stuecke(liste, 200)) {
      if (unklar || angehalten.has(ym)) { zahl.nicht += teil.length; continue; }
      let r;
      try { r = await SP.planEntwurfSenden({ ym, basisVersion: basis, marke, zellen: teil }); }
      catch { unklar = true; continue; }
      const d = r && istObjekt(r.daten) ? r.daten : {};
      if (r.status === 200 && d.ok === true) {
        marke = typeof d.marke === "string" ? d.marke : null;
        marken.set(ym, { marke, basis });
        zahl.entwurf += teil.length;
      } else { angehalten.add(ym); zahl.nicht += teil.length; gruende.push(grundText(d)); }
    }
  }
  await k.serverstandNachladen((s) => ({ ...s, mandanten: s.mandanten.map((x) => {
    if (x.id !== m.id) return x;
    const abweichungen = { ...(x.abweichungen || {}), ...abw };
    const entwuerfe = { ...(istObjekt(x.entwuerfe) ? x.entwuerfe : {}) };
    for (const [ym, { marke, basis }] of marken) {
      if (marke) entwuerfe[ym] = { ...(istObjekt(entwuerfe[ym]) ? entwuerfe[ym] : {}), status: "offen", basisVersion: basis, marke };
      else delete entwuerfe[ym];
    }
    return { ...x, abweichungen, entwuerfe };
  }) }));
  if (protokoll.length) {
    const zeit = new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
    k.mUpd((x) => ({ ...x, aenderungen: [...protokoll.map(({ z, vorher }) => ({ id: uid("c"), personId: z.person, datum: z.tag, von: vorher, nach: z.wert,
      zeit, regelstand: REGELSTAND.version, vorlauf: vorlauf(z.tag) })), ...(x.aenderungen || [])].slice(0, 1200) }), null);
  }
  if (unklar) { k.melde(UNKLAR); return; }
  const teile = [];
  if (zahl.entwurf) teile.push(`${zahl.entwurf} im Entwurf`);
  if (zahl.sofort) teile.push(`${zahl.sofort} sofort wirksam`);
  if (zahl.direkt) teile.push(`${zahl.direkt} direkt geändert`);
  const satz = teile.length ? `Mehrere Tage: ${teile.join(", ")}.` : "Mehrere Tage: nichts geändert.";
  k.melde(zahl.nicht ? `${satz} ${zahl.nicht} nicht gespeichert: ${gruende[0] || "unbekannt"}` : satz);
}
