/* ==========================================================================
   BEREITSCHAFT FÜR DIE ROLLEN-ZWEIFAKTORPFLICHT (E-16, Betreiberentscheidung
   2026-12-03) — nur lesend

   Beantwortet vor dem Einschalten von CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1 die
   Frage „Wird jemand dauerhaft ausgesperrt?" aus der Ablage, ohne etwas zu
   schreiben und ohne Pfeffer: Gezählt wird nur über Felder und den Stand der
   Faktoren (zweifaktorStand liest, entschlüsselt nichts).

   Wer unter Pflicht einen Faktor braucht: Zugangscodes und Konten mit der
   (wirksamen) Rolle Leitung, Planung, Unterplanung oder Kunde
   (ZWEIFAKTOR_ROLLEN). Betreiber und Verwalter haben ihre eigene Pflicht
   (immer an), Demo ist ausgenommen.

   Einrichtungsweg je Fall, wenn noch kein Faktor aktiv ist:
     - Zugangscode: richtet ihn mit dem Code allein ein (codeZweifaktor,
       „beginnen"/„bestaetigen") — nie ausgesperrt, muss es nur tun.
     - Konto mit offenem, gültigem Ersteinrichtungscode: richtet ihn ein.
     - Konto Planung/Unterplanung/Kunde ohne Code: die Leitung des Betriebs
       stellt einen aus (/api/einladung/faktorcode) — möglich, wenn dort eine
       Leitung MIT Faktor arbeitet (Zugangscode oder Konto); sonst erst die
       Leitung.
     - Konto Leitung ohne Code: nur der Betreiber (offline,
       werkzeug/ersteinrichtungscode-neu.mjs). Bis dahin ausgesperrt.
     - Mitgliedschaftsrolle weicht von der Personalrolle ab (wirksame Rolle
       höher): kein Code möglich, bis die Mitgliedschaft neu ausgesprochen ist.

   „Einschaltbar" heißt hier: Kein Konto bleibt OHNE Weg. Codes ohne Faktor
   und Konten mit Weg werden gezählt (Bedienaufwand), sperren aber nicht.
   Ausgabe nur Zahlen je Rolle — keine Namen, Adressen, Codes, Schlüssel.
   ========================================================================== */

import { accountLesenPerId } from "./accounts.mjs";
import { alleKontenStreng } from "./konten.mjs";
import { bestandLesenStreng } from "./bestand.mjs";
import { bindungEntwertet } from "./betriebsfolge.mjs";
import { codeBindung } from "./erstbefuellung.mjs";
import { zweifaktorStand } from "./zweifaktor.mjs";
import { rollenZweifaktorId, ZWEIFAKTOR_ROLLEN } from "./betreiber-zweifaktor.mjs";
import { kontoFaktorStand } from "./kontofaktor.mjs";
import { ersteinrichtungsZugang, ersteinrichtungOffen, ersteinrichtungVerbraucht, ERSTEINRICHTUNG_ROLLEN }
  from "./zugangscode-ersteinrichtung.mjs";
import { wirksameRolle, sitzungsRolleBekannt, VERTRETUNG_ROLLE } from "./rechte.mjs";
import { aktivePerson } from "./personengueltig.mjs";
import { heuteBerlin } from "./zeiterfassung.mjs";
import { vergebbareRollen } from "./rollenvergabe.mjs";

const leer = () => Object.fromEntries(ZWEIFAKTOR_ROLLEN.map((r) => [r, 0]));
const pflichtig = (r) => ZWEIFAKTOR_ROLLEN.includes(r);
const durchLeitungAusstellbar = new Set(vergebbareRollen("leitung"));
const betriebAus = (b, mandantId) =>
  (b && Array.isArray(b.mandanten) ? b.mandanten.find((x) => x && x.id === mandantId) : null);
const codeKennung = (accountId, raum, mandantId, person, rolle) =>
  `${accountId}\u0000${raum}\u0000${mandantId || ""}\u0000${String(person || "")}\u0000${rolle || ""}`;

/**
 * @param {any} store  Ablage „centric" (getStore oder eine nur lesende Ablage mit get/list)
 * @param {{jetzt?: number}} [o]
 */
export async function zweifaktorBereitschaft(store, { jetzt = Date.now() } = {}) {
  const konten = await alleKontenStreng(store);
  const bestaende = new Map();
  const bestandVon = async (raum) => {
    if (!bestaende.has(raum)) {
      let b = null;
      try { const g = await bestandLesenStreng(store, raum); b = g && g.bestand ? g.bestand : null; } catch { b = undefined; }
      bestaende.set(raum, b);
    }
    return bestaende.get(raum);
  };
  const betriebsKennung = (raum, mandantId) => `${raum}\u0000${mandantId || ""}`;
  const heute = heuteBerlin(new Date(jetzt));
  /** Betriebe, in denen eine Leitung MIT Faktor arbeitet (kann Codes für ihr Team ausstellen). */
  const leitungMitFaktor = new Set();

  const zugangscodes = { mitFaktor: leer(), ohneFaktor: leer() };
  /** offene Ersteinrichtungscodes, die einem Konto den Weg geben: accountId|raum|mandantId|person|rolle */
  const offeneCodes = new Set();
  let unklar = 0;

  for (const [schluessel, e] of Object.entries(konten)) {
    if (!e || typeof e !== "object") continue;
    if (ersteinrichtungsZugang(e)) {
      const z = e.ersteinrichtung;
      const bis = z && typeof z.bis === "string" ? Date.parse(z.bis) : NaN;
      if (ersteinrichtungOffen(e) && !ersteinrichtungVerbraucht(e) && !e.gesperrt
        && z && typeof z.pruefwert === "string" && z.pruefwert.length > 0
        && Number.isFinite(bis) && jetzt < bis
        && typeof e.accountId === "string" && ERSTEINRICHTUNG_ROLLEN.includes(e.rolle))
        offeneCodes.add(codeKennung(e.accountId, e.bestand, e.mandantId, e.person, e.rolle));
      continue;
    }
    if (e.gesperrt || e.demo === true || e.rolle === "betreiber" || e.rolle === VERTRETUNG_ROLLE || e.ersetztDurch) continue;
    if (e.laeuftAb && Number.isFinite(Date.parse(e.laeuftAb)) && Date.parse(e.laeuftAb) <= jetzt) continue;
    if (!sitzungsRolleBekannt(e.rolle)) { unklar += 1; continue; }
    const b = typeof e.bestand === "string" ? await bestandVon(e.bestand) : null;
    if (b === undefined) { unklar += 1; continue; }
    const rolle = wirksameRolle({ rolle: e.rolle, person: e.person, mandantId: e.mandantId,
      betrieb: e.betrieb, bestand: e.bestand }, b);
    if (!pflichtig(rolle)) continue;
    let zf;
    try { zf = await zweifaktorStand(store, rollenZweifaktorId(schluessel)); }
    catch { unklar += 1; continue; }
    if (zf.ruecksprungSperre === true) { unklar += 1; continue; }
    const aktiv = zf.aktiv === true;
    (aktiv ? zugangscodes.mitFaktor : zugangscodes.ohneFaktor)[rolle] += 1;
    const bind = b ? codeBindung(b, e) : { ok: false, mandantId: null };
    if (aktiv && rolle === "leitung" && bind.ok && bind.mandantId
      && (!e.person || !!aktivePerson(betriebAus(b, bind.mandantId), e.person, heute)))
      leitungMitFaktor.add(betriebsKennung(e.bestand, bind.mandantId));
  }

  /* Konten: jede aktive Mitgliedschaft (mitglied:<accountId>:<raum>). */
  const mitglieder = [];
  const { blobs } = await store.list({ prefix: "mitglied:" });
  for (const x of blobs) {
    const m = await store.get(x.key, { type: "json" });
    if (m && m.status === "aktiv" && typeof m.accountId === "string") mitglieder.push(m);
  }
  const kontoStand = new Map();
  const standVon = async (id) => {
    if (!kontoStand.has(id)) {
      let s; try { s = await kontoFaktorStand(store, id); } catch { s = null; }
      kontoStand.set(id, s);
    }
    return kontoStand.get(id);
  };
  const kontoGesperrt = new Map();
  const istKontoGesperrt = async (id) => {
    if (!kontoGesperrt.has(id)) {
      const a = await accountLesenPerId(store, id);
      kontoGesperrt.set(id, !!(a && a.status === "gesperrt"));
    }
    return kontoGesperrt.get(id);
  };
  const faelle = [];
  for (const m of mitglieder) {
    const b = await bestandVon(m.raum);
    if (b === undefined) { unklar += 1; continue; }
    const wirksam = wirksameRolle({ rolle: m.rolle, person: m.person, mandantId: m.mandantId, bestand: m.raum }, b);
    if (!pflichtig(wirksam) && !pflichtig(m.rolle)) continue;
    const st = await standVon(m.accountId);
    if (!st) { unklar += 1; continue; }
    const rolle = pflichtig(wirksam) ? wirksam : m.rolle;
    const abweichend = wirksam !== m.rolle;
    const ruecksprungSperre = st.ruecksprungSperre === true;
    const aktiv = st.aktiv === true && !ruecksprungSperre;
    const gesperrt = await istKontoGesperrt(m.accountId);
    const entwertet = !!(b && m.mandantId && bindungEntwertet(b, m.mandantId, m.eingeladenAm));
    if (aktiv && !gesperrt && !entwertet && !abweichend && rolle === "leitung"
      && !!aktivePerson(betriebAus(b, m.mandantId), m.person, heute))
      leitungMitFaktor.add(betriebsKennung(m.raum, m.mandantId));
    faelle.push({ m, rolle, aktiv, ruecksprungSperre, abweichend });
  }
  const kontenZahl = { mitFaktor: leer(), ohneFaktor: leer() };
  /** @type {{leitungOhneCode: number, ohneLeitungMitFaktor: number, rolleAbweichend: number, ruecksprungSperre?: number}} */
  const ohneWeg = { leitungOhneCode: 0, ohneLeitungMitFaktor: 0, rolleAbweichend: 0 };
  let ruecksprungGesperrt = 0;
  let mitOffenemCode = 0;
  let durchLeitung = 0;
  for (const f of faelle) {
    (f.aktiv ? kontenZahl.mitFaktor : kontenZahl.ohneFaktor)[f.rolle] += 1;
    if (f.aktiv) continue;
    if (f.ruecksprungSperre) { ruecksprungGesperrt += 1; continue; }
    if (offeneCodes.has(codeKennung(f.m.accountId, f.m.raum, f.m.mandantId, f.m.person, f.m.rolle)) && !f.abweichend) {
      mitOffenemCode += 1;
      continue;
    }
    if (f.abweichend) { ohneWeg.rolleAbweichend += 1; continue; }
    if (f.rolle === "leitung") { ohneWeg.leitungOhneCode += 1; continue; }
    if (durchLeitungAusstellbar.has(f.rolle) && leitungMitFaktor.has(betriebsKennung(f.m.raum, f.m.mandantId))) {
      durchLeitung += 1;
      continue;
    }
    ohneWeg.ohneLeitungMitFaktor += 1;
  }
  if (ruecksprungGesperrt > 0) ohneWeg.ruecksprungSperre = ruecksprungGesperrt;
  const ohneWegSumme = ohneWeg.leitungOhneCode + ohneWeg.ohneLeitungMitFaktor + ohneWeg.rolleAbweichend + ruecksprungGesperrt;
  return {
    zugangscodes,
    konten: { ...kontenZahl, wegOffenerCode: mitOffenemCode, wegDurchLeitung: durchLeitung, ohneWeg },
    unklar,
    einschaltbar: ohneWegSumme === 0 && unklar === 0,
  };
}
