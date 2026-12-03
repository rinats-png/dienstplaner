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
import { schutzSperre, personTag, abwesenheitAm, bestaetigungVermerken, anBereichErlaubt, vorlauf } from "./fachlogik.js";
import { baueMitteilung } from "./zustellung.js";
import { fKurz } from "./datum.js";
import { uid } from "./format.js";
import { REGELSTAND } from "../regelwerk.js";
import * as SP from "../speicher.js";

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

/* Plan je Art (rein, auf dem Stand der Oberfläche): null = bisheriger Weg (er meldet seine Fälle selbst). */
function tauschPlan(m, { id, interessentId }) {
  const a = (m.anfragen || []).find((x) => x.id === id);
  const pA = a && m.personen.find((x) => x.id === a.personId), pI = m.personen.find((x) => x.id === interessentId);
  if (!a || !pA || !pI) return null;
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
  if (!a || !p) return null;
  if (schutzSperre(m, p, a.datum, da)) return null;
  if (abwesenheitAm(m, personId, a.datum)) {
    if (!(best && best.abwesenheitAufheben)) return null;
    /* Die Abwesenheit geht über den PUT, die Einteilung über den Sofortweg — nicht in einem Zug (die Fachprüfung des
       Sofortwegs sähe die Abwesenheit noch). Erst aufheben und speichern, dann vergeben. */
    return { zellen: [{ person: personId, tag: a.datum, wert: a.dienstId }], abwesend: `${p.vorname} ${p.nachname} ist am ${fKurz(a.datum)} abwesend. Erst die Abwesenheit für diesen Tag aufheben `
      + "und speichern, dann vergeben." };
  }
  return { zellen: [{ person: personId, tag: a.datum, wert: a.dienstId }], aktion: "ausschreibung", text: "Offene Schicht vergeben" };
}

function einsprungPlan(m, { pid, d, dienstId, best }) {
  const p = m.personen.find((x) => x.id === pid);
  const da = m.dienstarten.find((x) => x.id === dienstId);
  if (!p || typeof d !== "string") return null;
  if (schutzSperre(m, p, d, da)) return null;
  const abw = abwesenheitAm(m, pid, d);
  if (abw) {
    if (!(best && best.abwesenheitAufheben)) return null;
    /* Wie bei der Vergabe: erst die Abwesenheit aufheben und speichern (PUT), dann einteilen (Sofortweg). */
    return { zellen: [{ person: pid, tag: d, wert: dienstId }], abwesend: `${p.vorname} ${p.nachname} ist am ${fKurz(d)} abwesend. Erst die Abwesenheit für diesen Tag aufheben `
      + "und speichern, dann einteilen." };
  }
  const vorher = personTag(m, p, d).dienstId;
  if (vorher === dienstId) return null;
  return { zellen: [{ person: pid, tag: d, wert: dienstId }], aktion: "einsprung", text: "Ersatz eingeteilt", vorher };
}

/* Danach: der Rest wie bisher, ohne Planänderung und ohne `planGeaendert` (Server). */
function tauschDanach(k, { id, interessentId }) {
  k.mUpd((m) => {
    const a = (m.anfragen || []).find((x) => x.id === id); if (!a) return m;
    k.melde(`Tausch bestätigt: ${name(m, a.personId)} und ${name(m, interessentId)}.`);
    return { ...m,
      anfragen: m.anfragen.map((x) => (x.id === id
        ? { ...x, status: "genehmigt", partnerId: interessentId, antwort: `getauscht mit ${name(m, interessentId)}` } : x)),
      nachrichten: [
        baueMitteilung(m, a.personId, "antragEntschieden", `Tausch am ${fKurz(a.von)} bestätigt`, `Getauscht mit ${name(m, interessentId)}.`, "meine"),
        ...(m.nachrichten || [])].filter(Boolean).slice(0, 400) };
  }, "Tausch zugeteilt");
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
      nachrichten: [...nachr, ...(m.nachrichten || [])].slice(0, 400) };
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
const UNKLAR = "Ausgang unklar: Möglicherweise wurde gespeichert. Der Stand ist neu geladen — bitte prüfen, bevor du es erneut versuchst.";

/**
 * Tausch („tausch“), Vergabe („vergabe“) oder Einsprung („einsprung“, 9b-1): im aktivierten Betrieb über den Sofortweg, sonst `klassisch()` (bisheriger
 * Weg). Ohne Schalter synchron `klassisch()` mit dessen Ergebnis.
 * @param {any} k Kontext der Aktionen (ref, mUpd, melde, wer, sitz, serverstandNachladen)
 * @param {"tausch"|"vergabe"|"einsprung"} art @param {any} args @param {() => any} klassisch @param {any} [an] Schalter — nur für Prüfungen
 */
export function sofortOderKlassisch(k, art, args, klassisch, an = ENTWURFSMODELL_AN) {
  if (an !== true) return klassisch();
  const s = k.ref.current;
  const m = s && Array.isArray(s.mandanten) ? s.mandanten.find((x) => x.id === s.session.mandantId) : null;
  if (!m) return klassisch();
  const plan = art === "tausch" ? tauschPlan(m, args) : art === "vergabe" ? vergabePlan(m, args) : art === "einsprung" ? einsprungPlan(m, args) : null;
  if (!plan) return klassisch();
  const weg = sofortwegFuer(m, plan.zellen, new Date(), an);
  if (!weg) return klassisch();
  if (plan.abwesend) { k.melde(plan.abwesend); return Promise.resolve(); }
  const vermerkt = bestaetigungVermerken(m, args.best, k.wer(), plan.aktion);
  const bekannt = new Set((m.bestaetigungen || []).map((e) => e && e.id));
  const neue = (vermerkt.bestaetigungen || []).filter((e) => e && !bekannt.has(e.id));
  return senden(k, m.id, { ...weg, zellen: plan.zellen, ...(neue.length ? { bestaetigungen: neue } : {}) },
    () => (art === "tausch" ? tauschDanach(k, args) : art === "vergabe" ? vergabeDanach(k, args) : einsprungDanach(k, args, plan)), klassisch);
}

async function senden(k, mandantId, rumpf, danach, klassisch) {
  let r;
  try { r = await SP.planSofortSenden(rumpf); }
  catch {
    await k.serverstandNachladen((s) => s);
    k.melde(UNKLAR);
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
    danach();
    return;
  }
  if (r.status === 409 && (d.code === "keine-version" || d.code === "vergangen")) { klassisch(); return; }
  if (d.neuAnmelden === true) { k.melde(String(d.text || d.fehler || "Bitte neu anmelden.")); return; }
  if (d.code === "veroeffentlichung-geaendert") await k.serverstandNachladen((s) => s);
  const t = TEXTE[d.code];
  k.melde(t ? t(d) : String(d.text || d.fehler || "Die Änderung wurde nicht gespeichert."));
}
