/* ==========================================================================
   MODUL OBJEKTBERICHT — Bericht je Objekt und Zeitraum (WP-19, Strang A)

   Nach der Entscheidungsmatrix (vorläufig bis zur Nutzerentscheidung):
     O1 a  Standard: nur aggregierte Soll- und Ist-Werte je Posten und Tag.
           Keine Namen, keine Kennungen von Personen im Bericht; die
           Personenkennung gibt es erst mit gesonderter Rechtsgrundlage (offen).
     O2 b  Ereignisse nur strukturiert (Datum, Uhrzeit, Art). Kein Freitext:
           der Text eines Wachbucheintrags steht nie im Bericht.
     O3 a  Soll aus der Postenplanung, Ist aus der bestätigten Dienstzeit. Ist
           die Dienstzeit für einen Tag nicht bekannt (null), heißt die Zeile
           „ungeklärt“ — nie „0“.
     O4 a+b Ausgabe als CSV (gleiche Prüfung wie der Bericht selbst); PDF ist
           nicht gebaut.
   Der Bericht ist reproduzierbar: gleiche Daten und Zeitraum, gleiches Ergebnis.
   Zugriff: nur Planung und Leitung (zugriff „voll“), sonst keine Ausgabe.

   Rein: keine Ablage, keine Uhr. Die Dienstzeit einer Person kommt als Funktion.
   ========================================================================== */
import { wachbuchListe, WACHBUCH_ARTEN } from "./modul-wachbuch.mjs";
import { postenBesetzung } from "./modul-posten.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const idSchluessel = (id) => (typeof id === "string" ? (id.trim().length >= 1 ? id : null) : typeof id === "number" && Number.isFinite(id) ? String(id) : null);
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const echterTag = (s) => { if (typeof s !== "string" || !TAG.test(s)) return false; const t = new Date(`${s}T12:00:00Z`); return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === s; };

export const OBJEKTBERICHT_GRENZEN = Object.freeze({ spanneTage: 62, ereignisse: 5000 });

/** Mindestaggregation (M-OB1, vorläufig, fachlich zu entscheiden): Ein Soll unter dieser Zahl ist „kleine Zahl“ — Ist und Fehlbestand
    erlauben dort den Schluss auf einzelne Personen. Der Bericht kennzeichnet es (Hinweis), unterdrückt nichts. */
export const OBJEKTBERICHT_MINDESTZAHL = 3;
export const OBJEKTBERICHT_HINWEIS_KLEINE_ZAHL = "Kleine Zahlen: Bei einem Soll unter "
  + `${OBJEKTBERICHT_MINDESTZAHL} lässt sich aus Ist und Fehlbestand auf einzelne Personen schließen. `
  + "Vor einer Weitergabe an Dritte ist Unterdrücken oder Vergröbern nötig (OB-1/3/4).";

/** Tage von bis einschließlich (ISO), oder null, wenn der Zeitraum ungültig ist. */
function tageVon(von, bis) {
  if (!echterTag(von) || !echterTag(bis)) return null;
  if (von > bis) return null;
  const out = [];
  for (let t = new Date(`${von}T12:00:00Z`), e = new Date(`${bis}T12:00:00Z`); t <= e; t.setUTCDate(t.getUTCDate() + 1))
    out.push(t.toISOString().slice(0, 10));
  return out;
}

/**
 * Der Bericht für ein Objekt und einen Zeitraum.
 * @param {any} m Betrieb (objekte, postenPlan, dienstarten, wachbuch)
 * @param {{ objektId: string, von: string, bis: string, zugriff: string,
 *   dienstzeit: (datum: string, dienstId: string, objektId?: string) => string[] | null }} o
 *   dienstzeit: Personenkennungen im Dienst an diesem Tag, null wenn unbekannt
 * @returns {{ grund: string, code?: "zugriff" | "zeitraum" | "objekt" | "ereignisse" } | { objekt: string, von: string, bis: string, tage: any[], ereignisse: any[] }}
 */
export function objektberichtDaten(m, { objektId, von, bis, zugriff, dienstzeit } = /** @type {any} */ ({})) {
  if (zugriff !== "voll") return { grund: "Der Objektbericht ist nur für Planung und Leitung.", code: "zugriff" };
  const tage = tageVon(von, bis);
  if (!tage) return { grund: "Zeitraum: Datum im Format JJJJ-MM-TT, der Anfang vor dem Ende.", code: "zeitraum" };
  if (tage.length > OBJEKTBERICHT_GRENZEN.spanneTage) return { grund: `Zeitraum: höchstens ${OBJEKTBERICHT_GRENZEN.spanneTage} Tage.`, code: "zeitraum" };
  if (idSchluessel(objektId) === null) return { grund: "Objekt unbekannt.", code: "objekt" };
  const objekt = (istObjekt(m) && Array.isArray(m.objekte) ? m.objekte : []).find((o) => istObjekt(o) && o.id === objektId);
  if (!objekt) return { grund: "Objekt unbekannt.", code: "objekt" };
  if (typeof dienstzeit !== "function") throw new Error("objektberichtDaten: Dienstzeit fehlt.");
  const dienste = (Array.isArray(m.dienstarten) ? m.dienstarten : []).filter((d) => istObjekt(d) && d.id).map((d) => d.id).sort();
  const posten = (Array.isArray(objekt.posten) ? objekt.posten : []).filter(istObjekt).slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const tageAus = tage.map((datum) => {
    const zeilen = [];
    for (const dienstId of dienste) {
      /* Rechenaufwand begrenzen: die Dienstzeit je Tag und Dienst nur einmal erfragen, nicht je Posten. */
      let imErfragt = false, imWert = null;
      const imDienst = () => { if (!imErfragt) { imWert = dienstzeit(datum, dienstId, objektId); imErfragt = true; } return imWert; };
      /* Postenwechsel (WP-19.1, W5/W6): zeitanteilig zum knappsten Zeitpunkt; ein nicht bewertbarer Wechsel macht die Zeile „ungeklärt“. */
      let bes = null;
      for (const p of posten) {
        const soll = istObjekt(p.soll) && hat(p.soll, dienstId) && Number.isInteger(p.soll[dienstId]) ? p.soll[dienstId] : 0;
        if (soll <= 0) continue;
        const im = imDienst();
        if (!Array.isArray(im) || im.some((id) => idSchluessel(id) === null)) {
          zeilen.push({ dienst: dienstId, posten: p.id, name: p.name, soll, ist: null, fehlt: null, status: "ungeklärt" });
          continue;
        }
        if (!bes) bes = postenBesetzung(m, datum, dienstId, im.map((id) => ({ id })));
        if (bes.nichtBewertbar.some((x) => x.posten.includes(p.id))) { zeilen.push({ dienst: dienstId, posten: p.id, name: p.name, soll, ist: null, fehlt: null, status: "ungeklärt" }); continue; }
        const b = bes.nachPosten.get(p.id);
        const ist = b ? b.min : 0;
        zeilen.push({ dienst: dienstId, posten: p.id, name: p.name, soll, ist, fehlt: Math.max(0, soll - ist), status: "ok" });
      }
    }
    return { datum, zeilen };
  });

  const ereignisse = wachbuchListe(m.wachbuch)
    .filter((e) => e.objektId === objektId && typeof e.datum === "string" && e.datum >= von && e.datum <= bis
      && typeof e.uhrzeit === "string" && WACHBUCH_ARTEN.includes(e.art)
      && (e.nachtragZu === undefined || e.nachtragZu === null))   // ein Nachtrag ergänzt einen Eintrag und ist kein weiteres Ereignis
    .map((e) => ({ datum: e.datum, uhrzeit: e.uhrzeit, art: e.art }))
    .sort((a, b) => (a.datum < b.datum ? -1 : a.datum > b.datum ? 1 : a.uhrzeit < b.uhrzeit ? -1 : a.uhrzeit > b.uhrzeit ? 1 : 0));
  if (ereignisse.length > OBJEKTBERICHT_GRENZEN.ereignisse) return { grund: `Ereignisse: höchstens ${OBJEKTBERICHT_GRENZEN.ereignisse}.`, code: "ereignisse" };
  return { objekt: objekt.name, von, bis, tage: tageAus, ereignisse };
}

/** CSV-Zelle: Semikolon, Anführungszeichen bei Sonderzeichen, Formelangriffe entschärft. */
function zelle(v) {
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  let s = v === null || v === undefined ? "" : String(v);
  if (/^(?:[\s\p{Cc}\p{Cf}"]*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]|[ \u00A0\p{Cf}\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u0085"]*[\t\r])/u.test(s)) s = `'${s}`; // eslint-disable-line no-control-regex
  return /[;,\t"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;   // auch Komma/Tab, wie csvText
}

/**
 * CSV des Berichts (O4 b): Zeilen je Tag, Dienst und Posten; Ereignisse als eigene Tabelle.
 * @param {any} b Ergebnis von objektberichtDaten
 * @returns {string}
 */
export function objektberichtCsv(b) {
  if (!b || b.grund || !Array.isArray(b.tage)) return "";
  /* Kleine Zahlen (Mindestaggregation): Kopfzeile „Hinweis“ und je Zeile „Kleine Zahl“ = ja, wenn das Soll unter der Mindestzahl liegt. */
  const verdichtung = objektberichtVerdichtung(b);
  const kopf = ["Datum", "Dienst", "Posten", "Soll", "Ist", "Fehlt", "Status", "Kleine Zahl"];
  const zeilen = [`Objekt;${zelle(b.objekt)}`, `Zeitraum;${zelle(b.von)};${zelle(b.bis)}`,
    ...verdichtung.hinweise.map((h) => `Hinweis;${zelle(h)}`), "", kopf.join(";")];
  for (const t of b.tage) for (const z of (t && Array.isArray(t.zeilen) ? t.zeilen : []))
    if (istObjekt(z))
      zeilen.push([t.datum, z.dienst, z.name, z.soll, z.ist ?? "", z.fehlt ?? "", z.status, Number.isFinite(z.soll) && z.soll < OBJEKTBERICHT_MINDESTZAHL ? "ja" : ""].map(zelle).join(";"));
  zeilen.push("");
  zeilen.push(["Datum", "Uhrzeit", "Art"].join(";"));
  for (const e of (Array.isArray(b.ereignisse) ? b.ereignisse : []))
    if (istObjekt(e)) zeilen.push([e.datum, e.uhrzeit, e.art].map(zelle).join(";"));
  return zeilen.join("\r\n") + "\r\n";
}

/**
 * Mindestaggregation (M-OB1): der Bericht je Posten über den ganzen Zeitraum — nur Zahlen, keine Personen, keine Zeiten.
 * Je Posten: Zeilen (Tag × Dienst mit Soll), Soll gesamt, davon bewertet (Ist bekannt), Ist, Fehlbestand, ungeklärte Zeilen und das
 * Kennzeichen „kleineZahl“ (irgendein Soll unter OBJEKTBERICHT_MINDESTZAHL). Ungeklärte Zeilen zählen nie als Ist und nie als Fehlbestand.
 * @param {any} b Ergebnis von objektberichtDaten
 * @returns {{ posten: any[], zeilen: number, ungeklaert: number, kleineZahl: boolean, hinweise: string[] }}
 */
export function objektberichtVerdichtung(b) {
  if (!b || b.grund || !Array.isArray(b.tage)) return { posten: [], zeilen: 0, ungeklaert: 0, kleineZahl: false, hinweise: [] };
  /** @type {Map<string, any>} */
  const je = new Map();
  let zeilen = 0, ungeklaert = 0;
  for (const t of b.tage) for (const z of (t && Array.isArray(t.zeilen) ? t.zeilen : [])) {
    if (!istObjekt(z) || !Number.isInteger(z.soll) || z.soll < 0) continue;
    let e = je.get(z.posten);
    if (!e) { e = { posten: z.posten, name: z.name, zeilen: 0, soll: 0, sollBewertet: 0, ist: 0, fehlt: 0, ungeklaert: 0, kleineZahl: false }; je.set(z.posten, e); }
    e.zeilen += 1; e.soll += z.soll; zeilen += 1;
    if (z.soll < OBJEKTBERICHT_MINDESTZAHL) e.kleineZahl = true;
    if (z.status === "ok" && Number.isInteger(z.ist) && z.ist >= 0 && Number.isInteger(z.fehlt) && z.fehlt >= 0) {
      e.sollBewertet += z.soll; e.ist += z.ist; e.fehlt += z.fehlt;
    } else {
      e.ungeklaert += 1; ungeklaert += 1;
    }
  }
  const posten = [...je.values()].sort((x, y) => (x.posten < y.posten ? -1 : x.posten > y.posten ? 1 : 0));
  const kleineZahl = posten.some((p) => p.kleineZahl);
  return { posten, zeilen, ungeklaert, kleineZahl, hinweise: kleineZahl ? [OBJEKTBERICHT_HINWEIS_KLEINE_ZAHL] : [] };
}
