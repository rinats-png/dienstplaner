/* ==========================================================================
   RECHNUNGSAUSGANG — Serverregel für `rechnungen` (MODINERT-L4, Audit
   Modul-inert 2026-11-24, Lücke L-4; Betreiberentscheidung G9: serverseitige
   und unveränderliche Abrechnung, kein Auto-Pilot, keine Auto-Buchung)

   Bis November 2026 übernahm der Betreiber-PUT das Feld `rechnungen` ganz aus
   der Übermittlung (rechte.mjs, BETREIBER_FELDER). Ein alter oder manipulierter
   Client konnte damit:
     - eine Paketposition berechnen, obwohl das Paket nicht buchbar ist (G9),
     - gespeicherte Rechnungen ändern, löschen, umordnen oder „bezahlt“ setzen,
     - Rechnungen rückdatieren, Beträge als Text oder negativ schreiben,
     - beliebig große oder tief verschachtelte Einträge ablegen.

   Diese Regel gilt jetzt beim Schreiben (PUT /api/bestand des Betreibers und
   POST /api/bestand-anlegen):
     1. Gespeicherte Einträge sind unveränderlich. Jeder gespeicherte Eintrag muss
        unverändert mitkommen, sonst 422 RECHNUNG_UNVERAENDERLICH. Die Felder, die
        der Server setzt (SERVERFELDER), zählen beim Vergleich nicht — es gilt immer
        der gespeicherte Wert. Die Reihenfolge bestimmt der Server: neue Einträge
        vorn, dahinter die gespeicherten in gespeicherter Reihenfolge.
     2. Neue Einträge prüft ein festes Schema: nur bekannte Felder, Typen,
        Wertebereiche, Längen, Größe. Unbekannte Felder (auch „__proto__“,
        „status“, „bezahlt“) sind 422.
     3. Der Server setzt bei neuen Einträgen: `lfd` (fortlaufend: höchste gespeicherte lfd einer Rechnung in
        Schemaform plus 1; Altform zählt nicht),
        `erstellt` (Zeitpunkt), `datum` (Servertag) und `faellig` (Servertag plus
        Zahlungsziel). Mitgeschickte `lfd`/`erstellt` sind 422.
     4. Paketpositionen (G9): eine Position mit `paketId` nur für ein buchbares
        Paket (Zustand 5), mit Abrechnungsgrund und ohne Pilot im Monat. Eine
        als enthalten markierte Position (`frei`) braucht keinen Grund, darf aber
        in `einzel` und `betrag` keinen Betrag nennen. Eine
        Position „Branchenpaket …“ ohne `paketId` ist 422. Heute ist kein Paket
        buchbar, also wird jede Paketposition abgewiesen.
     5. Storno nur als neue Gegenbuchung (`art: "storno"`, `bezug` = Nummer einer
        Rechnung, Beträge genau negativ). Ein Status an einer Rechnung existiert nicht.

   Alteinträge, die das Schema nicht erfüllen (Testdaten vor dieser Regel), bleiben
   unverändert speicherbar; sie werden weder geprüft noch normalisiert.

   Fehlerantworten nennen Code, Grund und Feldpfad, nie einen Wert aus dem Eintrag
   (kein Orakel, keine Personendaten). Rein, ohne Ablage und ohne Uhr: `heute` und
   `jetzt` kommen vom Aufrufer.
   ========================================================================== */
import { addDays } from "./schutzpruefung.mjs";
import { tagGueltig, kanonischesPaket, paketBekannt, paketBuchbar, abrechnungsGrund, pilotImZeitraum, PAKET_FREIGABEN } from "./paketstand.mjs";
import { BRANCHENMODULE } from "./branchenmodule.mjs";
import { preisversion, preisversionFuer, preisversionImMonat, tarifImMonat, enthaltendePaketeImMonat, inklusivPaketeVon, istHistorischePreisversion, paketIstGekuendigt } from "./preise.mjs";

export const RECHNUNG_CODE = Object.freeze({
  FORM: "RECHNUNG_FORM",
  UNVERAENDERLICH: "RECHNUNG_UNVERAENDERLICH",
  SERVERFELD: "RECHNUNG_SERVERFELD",
  PAKET: "RECHNUNG_PAKET",
  STORNO: "RECHNUNG_STORNO",
});

export const RECHNUNG_GRENZEN = Object.freeze({
  neuJeVorgang: 1000,     // neue Einträge je Schreibvorgang (Rechnungslauf über alle Betriebe)
  gesamt: 100000,         // Einträge im Rechnungsausgang
  bytes: 16384,           // JSON-Länge eines Eintrags
  positionen: 60,
  text: 300,              // Positionstext, Betriebsname
  kurz: 60,               // Menge, Einzel, Betrag, Zeitraum, Rabatttext, Tarif
  anschrift: 1000,
  betrag: 10000000,       // Betrag in Euro (Betrag, nicht Cent)
  zahl: 1000000,          // Standorte, Personen
  zahlungsziel: 365,
});

/** Felder, die nur der Server setzt; beim Vergleich gespeicherter Einträge zählen sie nicht. */
export const SERVERFELDER = Object.freeze(["lfd", "erstellt", "datum", "faellig"]);

const RECHNUNG_FELDER = new Set(["nummer", "art", "bezug", "datum", "faellig", "zeitraum", "monat", "mandantId", "mandant",
  "anschrift", "betreiber", "positionen", "netto", "rabattBetrag", "rabattText", "steuersatz", "steuer", "brutto",
  "standorte", "personen", "tarif"]);
const BETREIBER_FELDER = new Set([
  "firma", "anschrift", "ustId", "iban", "steuersatz", "zahlungsziel",
  "rechtsform", "gruendungsstatus", "geschaeftsfuehrung", "registergericht", "registernummer",
  "steuernummer", "wirtschaftsIdNr", "kleinunternehmer",
  "bankname", "bic", "glaeubigerId",
  "email", "telefon", "website", "meldewegSicherheit", "gerichtsstand",
  "kulanzTage", "kuendigungsfristTage", "kuendigungsfristText", "waehrung",
]);
const GRUENDUNGSSTATUS = new Set(["offen", "in_vorbereitung", "gegruendet"]);
const POSITION_FELDER = new Set(["text", "menge", "einzel", "betrag", "paketId", "frei"]);
const NUMMER = /^[A-Za-z0-9][A-Za-z0-9-]{0,39}$/;
const MONAT = /^(\d{4})-(\d{2})$/;
/* Steuerzeichen außer Zeilenumbruch und Tabulator: kein Text auf einer Rechnung braucht sie. */
const STEUERZEICHEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/; // eslint-disable-line no-control-regex

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const schlicht = (x) => istObjekt(x) && (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null);
const zahl = (x) => typeof x === "number" && Number.isFinite(x);
const text = (x, max, leerOk = true) => typeof x === "string" && x.length <= max && (leerOk || x.trim() !== "") && !STEUERZEICHEN.test(x);
const fehler = (code, grund, feld) => ({ code, grund, feld });

/** JSON mit sortierten Schlüsseln (undefined zählt nicht) — „unverändert“ heißt inhaltsgleich. */
function stabil(x) {
  if (Array.isArray(x)) return `[${x.map((e) => (e === undefined ? "null" : stabil(e))).join(",")}]`;
  if (x && typeof x === "object") return `{${Object.keys(x).filter((k) => x[k] !== undefined).sort()
    .map((k) => `${JSON.stringify(k)}:${stabil(x[k])}`).join(",")}}`;
  return JSON.stringify(x) ?? "undefined";
}
/** Der Vergleichsschlüssel eines Eintrags: ohne die Serverfelder. */
function vergleich(x) {
  if (!istObjekt(x)) return stabil(x);
  const ohne = { ...x };
  for (const f of SERVERFELDER) delete ohne[f];
  return stabil(ohne);
}

/** Tage zwischen zwei gültigen Tagen (b − a), ohne Uhr. */
function tageZwischen(a, b) {
  const t = (s) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
  return Math.round((t(b) - t(a)) / 86400000);
}

/** Ist das ein Betrag in Euro mit höchstens zwei Nachkommastellen (Rundungsrest erlaubt)? */
const betrag = (x) => zahl(x) && Math.abs(x) <= RECHNUNG_GRENZEN.betrag && Math.abs(Math.round(x * 100) - x * 100) < 1e-6;
const steuersatzGueltig = (x) => zahl(x) && x >= 0 && x <= 100 && Math.abs(Math.round(x * 100) - x * 100) < 1e-6;
const ganz = (x, max) => Number.isInteger(x) && x >= 0 && x <= max;
const fast = (a, b) => Math.round(a * 100) === Math.round(b * 100);
const rundeSteuer = (netto, satz) => {
  const vz = netto < 0 ? -1 : 1;
  const nettoCent = BigInt(Math.round(Math.abs(netto) * 100));
  const satzHundertstel = BigInt(Math.round(satz * 100));
  const steuerCent = Number((nettoCent * satzHundertstel + 5000n) / 10000n);
  return steuerCent === 0 ? 0 : (vz * steuerCent) / 100;
};
/** Positionsangabe ohne Betrag: fehlt, leer oder eine Null („0,00 €“, auch mit geschütztem Leerzeichen). */
const ohneBetrag = (x) => x === undefined || /^(0([.,]0{1,2})?\s?€?)?$/.test(x);

/** Unbekannte Schlüssel eines Objekts (eigene Schlüssel, auch „__proto__“ aus JSON). */
const unbekannt = (o, erlaubt) => Object.keys(o).find((k) => !erlaubt.has(k));

function betreiberFehler(b, feld) {
  if (!schlicht(b)) return fehler(RECHNUNG_CODE.FORM, "Die Betreiberangaben sind kein Objekt.", feld);
  const u = unbekannt(b, BETREIBER_FELDER);
  if (u !== undefined) return fehler(RECHNUNG_CODE.FORM, "Die Betreiberangaben enthalten ein unbekanntes Feld.", feld);
  for (const k of ["firma", "ustId", "iban", "rechtsform", "geschaeftsfuehrung", "registergericht", "registernummer",
    "steuernummer", "wirtschaftsIdNr", "bankname", "bic", "glaeubigerId", "email", "telefon", "website",
    "meldewegSicherheit", "gerichtsstand", "kuendigungsfristText"])
    if (b[k] !== undefined && !text(b[k], RECHNUNG_GRENZEN.text)) return fehler(RECHNUNG_CODE.FORM, "Eine Betreiberangabe ist kein gültiger Text.", `${feld}.${k}`);
  if (b.anschrift !== undefined && !text(b.anschrift, RECHNUNG_GRENZEN.anschrift))
    return fehler(RECHNUNG_CODE.FORM, "Eine Betreiberangabe ist kein gültiger Text.", `${feld}.anschrift`);
  if (b.gruendungsstatus !== undefined && b.gruendungsstatus !== null && !GRUENDUNGSSTATUS.has(b.gruendungsstatus))
    return fehler(RECHNUNG_CODE.FORM, "Der Gründungsstatus ist ungültig.", `${feld}.gruendungsstatus`);
  if (b.kleinunternehmer !== undefined && b.kleinunternehmer !== null && typeof b.kleinunternehmer !== "boolean")
    return fehler(RECHNUNG_CODE.FORM, "Die Kleinunternehmerregelung muss ein Wahrheitswert sein.", `${feld}.kleinunternehmer`);
  if (b.waehrung !== undefined && b.waehrung !== null && !(typeof b.waehrung === "string" && /^[A-Z]{3}$/.test(b.waehrung)))
    return fehler(RECHNUNG_CODE.FORM, "Die Währung muss ein 3-stelliger ISO-Code sein.", `${feld}.waehrung`);
  if (b.steuersatz !== undefined && b.steuersatz !== null && !steuersatzGueltig(b.steuersatz))
    return fehler(RECHNUNG_CODE.FORM, "Der Steuersatz liegt außerhalb von 0 bis 100.", `${feld}.steuersatz`);
  if (b.zahlungsziel !== undefined && b.zahlungsziel !== null && !ganz(b.zahlungsziel, RECHNUNG_GRENZEN.zahlungsziel))
    return fehler(RECHNUNG_CODE.FORM, "Das Zahlungsziel liegt außerhalb von 0 bis 365 Tagen.", `${feld}.zahlungsziel`);
  if (b.kulanzTage !== undefined && b.kulanzTage !== null && !ganz(b.kulanzTage, 365))
    return fehler(RECHNUNG_CODE.FORM, "Die Kulanzzeit liegt außerhalb von 0 bis 365 Tagen.", `${feld}.kulanzTage`);
  if (b.kuendigungsfristTage !== undefined && b.kuendigungsfristTage !== null && !ganz(b.kuendigungsfristTage, 3650))
    return fehler(RECHNUNG_CODE.FORM, "Die Kündigungsfrist liegt außerhalb von 0 bis 3650 Tagen.", `${feld}.kuendigungsfristTage`);
  return null;
}

function positionFehler(p, feld) {
  if (!schlicht(p)) return fehler(RECHNUNG_CODE.FORM, "Eine Position ist kein Objekt.", feld);
  if (unbekannt(p, POSITION_FELDER) !== undefined) return fehler(RECHNUNG_CODE.FORM, "Eine Position enthält ein unbekanntes Feld.", feld);
  if (!text(p.text, RECHNUNG_GRENZEN.text, false)) return fehler(RECHNUNG_CODE.FORM, "Der Positionstext fehlt oder ist zu lang.", `${feld}.text`);
  for (const k of ["menge", "einzel", "betrag"])
    if (p[k] !== undefined && !text(p[k], RECHNUNG_GRENZEN.kurz)) return fehler(RECHNUNG_CODE.FORM, "Eine Positionsangabe ist kein gültiger Text.", `${feld}.${k}`);
  if (p.frei !== undefined && (p.frei !== true || p.paketId === undefined))
    return fehler(RECHNUNG_CODE.FORM, "Nur eine Paketposition kann als enthalten markiert sein.", `${feld}.frei`);
  if (p.paketId !== undefined && !paketBekannt(p.paketId))
    return fehler(RECHNUNG_CODE.PAKET, "Die Position nennt kein bekanntes Paket.", `${feld}.paketId`);
  return null;
}

/** Schema eines neuen Eintrags (ohne Bezug auf andere Einträge). */
function schemaFehler(r, feld, heute) {
  if (!schlicht(r)) return fehler(RECHNUNG_CODE.FORM, "Eine Rechnung ist kein Objekt.", feld);
  if (r.lfd !== undefined || r.erstellt !== undefined)
    return fehler(RECHNUNG_CODE.SERVERFELD, "Laufende Nummer und Erstellungszeit setzt der Server.", feld);
  if (unbekannt(r, RECHNUNG_FELDER) !== undefined)
    return fehler(RECHNUNG_CODE.FORM, "Die Rechnung enthält ein unbekanntes Feld.", feld);
  if (Buffer.byteLength(stabil(r), "utf8") > RECHNUNG_GRENZEN.bytes) return fehler(RECHNUNG_CODE.FORM, "Die Rechnung ist zu groß.", feld);
  if (typeof r.nummer !== "string" || !NUMMER.test(r.nummer))
    return fehler(RECHNUNG_CODE.FORM, "Die Rechnungsnummer fehlt oder hat keine gültige Form.", `${feld}.nummer`);
  const art = r.art === undefined ? "rechnung" : r.art;
  if (art !== "rechnung" && art !== "storno") return fehler(RECHNUNG_CODE.FORM, "Die Art ist weder Rechnung noch Storno.", `${feld}.art`);
  if (art === "rechnung" && r.bezug !== undefined) return fehler(RECHNUNG_CODE.FORM, "Nur ein Storno hat einen Bezug.", `${feld}.bezug`);
  if (art === "storno" && (typeof r.bezug !== "string" || !NUMMER.test(r.bezug)))
    return fehler(RECHNUNG_CODE.STORNO, "Ein Storno braucht die Nummer der stornierten Rechnung.", `${feld}.bezug`);
  for (const k of ["datum", "faellig"])
    if (r[k] !== undefined && !tagGueltig(r[k])) return fehler(RECHNUNG_CODE.FORM, "Ein Tag hat keine gültige Form.", `${feld}.${k}`);
  if (r.monat !== undefined) {
    const mm = MONAT.exec(typeof r.monat === "string" ? r.monat : "");
    if (!mm || !tagGueltig(`${r.monat}-01`) || r.monat > heute.slice(0, 7))
      return fehler(RECHNUNG_CODE.FORM, "Der Monat ist kein gültiger Monat bis heute.", `${feld}.monat`);
  }
  if (typeof r.mandantId !== "string" || r.mandantId === "" || r.mandantId.length > RECHNUNG_GRENZEN.kurz)
    return fehler(RECHNUNG_CODE.FORM, "Der Betrieb der Rechnung fehlt.", `${feld}.mandantId`);
  if (r.mandant !== undefined && !text(r.mandant, RECHNUNG_GRENZEN.text)) return fehler(RECHNUNG_CODE.FORM, "Der Betriebsname ist kein gültiger Text.", `${feld}.mandant`);
  if (r.anschrift !== undefined && r.anschrift !== null && !text(r.anschrift, RECHNUNG_GRENZEN.anschrift))
    return fehler(RECHNUNG_CODE.FORM, "Die Anschrift ist kein gültiger Text.", `${feld}.anschrift`);
  for (const k of ["zeitraum", "rabattText", "tarif"])
    if (r[k] !== undefined && !text(r[k], RECHNUNG_GRENZEN.kurz)) return fehler(RECHNUNG_CODE.FORM, "Eine Angabe ist kein gültiger Text.", `${feld}.${k}`);
  if (r.betreiber !== undefined) { const f = betreiberFehler(r.betreiber, `${feld}.betreiber`); if (f) return f; }
  if (!Array.isArray(r.positionen) || r.positionen.length > RECHNUNG_GRENZEN.positionen)
    return fehler(RECHNUNG_CODE.FORM, "Die Positionen fehlen oder sind zu viele.", `${feld}.positionen`);
  for (let j = 0; j < r.positionen.length; j++) {
    const f = positionFehler(r.positionen[j], `${feld}.positionen[${j}]`);
    if (f) return f;
  }
  for (const k of ["netto", "steuer", "brutto"])
    if (!betrag(r[k])) return fehler(RECHNUNG_CODE.FORM, "Ein Betrag ist keine Zahl in Euro mit höchstens zwei Nachkommastellen.", `${feld}.${k}`);
  if (r.rabattBetrag !== undefined && !(betrag(r.rabattBetrag) && r.rabattBetrag >= 0))
    return fehler(RECHNUNG_CODE.FORM, "Der Rabattbetrag ist ungültig.", `${feld}.rabattBetrag`);
  const vorzeichenFalsch = art === "rechnung" ? ["netto", "steuer", "brutto"].some((k) => r[k] < 0) : ["netto", "steuer", "brutto"].some((k) => r[k] > 0);
  if (vorzeichenFalsch)
    return fehler(RECHNUNG_CODE.FORM, art === "rechnung" ? "Eine Rechnung hat keine negativen Beträge (Storno nur als Gegenbuchung)." : "Ein Storno hat keine positiven Beträge.", feld);
  if (!steuersatzGueltig(r.steuersatz))
    return fehler(RECHNUNG_CODE.FORM, "Der Steuersatz liegt außerhalb von 0 bis 100.", `${feld}.steuersatz`);
  if (!fast(r.brutto, r.netto + r.steuer) || !fast(r.steuer, rundeSteuer(r.netto, r.steuersatz)))
    return fehler(RECHNUNG_CODE.FORM, "Netto, Steuer und Brutto passen nicht zusammen.", feld);
  for (const k of ["standorte", "personen"])
    if (r[k] !== undefined && !ganz(r[k], RECHNUNG_GRENZEN.zahl)) return fehler(RECHNUNG_CODE.FORM, "Eine Anzahl ist keine ganze Zahl im erlaubten Bereich.", `${feld}.${k}`);
  return null;
}

/**
 * Die Pakete eines Betriebs im Monat (Review L1, für P-4): nutzt `enthaltendePaketeImMonat` aus `preise.mjs`
 * (inkl. `tarif.paketeInklusive`, `abrechnungsGrund`, `inklusivPakete` und verdrängungsfreier L1-Inklusion).
 */
function paketeImMonat(mandant, monat, o) {
  const v = preisversion(preisversionImMonat(mandant, monat));
  const stichtag = `${monat}-01`;
  const gebucht = [...new Set((Array.isArray(mandant.pakete) ? mandant.pakete : [])
    .filter((id) => typeof id === "string" && id !== "kern" && Object.hasOwn(v.pakete, id)
      && paketBuchbar(id, o.liste, o.freigaben) && !paketIstGekuendigt(mandant, id, v, stichtag)))];
  /* W85 F2: der Tarif des Rechnungsmonats aus dem Tarifverlauf (ohne Verlauf der vereinbarte, wie bisher). */
  const tarif = v.tarife.find((t) => t.id === tarifImMonat(mandant, monat));
  const inklusivPakete = inklusivPaketeVon(mandant);
  return enthaltendePaketeImMonat(v, gebucht, {
    inklusive: tarif ? Math.max(0, tarif.paketeInklusive || 0) : 0,
    berechenbar: (id) => abrechnungsGrund(mandant, id, stichtag, v.pakete[id]) !== null,
    inklusivPakete,
  });
}

const GRUNDTARIF_TEXT_RE = /^(?:(?:grundgebühr|grundgebuehr|grundtarif|grundpreis)(?:$|\s+(?:basis|business|pro|enterprise|corporate|individual)\b|\s*\()|tarif\s+(?:basis|business|pro|enterprise|corporate|individual)\b)/i;
const INTELLIGENCE_TEXT_RE = /^intelligence(?:$|\s+(?:assist|smart|pro|intel_pro|advanced|enterprise|plus|max)\b|\s*\()/i;
const PILOT_ZUSATZ_TEXT_RE = /^(?:(?:\d+\s+)?zusätzliche[rn]?\s+(?:planer(?:-zugang|-zugänge)?|betriebsleiter|standorte?)\b|standort\s+über\s+dem\s+kontingent\b)/i;

/** Paket- und § 11 D-07-Positionsprüfung: nur buchbar, mit Abrechnungsgrund, ohne Pilot/Test-Grundtarif. */
function paketFehler(r, feld, mandant, o) {
  const istStorno = r.art === "storno";
  const pvId = r.monat !== undefined ? preisversionImMonat(mandant, r.monat) : preisversionFuer(mandant);
  const d07Aktiv = !istStorno && !istHistorischePreisversion(pvId);
  const stichtagAllgemein = r.monat !== undefined ? `${r.monat}-01` : undefined;
  const pilotD07 = d07Aktiv && pilotImZeitraum(mandant, stichtagAllgemein);
  const regulaerTestD07 = d07Aktiv && !pilotD07 && mandant.status === "test";
  let posIndex = null;
  let enthaelt = null;
  let enthaltend = null;
  let pvMonat = null;
  let oPaketeMap = null;
  for (let j = 0; j < r.positionen.length; j++) {
    const p = r.positionen[j];
    const pf = `${feld}.positionen[${j}]`;
    if (p.paketId === undefined) {
      if (/branchenpaket/i.test(p.text)) return fehler(RECHNUNG_CODE.PAKET, "Eine Paketposition braucht die Paketkennung.", pf);
      if ((pilotD07 || regulaerTestD07) && (!ohneBetrag(p.betrag) || !ohneBetrag(p.einzel))) {
        const bereinigt = String(p.text || "").trim();
        if (pilotD07 && (GRUNDTARIF_TEXT_RE.test(bereinigt) || INTELLIGENCE_TEXT_RE.test(bereinigt) || PILOT_ZUSATZ_TEXT_RE.test(bereinigt))) {
          return fehler(RECHNUNG_CODE.PAKET, "Im Pilotzeitraum werden Grundtarif, Intelligence-Paket, Zusatzplaner, Zusatzbetriebsleiter und Zusatzstandorte nicht berechnet.", pf);
        }
        if (regulaerTestD07 && GRUNDTARIF_TEXT_RE.test(bereinigt)) {
          return fehler(RECHNUNG_CODE.PAKET, "In der regulären Testphase wird kein Grundtarif berechnet.", pf);
        }
      }
      continue;
    }
    if (p.paketId === "kern" || !paketBuchbar(p.paketId, o.liste, o.freigaben))
      return fehler(RECHNUNG_CODE.PAKET, "Dieses Paket ist nicht buchbar und wird nicht berechnet.", pf);
    if (istStorno) continue;
    if (r.monat === undefined) return fehler(RECHNUNG_CODE.PAKET, "Eine Paketposition braucht den Monat der Rechnung.", `${feld}.monat`);
    const stichtag = `${r.monat}-01`;
    if (pilotImZeitraum(mandant, stichtag)) return fehler(RECHNUNG_CODE.PAKET, "Im Pilotzeitraum wird kein Paket berechnet.", pf);
    if (!pvMonat) pvMonat = preisversion(preisversionImMonat(mandant, r.monat));
    if (paketIstGekuendigt(mandant, p.paketId, pvMonat, stichtag))
      return fehler(RECHNUNG_CODE.PAKET, "Dieses Paket ist zum Rechnungsmonat gekündigt und wird nicht berechnet.", pf);
    if (p.frei === true) {   // in der Stufe enthalten: buchbar und ohne Pilot genügt, kein Preis
      if (!ohneBetrag(p.einzel) || !ohneBetrag(p.betrag))
        return fehler(RECHNUNG_CODE.PAKET, "Eine als enthalten markierte Paketposition nennt keinen Betrag.", pf);
      continue;
    }
    if (posIndex === null) {
      posIndex = new Map();
      for (let k = 0; k < r.positionen.length; k++) {
        const q = r.positionen[k];
        if (!q || q.paketId === undefined) continue;
        const kId = kanonischesPaket(q.paketId);
        let info = posIndex.get(kId);
        if (!info) { info = { ersteNichtFrei: Infinity, hatFrei: false }; posIndex.set(kId, info); }
        if (q.frei === true) info.hatFrei = true;
        else if (k < info.ersteNichtFrei) info.ersteNichtFrei = k;
      }
      enthaelt = pvMonat.paketEnthaelt || {};
      enthaltend = [...new Set([...r.positionen.filter((q) => q && q.paketId !== undefined).map((q) => q.paketId), ...paketeImMonat(mandant, r.monat, o)])];
      if (Array.isArray(o.pakete)) {
        oPaketeMap = new Map();
        for (const x of o.pakete) if (x && !oPaketeMap.has(x.id)) oPaketeMap.set(x.id, x.aufpreis);
      }
    }
    /* Doppelte Paketposition in derselben Rechnung (inkl. Alias-Paare; nicht-frei gegen früheres nicht-frei oder beliebiges frei). */
    const pKanon = kanonischesPaket(p.paketId);
    const info = posIndex.get(pKanon);
    if (info && (info.hatFrei || info.ersteNichtFrei < j))
      return fehler(RECHNUNG_CODE.PAKET, "Dieses Paket steht mehrfach in der Rechnung und wird nicht doppelt berechnet.", pf);
    /* P-4 serverseitig (W14 M-1, Review L1): ein Paket, das ein anderes Paket nach der Version im Monat enthält (Klinik
       enthält Pflege), wird nicht zusätzlich berechnet — geprüft gegen die Pakete derselben Rechnung UND gegen die Pakete
       des Betriebs im Monat (in der Stufe frei enthalten oder mit Abrechnungsgrund), nicht nur gegen diese Rechnung.
       Alias-Schlüssel in `enthaelt` werden wie in `preise.mjs:paketPosten` bidirektional aufgelöst. */
    const enthaeltListe = (g) => {
      const gk = kanonischesPaket(g);
      const out = [];
      for (const [ek, liste] of Object.entries(enthaelt)) {
        if (Array.isArray(liste) && kanonischesPaket(ek) === gk) out.push(...liste);
      }
      return out;
    };
    if (enthaltend.some((g) => typeof g === "string" && kanonischesPaket(g) !== pKanon
      && enthaeltListe(g).some((u) => u === p.paketId || kanonischesPaket(u) === pKanon)))
      return fehler(RECHNUNG_CODE.PAKET, "Dieses Paket ist in einem anderen Paket des Betriebs enthalten und wird nicht zusätzlich berechnet.", pf);
    /* Preis aus der Preisversion des Vertrags im Rechnungsmonat (P-7, W14 L-4); eine übergebene Liste (Prüfung) geht vor. */
    const preis = oPaketeMap ? oPaketeMap.get(p.paketId) : preisversion(preisversionImMonat(mandant, r.monat)).pakete[p.paketId];
    if (!abrechnungsGrund(mandant, p.paketId, stichtag, preis))
      return fehler(RECHNUNG_CODE.PAKET, "Für dieses Paket liegt kein Abrechnungsgrund vor.", pf);
  }
  return null;
}

/**
 * Altform (Testdaten vor dieser Regel, etwa { nr, betrag }): ein Objekt ohne `nummer` und ohne `positionen`. Es trägt
 * keine Position und damit kein Paket. POST /api/bestand-anlegen übernimmt solche Einträge unverändert wie
 * gespeicherte (Rückwärtskompatibilität der Prüfstände); alles andere gilt als neue Rechnung.
 */
export const rechnungAltform = (x) => istObjekt(x) && !Object.hasOwn(x, "nummer") && !Object.hasOwn(x, "positionen");

/** Eine Rechnung in Schemaform (nur sie zählt für die laufende Nummer). */
const schemaform = (x) => istObjekt(x) && typeof x.nummer === "string" && Array.isArray(x.positionen);
const LFD_MAX = 1000000000;

/* Review #542 A1: eine Altform aus POST /api/bestand-anlegen wird danach unveränderlich gespeichert — sie bekommt deshalb
   enge Grenzen: höchstens 10 flache Felder (Text bis 200 Zeichen ohne Steuerzeichen und ohne < >, Zahl bis 10 Mio.,
   Wahrheitswert, null), keine Server-, Status- oder Stornofelder, keine Prototyp-Schlüssel, höchstens 2 KiB. Abgewiesen
   statt bereinigt: ein stilles Entfernen änderte den Inhalt, den der Betreiber für unverändert hält. */
const ALTFORM_VERBOTEN = new Set([...SERVERFELDER, "status", "bezahlt", "storniert", "art", "bezug", "__proto__", "constructor", "prototype"]);
const ALTFORM_SCHLUESSEL = /^[A-Za-z][A-Za-z0-9]{0,39}$/;
/** null oder { code, grund, feld } für einen Altform-Eintrag (feld relativ). */
export function altformFehler(x) {
  if (!schlicht(x)) return fehler(RECHNUNG_CODE.FORM, "Ein Alteintrag ist kein Objekt.", "");
  const keys = Object.keys(x);
  if (keys.length > 10) return fehler(RECHNUNG_CODE.FORM, "Ein Alteintrag hat zu viele Felder.", "");
  for (const k of keys) {
    if (ALTFORM_VERBOTEN.has(k) || !ALTFORM_SCHLUESSEL.test(k)) return fehler(RECHNUNG_CODE.FORM, "Ein Alteintrag enthält ein Feld, das nur der Server oder eine Buchung setzt.", "");
    const v = x[k];
    const ok = v === null || typeof v === "boolean" || (zahl(v) && Math.abs(v) <= RECHNUNG_GRENZEN.betrag)
      || (text(v, 200) && !/[<>]/.test(v));
    if (!ok) return fehler(RECHNUNG_CODE.FORM, "Ein Alteintrag enthält einen ungültigen Wert.", "");
  }
  if (stabil(x).length > 2048) return fehler(RECHNUNG_CODE.FORM, "Ein Alteintrag ist zu groß.", "");
  return null;
}

/**
 * Prüft und ordnet `rechnungen` beim Schreiben.
 * @param {any} neu      die übermittelte Liste (nach der Rechtezusammenführung)
 * @param {any} alt      die gespeicherte Liste (fehlend: leer)
 * @param {{ mandanten?: any[], heute: string, jetzt: string, liste?: any[], freigaben?: any, pakete?: any[] }} o
 * @returns {{ fehler: { code: string, grund: string, feld: string } } | { rechnungen: any[], neu: number, lfdVon: number|null, lfdBis: number|null, geaendert: boolean }}
 */
export function rechnungenPruefen(neu, alt, o) {
  const opt = { liste: BRANCHENMODULE, freigaben: PAKET_FREIGABEN, pakete: null, mandanten: [], ...o };
  const gespeichert = Array.isArray(alt) ? alt : [];
  if (neu === undefined) return { rechnungen: gespeichert, neu: 0, lfdVon: null, lfdBis: null, geaendert: false };
  if (!Array.isArray(neu)) return { fehler: fehler(RECHNUNG_CODE.FORM, "Rechnungen sind keine Liste.", "rechnungen") };
  if (neu.length > gespeichert.length + RECHNUNG_GRENZEN.neuJeVorgang || neu.length > RECHNUNG_GRENZEN.gesamt)
    return { fehler: fehler(RECHNUNG_CODE.FORM, "Zu viele Rechnungen in einem Schreibvorgang.", "rechnungen") };

  /* 1. Jeder gespeicherte Eintrag kommt unverändert mit (Mehrfachmenge; Serverfelder zählen nicht). */
  const offen = new Map();
  neu.forEach((x, i) => { const k = vergleich(x); if (!offen.has(k)) offen.set(k, []); offen.get(k).push(i); });
  const vorhanden = new Set();
  for (let i = 0; i < gespeichert.length; i++) {
    const treffer = offen.get(vergleich(gespeichert[i]));
    if (!treffer || !treffer.length)
      return { fehler: fehler(RECHNUNG_CODE.UNVERAENDERLICH, "Eine gespeicherte Rechnung fehlt oder wurde geändert. Rechnungen werden nicht geändert oder gelöscht; ein Storno ist eine neue Gegenbuchung.", `rechnungen[${i}]`) };
    vorhanden.add(treffer.shift());
  }

  /* 2. Neue Einträge: Schema, Eindeutigkeit, Betrieb, Pakete, Storno (ein Durchlauf über gespeichert). */
  const nummern = new Set();
  const storniert = new Set();
  const nachNummer = new Map();
  let lfd = 0;
  for (let i = 0; i < gespeichert.length; i++) {
    const x = gespeichert[i];
    if (!istObjekt(x)) continue;
    if (typeof x.nummer === "string") {
      const schluesselNr = x.nummer.toLowerCase();
      nummern.add(schluesselNr);
      nachNummer.set(schluesselNr, x);
    }
    if (x.art === "storno" && typeof x.bezug === "string") storniert.add(x.bezug.toLowerCase());
    if (schemaform(x) && Number.isSafeInteger(x.lfd) && x.lfd > lfd && x.lfd <= LFD_MAX) lfd = x.lfd;
  }
  const betriebe = new Map();
  if (Array.isArray(opt.mandanten)) {
    for (let i = 0; i < opt.mandanten.length; i++) {
      const m = opt.mandanten[i];
      if (istObjekt(m)) betriebe.set(m.id, m);
    }
  }
  const lfdVon = lfd + 1;
  const angehaengt = [];
  for (let i = 0; i < neu.length; i++) {
    if (vorhanden.has(i)) continue;
    const r = neu[i];
    const feld = `rechnungen[${i}]`;
    const sf = schemaFehler(r, feld, opt.heute);
    if (sf) return { fehler: sf };
    if (nummern.has(r.nummer.toLowerCase())) return { fehler: fehler(RECHNUNG_CODE.UNVERAENDERLICH, "Diese Rechnungsnummer ist schon vergeben.", `${feld}.nummer`) };
    const mandant = betriebe.get(r.mandantId);
    if (!mandant) return { fehler: fehler(RECHNUNG_CODE.FORM, "Die Rechnung gehört zu keinem Betrieb dieses Raums.", `${feld}.mandantId`) };
    const pf = paketFehler(r, feld, mandant, opt);
    if (pf) return { fehler: pf };
    if (r.art === "storno") {
      const bezugSchluessel = r.bezug.toLowerCase();
      const ur = nachNummer.get(bezugSchluessel);
      if (!ur || ur.art === "storno" || storniert.has(bezugSchluessel) || ur.mandantId !== r.mandantId
        || (zahl(ur.steuersatz) && Math.round(r.steuersatz * 100) !== Math.round(ur.steuersatz * 100))
        /* Review #542 A2: centgenau, keine Toleranz. */
        || !["netto", "steuer", "brutto"].every((k) => zahl(ur[k]) && Math.round(r[k] * 100) === -Math.round(ur[k] * 100)))
        return { fehler: fehler(RECHNUNG_CODE.STORNO, "Ein Storno bezieht sich auf genau eine gespeicherte, nicht stornierte Rechnung desselben Betriebs und kehrt ihre Beträge genau um.", `${feld}.bezug`) };
      storniert.add(bezugSchluessel);
    }
    nummern.add(r.nummer.toLowerCase());
    /* 3. Serverfelder: Tag und Fälligkeit vom Server (das Zahlungsziel des Clients bleibt erhalten, 0–365 Tage). */
    const ziel = tagGueltig(r.datum) && tagGueltig(r.faellig) ? tageZwischen(r.datum, r.faellig) : 0;
    const tage = ziel >= 0 && ziel <= RECHNUNG_GRENZEN.zahlungsziel ? ziel : 0;
    lfd += 1;
    angehaengt.push({ ...r, lfd, erstellt: opt.jetzt, datum: opt.heute, faellig: addDays(opt.heute, tage) });
  }
  /* Reihenfolge vom Server: neue vorn (wie die Oberfläche sie zeigt), gespeicherte in gespeicherter Folge. */
  return { rechnungen: [...angehaengt, ...gespeichert], neu: angehaengt.length,
    lfdVon: angehaengt.length ? lfdVon : null, lfdBis: angehaengt.length ? lfd : null,
    geaendert: angehaengt.length > 0 };
}
