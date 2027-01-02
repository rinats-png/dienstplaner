/* Gemeinsame, reine Rechnungsbuch-Logik (FB6-06):
   - Eine einzige Steuersatz-Validierung (inkl. 0 % für Reverse-Charge / Kleinunternehmer — niemals still 19 %).
   - Eine einzige Preisversions- und Tarif-Auflösung über server/lib/preise.mjs (P-7: keine Rückwirkung auf Altverträge).
   - Verlustfreier Abgleich zwischen Rechnungsausgang (db.rechnungen) und Zahlungsstatus (/api/zahlungsstatus)
     über Rechnung-ID / Rechnungsnummer und mandantId — ohne rückwirkende Änderung bestehender Rechnungen. */
import {
  AKTUELLE_PREISVERSION,
  preisversion,
  preisversionBekannt,
  preisversionFuer,
  tarifImMonat,
  tarifVon,
} from "../../server/lib/preise.mjs";
import { kanonischesPaket } from "../../server/lib/paketstand.mjs";

const MONAT_RE = /^\d{4}-\d{2}$/;
const TAG_RE = /^\d{4}-\d{2}-\d{2}$/;

const istMonat = (s) => typeof s === "string" && MONAT_RE.test(s) && Number(s.slice(5, 7)) >= 1 && Number(s.slice(5, 7)) <= 12;
const rundeCent = (n) => Math.round(Number(n) * 100);
const centZuEuro = (c) => Math.round(c) / 100;
const normNr = (v) => (typeof v === "string" ? v.trim().toLowerCase() : "");

/**
 * Parst und validiert den Umsatzsteuersatz (0–100 %, inkl. 0 % für Reverse-Charge / Kleinunternehmer).
 * Verhindert stilles Zurückfallen von 0 % auf 19 % sowie leere, nicht-finite oder unzulässige Werte.
 * @param {unknown} roh
 * @returns {{ ok: true, wert: number } | { ok: false, fehler: string }}
 */
export function steuersatzPruefen(roh) {
  let wert;
  if (typeof roh === "string") {
    const sauber = roh.trim().replace(",", ".");
    if (sauber === "") {
      return { ok: false, fehler: "Bitte einen USt.-Satz zwischen 0 und 100 % angeben." };
    }
    wert = Number(sauber);
  } else if (typeof roh === "number") {
    wert = roh;
  } else {
    return { ok: false, fehler: "Bitte einen USt.-Satz zwischen 0 und 100 % angeben." };
  }
  if (!Number.isFinite(wert) || wert < 0 || wert > 100 || Math.abs(Math.round(wert * 100) - wert * 100) > 1e-6) {
    return { ok: false, fehler: "USt.-Satz muss zwischen 0 und 100 % liegen (höchstens 2 Nachkommastellen)." };
  }
  return { ok: true, wert: wert === 0 ? 0 : wert };
}

/**
 * Wandelt einen Vorgabe-Steuersatz für ein Formularfeld um:
 * - Nur `undefined` (Prop wirklich nicht übergeben) ergibt `"19"`.
 * - Gültige Werte inkl. `0`, `"0"`, `"0,0"` bleiben exakt erhalten (`"0"`).
 * - Ungültige Werte (z. B. `""`, `"NaN"`, `null`, `-1`, `150`) ergeben `""` (nie still `"19"`).
 * @param {unknown} roh
 * @returns {string}
 */
export function steuersatzEingabeWert(roh) {
  if (roh === undefined) return "19";
  const p = steuersatzPruefen(roh);
  return p.ok ? String(p.wert) : "";
}

/**
 * Ermittelt Preisversion und Tarif eines Mandanten für einen Monat ausschließlich über server/lib/preise.mjs.
 * - Verträge in `db.mandanten` behalten ihre vertragliche Preisversion (auch historische Versionen, P-7).
 * - Reine Eigenraum-Platzhalter ohne Preisversion-Metadaten nutzen `AKTUELLE_PREISVERSION` (keine erfundenen Altverträge).
 * @param {any} mandant
 * @param {string} [monat]
 */
export function preisQuelleFuerMandant(mandant, monat) {
  const monatOk = istMonat(monat) ? monat : undefined;
  const istEigenraumOhneVersion = !!(mandant && mandant.eigenerDatenraum === true && !mandant.preisversion);
  const versionId = !mandant || istEigenraumOhneVersion
    ? AKTUELLE_PREISVERSION
    : preisversionFuer(mandant, monatOk);
  const version = preisversion(versionId);
  const rohTarif = mandant && typeof mandant === "object"
    ? (monatOk ? tarifImMonat(mandant, monatOk) : mandant.tarif)
    : undefined;
  const tarif = (typeof rohTarif === "string" && tarifVon(version, rohTarif))
    || tarifVon(version, "pro")
    || version.tarife[0];
  return { version, versionId, tarif };
}

/**
 * Baut die Positionsliste einer neuen Test-/Zahlungsstatus-Rechnung anhand von
 * `preisQuelleFuerMandant` (ohne bestehende Preis-, Tarif- oder Klinik/Pflege-Logik zu ändern).
 * @param {{ mandant?: any, monat?: string, tarif?: string, paketId?: string }} [eingabe]
 */
export function testrechnungPositionenBauen({ mandant = null, monat = undefined, tarif = undefined, paketId = "ohne" } = {}) {
  const quelle = preisQuelleFuerMandant(mandant, monat);
  const v = quelle.version;
  const t = (typeof tarif === "string" && tarifVon(v, tarif)) || quelle.tarif || tarifVon(v, "pro") || v.tarife[0];
  const positionen = [
    { text: `Grundtarif (${t.name})`, art: "grundtarif", menge: "1", betragEuro: t.grund },
  ];
  const kanonPaket = typeof paketId === "string" && paketId !== "ohne" ? kanonischesPaket(paketId) : "";
  const paketBetrag = (id) => {
    if (Object.hasOwn(v.pakete, id)) return v.pakete[id];
    const kId = kanonischesPaket(id);
    return Object.hasOwn(v.pakete, kId) ? v.pakete[kId] : 0;
  };
  if (kanonPaket === "klinik") {
    positionen.push({ text: "Branchenpaket Klinik", art: "paket", paketId, menge: "1", betragEuro: paketBetrag(paketId) });
    positionen.push({ text: "Branchenpaket Pflege (enthalten in Klinik)", art: "paket", paketId: "pflege", menge: "1", inklusiv: true, betragEuro: 0 });
  } else if (paketId && paketId !== "ohne") {
    positionen.push({ text: `Branchenpaket ${paketId}`, art: "paket", paketId, menge: "1", betragEuro: paketBetrag(paketId) });
  }
  return {
    preisversion: quelle.versionId,
    eigenerDatenraumOhneVersion: !!(mandant && mandant.eigenerDatenraum === true && !mandant.preisversion),
    positionen,
  };
}

/**
 * Parst deutsche Euro-Strings (z. B. `"79,00 €"`, `"1.234,50\u00a0€"`, `"−10,00 €"`) oder Zahlen.
 * @param {unknown} roh
 * @returns {number | null}
 */
export function euroStringZuZahl(roh) {
  if (typeof roh === "number") return Number.isFinite(roh) ? roh : null;
  if (typeof roh !== "string") return null;
  const sauber = roh
    .replace(/\u2212/g, "-")
    .replace(/[\s\u00a0€]/g, "")
    .trim();
  if (!sauber) return null;
  const normiert = sauber.includes(",")
    ? sauber.replace(/\./g, "").replace(",", ".")
    : sauber;
  if (!/^-?\d+(?:\.\d+)?$/.test(normiert)) return null;
  const n = Number(normiert);
  return Number.isFinite(n) ? n : null;
}

/**
 * Prüft, ob ein Storno-Beleg in `rechnungsausgang` per `bezug` auf diese Rechnung verweist
 * (mandantenbezogen, damit fremde Stornobelege niemals eine Rechnung sperren).
 * @param {any} ausgang
 * @returns {Map<string, any>} Schlüssel `${normMandant}\0${normBezug}` → Storno-Beleg
 */
function stornoBezugsKarte(ausgang) {
  const karte = new Map();
  if (!Array.isArray(ausgang)) return karte;
  for (const s of ausgang) {
    if (!s || typeof s !== "object" || s.art !== "storno") continue;
    const bezug = normNr(s.bezug);
    if (!bezug) continue;
    const mandantId = typeof s.mandantId === "string" ? s.mandantId.trim() : "";
    const k = `${mandantId}\0${bezug}`;
    if (!karte.has(k)) karte.set(k, s);
  }
  return karte;
}

/**
 * Wandelt eine bestehende Rechnung aus `db.rechnungen` verlustfrei in eine Anlage-Anfrage
 * für `POST /api/zahlungsstatus` um — ohne die Quellrechnung zu verändern und ohne stilles 0 % → 19 %.
 * Sperrt sowohl Stornobelege (`art === "storno"`) als auch Originalrechnungen, auf die ein Stornobeleg
 * per `bezug` verweist.
 * @param {any} rg
 * @param {any} [mandant]
 * @param {string} [betreiberFirma]
 * @param {any} [rechnungsausgang]
 */
export function rechnungsausgangPositionenFuerZahlung(rg, mandant = null, betreiberFirma = "", rechnungsausgang = null) {
  if (!rg || typeof rg !== "object") return { ok: false, fehler: "Rechnung fehlt." };
  if (rg.art === "storno") return { ok: false, fehler: "Stornobelege werden nicht als offene Rechnung übernommen." };
  const nummer = typeof rg.nummer === "string" ? rg.nummer.trim() : "";
  const mandantId = typeof rg.mandantId === "string" ? rg.mandantId.trim() : "";
  if (!nummer || !mandantId) return { ok: false, fehler: "Rechnungsnummer oder Mandant-ID fehlt." };
  const stornoMap = stornoBezugsKarte(rechnungsausgang);
  const stornoBeleg = stornoMap.get(`${mandantId}\0${normNr(nummer)}`) || stornoMap.get(`\0${normNr(nummer)}`);
  if (stornoBeleg) {
    const ref = typeof stornoBeleg.nummer === "string" && stornoBeleg.nummer.trim() ? ` (${stornoBeleg.nummer.trim()})` : "";
    return { ok: false, fehler: `Diese Rechnung wurde durch einen Stornobeleg${ref} storniert und wird nicht als offene Rechnung übernommen.` };
  }

  const steuerPruefung = steuersatzPruefen(rg.steuersatz);
  if (!steuerPruefung.ok) return { ok: false, fehler: steuerPruefung.fehler };

  const netto = euroStringZuZahl(rg.netto);
  if (netto === null || netto < 0) return { ok: false, fehler: "Nettobetrag ist ungültig oder negativ." };
  const rabattRoh = rg.rabattBetrag === undefined || rg.rabattBetrag === null ? 0 : euroStringZuZahl(rg.rabattBetrag);
  if (rabattRoh === null || rabattRoh < 0) return { ok: false, fehler: "Rabattbetrag ist ungültig oder negativ." };
  const rabattCent = rundeCent(rabattRoh);
  const zielZwischenCent = rundeCent(netto) + rabattCent;

  const quellPos = Array.isArray(rg.positionen) ? rg.positionen : [];
  const positionen = [];
  let summePosCent = 0;
  let unparsebar = false;

  for (const p of quellPos) {
    if (!p || typeof p !== "object") continue;
    const text = typeof p.text === "string" ? p.text.trim() : "";
    if (!text) continue;
    const betragText = typeof p.betrag === "string" ? p.betrag.trim() : "";
    // Reine Hinweiszeilen (z. B. "Anteilig X von Y Tagen") oder Prozent-Rabattzeilen ("−15 %") überspringen.
    if (!betragText && p.betrag === "") continue;
    if (betragText.includes("%")) continue;
    const betrag = euroStringZuZahl(p.betrag);
    if (betrag === null) {
      unparsebar = true;
      break;
    }
    if (betrag < 0) continue; // Abzüge werden über rabattBetragEuro geführt.
    const cent = rundeCent(betrag);
    summePosCent += cent;
    positionen.push({
      text,
      art: p.paketId ? "paket" : "sonstige",
      menge: typeof p.menge === "string" && p.menge.trim() ? p.menge.trim() : "1",
      ...(p.paketId ? { paketId: p.paketId } : {}),
      ...(p.frei === true ? { inklusiv: true } : {}),
      betragEuro: centZuEuro(cent),
    });
  }

  const endPositionen = (!unparsebar && positionen.length > 0 && summePosCent === zielZwischenCent)
    ? positionen
    : [{
        text: rg.zeitraum ? `Rechnung ${nummer} (${rg.zeitraum})` : `Rechnung ${nummer}`,
        art: "grundtarif",
        menge: "1",
        betragEuro: centZuEuro(zielZwischenCent),
      }];

  const datum = typeof rg.datum === "string" && TAG_RE.test(rg.datum) ? rg.datum : undefined;
  const faelligRoh = typeof rg.faellig === "string" && TAG_RE.test(rg.faellig) ? rg.faellig : datum;
  const faelligAm = datum && faelligRoh && faelligRoh < datum ? datum : faelligRoh;
  const abrechnungsMonat = istMonat(rg.monat)
    ? rg.monat
    : (datum ? datum.slice(0, 7) : undefined);

  const pv = typeof rg.preisversion === "string" && preisversionBekannt(rg.preisversion)
    ? rg.preisversion
    : (mandant ? preisQuelleFuerMandant(mandant, abrechnungsMonat).versionId : undefined);

  return {
    ok: true,
    payload: {
      aktion: "anlegen",
      rechnungsNummer: nummer,
      mandantId,
      mandantName: typeof rg.mandant === "string" && rg.mandant.trim() ? rg.mandant.trim() : mandantId,
      ...(typeof rg.anschrift === "string" && rg.anschrift.trim() ? { mandantAnschrift: rg.anschrift.trim() } : {}),
      ...(datum ? { datum } : {}),
      ...(faelligAm ? { faelligAm } : {}),
      ...(abrechnungsMonat ? { abrechnungsMonat } : {}),
      status: "offen",
      istTestrechnung: false,
      anbieter: "rechnung",
      positionen: endPositionen,
      rabattBetragEuro: centZuEuro(rabattCent),
      ...(typeof rg.rabattText === "string" && rg.rabattText.trim() ? { rabattText: rg.rabattText.trim() } : {}),
      steuersatz: steuerPruefung.wert,
      ...(pv ? { preisversion: pv } : {}),
      ...(betreiberFirma ? { betreiberFirma } : {}),
    },
  };
}

/**
 * Gleicht den Rechnungsausgang (`db.rechnungen`) mit dem Zahlungsstatus-Buch (`/api/zahlungsstatus`)
 * rein lesend ab. Verknüpfung über Rechnung-ID (falls vorhanden) oder normierte Rechnungsnummer + mandantId.
 * Cross-Tenant-Kollisionen werden ausdrücklich als `mandantenkonflikt` ausgewiesen.
 * @param {any} rechnungsausgang
 * @param {any} zahlungsRechnungen
 */
export function rechnungsausgangAbgleichen(rechnungsausgang, zahlungsRechnungen) {
  const ausgang = Array.isArray(rechnungsausgang) ? rechnungsausgang.filter((r) => r && typeof r === "object") : [];
  const zahlung = Array.isArray(zahlungsRechnungen) ? zahlungsRechnungen.filter((z) => z && typeof z === "object") : [];
  const stornoMap = stornoBezugsKarte(ausgang);

  const nachId = new Map();
  const nachNummer = new Map();
  for (const z of zahlung) {
    if (typeof z.id === "string" && z.id.trim()) nachId.set(z.id.trim(), z);
    const nr = normNr(z.rechnungsNummer);
    if (nr && !nachNummer.has(nr)) nachNummer.set(nr, z);
  }

  const verknuepfteZahlungIds = new Set();
  const nachZahlungId = new Map();
  const eintraege = [];
  const zaehler = {
    gesamt: 0,
    abgeglichen: 0,
    abweichung: 0,
    mandantenkonflikt: 0,
    nichtVerknuepft: 0,
    storno: 0,
    nurInZahlungsstatus: 0,
  };

  for (const r of ausgang) {
    zaehler.gesamt += 1;
    const nummer = typeof r.nummer === "string" ? r.nummer.trim() : "";
    const nrKey = normNr(nummer);
    const rId = typeof r.id === "string" && r.id.trim() ? r.id.trim() : "";
    const mandantId = typeof r.mandantId === "string" ? r.mandantId.trim() : "";

    if (r.art === "storno") {
      zaehler.storno += 1;
      eintraege.push({
        schluessel: `storno:${nummer || zaehler.gesamt}`,
        rechnung: r,
        zahlung: null,
        zustand: "storno",
        storniertDurch: null,
        differenzen: [],
      });
      continue;
    }

    const stornoBeleg = nrKey
      ? (stornoMap.get(`${mandantId}\0${nrKey}`) || stornoMap.get(`\0${nrKey}`) || null)
      : null;
    const treffer = (rId && nachId.get(rId)) || (nrKey && nachNummer.get(nrKey)) || null;

    if (stornoBeleg) {
      const stornoRef = typeof stornoBeleg.nummer === "string" && stornoBeleg.nummer.trim() ? stornoBeleg.nummer.trim() : null;
      if (!treffer) {
        zaehler.storno += 1;
        eintraege.push({
          schluessel: `storniert:${nummer || rId || zaehler.gesamt}`,
          rechnung: r,
          zahlung: null,
          zustand: "storno",
          storniertDurch: stornoRef,
          differenzen: [],
        });
        continue;
      }
      const zIdStorno = typeof treffer.id === "string" ? treffer.id : "";
      if (zIdStorno) verknuepfteZahlungIds.add(zIdStorno);
      const zMandantStorno = typeof treffer.mandantId === "string" ? treffer.mandantId.trim() : "";
      if (!mandantId || !zMandantStorno || mandantId !== zMandantStorno) {
        zaehler.mandantenkonflikt += 1;
        const eintrag = {
          schluessel: `konflikt:${nummer || rId || zIdStorno}`,
          rechnung: r,
          zahlung: treffer,
          zustand: "mandantenkonflikt",
          storniertDurch: stornoRef,
          differenzen: [!mandantId || !zMandantStorno ? "Mandant-ID fehlt" : `Mandant (${mandantId} ≠ ${zMandantStorno})`],
        };
        eintraege.push(eintrag);
        if (zIdStorno) nachZahlungId.set(zIdStorno, eintrag);
        continue;
      }
      const nochAktiv = treffer.status !== "storniert";
      const eintrag = {
        schluessel: `storniert:${nummer || rId || zIdStorno}`,
        rechnung: r,
        zahlung: treffer,
        zustand: nochAktiv ? "abweichung" : "storno",
        storniertDurch: stornoRef,
        differenzen: nochAktiv ? [`Im Zahlungsstatus noch nicht storniert (Stornobeleg ${stornoRef || "vorhanden"})`] : [],
      };
      if (nochAktiv) zaehler.abweichung += 1;
      else zaehler.storno += 1;
      eintraege.push(eintrag);
      if (zIdStorno) nachZahlungId.set(zIdStorno, eintrag);
      continue;
    }

    if (!treffer) {
      zaehler.nichtVerknuepft += 1;
      eintraege.push({
        schluessel: `offen:${nummer || rId || zaehler.gesamt}`,
        rechnung: r,
        zahlung: null,
        zustand: "offen_nicht_verknuepft",
        storniertDurch: null,
        differenzen: [],
      });
      continue;
    }

    const zId = typeof treffer.id === "string" ? treffer.id : "";
    if (zId) verknuepfteZahlungIds.add(zId);

    const zMandant = typeof treffer.mandantId === "string" ? treffer.mandantId.trim() : "";
    if (!mandantId || !zMandant || mandantId !== zMandant) {
      zaehler.mandantenkonflikt += 1;
      const eintrag = {
        schluessel: `konflikt:${nummer || rId || zId}`,
        rechnung: r,
        zahlung: treffer,
        zustand: "mandantenkonflikt",
        storniertDurch: null,
        differenzen: [!mandantId || !zMandant ? "Mandant-ID fehlt" : `Mandant (${mandantId} ≠ ${zMandant})`],
      };
      eintraege.push(eintrag);
      if (zId) nachZahlungId.set(zId, eintrag);
      continue;
    }

    const differenzen = [];
    const rNetto = euroStringZuZahl(r.netto);
    const zNetto = euroStringZuZahl(treffer.nettoEuro);
    if (rNetto === null || zNetto === null) {
      differenzen.push("Netto unvollständig");
    } else if (rundeCent(rNetto) !== rundeCent(zNetto)) {
      differenzen.push("Netto");
    }
    const rSteuer = euroStringZuZahl(r.steuer);
    const zSteuer = euroStringZuZahl(treffer.steuerEuro);
    if (rSteuer === null || zSteuer === null) {
      differenzen.push("USt. unvollständig");
    } else if (rundeCent(rSteuer) !== rundeCent(zSteuer)) {
      differenzen.push("USt.");
    }
    const rBrutto = euroStringZuZahl(r.brutto);
    const zBrutto = euroStringZuZahl(treffer.bruttoEuro);
    if (rBrutto === null || zBrutto === null) {
      differenzen.push("Brutto unvollständig");
    } else if (rundeCent(rBrutto) !== rundeCent(zBrutto)) {
      differenzen.push("Brutto");
    }
    const rSatz = steuersatzPruefen(r.steuersatz);
    const zSatz = steuersatzPruefen(treffer.steuersatz);
    if (!rSatz.ok || !zSatz.ok) {
      differenzen.push("USt.-Satz unvollständig");
    } else if (Math.round(rSatz.wert * 100) !== Math.round(zSatz.wert * 100)) {
      differenzen.push(`USt.-Satz (${rSatz.wert} % ≠ ${zSatz.wert} %)`);
    }

    const zustand = differenzen.length ? "abweichung" : "abgeglichen";
    if (zustand === "abweichung") zaehler.abweichung += 1;
    else zaehler.abgeglichen += 1;

    const eintrag = {
      schluessel: `match:${nummer || rId || zId}`,
      rechnung: r,
      zahlung: treffer,
      zustand,
      storniertDurch: null,
      differenzen,
    };
    eintraege.push(eintrag);
    if (zId) nachZahlungId.set(zId, eintrag);
  }

  const nurInZahlungsstatus = zahlung.filter((z) => !(typeof z.id === "string" && verknuepfteZahlungIds.has(z.id)));
  zaehler.nurInZahlungsstatus = nurInZahlungsstatus.length;

  return { eintraege, nurInZahlungsstatus, nachZahlungId, zaehler };
}
