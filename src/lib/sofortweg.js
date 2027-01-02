/* ==========================================================================
   P18-9a — Tausch und Vergabe über den Sofortweg (WP-23 Option C, P18-8), dunkel
   --------------------------------------------------------------------------
   Im aktivierten Betrieb (Marke) geht die Planänderung eines Tausches (Tauschbörse) oder einer Vergabe (offene Schicht)
   für heute und künftige Tage eines Monats mit Version über POST /api/plan-sofort: neue Version, Mitteilung „sofort
   wirksam“ vom Server. Ein Dienst von gestern, der über Mitternacht noch läuft, zählt wie heute (Review W10 M-3). Danach
   schreibt die Oberfläche wie bisher den Rest (Status der Anfrage oder Ausschreibung, Änderungsprotokoll, Antwort an die
   übrigen) — ohne die Planänderung und ohne eigene Mitteilung `planGeaendert` (die schickt der Server).
   Die Version des Monats liest die Oberfläche aus dem Spiegel `freigaben[ym].stand` (P18-4); `veroeffentlichung` selbst
   ist ein reines Serverfeld (P18-2). Antwortet der Server „keine-version“ oder „vergangen“ (Mitternacht dazwischen, W10
   I-2), läuft der bisherige Weg (PUT).
   Bei ENTWURFSMODELL_AN = false ruft sofortOderKlassisch nur den bisherigen Weg, synchron und unverändert.
   ========================================================================== */
import { ENTWURFSMODELL_AN, betriebMarkiert } from "../../server/lib/entwurfsmodell.mjs";
import { betriebstag } from "../../server/lib/betriebszeit.mjs";
import { schutzSperre, personTag, abwesenheitAm, abwesenheitTagAufheben, abwArt, bestaetigungVermerken, anBereichErlaubt, vorlauf } from "./fachlogik.js";
import { baueMitteilung } from "./zustellung.js";
import { fKurz } from "./datum.js";
import { uid } from "./format.js";
import { REGELSTAND } from "../regelwerk.js";
import * as SP from "../speicher.js";
import { zuteilungVeraltet, vergabeVeraltet } from "./veraltet.js";
import { behalten } from "./mitteilungsliste.js";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/**
 * Geht diese Änderung über den Sofortweg? (rein) — { ym, basisVersion } oder null (bisheriger Weg).
 * @param {any} m Betrieb (Sicht der Oberfläche) @param {Array<{person: string, tag: string, wert: any}>} zellen
 * @param {Date} jetzt @param {any} [an] Schalter — nur für Prüfungen
 */
export function sofortwegFuer(m, zellen, jetzt, an = ENTWURFSMODELL_AN) {
  if (an !== true || !istObjekt(m) || !betriebMarkiert(m) || !Array.isArray(zellen) || !zellen.length) return null;
  const heute = betriebstag(jetzt);
  const ym = String(zellen[0].tag).slice(0, 7);
  if (!zellen.every((z) => istObjekt(z) && typeof z.tag === "string" && z.tag.startsWith(`${ym}-`))) return null;
  /* Review 9a-1: Für gestern immer zuerst der Sofortweg — die Dienstzeit der Version kennt nur der Server (P18-2); er
     antwortet „vergangen“, wenn der Dienst vorbei ist, dann der PUT. Sonst bliebe ein Dienst wie 20–14 nach 12:00 auf
     beiden Wegen gesperrt. Vorgestern und früher: der PUT. */
  const gestern = new Date(Date.parse(`${heute}T12:00:00Z`) - 86400000).toISOString().slice(0, 10);
  if (!zellen.every((z) => z.tag >= gestern)) return null;
  const f = istObjekt(m.freigaben) ? m.freigaben[ym] : null;
  const basisVersion = istObjekt(f) && Number.isInteger(f.stand) && f.stand >= 1 ? f.stand : null;
  return basisVersion ? { ym, basisVersion } : null;
}

const name = (m, id) => { const p = m.personen.find((y) => y.id === id); return p ? `${p.vorname} ${p.nachname}` : "?"; };
const jetztText = () => new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
const durchText = (k) => {
  const p = k && k.sitz && k.sitz.person;
  const n = p ? [p.vorname, p.nachname].filter(Boolean).join(" ") : "";
  if (n) return n;
  const w = k && typeof k.wer === "function" ? k.wer() : null;
  return typeof w === "string" ? w : (w && w.name) || "";
};

/* Plan je Art (rein, auf dem Stand der Oberfläche): null = bisheriger Weg (er meldet seine Fälle selbst). */
function tauschPlan(m, { id, interessentId }) {
  const a = (m.anfragen || []).find((x) => x.id === id);
  const pA = a && m.personen.find((x) => x.id === a.personId), pI = m.personen.find((x) => x.id === interessentId);
  if (!a || !pA || !pI || zuteilungVeraltet(m, id, interessentId, null)) return null;
  const daVon = (p) => (p ? m.dienstarten.find((x) => x.id === personTag(m, p, a.von).dienstId) : null);
  if (schutzSperre(m, pI, a.von, daVon(pA)) || schutzSperre(m, pA, a.von, daVon(pI))) return null;
  const t1 = personTag(m, pA, a.von), t2 = personTag(m, pI, a.von);
  return { zellen: [{ person: a.personId, tag: a.von, wert: t2.dienstId || "-" }, { person: interessentId, tag: a.von, wert: t1.dienstId || "-" }],
    aktion: "tausch", text: "Tausch zugeteilt" };
}
function vergabePlan(m, { asId, personId, best }) {
  const a = (m.ausschreibungen || []).find((x) => x.id === asId);
  const p = m.personen.find((x) => x.id === personId);
  const da = a && m.dienstarten.find((x) => x.id === a.dienstId);
  if (!a || !p || vergabeVeraltet(m, asId, personId, best)) return null;
  if (schutzSperre(m, p, a.datum, da)) return null;
  if (abwesenheitAm(m, personId, a.datum)) {
    if (!(best && best.abwesenheitAufheben)) return null;
    /* Die Abwesenheit geht über den PUT, die Einteilung über den Sofortweg — nicht in einem Zug (die Fachprüfung des
       Sofortwegs sähe die Abwesenheit noch). L-8: erst aufheben und speichern, dann vergeben (erstAufheben). */
    return { zellen: [{ person: personId, tag: a.datum, wert: a.dienstId }], aufheben: { personId, tag: a.datum, dienst: da ? da.name : a.dienstId } };
  }
  return { zellen: [{ person: personId, tag: a.datum, wert: a.dienstId }], aktion: "ausschreibung", text: "Offene Schicht vergeben" };
}

/* P18-9b-2: Einzeländerung der Planbearbeitung (setzeAbweichung/loescheAbweichung) für heute und gestern. */
function einzelPlan(m, { pid, d, wert, nach }) {
  const p = m.personen.find((x) => x.id === pid);
  if (!p || typeof d !== "string" || !(wert === null || typeof wert === "string")) return null;
  const vorher = personTag(m, p, d).dienstId || "-";
  /* Review W10 M-9/L-17: wert null entfernt die veröffentlichte Abweichung — ohne sie gibt es nichts zu tun. */
  if (wert === null) {
    const abw = m.abweichungen && typeof m.abweichungen[`${pid}|${d}`] === "string";
    return abw ? { zellen: [{ person: pid, tag: d, wert: null }], aktion: "plan", vorher, nach: typeof nach === "string" ? nach : "-" } : null;
  }
  if (vorher === wert) return null;
  return { zellen: [{ person: pid, tag: d, wert }], aktion: "plan", vorher, nach: wert };
}

function einsprungPlan(m, { pid, d, dienstId, best }) {
  const p = m.personen.find((x) => x.id === pid);
  const da = m.dienstarten.find((x) => x.id === dienstId);
  if (!p || typeof d !== "string") return null;
  if (schutzSperre(m, p, d, da)) return null;
  const abw = abwesenheitAm(m, pid, d);
  if (abw) {
    if (!(best && best.abwesenheitAufheben)) return null;
    /* Wie bei der Vergabe: erst die Abwesenheit aufheben und speichern (PUT), dann einteilen (Sofortweg, L-8). */
    return { zellen: [{ person: pid, tag: d, wert: dienstId }], aufheben: { personId: pid, tag: d, dienst: da ? da.name : dienstId } };
  }
  const vorher = personTag(m, p, d).dienstId;
  if (vorher === dienstId) return null;
  return { zellen: [{ person: pid, tag: d, wert: dienstId }], aktion: "einsprung", text: "Ersatz eingeteilt", vorher };
}

/* Danach: der Rest wie bisher, ohne Planänderung und ohne `planGeaendert` (Server).
   S2-16: Hat der Server das Tauschgesuch atomar abgeschlossen (`tauschAbgeschlossen: true`), kein zweiter PUT.
   Andernfalls Fallback mit ehrlicher Warnung und Nachladen, falls das Folgeschreiben scheitert. */
async function tauschDanach(k, { id, interessentId }, d) {
  if (d && d.tauschAbgeschlossen === true) {
    const m = betriebDer(k);
    const a = m && (m.anfragen || []).find((x) => x.id === id);
    if (a && a.status === "genehmigt") {
      k.melde(`Tausch bestätigt: ${name(m, a.personId)} und ${name(m, interessentId)}.`);
      return;
    }
    k.melde("Tausch wurde serverseitig gespeichert — bitte den Stand des Tauschgesuchs prüfen.");
    return;
  }
  try {
    k.mUpd((m) => {
      const a = (m.anfragen || []).find((x) => x.id === id); if (!a) return m;
      const jetzt = jetztText();
      const durch = durchText(k);
      k.melde(`Tausch bestätigt: ${name(m, a.personId)} und ${name(m, interessentId)}.`);
      /* Die Änderungshistorie schreibt der Server im selben Schreiben wie den Tausch (`tausch: true`). */
      return { ...m,
        anfragen: m.anfragen.map((x) => (x.id === id
          ? { ...x, status: "genehmigt", partnerId: interessentId, antwort: `getauscht mit ${name(m, interessentId)}`, entschieden: jetzt, durch } : x)),
        nachrichten: [
          baueMitteilung(m, a.personId, "antragEntschieden", `Tausch am ${fKurz(a.von)} bestätigt`, `Getauscht mit ${name(m, interessentId)}.`, "meine"),
          ...(m.nachrichten || [])].filter(Boolean).filter(behalten) };
    }, "Tausch zugeteilt");
    await SP.schreibenAbschliessen();
    if (SP.schreibenAusstehend() || SP.ausstehend()) {
      await k.serverstandNachladen((s) => s);
      k.melde("Der Plan wurde getauscht, aber der Antragsstatus ist noch nicht gespeichert. Der Stand wurde neu geladen — bitte den Antrag prüfen.");
    }
  } catch {
    await k.serverstandNachladen((s) => s);
    k.melde("Der Plan wurde getauscht, aber der Antragsstatus konnte nicht aktualisiert werden. Der Stand wurde neu geladen — bitte den Antrag prüfen.");
  }
}
function vergabeDanach(k, { asId, personId }) {
  k.mUpd((m) => {
    const a = (m.ausschreibungen || []).find((x) => x.id === asId); if (!a) return m;
    const jetzt = jetztText();
    const nachr = (a.bewerbungen || []).filter((b) => b.personId !== personId)
      .filter((b) => anBereichErlaubt(k.sitz, m.personen.find((x) => x.id === b.personId)))
      .map((b) => baueMitteilung(m, b.personId, "antragEntschieden", `Schicht am ${fKurz(a.datum)} anderweitig vergeben`,
        "Danke für die Meldung — beim nächsten Mal hast du Vorrang.", "offene"))
      .filter(Boolean);
    k.melde(`${name(m, personId)} eingeteilt.`);
    return { ...m,
      aenderungen: [{ id: uid("c"), personId, datum: a.datum, von: "-", nach: a.dienstId,
        zeit: jetzt, regelstand: REGELSTAND.version, vorlauf: vorlauf(a.datum) }, ...(m.aenderungen || [])].slice(0, 800),
      ausschreibungen: m.ausschreibungen.map((x) => (x.id !== asId ? x : { ...x, status: "vergeben", vergebenAn: personId, vergebenZeit: jetzt })),
      nachrichten: [...nachr, ...(m.nachrichten || [])].filter(behalten) };
  }, "Offene Schicht vergeben");
}

function einsprungDanach(k, { pid, d, dienstId }, { vorher }) {
  k.mUpd((m) => {
    const p = m.personen.find((x) => x.id === pid); if (!p) return m;
    const jetzt = jetztText();
    /* Der Text nennt den Stand vor dem Senden (nach dem Nachladen ist die Person schon eingeteilt). */
    k.melde(vorher ? `${p.vorname} ${p.nachname} für ${fKurz(d)} umgeteilt.` : `${p.vorname} ${p.nachname} für ${fKurz(d)} eingeteilt.`);
    return { ...m,
      einspruenge: [{ id: uid("s"), personId: pid, datum: d, dienstId, zeit: jetzt }, ...(m.einspruenge || [])].slice(0, 500),
      aenderungen: [{ id: uid("c"), personId: pid, datum: d, von: "-", nach: dienstId,
        zeit: jetzt, regelstand: REGELSTAND.version, vorlauf: vorlauf(d) }, ...(m.aenderungen || [])].slice(0, 800) };
  }, "Ersatz eingeteilt");
}

function einzelDanach(k, { pid, d }, { vorher, nach }) {
  k.mUpd((m) => ({ ...m,
    aenderungen: [{ id: uid("c"), personId: pid, datum: d, von: vorher, nach,
      zeit: jetztText(), regelstand: REGELSTAND.version, vorlauf: vorlauf(d) }, ...(m.aenderungen || [])].slice(0, 800) }), null);
  k.melde("Sofort wirksam gespeichert — die betroffene Person wird benachrichtigt.");
}

const TEXTE = {
  "befund-sperrt": (d) => `Nicht möglich: ${String(d.text || "Eine Regel sperrt diese Einteilung.").replace(/\.$/, "")}.`,
  "bestaetigung-noetig": () => "Die Prüfung verlangt eine Bestätigung. Bitte den Vorgang erneut auslösen und bestätigen.",
  "bestaetigung-ungueltig": (d) => String(d.text || "Diese Bestätigung ist über diesen Zugang nicht möglich."),
  "veroeffentlichung-geaendert": () => "Der Plan wurde inzwischen geändert. Der aktuelle Stand ist geladen — bitte erneut versuchen.",
  "keine-berechtigung": () => "Dafür fehlt die Berechtigung.",
  "monat-abgeschlossen": () => "Dieser Monat ist abgeschlossen.",
  "keine-aenderung": () => "Am Plan ändert sich dadurch nichts.",
  "pruefung-zu-lang": () => "Die Prüfung dauert gerade zu lange. Bitte gleich noch einmal.",
};
/* L-8 (Review W10): Die Abwesenheit für den Tag aufheben, mit der Nachricht an die Person wie im bisherigen Weg. */
function abwesenheitAufgehoben(m, { personId, tag, dienst }) {
  const abw = abwesenheitAm(m, personId, tag);
  if (!abw) return m;
  const r = abwesenheitTagAufheben(m, personId, tag);
  const n = baueMitteilung(m, personId, "antragEntschieden", `${abwArt(abw.art).label} am ${fKurz(tag)} aufgehoben`,
    `Die Planung teilt dich für ${dienst} ein. Der übrige Zeitraum bleibt bestehen.`, "meine");
  return { ...m, abwesenheiten: r.abwesenheiten, nachrichten: [n, ...(m.nachrichten || [])].filter(Boolean).filter(behalten) };
}
const AUFGEHOBEN = "Abwesenheit aufgehoben, Einteilung nicht gespeichert: ";
const NICHT_AUFGEHOBEN = "Die Aufhebung der Abwesenheit ist nicht gespeichert — eingeteilt wurde nicht. Bitte nach dem Speichern erneut versuchen.";
const UNKLAR = "Ausgang unklar: Möglicherweise wurde gespeichert. Der Stand ist neu geladen — bitte prüfen, bevor du es erneut versuchst.";

/**
 * Tausch („tausch“), Vergabe („vergabe“), Einsprung („einsprung“, 9b-1) oder Einzeländerung („einzel“, 9b-2: heute und
 * gestern aus der Planbearbeitung): im aktivierten Betrieb über den Sofortweg, sonst `klassisch()` (bisheriger Weg). Ohne
 * Schalter synchron `klassisch()` mit dessen Ergebnis.
 * @param {any} k Kontext der Aktionen (ref, mUpd, melde, wer, sitz, serverstandNachladen)
 * @param {"tausch"|"vergabe"|"einsprung"|"einzel"} art @param {any} args @param {() => any} klassisch @param {any} [an] Schalter — nur für Prüfungen
 */
export { betriebDer };
export function sofortOderKlassisch(k, art, args, klassisch, an = ENTWURFSMODELL_AN) {
  if (an !== true) return klassisch();
  const m = betriebDer(k);
  if (!m) return klassisch();
  const plan = planFuer(art, m, args);
  if (!plan) return klassisch();
  const weg = sofortwegFuer(m, plan.zellen, new Date(), an);
  if (!weg) return klassisch();
  if (plan.aufheben) return erstAufheben(k, art, args, plan, klassisch, an);
  return sendenFuer(k, m, art, args, plan, weg, klassisch, "");
}

const betriebDer = (k) => {
  const s = k.ref && k.ref.current;
  return s && s.session && Array.isArray(s.mandanten) ? s.mandanten.find((x) => x.id === s.session.mandantId) || null : null;
};
const planFuer = (art, m, args) => (art === "tausch" ? tauschPlan(m, args) : art === "vergabe" ? vergabePlan(m, args)
  : art === "einsprung" ? einsprungPlan(m, args) : art === "einzel" ? einzelPlan(m, args) : null);

function sendenFuer(k, m, art, args, plan, weg, klassisch, vorsatz, abgeschlossen = false) {
  const vermerkt = bestaetigungVermerken(m, args.best, k.wer(), plan.aktion);
  const bekannt = new Set((m.bestaetigungen || []).map((e) => e && e.id));
  const neue = (vermerkt.bestaetigungen || []).filter((e) => e && !bekannt.has(e.id));
  return senden(k, m.id, { ...weg, zellen: plan.zellen, ...(neue.length ? { bestaetigungen: neue } : {}),
    ...(art === "tausch" ? { tausch: true, ...(args.id !== undefined && args.id !== null && args.interessentId !== undefined && args.interessentId !== null
      ? { tauschAnfrageId: String(args.id), interessentId: String(args.interessentId) } : {}) } : {}) },
    (d) => (art === "tausch" ? tauschDanach(k, args, d) : art === "vergabe" ? vergabeDanach(k, args)
      : art === "einzel" ? einzelDanach(k, args, plan) : einsprungDanach(k, args, plan)),
    klassisch, vorsatz, abgeschlossen);
}

/* L-8 (Review W10): „Abwesenheit aufheben“ bestätigt — 1. die Abwesenheit samt antragEntschieden über den PUT aufheben und
   auf das Speichern warten (wie nachSpeichernNachladen: bis der Speicher-Effekt den Auftrag übergeben hat, höchstens ~2 s),
   2. dann der Sofortweg auf dem neuen Stand, 3. scheitert er: ausdrücklich „Abwesenheit aufgehoben, Einteilung nicht
   gespeichert: <Grund>“. Ist danach kein Sofortweg mehr nötig oder möglich, der bisherige Weg. */
async function erstAufheben(k, art, args, plan, klassisch, an) {
  k.mUpd((m) => abwesenheitAufgehoben(m, plan.aufheben), "Abwesenheit aufgehoben");
  for (let i = 0; i < 40 && !SP.schreibenAusstehend(); i++) await new Promise((ok) => setTimeout(ok, 50));
  await SP.schreibenAbschliessen();
  if (SP.schreibenAusstehend() || SP.ausstehend()) { k.melde(NICHT_AUFGEHOBEN); return; }
  const m2 = betriebDer(k);
  const plan2 = m2 ? planFuer(art, m2, args) : null;
  const weg2 = plan2 && !plan2.aufheben ? sofortwegFuer(m2, plan2.zellen, new Date(), an) : null;
  if (!weg2) { klassisch(); return; }
  /* Die Warteschlange ist eben abgeschlossen (oben geprüft): senden schließt sie nicht noch einmal ab. */
  await sendenFuer(k, m2, art, args, plan2, weg2, klassisch, AUFGEHOBEN, true);
}

/* P18-13 F-1 (Koordinator 2026-12-03): Vor dem POST die eigene Speicherwarteschlange abschließen. Der POST schreibt eine
   neue Version (Kern) und die Abweichungen; ein danach gesendeter eigener PUT mit dem ETag von vorher endete sonst in 409
   („Gleichzeitig bearbeitet“) gegen die eigene Änderung. Steht danach noch etwas aus (Konflikt mit einer anderen Person,
   Netz), geht nichts über den Sofortweg. Bekanntes Restrisiko (nicht behoben, Koordinator): entsteht WÄHREND des POST
   eine neue Eingabe, wird die Antwort nur gespiegelt, und deren PUT kann weiter auf 409 laufen. */
export async function eigenesSpeichernAbschliessen() {
  await SP.schreibenAbschliessen();
  return !(SP.schreibenAusstehend() || SP.ausstehend());
}
export const SOFORT_EIGENES_OFFEN = "Eine eigene Änderung ist noch nicht gespeichert — die Planänderung wurde nicht übernommen. Bitte zuerst die Speicherlage klären, dann erneut versuchen.";

async function senden(k, mandantId, rumpf, danach, klassisch, vorsatz = "", abgeschlossen = false) {
  if (!abgeschlossen && !(await eigenesSpeichernAbschliessen())) { k.melde(vorsatz + SOFORT_EIGENES_OFFEN); return; }
  let r;
  try { r = await SP.planSofortSenden(rumpf); }
  catch {
    await k.serverstandNachladen((s) => s);
    k.melde(vorsatz + UNKLAR);
    return;
  }
  const d = r && istObjekt(r.daten) ? r.daten : {};
  if (r.status === 200 && d.ok === true) {
    /* Gespeicherten Stand nachladen; steht lokal etwas aus, die Zellen und Bestätigungen spiegeln — sonst setzte der
       nächste PUT die alten Werte zurück (die Sperre wiese ihn ab). */
    const spiegel = Object.fromEntries(rumpf.zellen.map((z) => [`${z.person}|${z.tag}`, z.wert]));
    await k.serverstandNachladen((s) => ({ ...s, mandanten: s.mandanten.map((x) => {
      if (x.id !== mandantId) return x;
      const abweichungen = { ...(x.abweichungen || {}) };
      for (const [key, wert] of Object.entries(spiegel)) { if (wert === null) delete abweichungen[key]; else abweichungen[key] = wert; }
      return { ...x, abweichungen, ...(rumpf.bestaetigungen ? { bestaetigungen: [...rumpf.bestaetigungen, ...(x.bestaetigungen || [])] } : {}) };
    }) }));
    await danach(d);
    return;
  }
  if (r.status === 409 && (d.code === "keine-version" || d.code === "vergangen")) { klassisch(); return; }
  if (d.neuAnmelden === true) { k.melde(vorsatz + String(d.text || d.fehler || "Bitte neu anmelden.")); return; }
  if (d.code === "veroeffentlichung-geaendert") await k.serverstandNachladen((s) => s);
  const t = TEXTE[d.code];
  k.melde(vorsatz + (t ? t(d) : String(d.text || d.fehler || "Die Änderung wurde nicht gespeichert.")));
}
