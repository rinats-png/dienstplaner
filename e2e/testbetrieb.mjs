/* Befüllung eines LEEREN, vom Betreiber angelegten synthetischen Testbetriebs auf einem Echtserver (Live-QA, docs/acc45/WP-33-PLAYWRIGHT-AXE.md
   Abschnitt 7). Reine Logik ohne Netz im Kern (geprüft in pruefungen/e2e-testbetrieb-seed.test.js); `lauf` bekommt `holen` (fetch) und `warten`.

   Grenzen (bewusst, wie e2e/echtserver.mjs):
     - nur die Produkt-API über HTTPS mit dem Zugang der Rolle „leitung“ (GET und PUT /api/bestand, genau der Weg der Oberfläche); kein Zugriff auf
       die Ablage, kein Betreibercode, kein Anlegen und kein Löschen von Betrieben,
     - dieselben Wachen wie die Suite: https + bestätigter Hostname (basisBestimmen), Zugänge nur aus der Umgebung, kein Redirect, jeder Zugang
       gehört zu einem Betrieb ZZ-E2E-… (vorabpruefung); zusätzlich bricht ein Betrieb ab, der nicht leer oder nicht synthetisch aussieht,
     - Schreiben nur mit E2E_TESTBETRIEB_BEFUELLEN=ja; `--pruefen` liest nur,
     - jeder Schritt liest frisch, ergänzt nur Fehlendes (feste Kennungen ze2e-…) und schreibt nur bei einer Änderung: ein zweiter Lauf schreibt nichts,
     - alle Daten sind Quelltext-Konstanten; die Zeit kommt aus E2E_BEZUGSDATUM oder dem Date-Header des Servers (nie aus der Uhr dieses Rechners).
   Was die Oberfläche nicht freigegeben hat, setzt das Werkzeug nicht (siehe NICHT_GESETZT). */
import { basisBestimmen, zugaengeLesen, vorabpruefung, zugangMaskieren, betriebGekennzeichnet, appZugangLesen, mitAppZugang } from "./echtserver.mjs";

export const BEFUELLEN_VAR = "E2E_TESTBETRIEB_BEFUELLEN";
export const BEZUGSDATUM_VAR = "E2E_BEZUGSDATUM";
/** Rollen des Zugangs-JSON (wie werkzeug/e2e-echtserver.mjs); gebraucht wird nur „leitung“, geprüft werden alle Zugänge. */
export const ROLLEN = Object.freeze(["mitarbeiter", "subplaner", "planer", "leitung", "betriebsrat"]);
/** Namenspräfix jeder Person (Vor- oder Nachname beginnt so), Kennungspräfix aller Fixtures, einzig erlaubte Mailendung. */
export const NAME_PRAEFIX = "ZZ-E2E";
export const ID_PRAEFIX = "ze2e-";
export const MAIL_ENDUNG = "@example.invalid";
/** Wartezeit zwischen zwei Schreibzugriffen und Obergrenze einer Wartezeit nach 429 (Millisekunden bzw. Sekunden). */
export const PAUSE_MS = 1500;
export const WARTE_429_MAX_S = 120;
export const WIEDERHOLUNGEN_429 = 3;

/** Was bewusst NICHT gesetzt wird, mit Grund (Ausgabe „nicht gesetzt: <Bereich>, <Grund>“). */
export const NICHT_GESETZT = Object.freeze([
  ["Intelligence-Steuerung (kiSteuerung: Hauptschalter, Frage zur Mitbestimmungsvertretung, Planerschalter, Modus)",
    "die Karte „Intelligence: Steuerung“ ist seit 2026-12-02 sichtbar (KI_STEUERUNG_PROZESS=\"an\"), die Einstellungen trifft aber die Leitung "
    + "selbst über die Oberfläche; ein Setzen per Seed ginge an ihr vorbei; der Planer ist zwar global an (PLANER_AN=true, seit 30.11.2026), die Antwort auf die "
    + "Frage nach der Mitbestimmungsvertretung gibt aber die Leitung selbst (Einrichtungsweg: docs/acc45/WP-33-PLAYWRIGHT-AXE.md Abschn. 7)"],
]);

/* ------------------------------------------------------------------ Fixtures */
const zwei = (n) => String(n).padStart(2, "0");
function personId(n) { return `${ID_PRAEFIX}p${zwei(n)}`; }

const NACHNAMEN = Object.freeze(["Amsel", "Birke", "Clematis", "Distel", "Esche", "Flieder", "Ginster", "Heide", "Iris", "Jasmin", "Kiefer", "Linde"]);
const ZWEITE_EINHEIT = Object.freeze({ id: `${ID_PRAEFIX}e2`, name: `${NAME_PRAEFIX} Einheit B`, farbe: "#7B4F9E", versatz: 0, pool: false });
const PLAN_DIENSTE = Object.freeze(["F", "S", "N"]);
/** Bedarf je Tag (Mo–Do, Fr, Sa, So) der Dienste F, S, N: einzelne Lücken bleiben absichtlich offen (Planer hat etwas zu tun). */
const BEDARF = Object.freeze({ F: { mo_do: 2, fr: 2, sa: 1, so: 1 }, S: { mo_do: 1, fr: 1, sa: 1, so: 1 }, N: { mo_do: 1, fr: 1, sa: 1, so: 1 } });
const RUFBEREITSCHAFT = Object.freeze({ id: "RB", name: "Rufbereitschaft", kurz: "RB", start: "17:00", ende: "07:00", pause: 0, farbe: "#8A5309", ort: "",
  posten: false, quelle: null, faktor: 0.125, ruhezeitNeutral: true, rufbereitschaft: true, form: "ruf", fachkraftQuote: null, zweiterAbschnitt: null,
  mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} });
/** Abwesenheiten: [Nummer der Person, Art, Wochenindex im Planmonat, Zahl der Tage ab Montag]. Nie Krank (löst Fälle und Klärung aus). */
const ABWESENHEITEN = Object.freeze([[2, "urlaub", 1, 5], [11, "urlaub", 1, 5], [5, "urlaub", 2, 5], [8, "schulung", 2, 2]]);
const VORGABEN = Object.freeze([
  { id: `${ID_PRAEFIX}nacht-betrieb`, name: `${NAME_PRAEFIX} Nächte gleichmäßig`, geltung: { art: "betrieb" } },
  { id: `${ID_PRAEFIX}nacht-klein`, name: `${NAME_PRAEFIX} Nächte in der kleinen Gruppe`, geltung: { art: "personen", personen: [5, 6].map((n) => personId(n)) } },
]);

/** Die zwölf Personen des Fixtures (rein, deterministisch). `fachId`/`assistId`: Kennungen aus dem Qualifikationskatalog des Betriebs (oder null). */
export function fixturePersonen(erstEinheitId, fachId, assistId) {
  return NACHNAMEN.map((nachname, i) => {
    const nr = i + 1, einheitId = nr <= 6 ? erstEinheitId : ZWEITE_EINHEIT.id;
    const qual = [1, 2, 3, 7, 8, 9].includes(nr) ? fachId : [4, 10].includes(nr) ? assistId : null;
    const stunden = nr % 3 === 0 ? 32 : 40;
    return { id: personId(nr), vorname: NAME_PRAEFIX, nachname, funktion: "", email: `zz-e2e-${zwei(nr)}${MAIL_ENDUNG}`, personalnummer: "",
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId }], eintritt: "2020-01-01", austritt: null, wochenstunden: stunden, urlaubsanspruch: 30,
      urlaubsuebertrag: 0, stundenuebertrag: 0, qualifikationen: qual ? [qual] : [], einschraenkungen: {}, teilzeit: stunden < 40, springer: false,
      rolle: "mitarbeiter", bereich: einheitId, rolleSeit: "2020-01-01", status: "aktiv" };
  });
}

/* ---------------------------------------------------------------------- Zeit */
const TAG = 86400000;
const utcMs = (iso) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
const isoVon = (ms) => new Date(ms).toISOString().slice(0, 10);
const istTag = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && isoVon(utcMs(s)) === s;

/** Betrieblicher Kalendertag (Europe/Berlin) aus dem Date-Header des Servers; null, wenn er fehlt oder unlesbar ist. */
export function serverTag(dateKopf) {
  const ms = Date.parse(String(dateKopf ?? ""));
  if (!Number.isFinite(ms)) return null;
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);
}

/** Der Planmonat: der Monat nach dem Bezugsdatum. Liefert { ym, tage (alle Tage des Monats), montag (erster Montag im Monat) }. */
export function planmonat(bezug) {
  if (!istTag(bezug)) throw new Error("Bezugsdatum ist kein gültiges Datum (JJJJ-MM-TT).");
  const y = Number(bezug.slice(0, 4)), m = Number(bezug.slice(5, 7));
  const erster = Date.UTC(m === 12 ? y + 1 : y, m === 12 ? 0 : m, 1);
  const ym = isoVon(erster).slice(0, 7);
  const tage = [];
  for (let ms = erster; isoVon(ms).startsWith(ym); ms += TAG) tage.push(isoVon(ms));
  const montag = tage.find((t) => new Date(utcMs(t)).getUTCDay() === 1);
  return { ym, tage, montag };
}

/* --------------------------------------------------------- Vorprüfung „leer“ */
const hatNamenPraefix = (p) => [p && p.vorname, p && p.nachname].some((x) => typeof x === "string" && x.startsWith(NAME_PRAEFIX));
const leerAnzahl = (x) => (Array.isArray(x) ? x.length : x && typeof x === "object" ? Object.keys(x).length : 0);

/**
 * Sieht der Betrieb leer und synthetisch aus? Liefert die Abbruchgründe (leer = in Ordnung). Nur Zahlen und Kennungen, keine Namen.
 * Fremd ist, was nicht zu den festen Kennungen dieses Werkzeugs (ze2e-…) gehört.
 */
export function pruefeBetrieb(bestand) {
  const g = [];
  if (!betriebGekennzeichnet(bestand)) return ["Der Betrieb ist nicht als synthetisch gekennzeichnet (Name beginnt nicht mit ZZ-E2E-)."];
  if (bestand.mandanten.length !== 1) return ["Der Bestand hat nicht genau einen Betrieb."];
  const m = bestand.mandanten[0];
  const personen = Array.isArray(m.personen) ? m.personen : [];
  const ohne = personen.filter((p) => !hatNamenPraefix(p)).length;
  if (ohne) g.push(`${ohne} Person(en) ohne Namenspräfix ${NAME_PRAEFIX}: der Betrieb sieht nicht synthetisch aus.`);
  const mailFremd = personen.filter((p) => typeof p.email === "string" && p.email.trim() && !p.email.trim().toLowerCase().endsWith(MAIL_ENDUNG)).length;
  if (mailFremd) g.push(`${mailFremd} Person(en) mit einer Mailadresse, die nicht auf ${MAIL_ENDUNG} endet.`);
  const einheiten = Array.isArray(m.einheiten) ? m.einheiten : [];
  if (!einheiten.length) g.push("Der Betrieb hat keine Einheit.");
  else if (einheiten.slice(1).some((e) => !(e && e.id === ZWEITE_EINHEIT.id))) g.push("Der Betrieb hat weitere Einheiten, die nicht von diesem Werkzeug stammen: nicht leer.");
  const fremdId = (x) => !(x && typeof x.id === "string" && x.id.startsWith(ID_PRAEFIX));
  const fremdAbw = (Array.isArray(m.abwesenheiten) ? m.abwesenheiten : []).filter(fremdId).length;
  if (fremdAbw) g.push(`${fremdAbw} fremde Abwesenheit(en) vorhanden: nicht leer.`);
  const fremdVorg = (Array.isArray(m.vorgaben) ? m.vorgaben : []).filter(fremdId).length;
  if (fremdVorg) g.push(`${fremdVorg} fremde Vorgabe(n) vorhanden: nicht leer.`);
  const fremdPlan = Object.keys(m.abweichungen && typeof m.abweichungen === "object" ? m.abweichungen : {}).filter((k) => !k.startsWith(ID_PRAEFIX)).length;
  if (fremdPlan) g.push(`${fremdPlan} fremde Einteilung(en) vorhanden: nicht leer.`);
  if (leerAnzahl(m.freigaben)) g.push("Es gibt freigegebene Planmonate: der Betrieb wird nicht angefasst.");
  return g;
}

/* ---------------------------------------------------------------- Schritte */
/** Kennungen aus dem Qualifikationskatalog des Betriebs: erste Fachkraft-Qualifikation, erste andere. */
function katalog(m) {
  const k = Array.isArray(m.qualifikationen) ? m.qualifikationen : [];
  const fach = k.find((q) => q && q.fachkraft === true && typeof q.id === "string");
  const assist = k.find((q) => q && q.fachkraft !== true && typeof q.id === "string");
  return { fachId: fach ? fach.id : null, assistId: assist ? assist.id : null };
}
const klon = (x) => structuredClone(x);

/** Schritte in fester Reihenfolge; jeder ergänzt nur Fehlendes. `braucht`: Schritte, deren Ergebnis er voraussetzt. */
export const SCHRITTE = Object.freeze([
  { id: "personen", titel: "Einheit und Personen", braucht: [], anwenden(m) {
    const n = klon(m), { fachId, assistId } = katalog(n);
    n.einheiten = Array.isArray(n.einheiten) ? n.einheiten : [];
    let zahl = 0;
    if (!n.einheiten.some((e) => e && e.id === ZWEITE_EINHEIT.id)) { n.einheiten.push({ ...ZWEITE_EINHEIT, standortId: n.einheiten[0].standortId }); zahl += 1; }
    n.personen = Array.isArray(n.personen) ? n.personen : [];
    for (const p of fixturePersonen(n.einheiten[0].id, fachId, assistId))
      if (!n.personen.some((x) => x && x.id === p.id)) { n.personen.push(p); zahl += 1; }
    return { m: n, zahl };
  } },
  { id: "dienstarten", titel: "Dienstarten und Bedarf", braucht: [], anwenden(m) {
    const n = klon(m), { fachId } = katalog(n);
    n.dienstarten = Array.isArray(n.dienstarten) ? n.dienstarten : [];
    const fehlt = PLAN_DIENSTE.filter((id) => !n.dienstarten.some((d) => d && d.id === id));
    if (fehlt.length) return { m, zahl: 0, nichtGesetzt: `die Dienstarten ${fehlt.join(", ")} fehlen (erwartet: Betriebsform Pflege/Standard mit F, S, N)` };
    let zahl = 0;
    for (const id of PLAN_DIENSTE) {
      const d = n.dienstarten.find((x) => x.id === id);
      const leer = !d.mindest || ["mo_do", "fr", "sa", "so"].every((k) => !d.mindest[k]);
      if (leer) { d.mindest = { ...BEDARF[id] }; zahl += 1; }
      if (id === "F" && fachId && (!d.mindestQual || Object.keys(d.mindestQual).length === 0)) { d.mindestQual = { [fachId]: 1 }; zahl += 1; }
    }
    const rb = n.dienstarten.find((d) => d && d.id === RUFBEREITSCHAFT.id);
    if (!rb) { n.dienstarten.push(klon(RUFBEREITSCHAFT)); zahl += 1; }
    else if (rb.form !== "ruf") return { m, zahl: 0, nichtGesetzt: "die Dienstart RB existiert schon mit anderer Form (keine Rufbereitschaft)" };
    return { m: n, zahl };
  } },
  { id: "abwesenheiten", titel: "Abwesenheiten", braucht: ["personen"], anwenden(m, ctx) {
    const n = klon(m);
    n.abwesenheiten = Array.isArray(n.abwesenheiten) ? n.abwesenheiten : [];
    let zahl = 0;
    for (const [i, [nr, art, woche, tage]] of ABWESENHEITEN.entries()) {
      const id = `${ID_PRAEFIX}a${i + 1}`;
      if (n.abwesenheiten.some((a) => a && a.id === id)) continue;
      const von = utcMs(ctx.plan.montag) + woche * 7 * TAG;
      n.abwesenheiten.push({ id, personId: personId(nr), art, von: isoVon(von), bis: isoVon(von + (tage - 1) * TAG), notiz: `${NAME_PRAEFIX} Testdaten` });
      zahl += 1;
    }
    return { m: n, zahl };
  } },
  { id: "plan", titel: "Plan des nicht freigegebenen Monats", braucht: ["personen", "dienstarten", "abwesenheiten"], anwenden(m, ctx) {
    const n = klon(m);
    n.abweichungen = n.abweichungen && typeof n.abweichungen === "object" && !Array.isArray(n.abweichungen) ? n.abweichungen : {};
    const abwesend = (pid, tag) => n.abwesenheiten.some((a) => a.personId === pid && a.von <= tag && tag <= a.bis);
    let zahl = 0;
    /* Je Person und Woche vier Tage (Mo–Do) derselben Dienstart, Wechsel F → S → N → frei: keine Ruhezeitverletzung, höchstens vier Nächte in Folge. */
    for (let nr = 1; nr <= NACHNAMEN.length; nr += 1) {
      const pid = personId(nr);
      for (let woche = 0; ; woche += 1) {
        const mo = utcMs(ctx.plan.montag) + woche * 7 * TAG;
        if (!isoVon(mo).startsWith(ctx.plan.ym)) break;
        const dienst = PLAN_DIENSTE[(nr - 1 + woche) % 4];
        if (!dienst) continue;
        for (let d = 0; d < 4; d += 1) {
          const tag = isoVon(mo + d * TAG);
          if (!tag.startsWith(ctx.plan.ym) || abwesend(pid, tag)) continue;
          const k = `${pid}|${tag}`;
          if (!Object.hasOwn(n.abweichungen, k)) { n.abweichungen[k] = dienst; zahl += 1; }
        }
      }
    }
    return { m: n, zahl };
  } },
  { id: "vorgaben", titel: "Vorgaben für den Planer", braucht: ["personen"], anwenden(m) {
    const n = klon(m);
    n.vorgaben = Array.isArray(n.vorgaben) ? n.vorgaben : [];
    let zahl = 0;
    for (const v of VORGABEN) {
      if (n.vorgaben.some((x) => x && x.id === v.id)) continue;
      n.vorgaben.push({ id: v.id, name: v.name, regelart: "verteilungsregel", parameter: { groesse: "nachtdienste", maxAbweichung: 1 }, geltung: klon(v.geltung),
        staerke: "soll", prioritaet: 1, status: "aktiv", grundlage: { art: "hausregel" }, bezug: "monat" });
      zahl += 1;
    }
    return { m: n, zahl };
  } },
]);

/** Rechnet alle Schritte nacheinander im Speicher durch (nichts wird gesendet). Liefert { m, schritte: [{ id, titel, zahl, nichtGesetzt? }] }. */
export function durchrechnen(m, plan) {
  const ergebnis = [];
  let jetzt = m;
  for (const s of SCHRITTE) {
    const fehlt = s.braucht.filter((b) => { const e = ergebnis.find((x) => x.id === b); return e && e.nichtGesetzt; });
    if (fehlt.length) { ergebnis.push({ id: s.id, titel: s.titel, zahl: 0, nichtGesetzt: `Voraussetzung nicht erfüllt (${fehlt.join(", ")})` }); continue; }
    const r = s.anwenden(jetzt, { plan });
    jetzt = r.m;
    ergebnis.push({ id: s.id, titel: s.titel, zahl: r.zahl, ...(r.nichtGesetzt ? { nichtGesetzt: r.nichtGesetzt } : {}) });
  }
  return { m: jetzt, schritte: ergebnis };
}

/* -------------------------------------------------------------------- Lauf */
/* Reihenfolge ist Pflicht: ERST maskieren (maske), DANN kürzen (kappe). Sonst bleibt ein Zugangscode an der Schnittkante als Bruchstück
   stehen, und kappe() faltet Leerzeichen und Zeilenumbrüche zusammen, sodass ein Code mit Leerraum danach nicht mehr gefunden würde. */
const kappe = (t, n = 200) => String(t ?? "").replace(/\s+/g, " ").slice(0, n);

/**
 * Der ganze Ablauf. `modus`: "pruefen" liest nur; "schreiben" braucht E2E_TESTBETRIEB_BEFUELLEN=ja. Gibt { code, zeilen, schreibaufrufe } zurück
 * (0 in Ordnung · 1 Abbruch oder Schreibfehler · 2 Aufruf/Umgebung). Zugangswerte und Token stehen nie in den Zeilen.
 * @param {{ env: Record<string, string | undefined>, modus: "pruefen" | "schreiben", holen?: typeof fetch, warten?: (ms: number) => Promise<void> }} p
 */
export async function lauf({ env, modus, holen: holenRoh = fetch, warten = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const zeilen = [];
  /* Zusätzlich zur Maskierung an den Fehlerstellen: keine Zeile trägt je einen bekannten Zugangswert oder Token. */
  const aus = (t) => zeilen.push(zugangMaskieren(t, geheim));
  let schreibaufrufe = 0;
  let geheim = [];
  const ende = (code) => ({ code, zeilen, schreibaufrufe });
  let basis, zugaenge, bezug = null;
  try {
    basis = basisBestimmen(env, 0);
    if (basis.modus !== "echtserver") throw new Error("E2E_BASIS_URL ist nicht gesetzt: Die Befüllung läuft nur gegen einen bestätigten Echtserver.");
    zugaenge = zugaengeLesen(env, ROLLEN);
    if (modus === "schreiben" && env[BEFUELLEN_VAR] !== "ja") throw new Error(`Schreiben nicht bestätigt: ${BEFUELLEN_VAR}=ja setzen (oder --pruefen: nur lesen).`);
    if (env[BEZUGSDATUM_VAR] !== undefined && env[BEZUGSDATUM_VAR] !== "") {
      if (!istTag(env[BEZUGSDATUM_VAR])) throw new Error(`${BEZUGSDATUM_VAR} ist kein gültiges Datum (JJJJ-MM-TT).`);
      bezug = env[BEZUGSDATUM_VAR];
    }
  } catch (x) { aus("Befüllung abgelehnt: " + kappe(x.message)); return ende(2); }
  /* Proxy-Zugangsbeschränkung (CENTRIC_APP_ZUGANG, docs/CADDY-UND-XFF.md Abschnitt 8): basisBestimmen hat die Form schon geprüft;
     ab hier trägt JEDE Anfrage an genau diese Basis den Zugangskopf (auch Vorabprüfung und Abmelden), an keine andere. */
  const appZugang = appZugangLesen(env);
  holenRoh = mitAppZugang(holenRoh, appZugang, basis.basis);
  geheim = [...Object.values(zugaenge), ...(appZugang ? [appZugang] : [])];
  const maske = (t) => zugangMaskieren(t, geheim);
  /* Redirect ist ein Fehler (der Code ginge sonst an einen anderen Host); 429 wartet nach Retry-After, höchstens WIEDERHOLUNGEN_429 Mal. */
  const senden = async (pfad, opt = {}) => {
    for (let versuch = 0; ; versuch += 1) {
      const a = await holenRoh(basis.basis + pfad, { ...opt, redirect: "error", signal: AbortSignal.timeout(25000) });
      if (opt.method === "PUT") schreibaufrufe += 1;
      if (a.status !== 429 || versuch >= WIEDERHOLUNGEN_429) return a;
      const s = Number(a.headers && a.headers.get ? a.headers.get("retry-after") : NaN);
      await warten(Math.min(Math.max(Number.isFinite(s) ? s : 30, 1), WARTE_429_MAX_S) * 1000);
    }
  };
  let token = null;
  try {
    aus(`Testbetrieb-Befüllung: ${basis.basis} (${modus === "pruefen" ? "nur lesen" : "schreiben"})`);
    const vorab = await vorabpruefung({ basis: basis.basis, zugaenge, rollen: ROLLEN, holen: holenRoh });
    if (vorab.length) { for (const b of vorab) aus("Abbruch: " + kappe(maske(b))); return ende(1); }
    aus("Vorabprüfung: alle Zugänge gehören zu einem Betrieb ZZ-E2E-…");

    const an = await senden("/api/anmelden", { method: "POST", headers: { "content-type": "application/json", origin: basis.basis },
      body: JSON.stringify({ zugangscode: zugaenge.leitung }) });
    const anj = await an.json().catch(() => ({}));
    if (!an.ok || !anj.token) { aus(`Abbruch: Anmeldung der Leitung nicht möglich (Status ${an.status}).`); return ende(1); }
    token = anj.token;
    geheim = [...geheim, token];
    const kopf = { authorization: "Bearer " + token, origin: basis.basis };
    const lesen = async () => {
      const a = await senden("/api/bestand", { headers: kopf });
      const j = await a.json().catch(() => ({}));
      if (!a.ok || !j.bestand) throw new Error(`Bestand nicht lesbar (Status ${a.status}).`);
      if (j.rolle !== "leitung") throw new Error("Der Zugang gehört nicht zur Rolle Leitung.");
      return { bestand: j.bestand, etag: j.etag, tag: serverTag(a.headers && a.headers.get ? a.headers.get("date") : null) };
    };

    let stand = await lesen();
    const gruende = pruefeBetrieb(stand.bestand);
    if (gruende.length) { for (const g of gruende) aus("Abbruch: " + g); aus("Es wurde nichts geschrieben."); return ende(1); }
    const tag = bezug || stand.tag;
    /* Ein gesetztes Bezugsdatum darf nicht in einem früheren Monat liegen als das Serverdatum: Der Planmonat läge sonst in der Vergangenheit. Kein Schreiben. */
    if (bezug && stand.tag && bezug.slice(0, 7) < stand.tag.slice(0, 7)) {
      aus(`Abbruch: ${BEZUGSDATUM_VAR} (${bezug}) liegt in einem früheren Monat als das Serverdatum (${stand.tag}); der Planmonat läge in der Vergangenheit. Es wurde nichts geschrieben.`);
      return ende(1);
    }
    if (!tag) { aus(`Abbruch: Der Server nennt kein Datum (Date-Header); ${BEZUGSDATUM_VAR}=JJJJ-MM-TT setzen.`); return ende(1); }
    const plan = planmonat(tag);
    aus(`Bezugsdatum ${tag}${bezug ? " (gesetzt)" : " (Server)"}; Planmonat ${plan.ym}, nicht freigegeben.`);

    const gesetzt = new Map(), offen = new Map();
    const vorschau = durchrechnen(stand.bestand.mandanten[0], plan);
    for (const s of vorschau.schritte) {
      if (s.nichtGesetzt) { offen.set(s.id, s.nichtGesetzt); aus(`nicht gesetzt: ${s.titel}, ${s.nichtGesetzt}`); }
      else if (modus === "pruefen") aus(`${s.titel}: ${s.zahl ? `${s.zahl} Eintrag/Einträge würden geschrieben` : "bereits vorhanden"}.`);
    }
    if (modus === "schreiben") {
      let ersterSchreibaufruf = true;
      for (const s of SCHRITTE) {
        if (offen.has(s.id)) continue;
        const fehlt = s.braucht.filter((b) => offen.has(b));
        if (fehlt.length) { offen.set(s.id, `Voraussetzung nicht gesetzt (${fehlt.join(", ")})`); aus(`nicht gesetzt: ${s.titel}, ${offen.get(s.id)}`); continue; }
        stand = await lesen();
        const gr = pruefeBetrieb(stand.bestand);
        if (gr.length) { aus("Abbruch: " + gr[0]); return ende(1); }
        const r = s.anwenden(stand.bestand.mandanten[0], { plan });
        if (!r.zahl) { aus(`${s.titel}: bereits vorhanden.`); gesetzt.set(s.id, 0); continue; }
        if (!ersterSchreibaufruf) await warten(PAUSE_MS);
        ersterSchreibaufruf = false;
        const neu = { ...stand.bestand, mandanten: [r.m] };
        const p = await senden("/api/bestand", { method: "PUT", headers: { ...kopf, "content-type": "application/json" },
          body: JSON.stringify({ bestand: neu, etag: stand.etag, durch: `${NAME_PRAEFIX} Testbetrieb-Befüllung` }) });
        const pj = await p.json().catch(() => ({}));
        if (p.status === 200) { gesetzt.set(s.id, r.zahl); aus(`${s.titel}: ${r.zahl} Eintrag/Einträge geschrieben.`); continue; }
        const grund = p.status === 409 && Array.isArray(pj.fachbefunde) ? `der Server verlangt eine Bestätigung (${pj.fachbefunde.length} Befund(e)); es wird nie automatisch bestätigt`
          : p.status === 409 ? "der Bestand hat sich inzwischen geändert (bitte erneut ausführen)"
            : `der Server lehnt ab (Status ${p.status}${pj.fehler ? ", " + kappe(maske(pj.fehler)) : ""})`;
        offen.set(s.id, grund);
        aus(`nicht gesetzt: ${s.titel}, ${grund}`);
        if (p.status === 409 && !Array.isArray(pj.fachbefunde)) break;
      }
      /* Kontrolle: Ein zweiter Durchlauf im Speicher darf bei allem Gesetzten nichts mehr ergänzen. */
      const k = await lesen();
      const rest = durchrechnen(k.bestand.mandanten[0], plan).schritte.filter((s) => !s.nichtGesetzt && s.zahl > 0 && !offen.has(s.id));
      if (rest.length) { aus(`Kontrolle: nach dem Schreiben fehlt noch: ${rest.map((s) => s.titel).join(", ")}.`); return ende(1); }
      aus("Kontrolle: nach dem Schreiben ist nichts mehr zu ergänzen.");
    }
    for (const [bereich, grund] of NICHT_GESETZT) aus(`nicht gesetzt: ${bereich}, ${grund}`);
    return ende(offen.size ? 1 : 0);
  } catch (x) {
    aus("Abbruch: " + kappe(maske(x && x.message ? x.message : x)));
    return ende(1);
  } finally {
    if (token) await holenRoh(basis.basis + "/api/abmelden", { method: "POST", headers: { authorization: "Bearer " + token }, redirect: "error", signal: AbortSignal.timeout(10000) }).catch(() => null);
  }
}
