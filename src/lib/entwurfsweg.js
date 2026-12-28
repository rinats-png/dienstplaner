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
   „Abweichung entfernen“ (loescheAbweichung, und nach Review W10 L-17 jeder Wert gleich der Folge — dieselbe Regel wie
   der bisherige Rumpf) geht ausdrücklich: im Entwurf als Zelle `folge: true`, im Sofortweg als `wert: null` (Review W10
   M-9: nie ein geratener Folgewert — Springer, nicht im Schichtdienst, Teilzeit). Ohne veröffentlichte Abweichung gibt
   es im Sofortweg nichts zu entfernen.
   Antworten: keine-version → bisheriger Weg; vergangen (Mitternacht dazwischen) → Sofortweg; entwurf-geaendert und
   veroeffentlichung-geaendert → nachladen und Hinweis; Netzfehler → nachladen und „Ausgang unklar“.
   P18-9b-3 — zellenSetzen (mehrfachDienst, begleitung.js): dieselbe Aufteilung für viele Zellen, je Monat mit Version:
   heute und gestern über den Sofortweg (ein Stück je Monat, W10 L-18; unveränderte Zellen nicht; „vergangen“ → gestern
   über den PUT, heute noch einmal über den Sofortweg), Tage nach heute in den Entwurf (ein Stück je Monat, mit der
   Version aus dem Sofortweg), alles andere über den PUT (nur diese Zellen) — und zwar ERST NACH den POSTs (W10 L-19:
   kein Wettlauf zwischen PUT und Sofortweg). Größere Monate als die Grenzen des Servers gehen in Stücken; scheitert ein
   Stück, hält der Monat an, und die Meldung sagt, dass er nur teilweise gespeichert ist. Am Ende nachladen, das
   Änderungsprotokoll der Sofortzellen und eine Meldung mit den Zahlen, den Hinweiszahlen des Entwurfs und dem Grund.
   P18-9b-4 — rundeUmleiten (rundeUebernehmen, planung.js): Der bisherige Rumpf speichert die Runde wie bisher (Status,
   nicht Übernommenes, aufgehobene Abwesenheiten, Bestätigungen), leitet aber übernommene Einträge in Monaten mit Version ab
   gestern um, statt sie in `abweichungen` zu schreiben. Nach dem Speichern (Muster L-8) gehen sie über zellenSetzen —
   erst dann, denn der Rumpf läuft im Zustands-Updater, den React aufschieben kann (Review W10 M-11). Scheitert das
   Speichern, wird nichts gesendet. Was nicht gespeichert ist (Speichern gescheitert, Absage, Netzfehler), steht danach
   mit Grund „nichtgespeichert“ an der Runde, die Zähler stimmen, und die Runde ist wieder „geschlossen“ — der Knopf
   „Übernehmen“ erscheint erneut (Review W10 M-10; ein neuer Versuch ist für bereits Übernommenes ohne Wirkung).
   Bei ENTWURFSMODELL_AN = false rufen zelleSetzen, zellenSetzen und rundeUmleiten nur den bisherigen Weg, synchron, ohne
   den Stand zu lesen.
   ========================================================================== */
import { ENTWURFSMODELL_AN, betriebMarkiert } from "../../server/lib/entwurfsmodell.mjs";
import { betriebstag } from "../../server/lib/betriebszeit.mjs";
import { einheitAm, schichtfolgeOffen, planDienst } from "../../server/lib/fachpruefung.mjs";
import { bestaetigungVermerken, darfEinheit, personTag, vorlauf } from "./fachlogik.js";
import { uid } from "./format.js";
import { REGELSTAND } from "../regelwerk.js";
import { sofortOderKlassisch, betriebDer, eigenesSpeichernAbschliessen } from "./sofortweg.js";
import * as SP from "../speicher.js";

/* Für Wege, die vor zellenSetzen wissen müssen, ob sie in einem Speichervorgang schreiben dürfen (abwesenheit-einteilungen.js). */
export { ENTWURFSMODELL_AN };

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

/** Grenzen je Anfrage — gleich den Grenzen des Servers (plan-entwurf.mjs, plan-sofort.mjs; Test p18-9b3). */
export const ENTWURF_ZELLEN_JE = 5000;
export const SOFORT_ZELLEN_JE = 1000;

/* L-17: Entfernt der bisherige Rumpf hier die Abweichung? Genau seine Regel, außer die Folge ist der Oberfläche
   unbekannt: setzeAbweichung und mehrfachDienst vergleichen mit dem Plan der Person (planDienst, Review W10 L-22 und
   Entscheidung des Koordinators). */
function wieFolge(m, p, d, wert) {
  if (schichtfolgeOffen(p, d)) return false;
  const plan = planDienst(m, p, d, einheitAm(p, d));
  return (wert === "-" && !plan) || wert === plan;
}
/** Regel von mehrfachDienst (begleitung.js) für zellenSetzen. */
export const FOLGE_MEHRFACH = Object.freeze({ folge: (m, p, d, wert) => wieFolge(m, p, d, wert) });
const hatAbweichung = (m, key) => istObjekt(m.abweichungen) && typeof m.abweichungen[key] === "string";
/* Zelle für die Anfrage: Entwurf `folge: true`, Sofortweg `wert: null`. */
const fuerEntwurf = (z) => (z.folge ? { person: z.person, tag: z.tag, folge: true } : { person: z.person, tag: z.tag, wert: z.wert });
const fuerSofort = (z) => ({ person: z.person, tag: z.tag, wert: z.folge ? null : z.wert });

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
 * @param {any} k Kontext der Aktionen @param {{ pid: string, d: string, wert?: string, zurueck?: boolean, best?: any }} args
 * @param {() => any} klassisch @param {any} [an] Schalter — nur für Prüfungen
 */
export function zelleSetzen(k, args, klassisch, an = ENTWURFSMODELL_AN) {
  if (an !== true) return klassisch();
  const m = betriebDer(k);
  const p = m && Array.isArray(m.personen) ? m.personen.find((x) => x.id === args.pid) : null;
  if (!p || typeof args.d !== "string") return klassisch();
  /* Bereich wie im bisherigen Weg (er meldet „Keine Berechtigung“); der Server prüft ohnehin. */
  if (!darfEinheit({ db: k.ref.current, mandant: m, person: k.sitz.person, rolle: "kunde" }, einheitAm(p, args.d))) return klassisch();
  if (!args.zurueck && typeof args.wert !== "string") return klassisch();
  /* M-9/L-17: Abweichung entfernen ausdrücklich, nie ein geratener Wert. */
  const folge = args.zurueck === true || wieFolge(m, p, args.d, args.wert);
  const einzel = { pid: args.pid, d: args.d, wert: folge ? null : args.wert, nach: folge ? planDienst(m, p, args.d) || "-" : args.wert,
    ...(args.best ? { best: args.best } : {}) };   // ANW-T03-1: Bestätigungen des Warndialogs gehen mit dem Sofortweg
  const zellen = [fuerEntwurf({ person: args.pid, tag: args.d, wert: args.wert, folge })];
  const weg = entwurfswegFuer(m, zellen, new Date(), an);
  if (!weg) return sofortOderKlassisch(k, "einzel", einzel, klassisch, an);
  return entwurfSenden(k, m.id, { ...weg, zellen }, () => sofortOderKlassisch(k, "einzel", einzel, klassisch, an), klassisch);
}

/* P18-13 F-1: Vor jedem POST des Entwurfswegs die eigene Speicherwarteschlange abschließen. Der POST schreibt den Kern
   (`entwuerfe`, `entwurfAbweichungen`) und hebt den Stand an; ein danach gesendeter eigener PUT mit dem ETag von vorher
   träfe im Drei-Wege-Abgleich auf den geänderten Kern (409 `kernBetroffen`, „Gleichzeitig bearbeitet“ gegen die eigene
   Änderung). Steht danach noch etwas aus (Konflikt mit einer anderen Person, Netz), geht nichts in den Entwurf — die
   Konflikterkennung bleibt unberührt. */
export const EIGENES_OFFEN = "Eine eigene Änderung ist noch nicht gespeichert — nicht in den Entwurf übernommen. Bitte zuerst die Speicherlage klären, dann erneut versuchen.";
/* Die Vorstufe selbst steht in sofortweg.js (dort ebenfalls gebraucht; entwurfsweg.js importiert sofortweg.js, nicht umgekehrt). */
export { eigenesSpeichernAbschliessen };

async function entwurfSenden(k, mandantId, rumpf, sofort, klassisch) {
  if (!(await eigenesSpeichernAbschliessen())) { k.melde(EIGENES_OFFEN); return; }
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
const NICHT_GESPEICHERT = "nichtgespeichert";

/* M-10: nicht Gespeichertes an der Runde nachtragen, Zähler korrigieren, Runde wieder öffnen (neuer Versuch). */
function rundeNachtragen(k, id, zellen) {
  if (!zellen.length) return;
  const keys = new Set(zellen.map(schluessel));
  k.mUpd((x) => ({ ...x, selbstplanung: (x.selbstplanung || []).map((r) => {
    if (r.id !== id) return r;
    const bisher = (Array.isArray(r.nichtUebernommen) ? r.nichtUebernommen : []).filter((e) => !keys.has(`${e.personId}|${e.datum}`));
    const dazu = zellen.map((z) => ({ personId: z.person, datum: z.tag, dienstId: z.wert, grund: NICHT_GESPEICHERT }));
    return { ...r, status: "geschlossen", uebernommen: Math.max(0, (Number(r.uebernommen) || 0) - zellen.length),
      verworfen: (Number(r.verworfen) || 0) + zellen.length, nichtUebernommen: [...bisher, ...dazu] };
  }) }), null);
}

const ZUSAGE_TEXTE = {
  "luecke-geschlossen": () => "Die Lücke ist inzwischen besetzt — danke für die Bereitschaft.",
  /* M-12: auch Altangebote ohne Marke. */
  "angebot-unbekannt": () => "Dieses Angebot gilt nicht mehr. Bitte die Planung um ein neues Angebot.",
};

/**
 * Antwort auf ein Einsatzangebot der Planung (Review W10 M-12, Variante (a)): Zusage über POST /api/einsatz-zusagen,
 * Absage über POST /api/einsatz-absagen — unabhängig vom Schalter, nie über den PUT (der war für Beschäftigte
 * wirkungslos). Erfolg meldet die Oberfläche nur auf eine Serverantwort mit Wirkung (200, ok, geschrieben); danach und
 * bei jeder Absage des Servers wird der Stand nachgeladen. „planung-entscheidet“ ist ein Hinweis mit dem Text des Servers.
 * @param {any} k @param {string} id Kennung des Angebots @param {boolean} ja Zusage (sonst Absage)
 */
export async function einsatzBeantworten(k, id, ja) {
  let r;
  /* Eine eigene, noch nicht gesendete Änderung (etwa die gemerkte Tour) geht VOR der Antwort hinaus: Sonst schreibt der Server die Zusage
     und der verzögerte Speichervorgang trägt danach den Stand davor zurück — für die Schichtverantwortung mit 403 („Bestehende Einträge
     lassen sich nicht löschen“), sichtbar als Meldung „nicht gespeichert“ nach der eigenen Zusage (Browserablauf A3). */
  try { await SP.schreibenAbschliessen(); } catch { /* der Speicher meldet gescheiterte Schreibvorgänge selbst */ }
  try { r = await (ja ? SP.einsatzZusagen : SP.einsatzAbsagen)({ anfrage: id }); }
  catch {
    await k.serverstandNachladen((s) => s);
    k.melde(UNKLAR);
    return { ok: false, code: "netzfehler", text: UNKLAR };
  }
  const d = r && istObjekt(r.daten) ? r.daten : {};
  if (d.neuAnmelden === true) {
    const text = String(d.text || d.fehler || "Bitte neu anmelden.");
    k.melde(text);
    return { ok: false, code: "neu-anmelden", text };
  }
  await k.serverstandNachladen((s) => s);
  if (r.status === 200 && d.ok === true && d.geschrieben === true) {
    const text = ja ? "Zusage erfasst, du bist eingeteilt." : "Absage erfasst.";
    k.melde(text);
    return { ok: true, text };
  }
  /* planung-entscheidet: der Hinweistext des Servers (grundText nimmt d.text). */
  const t = ZUSAGE_TEXTE[d.code];
  const text = t ? t() : grundText(d);
  k.melde(text);
  return { ok: false, code: d.code || "abgewiesen", text };
}

/**
 * Übernahme einer Selbstplanungsrunde: `klassisch(umleiten)` ist der bisherige Rumpf; `umleiten(pid, tag, wert)` sagt, ob
 * ein übernommener Eintrag umgeleitet (nicht in `abweichungen` geschrieben) wird — false, "entwurf" oder "sofort" — und
 * merkt ihn vor. Die Bestätigungen der Sofortweg-Zellen gehen nur mit dem Sofortweg (eine je Befund und Zelle). Ohne
 * Schalter oder im nicht aktivierten Betrieb `klassisch(null)`, synchron.
 * @param {any} k @param {string} id Runde
 * @param {(umleiten: ((pid: string, tag: string, wert: string) => boolean) | null) => any} klassisch
 * @param {any} [best] Auswahl und Bestätigung aus dem Warndialog (L-23: gehen mit dem Sofortweg)
 * @param {any} [an] Schalter — nur für Prüfungen
 */
export function rundeUmleiten(k, id, klassisch, best = null, an = ENTWURFSMODELL_AN) {
  if (an !== true) return klassisch(null);
  const m = betriebDer(k);
  if (!m || !betriebMarkiert(m)) return klassisch(null);
  const heute = betriebstag(new Date());
  /* M-11: ob es etwas umzuleiten gibt, steht VOR dem Updater fest (aus dem Stand, nicht aus dem Rumpf) — der Rumpf
     selbst läuft womöglich erst später. Gesendet wird, was der Rumpf vorgemerkt hat, nach dem Speichern. */
  const runde = (m.selbstplanung || []).find((r) => r && r.id === id);
  const kandidaten = !!runde && (runde.eintraege || []).some((e) => e && typeof e.datum === "string" && umzuleiten(m, e.datum, heute));
  /* Je Zelle einmal (der Rumpf kann im Zustands-Updater zweimal laufen). */
  const vorgemerkt = new Map();
  klassisch((pid, tag, wert) => {
    if (typeof tag !== "string" || !umzuleiten(m, tag, heute)) return false;
    vorgemerkt.set(`${pid}|${tag}`, { person: pid, tag, wert });
    /* Entscheidung 3 (Koordinator): der Weg, damit der Rumpf die Bestätigungen des Sofortwegs nicht auch im PUT vermerkt. */
    return tag > heute ? "entwurf" : "sofort";
  });
  if (!kandidaten) return;
  return (async () => {
    const ok = await gespeichert();
    const zellen = [...vorgemerkt.values()];
    if (!zellen.length) return;
    if (!ok) { rundeNachtragen(k, id, zellen); k.melde(RUNDE_NICHT, null); return; }
    /* L-23: die Bestätigungen des Dialogs für genau diese Zellen. */
    const bestFuer = (teil) => {
      const keys = new Set(teil.map(schluessel));
      return best && Array.isArray(best.eintraege) ? { ...best, eintraege: best.eintraege.filter((e) => e && keys.has(`${e.personId}|${e.datum}`)) } : null;
    };
    const aus = await zellenSetzen(k, zellen, (nur) => k.mUpd((x) => {
      const diese = zellen.filter((z) => !nur || nur.has(schluessel(z)));
      /* W10 L-25: fällt der Sofortweg (vergangen) auf den PUT zurück, gehen die Bestätigungen dieser Zellen mit ihm. */
      return bestaetigungVermerken({ ...x, abweichungen: { ...(x.abweichungen || {}), ...Object.fromEntries(diese.map((z) => [schluessel(z), z.wert])) } },
        bestFuer(diese), k.wer(), "selbstplanung");
    }, null),
    { titel: "Runde", bestaetigungen: (teil) => bestaetigungVermerken({ bestaetigungen: [] }, bestFuer(teil), k.wer(), "selbstplanung").bestaetigungen || [] }, true);
    const nicht = aus && aus.nicht instanceof Set ? aus.nicht : new Set();
    rundeNachtragen(k, id, zellen.filter((z) => nicht.has(schluessel(z))));
  })();
}

/**
 * Viele Zellen setzen (mehrfachDienst): im aktivierten Betrieb aufgeteilt auf Entwurf, Sofortweg und PUT, sonst
 * `klassisch(null)` (alle Zellen, bisheriger Weg). `klassisch(nur)` schreibt nur die Zellen mit Schlüssel in `nur`.
 * @param {any} k @param {Array<{ person: string, tag: string, wert: string }>} zellen
 * @param {(nur: Set<string> | null) => any} klassisch
 * @param {{ folge?: (m: any, p: any, d: string, wert: string) => boolean, titel?: string,
 *   bestaetigungen?: (zellen: any[]) => any[] }} [opt] folge: Regel, nach der der bisherige Rumpf die Abweichung entfernt
 *   (L-17); ohne sie wird jeder Wert ausdrücklich gesetzt (Selbstplanung). titel: Anfang der Meldung („Mehrere Tage“,
 *   „Runde“). bestaetigungen: Bestätigungen für die Zellen eines Sofortweg-Stücks (L-23).
 *   Ergebnis: `{ nicht }` — Schlüssel der nicht gespeicherten Zellen.
 * @param {any} [an] Schalter — nur für Prüfungen
 */
export function zellenSetzen(k, zellen, klassisch, opt = {}, an = ENTWURFSMODELL_AN) {
  if (an !== true) return klassisch(null);
  const m = betriebDer(k);
  if (!m || !betriebMarkiert(m)) return klassisch(null);
  const jetzt = new Date();
  const heute = betriebstag(jetzt);
  const gestern = gesternVon(heute);
  /** @type {Map<string, any[]>} */ const entwurf = new Map();
  /** @type {Map<string, any[]>} */ const sofort = new Map();
  const rest = [];
  const personen = new Map((m.personen || []).map((p) => [p.id, p]));
  for (const z0 of zellen) {
    const ym = z0.tag.slice(0, 7);
    if (!versionIm(m, ym) || z0.tag < gestern) { rest.push(z0); continue; }
    const p = personen.get(z0.person);
    const z = p && opt && typeof opt.folge === "function" && opt.folge(m, p, z0.tag, z0.wert) ? { ...z0, folge: true } : z0;
    if (z.tag > heute) dazu(entwurf, ym, z);
    else dazu(sofort, ym, z);
  }
  if (!entwurf.size && !sofort.size) return klassisch(null);
  return zellenSenden(k, m, { entwurf, sofort, rest, heute, titel: (opt && opt.titel) || "Mehrere Tage",
    bestaetigungen: opt && typeof opt.bestaetigungen === "function" ? opt.bestaetigungen : null }, klassisch);
}

async function zellenSenden(k, m, { entwurf, sofort, rest, heute, titel, bestaetigungen }, klassisch) {
  /* F-1: wie entwurfSenden — erst die eigene Warteschlange, dann die POSTs; sonst nichts gespeichert. */
  if (!(await eigenesSpeichernAbschliessen())) {
    k.melde(`${titel}: ${EIGENES_OFFEN}`);
    return { nicht: new Set([...[...sofort.values(), ...entwurf.values()].flat(), ...rest].map(schluessel)) };
  }
  const zahl = { entwurf: 0, sofort: 0, direkt: 0, nicht: 0 };
  const hinweise = { sperrend: 0, warnend: 0 };
  const gruende = [];
  const angehalten = new Set();
  const teilweise = new Set();
  const version = new Map();
  const protokoll = [];
  const abw = {};
  const marken = new Map();
  const spaeterDirekt = [...rest];
  /** @type {Set<string>} */ const nichtGespeichert = new Set();
  const nichtMerken = (zs) => { for (const z of zs) nichtGespeichert.add(schluessel(z)); };
  let unklar = false;
  const personen = new Map((m.personen || []).map((p) => [p.id, p]));
  /* L-23: Sofortweg und Entwurf halten je für sich an — eine Absage des Sofortwegs stoppt nicht den Entwurf. Teilweise
     heißt: derselbe Weg hatte im Monat schon ein gelungenes Stück. */
  const scheitern = (weg, ym, n, d) => {
    if (weg === "sofort" ? version.has(ym) : marken.has(ym)) teilweise.add(ym);
    angehalten.add(`${weg}|${ym}`); zahl.nicht += n; gruende.push(grundText(d));
  };
  const nichtZaehlen = (zs) => { zahl.nicht += zs.length; nichtMerken(zs); };

  /* Sofortweg: je Monat gestern und heute in einem Stück; nur Zellen, die etwas ändern. */
  const sofortSenden = async (ym, liste) => {
    for (const teil of stuecke(liste, SOFORT_ZELLEN_JE)) {
      if (unklar || angehalten.has(`sofort|${ym}`)) { nichtZaehlen(teil.map((x) => x.z)); continue; }
      const best = bestaetigungen ? bestaetigungen(teil.map((x) => x.z)) : [];
      let r;
      try { r = await SP.planSofortSenden({ ym, basisVersion: version.get(ym) || versionIm(m, ym), zellen: teil.map((x) => fuerSofort(x.z)),
        ...(best.length ? { bestaetigungen: best } : {}) }); }
      catch { unklar = true; nichtMerken(teil.map((x) => x.z)); continue; }
      const d = r && istObjekt(r.daten) ? r.daten : {};
      if (r.status === 200 && d.ok === true) {
        if (Number.isInteger(d.version)) version.set(ym, d.version);
        zahl.sofort += teil.length;
        for (const x of teil) { abw[schluessel(x.z)] = x.z.folge ? null : x.z.wert; protokoll.push(x); }
      } else if (r.status === 409 && d.code === "vergangen" && teil.some((x) => x.z.tag < heute)) {
        /* Gestern ist vorbei: gestern über den PUT (nach den POSTs), heute noch einmal über den Sofortweg. */
        spaeterDirekt.push(...teil.filter((x) => x.z.tag < heute).map((x) => x.z));
        const heuteTeil = teil.filter((x) => x.z.tag >= heute);
        if (heuteTeil.length) await sofortSenden(ym, heuteTeil);
      } else { scheitern("sofort", ym, teil.length, d); nichtMerken(teil.map((x) => x.z)); }
    }
  };
  for (const [ym, liste] of sofort) {
    const geaendert = liste.map((z) => {
      const p = personen.get(z.person);
      if (!p) return null;
      const vorher = personTag(m, p, z.tag).dienstId || "-";
      if (z.folge) return hatAbweichung(m, schluessel(z)) ? { z, vorher, nach: planDienst(m, p, z.tag) || "-" } : null;
      return vorher !== z.wert ? { z, vorher, nach: z.wert } : null;
    }).filter(Boolean);
    await sofortSenden(ym, geaendert);
  }
  /* Entwurf: je Monat ein Stück (größere in Stücken), Version aus dem Sofortweg, Marke aus der vorigen Antwort. */
  for (const [ym, liste] of entwurf) {
    const basis = version.get(ym) || versionIm(m, ym);
    let marke = markeIm(m, ym);
    for (const teil of stuecke(liste, ENTWURF_ZELLEN_JE)) {
      if (unklar || angehalten.has(`entwurf|${ym}`)) { nichtZaehlen(teil); continue; }
      let r;
      try { r = await SP.planEntwurfSenden({ ym, basisVersion: basis, marke, zellen: teil.map(fuerEntwurf) }); }
      catch { unklar = true; nichtMerken(teil); continue; }
      const d = r && istObjekt(r.daten) ? r.daten : {};
      if (r.status === 200 && d.ok === true) {
        marke = typeof d.marke === "string" ? d.marke : null;
        marken.set(ym, { marke, basis });
        zahl.entwurf += teil.length;
        if (istObjekt(d.hinweise)) { hinweise.sperrend += Number(d.hinweise.sperrend) || 0; hinweise.warnend += Number(d.hinweise.warnend) || 0; }
      } else { scheitern("entwurf", ym, teil.length, d); nichtMerken(teil); }
    }
  }
  await k.serverstandNachladen((s) => ({ ...s, mandanten: s.mandanten.map((x) => {
    if (x.id !== m.id) return x;
    const abweichungen = { ...(x.abweichungen || {}) };
    for (const [key, wert] of Object.entries(abw)) { if (wert === null) delete abweichungen[key]; else abweichungen[key] = wert; }
    const entwuerfe = { ...(istObjekt(x.entwuerfe) ? x.entwuerfe : {}) };
    for (const [ym, { marke, basis }] of marken) {
      if (marke) entwuerfe[ym] = { ...(istObjekt(entwuerfe[ym]) ? entwuerfe[ym] : {}), status: "offen", basisVersion: basis, marke };
      else delete entwuerfe[ym];
    }
    return { ...x, abweichungen, entwuerfe };
  }) }));
  /* L-19: der PUT erst jetzt, nach allen POSTs und dem Nachladen. */
  if (spaeterDirekt.length) { klassisch(new Set(spaeterDirekt.map(schluessel))); zahl.direkt += spaeterDirekt.length; }
  if (protokoll.length) {
    const zeit = new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
    k.mUpd((x) => ({ ...x, aenderungen: [...protokoll.map(({ z, vorher, nach }) => ({ id: uid("c"), personId: z.person, datum: z.tag, von: vorher, nach,
      zeit, regelstand: REGELSTAND.version, vorlauf: vorlauf(z.tag) })), ...(x.aenderungen || [])].slice(0, 1200) }), null);
  }
  if (unklar) { k.melde(UNKLAR, null); return { nicht: nichtGespeichert }; }
  const teile = [];
  if (zahl.entwurf) teile.push(`${zahl.entwurf} im Entwurf`);
  if (zahl.sofort) teile.push(`${zahl.sofort} sofort wirksam`);
  if (zahl.direkt) teile.push(`${zahl.direkt} direkt geändert`);
  let satz = teile.length ? `${titel}: ${teile.join(", ")}.` : `${titel}: nichts geändert.`;
  const befunde = [];
  if (hinweise.sperrend) befunde.push(`${hinweise.sperrend} sperrende${hinweise.sperrend === 1 ? "r Befund" : " Befunde"}`);
  if (hinweise.warnend) befunde.push(`${hinweise.warnend} Warnung${hinweise.warnend === 1 ? "" : "en"}`);
  if (befunde.length) satz += ` Die Prüfung des Entwurfs meldet ${befunde.join(" und ")}.`;
  if (zahl.nicht) satz += ` ${zahl.nicht} nicht gespeichert: ${gruende[0] || "unbekannt"}`;
  if (teilweise.size) satz += ` Achtung: ${[...teilweise].sort().join(", ")} nur teilweise gespeichert.`;
  k.melde(satz, zahl.direkt ? undefined : null);   // nur direkt Geändertes lässt sich zurücknehmen
  return { nicht: nichtGespeichert };
}
