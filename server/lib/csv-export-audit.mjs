/* ==========================================================================
   CLIENTSEITIGES CSV-AUDIT (S3-11, Ergänzung zu C-09)

   Protokolliert clientseitig erzeugte CSV-Exporte serverseitig mandanten-
   und rollengebunden in der Sicherheits- und Auskunftsspur (centric-spur),
   analog zu GET /api/auskunft und GET /api/vollausgabe — jedoch strikt ohne
   Export-Nutzdaten, ohne Dateinamen und ohne Personenbezug im Spurtext.

   Regeln:
   - Geschlossenes Eingabeschema (`CSV_EXPORT_FELDER`): unbekannte Schlüssel
     (insbesondere Nutzdaten, Dateinamen, Personenkennungen oder Mandanten-IDs)
     werden fail-closed mit 422 abgewiesen.
   - Mandantenbindung ausschließlich aus der geprüften Sitzung (`eigenerMandant`).
   - Rollenschutz je Exportart (`CSV_EXPORT_RECHTE`, `darf`).
   - W170 / F18: Der Betriebsrat wird für statistische/fachliche Leseausgaben
     nicht personenbezogen protokolliert (`ohneSpur: true`).
   - Demo-, Betreiber-, Sicherungsschlüssel- und Intelligence-Sitzungen sind
     ausgeschlossen (403).

   Rein: keine Ablage, kein Netz, keine Uhr.
   ========================================================================== */
import { darf } from "./rechtetabelle.mjs";
import { eigenerMandant, absageText } from "./rechte.mjs";

/** Erlaubte clientseitige CSV-Exportarten und ihr erforderliches Recht. */
export const CSV_EXPORT_RECHTE = Object.freeze({
  dienstplan: "org.edit",
  "datenmitnahme-tabelle": "org.edit",
  "datenmitnahme-alles": "org.edit",
  planhistorie: "org.edit",
  lohnausgabe: "account.view.all",
  zuschlaege: "account.view.all",
  zeitkonten: "account.view.all",
  "konto-verlauf": "account.view.own",
  zeitnachweis: "account.view.own",
  jahresuebersicht: "account.view.own",
  besetzungsnachweis: "plan.edit.unit",
});

export const CSV_EXPORT_TABELLEN = Object.freeze([
  "personen",
  "dienstplan",
  "abwesenheiten",
  "erfassung",
  "anfragen",
  "qualifikationen",
  "protokoll",
  "sonstige",
]);

export const CSV_EXPORT_FELDER = Object.freeze([
  "art",
  "zeitraum",
  "layout",
  "tabelle",
  "zeilen",
  "dateien",
  "vorlaeufig",
]);

const ZEITRAUM_RE = /^\d{4}(?:-(?:0[1-9]|1[0-2]))?$/;
const LAYOUT_RE = /^[a-z0-9_-]{1,32}$/;
const ZEILEN_MAX = 1000000;
const DATEIEN_MAX = 100;

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/**
 * Prüft und formatiert ein clientseitiges CSV-Audit-Ereignis (rein).
 * @param {{ sitzung: any, bestand: any, rumpf: any }} a
 * @returns {{ ok: boolean, status: number, mandantId?: string | null, art?: string, spur: string, ohneSpur?: boolean, daten: any }}
 */
export function csvExportAuditPruefen({ sitzung, bestand, rumpf }) {
  const rolle = istObjekt(sitzung) && typeof sitzung.rolle === "string" ? sitzung.rolle : "?";
  if (!istObjekt(sitzung) || sitzung.nurSicherung === true || sitzung.intelligence === true) {
    return {
      ok: false,
      status: 403,
      spur: `CSV-Export · Sonderzugang · Rolle ${rolle}`,
      daten: { ok: false, code: "keine-berechtigung", fehler: "Für diesen Zugang ist kein CSV-Export vorgesehen." },
    };
  }
  if (sitzung.rolle === "betriebsrat") {
    /* W170 / F18: keine personenbezogene Spur für Lese-/Auswertungswege des Betriebsrats. */
    return {
      ok: false,
      status: 403,
      ohneSpur: true,
      spur: "",
      daten: { ok: false, code: "keine-berechtigung", fehler: absageText("betriebsrat") },
    };
  }
  if (sitzung.demo === true) {
    return {
      ok: false,
      status: 403,
      ohneSpur: true,
      spur: "",
      daten: { ok: false, code: "demo-nicht-erlaubt", fehler: "Im Vorführbetrieb wird kein CSV-Export protokolliert." },
    };
  }
  if (sitzung.rolle === "betreiber") {
    return {
      ok: false,
      status: 403,
      spur: "CSV-Export · Betreiber abgewiesen",
      daten: { ok: false, code: "keine-berechtigung", fehler: "Der Betreiber erstellt keinen CSV-Export aus einem Betrieb." },
    };
  }

  const betrieb = istObjekt(bestand) ? eigenerMandant(bestand, sitzung) : null;
  if (!istObjekt(betrieb)
    || (sitzung.mandantId !== undefined && sitzung.mandantId !== null && String(betrieb.id) !== String(sitzung.mandantId))) {
    return {
      ok: false,
      status: 404,
      spur: `CSV-Export · Betrieb nicht gefunden · Rolle ${rolle}`,
      daten: { ok: false, code: "betrieb-unbekannt", fehler: "Kein Betrieb vorhanden." },
    };
  }
  const mandantId = String(betrieb.id);

  if (sitzung.rolle !== "kunde") {
    const pid = sitzung.person;
    if (pid === null || pid === undefined
      || !(Array.isArray(betrieb.personen) && betrieb.personen.some((p) => istObjekt(p) && String(p.id) === String(pid)))) {
      return {
        ok: false,
        status: 403,
        mandantId,
        spur: `CSV-Export · Person nicht im Betrieb · Rolle ${rolle}`,
        daten: { ok: false, code: "keine-berechtigung", fehler: "Dieser Zugang ist keiner Person des Betriebs zugeordnet." },
      };
    }
  }

  if (!istObjekt(rumpf) || !Object.keys(rumpf).every((k) => CSV_EXPORT_FELDER.includes(k))) {
    return {
      ok: false,
      status: 422,
      mandantId,
      spur: `CSV-Export · ungültige Anfrage · Rolle ${rolle}`,
      daten: { ok: false, code: "anfrage-ungueltig", fehler: "Ungültige Audit-Angaben." },
    };
  }

  const art = rumpf.art;
  if (typeof art !== "string" || !Object.prototype.hasOwnProperty.call(CSV_EXPORT_RECHTE, art)) {
    return {
      ok: false,
      status: 422,
      mandantId,
      spur: `CSV-Export · unbekannte Art · Rolle ${rolle}`,
      daten: { ok: false, code: "anfrage-ungueltig", fehler: "Unbekannte CSV-Exportart." },
    };
  }

  const recht = CSV_EXPORT_RECHTE[art];
  if (!darf(sitzung.rolle, recht)) {
    return {
      ok: false,
      status: 403,
      mandantId,
      spur: `CSV-Export · ${art} · Rolle ${rolle}`,
      daten: { ok: false, code: "keine-berechtigung", fehler: "Für diesen CSV-Export fehlt die Berechtigung.", text: absageText(sitzung.rolle) },
    };
  }

  const { zeitraum, layout, tabelle, zeilen, dateien, vorlaeufig } = rumpf;
  if (zeitraum !== undefined && zeitraum !== null && (typeof zeitraum !== "string" || !ZEITRAUM_RE.test(zeitraum))) {
    return {
      ok: false,
      status: 422,
      mandantId,
      spur: `CSV-Export · ungültiger Zeitraum · Rolle ${rolle}`,
      daten: { ok: false, code: "anfrage-ungueltig", fehler: "Ungültiger Zeitraum." },
    };
  }
  if (layout !== undefined && layout !== null && (typeof layout !== "string" || !LAYOUT_RE.test(layout))) {
    return {
      ok: false,
      status: 422,
      mandantId,
      spur: `CSV-Export · ungültiges Layout · Rolle ${rolle}`,
      daten: { ok: false, code: "anfrage-ungueltig", fehler: "Ungültiges Layout." },
    };
  }
  if (tabelle !== undefined && tabelle !== null && (typeof tabelle !== "string" || !CSV_EXPORT_TABELLEN.includes(tabelle))) {
    return {
      ok: false,
      status: 422,
      mandantId,
      spur: `CSV-Export · ungültige Tabelle · Rolle ${rolle}`,
      daten: { ok: false, code: "anfrage-ungueltig", fehler: "Ungültige Tabellenkennung." },
    };
  }
  if (zeilen !== undefined && zeilen !== null && (!Number.isInteger(zeilen) || zeilen < 0 || zeilen > ZEILEN_MAX)) {
    return {
      ok: false,
      status: 422,
      mandantId,
      spur: `CSV-Export · ungültige Zeilenzahl · Rolle ${rolle}`,
      daten: { ok: false, code: "anfrage-ungueltig", fehler: "Ungültige Zeilenzahl." },
    };
  }
  if (dateien !== undefined && dateien !== null && (!Number.isInteger(dateien) || dateien < 0 || dateien > DATEIEN_MAX)) {
    return {
      ok: false,
      status: 422,
      mandantId,
      spur: `CSV-Export · ungültige Dateianzahl · Rolle ${rolle}`,
      daten: { ok: false, code: "anfrage-ungueltig", fehler: "Ungültige Dateianzahl." },
    };
  }
  if (vorlaeufig !== undefined && vorlaeufig !== null && typeof vorlaeufig !== "boolean") {
    return {
      ok: false,
      status: 422,
      mandantId,
      spur: `CSV-Export · ungültiges Vorläufig-Flag · Rolle ${rolle}`,
      daten: { ok: false, code: "anfrage-ungueltig", fehler: "Ungültige Vorläufig-Angabe." },
    };
  }

  const teile = [`CSV-Export · ${art}`];
  if (typeof tabelle === "string") teile.push(`Tabelle ${tabelle}`);
  if (typeof layout === "string") teile.push(`Layout ${layout}`);
  if (typeof zeitraum === "string") teile.push(zeitraum);
  if (vorlaeufig === true) teile.push("vorläufig");
  if (Number.isInteger(dateien)) teile.push(`Dateien ${dateien}`);
  if (Number.isInteger(zeilen)) teile.push(`Zeilen ${zeilen}`);

  return {
    ok: true,
    status: 200,
    mandantId,
    art,
    spur: teile.join(" · "),
    daten: { ok: true, protokolliert: true, art },
  };
}
