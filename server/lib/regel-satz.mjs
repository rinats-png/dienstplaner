/* ==========================================================================
   REGEL-ÜBERSETZER (F16, E-19) — ein Satz wird zum Vorschlag einer internen Vorgabe

   Gerechnet, ohne Sprachmodell und ohne Netz: feste Satzmuster. Erkannt wird nur
   ein Satz, der VOLLSTÄNDIG zu einem Muster passt; bleibt etwas übrig, entsteht
   kein Vorschlag, sondern eine Rückfrage (nie eine halb verstandene Regel).
   Gesundheitsbegriffe, Personenmerkmale und Personennamen werden abgelehnt
   (Plan 6.3). Das Ergebnis ist ein Entwurf für das Formular: Nichts wird
   gespeichert oder aktiviert, der Satz verlässt den Aufrufer nicht.

   Rein: keine Ablage, keine Uhr, kein Zufall, keine Mutation.
   ========================================================================== */
import { pruefeVorgabe, vorgabeTestlauf } from "./vorgaben.mjs";

export const SATZ_MAX = 200;

const MERKMAL = /krank|gesund|fehlzeit|leistung|zuverl|unzuverl|verhalten|diagnos|schwanger|behinder|disziplin|attest|\barzt|ärzt|reha\b|rückenleid|psych|therap|chronisch|allerg|medikament|mutterschutz|stillzeit|religi|gewerkschaft|depress|burnout|migr[äa]n|diabetes|epileps|asthma|bandscheib/i;
/* Normalisierte Merkmalssonden (wie nachrichten-werkstatt.mjs: unsichtbare Zeichen, NFKC, Doppelgänger, getrennte Buchstaben). */
const MERKMAL_NORM = /krank|erkrank|gesund|fehlzeit|arbeitsunfaehig|leistung|zuverl|unzuverl|verhalten|diagnos|schwanger|behinder|disziplin|attest|\barzt|aerzt|\breha\b|\bau\b|rueckenleid|psych|therap|chronisch|allerg|medikament|mutterschutz|stillzeit|religi|gewerkschaft|grippe|covid|corona|fieber|quarant|infekt|erkaelt|depress|burnout|migrae?n|diabetes|epileps|asthma|bandscheib/;
/* Auf zusammengezogenen Einzelzeichen nur Stämme >= 4 Zeichen (ohne „\bau\b“), damit „Gruppe A u. Gruppe B“ erlaubt bleibt. */
const MERKMAL_ZUSAMMEN = /krank|erkrank|gesund|fehlzeit|arbeitsunfaehig|leistung|zuverl|unzuverl|verhalten|diagnos|schwanger|behinder|disziplin|attest|\barzt|aerzt|\breha\b|rueckenleid|psych|therap|chronisch|allerg|medikament|mutterschutz|stillzeit|religi|gewerkschaft|grippe|covid|corona|fieber|quarant|infekt|erkaelt|depress|burnout|migrae?n|diabetes|epileps|asthma|bandscheib/;
/* Eigenständige Sonde „A-U“ / „A.U.“ / „A U“ / „A - U“ (Großbuchstaben oder Punkt); lässt kleingeschriebenes „u.“ durch. */
const AU_SONDE = /(^|[\s(,;:])A(?:\.\s*|\s*[-/._]\s*|\s+)U(?=$|[\s.,;:)!?])/;
const FREMDE_SCHRIFT = /\p{Script=Cyrillic}|\p{Script=Greek}/u;
/* Sichere, exakte Einrichtungs-/Berufsbezeichnungen (ganze Wörter); keine Freitext-Umgehung für „krank“ o. ä. */
const ERLAUBTE_BEGRIFFE = /(?<![\p{L}\p{N}])(?:krankenhaus|krankenhauses|krankenhäusern?|krankenhaeusern?|krankenpflege|krankenpfleger(?:in|innen)?|psychiatrie|physiotherapie|interdisziplinär(?:e|en|er|es)?|interdisziplinaer(?:e|en|er|es)?|infektionsstation(?:en)?)(?![\p{L}\p{N}])/giu;
const HOMOGLYPH = new Map(Object.entries({
  "а": "a", "е": "e", "і": "i", "о": "o", "р": "p", "с": "c", "х": "x", "у": "y", "к": "k", "м": "m", "н": "h", "т": "t", "в": "b", "ѕ": "s",
  "А": "A", "Е": "E", "І": "I", "О": "O", "Р": "P", "С": "C", "Х": "X", "У": "Y", "К": "K", "М": "M", "Н": "H", "Т": "T", "В": "B", "Ѕ": "S",
  "α": "a", "ε": "e", "ι": "i", "ο": "o", "ρ": "p", "υ": "u", "ν": "v", "κ": "k", "μ": "m", "τ": "t", "χ": "x",
  "Α": "A", "Ε": "E", "Ι": "I", "Ο": "O", "Ρ": "P", "Υ": "Y", "Ν": "N", "Κ": "K", "Μ": "M", "Τ": "T", "Χ": "X",
}));
const grundFormCase = (s) => [...String(s).replace(/\p{Cf}+/gu, "").normalize("NFKC")].map((c) => HOMOGLYPH.get(c) ?? c).join("");
const umlautFalten = (s) => s.replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").normalize("NFKD").replace(/\p{M}+/gu, "");
/* Auseinandergezogene Buchstaben („K r a n k“, „K-r-a-n-k“): vor der Umlautdehnung, damit „Ä r z t“ zusammenbleibt. */
const zusammengezogen = (n) => n.split(" ").reduce((a, w) => { if (w.length === 1 && a.length && a[a.length - 1].einzel) a[a.length - 1].w += w; else a.push({ w, einzel: w.length === 1 }); return a; }, []).map((x) => x.w).join(" ");
function merkmalEntdeckt(satz) {
  const basisCase = grundFormCase(satz);
  if (FREMDE_SCHRIFT.test(basisCase) || AU_SONDE.test(basisCase)) return true;
  const basis = basisCase.toLowerCase().replace(ERLAUBTE_BEGRIFFE, " ");
  if (MERKMAL.test(basis)) return true;
  const woerter = basis.replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const intra = basis.replace(/[^\p{L}\p{N}\s]+/gu, "");
  const intraWoerter = intra.replace(/\s+/g, " ").trim();
  if ([woerter, intra].some((t) => MERKMAL_NORM.test(umlautFalten(t)))) return true;
  return [zusammengezogen(woerter), zusammengezogen(intraWoerter)].some((t) => MERKMAL_ZUSAMMEN.test(umlautFalten(t)));
}
const ANREDE = /(^|\s)([Ff]rau|[Hh]errn?)\s+\p{Lu}/u;

const klein = (s) => String(s ?? "").trim().toLowerCase();
const ZAHLWORT = { ein: 1, eine: 1, einen: 1, einem: 1, einer: 1, zwei: 2, drei: 3, vier: 4, "fünf": 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, "zwölf": 12 };
const ZAHL = `(\\d{1,3}|${Object.keys(ZAHLWORT).join("|")})`;
const zahl = (s) => (/^\d+$/.test(s) ? Number(s) : ZAHLWORT[s]);
const ZEITRAUM = "(?:(?:im|je|pro|in einem) (monat|jahr|kalendermonat|kalenderjahr)|(?:in der|je|pro) (woche))";
const WOCHENTAG = ["montag", "dienstag", "mittwoch", "donnerstag", "freitag", "samstag", "sonntag"];

/** „nachtdienste“, „nachtschichten“, „nächte“, „N“ → die Dienstarten des Betriebs, die gemeint sein können. */
function dienstartenZu(wort, dienstarten) {
  const w = klein(wort);
  const alle = (Array.isArray(dienstarten) ? dienstarten : []).filter((d) => d && typeof d === "object");
  const genau = alle.filter((d) => [d.name, d.kurz, d.id].some((x) => klein(x) === w));
  if (genau.length) return genau;
  if (/^nächten?$|^nacht$/.test(w)) return alle.filter((d) => klein(d.name).startsWith("nacht"));
  const x = w.match(/^(.+?)-?(dienst|schicht)(e|en|es|n)?$/);
  if (!x) return [];
  return alle.filter((d) => { const n = klein(d.name); return n === x[1] || n === `${x[1]}dienst` || n === `${x[1]}schicht`; });
}
const kennung = (d) => String(d.kurz || d.id);
const namen = (dienstarten) => (Array.isArray(dienstarten) ? dienstarten : []).map((d) => d && d.name).filter(Boolean).slice(0, 12).join(", ");

/** @param {...string} fragen */
const rueckfrage = (...fragen) => ({ status: /** @type {"rueckfrage"} */ ("rueckfrage"), fragen });
const unbekannt = (wort, m) => rueckfrage(`Welche Dienstart ist mit „${wort}“ gemeint? Angelegt sind: ${namen(m.dienstarten) || "keine"}.`);

/** Stärke aus der Wortwahl; die Wörter werden danach nicht mehr gebraucht. */
function staerkeLesen(s) {
  if (/\b(möglichst|wenn möglich|nach möglichkeit)\b/.test(s)) return "wunsch";
  if (/\b(soll|sollen|sollte|sollten)\b/.test(s)) return "soll";
  return "muss";
}
const FUELL = /\b(möglichst|wenn möglich|nach möglichkeit|soll|sollen|sollte|sollten|muss|müssen|darf|dürfen|bitte|jede person|jeder|jede|man|gibt es|es gibt|es|haben|hat|arbeiten|leisten|folgen|folgt|sein)\b/g;
const normal = (s) => klein(s).replace(/[.!;]+$/g, "").replace(/,/g, " ").replace(FUELL, " ").replace(/\s+/g, " ").trim();

const fensterAus = (z) => (z === "woche" ? { art: "rollierend", laenge: 7, einheit: "tage" }
  : { art: z.endsWith("jahr") ? "kalenderjahr" : "kalendermonat" });
const zeitText = { woche: "7 Tage", monat: "Kalendermonat", kalendermonat: "Kalendermonat", jahr: "Kalenderjahr", kalenderjahr: "Kalenderjahr" };

/** @type {Array<{ re: RegExp, bau: (treffer: any, m: any) => any }>} */
const MUSTER = [
  /* „nach Nachtdienst kein Frühdienst“ */
  { re: /^nach (?:einem |einer |dem |der )?(\S+) (?:kein(?:e|en)?|nicht direkt) (\S+)$/, bau: ([, a, b], m) => {
    const von = dienstartenZu(a, m.dienstarten), dann = dienstartenZu(b, m.dienstarten);
    if (!von.length) return unbekannt(a, m);
    if (!dann.length) return unbekannt(b, m);
    return { name: `Nach ${von[0].name} kein ${dann[0].name}`, regelart: "musterregel", parameter: { art: "verbotenFolge", von: von.map(kennung), dann: dann.map(kennung) }, bezug: "rotation" };
  } },
  /* „höchstens 3 Nachtdienste in Folge (danach 2 Tage frei)“ */
  { re: new RegExp(`^(?:höchstens|maximal|nicht mehr als) ${ZAHL} (\\S+) (?:in folge|hintereinander|am stück|nacheinander)(?: (?:und )?(?:danach|dann) (?:mindestens )?${ZAHL} (?:tage? )?frei(?:e tage?)?)?$`), bau: ([, n, w, f], m) => {
    const da = dienstartenZu(w, m.dienstarten);
    if (!da.length) return unbekannt(w, m);
    const danach = f === undefined ? 0 : zahl(f);
    return { name: `Höchstens ${zahl(n)} × ${da[0].name} in Folge`, regelart: "musterregel",
      parameter: { art: "hoechstensFolge", klassen: da.map(kennung), max: zahl(n), ...(danach ? { danachFrei: danach } : {}) }, bezug: "rotation" };
  } },
  /* „Montag frei nach Nachtdienst am Wochenende“ */
  { re: /^montag frei nach (?:einem )?(?:wochenende mit (\S+)|(\S+) am wochenende)$/, bau: ([, a, b], m) => {
    const w = a || b, da = dienstartenZu(w, m.dienstarten);
    if (!da.length) return unbekannt(w, m);
    return { name: `Montag frei nach ${da[0].name} am Wochenende`, regelart: "musterregel", parameter: { art: "montagFrei", klassen: da.map(kennung) }, bezug: "rotation" };
  } },
  /* „Samstag und Sonntag zusammen“ */
  { re: new RegExp(`^(${WOCHENTAG.join("|")}) und (${WOCHENTAG.join("|")}) (?:immer )?(?:zusammen|gemeinsam|gleich)(?: frei oder (?:beide )?dienst)?$`), bau: ([, a, b]) => {
    if (a === b) return rueckfrage("Bitte zwei verschiedene Wochentage nennen.");
    const tage = [WOCHENTAG.indexOf(a), WOCHENTAG.indexOf(b)].sort((x, y) => x - y);
    return { name: `${a[0].toUpperCase()}${a.slice(1)} und ${b[0].toUpperCase()}${b.slice(1)} zusammen`, regelart: "blockregel", parameter: { wochentage: tage }, bezug: "woche" };
  } },
  /* „mindestens 2 Personen mit <Qualifikation> je Dienst“ / „mindestens 3 Personen je Dienst“ */
  { re: new RegExp(`^mindestens ${ZAHL} (?:person(?:en)?|kräfte|kraft)(?: mit (.+?))?(?: (?:je|pro|in jedem) (?:dienst|schicht))?$`), bau: ([, n, q], m) => {
    if (!q) return { name: `Mindestens ${zahl(n)} Personen`, regelart: "besetzungsregel", parameter: { anforderungen: [{ art: "anzahl", min: zahl(n) }] }, bezug: "rotation" };
    const quali = (Array.isArray(m.qualifikationen) ? m.qualifikationen : []).find((x) => x && [x.name, x.kurz, x.id].some((y) => klein(y) === q));
    if (!quali) return rueckfrage(`Welche Qualifikation ist gemeint? Angelegt sind: ${(m.qualifikationen || []).map((x) => x.name).filter(Boolean).slice(0, 12).join(", ") || "keine"}.`);
    return { name: `Mindestens ${zahl(n)} mit ${quali.name}`, regelart: "besetzungsregel",
      parameter: { anforderungen: [{ art: "anzahlMit", merkmal: String(quali.id), min: zahl(n) }] }, bezug: "rotation" };
  } },
  /* „höchstens 6 Nachtdienste im Monat“, „mindestens 8 freie Tage pro Monat“ */
  { re: new RegExp(`^(höchstens|maximal|nicht mehr als|mindestens) ${ZAHL} ((?:freie tage|freien tag(?:en)?)|\\S+) ${ZEITRAUM}$`), bau: ([, r, n, w, z1, z2], m) => {
    const z = z1 || z2;
    let ereignis = "frei", was = "freie Tage";
    if (!w.startsWith("freie")) {
      const da = dienstartenZu(w, m.dienstarten);
      if (!da.length) return unbekannt(w, m);
      if (da.length > 1) return rueckfrage(`Mehrere Dienstarten passen zu „${w}“: ${namen(da)}. Bitte eine davon nennen.`);
      ereignis = kennung(da[0]); was = da[0].name;
    }
    const richtung = r === "mindestens" ? "mindestens" : "hoechstens";
    return { name: `${richtung === "mindestens" ? "Mindestens" : "Höchstens"} ${zahl(n)} × ${was} je ${zeitText[z]}`, regelart: "zaehlregel",
      parameter: { ereignis, fenster: fensterAus(z), richtung, grenze: zahl(n) }, bezug: z === "woche" ? "woche" : "monat" };
  } },
];

const HILFE = "Verstanden werden zum Beispiel: „nach Nachtdienst kein Frühdienst“, „höchstens 3 Nachtdienste in Folge, danach 2 Tage frei“, "
  + "„höchstens 6 Nachtdienste im Monat“, „mindestens 8 freie Tage im Monat“, „Samstag und Sonntag zusammen“, „mindestens 2 Personen je Dienst“. "
  + "Alles andere lässt sich im Formular anlegen.";

/**
 * @param {any} satz
 * @param {any} m Betrieb (Dienstarten, Qualifikationen, Personen nur zur Namensabwehr)
 * @param {string} id Kennung der neuen Vorgabe (vom Aufrufer)
 * @returns {{ status: "vorschlag", vorgabe: any, test: any } | { status: "abgelehnt", grund: string } | { status: "rueckfrage", fragen: string[] }}
 */
export function satzUebersetzen(satz, m, id) {
  if (typeof satz !== "string" || !satz.trim()) return rueckfrage(HILFE);
  if (satz.length > SATZ_MAX) return rueckfrage(`Bitte höchstens ${SATZ_MAX} Zeichen.`);
  if (merkmalEntdeckt(satz))
    return { status: "abgelehnt", grund: "Bitte ohne Angaben zu Gesundheit, Leistung, Verhalten oder anderen Personenmerkmalen formulieren. Die Regel braucht keinen Grund." };
  const woerter = new Set(klein(satz).split(/[^\p{L}-]+/u));
  const betrieb = m && typeof m === "object" ? m : {};
  if (ANREDE.test(satz) || (Array.isArray(betrieb.personen) ? betrieb.personen : []).some((p) => p && [p.vorname, p.nachname].some((n) => klein(n).length > 1 && woerter.has(klein(n)))))
    return { status: "abgelehnt", grund: "Bitte ohne Personennamen formulieren. Wen die Vorgabe betrifft, wird im Formular unter Geltung gewählt." };

  const s = normal(satz);
  const muster = MUSTER.find((x) => x.re.test(s));
  if (!muster) return rueckfrage("Diesen Satz kann CENTRIC nicht sicher in eine Regel übersetzen.", HILFE);
  const r = muster.bau(muster.re.exec(s), betrieb);
  if (r.status) return r;
  const staerke = staerkeLesen(klein(satz));
  const vorgabe = { id, name: r.name.slice(0, 80), beschreibung: satz.trim(), regelart: r.regelart, parameter: r.parameter, geltung: { art: "betrieb" },
    bezug: r.bezug, staerke, prioritaet: 1, grundlage: { art: "hausregel" }, status: "entwurf" };
  const fehler = pruefeVorgabe(vorgabe);
  if (fehler) return rueckfrage(fehler);
  return { status: "vorschlag", vorgabe, test: vorgabeTestlauf(vorgabe) };
}
