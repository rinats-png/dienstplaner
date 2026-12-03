import { getStore } from "../lib/ablage.mjs";
import { bremse, kennung, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { bestandLesenStreng } from "../lib/bestand.mjs";
import { wirksameRolle } from "../lib/rechte.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { einladungRechtePruefen, frischeBestaetigung, _neuerCode } from "../lib/einladungen.mjs";
import { kontoLesenStreng, kontoSchreiben, kontoAendern } from "../lib/konten.mjs";
import { gesperrtesKonto } from "../lib/widerrufbuch.mjs";
import { ablageSchluessel } from "../lib/codes.mjs";
import { vertretungswegAn } from "../lib/kontowiederherstellung-zugang.mjs";
import { VERTRETUNG_ROLLE } from "../lib/kontowiederherstellung.mjs";
import { benennungAnlegen, benennungWidersprechen } from "../lib/kontowiederherstellung-vertretung.mjs";

/* ==========================================================================
   E7-W: HINTERLEGTE VERTRETUNG — WEGE (Schalter CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG, Vorgabe aus: 404)

     POST /api/vertretung/benennen      Leitung (roles.assign) mit frischer Bestätigung (wie Einladungen):
                                        { bestaetigung } → { id, zugangscode, wirksamFruehestens }
                                        Legt einen Zugangscode der Rolle `freigabe` (ohne Person, nur Verlustweg) und
                                        die Benennung an. Nur, wenn für den Betrieb ein hinterlegter, von einer zweiten
                                        Person bestätigter Rückrufweg zu einer anderen Person als der Leitung besteht
                                        (lib/kontowiederherstellung-vertretung.mjs); sonst 409 `kein-rueckrufweg`.
     POST /api/vertretung/bestaetigen   immer 409 `rueckruf-erforderlich` (Betreiberentscheidung 03.12.2026 abends):
                                        Ein Bestätigungscode an die Vertragsadresse genügt nicht mehr. Wirksam wird eine
                                        Benennung nur nach einem protokollierten, verifizierten Rückruf; wer ihn
                                        vermerken darf, ist offen — dafür gibt es noch keinen Weg (fail-closed).
     POST /api/vertretung/widersprechen Leitung (roles.assign): { id? } → { ok, widersprochen } — ohne id alle des Betriebs

   Der Betreiber erreicht keinen Weg (keine Rollenvergabe im Betrieb) und sieht keinen Code. Fachlogik:
   lib/kontowiederherstellung-vertretung.mjs; Zählregel und Wartefristen im Kern (lib/kontowiederherstellung.mjs).
   Protokolliert werden Kennung der Benennung und Ereignis, nie Code oder Kontaktdaten.
   ========================================================================== */

const store = () => getStore({ name: "centric", consistency: "strong" });
const antwort = (d, status = 200) => new Response(JSON.stringify(d), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const RUMPF_MAX = 4096;
const KEIN_RUECKRUFWEG = "Für diesen Betrieb ist kein unabhängig bestätigter Rückrufweg zu einer anderen berechtigten Person "
  + "hinterlegt. Ohne ihn lässt sich keine Vertretung bestätigen, deshalb ist keine Benennung möglich.";
const RUECKRUF_ERFORDERLICH = "Eine Vertretung wird nur nach einem verifizierten Rückruf über einen vorab hinterlegten Kontaktweg "
  + "wirksam. Ein Bestätigungscode genügt nicht.";
const nichtLesbar = () => antwort({ fehler: "Der Betrieb lässt sich gerade nicht lesen. Bitte später erneut versuchen." }, 503);

async function rumpfLesen(req) {
  let text;
  try { text = await req.text(); } catch { text = ""; }
  if (text.length > RUMPF_MAX) return { antwort: antwort({ fehler: "Anfrage zu groß." }, 413) };
  try {
    const daten = JSON.parse(text || "{}");
    if (!daten || typeof daten !== "object" || Array.isArray(daten))
      return { antwort: antwort({ fehler: "Der Rumpf muss ein JSON-Objekt sein." }, 400) };
    if (zuTief(daten)) return { antwort: antwort(zuTiefRumpf(), 400) };
    return { daten };
  } catch {
    return { antwort: antwort({ fehler: "Der Rumpf ist kein gültiges JSON." }, 400) };
  }
}

/** Sitzung der Leitung (wie funktionen/einladung.mjs, leitungSitzung) und die Rechteprüfung roles.assign. */
async function leitung(req, ablage, art) {
  const s = (await arbeitssitzungLesen(req, { store: ablage })).sitzung;
  if (!s) return { antwort: antwort({ fehler: "Nicht angemeldet." }, 401) };
  const k = kennung(req, s);
  const b = await bremse("schreiben", kennungPerson(s));
  if (!b.frei) { await protokoll("vertretung", k, "gebremst", b.grund); return { antwort: zuVielAntwort(b.wartet) }; }
  let gelesen;
  try { gelesen = s.rolle === "betreiber" ? null : await bestandLesenStreng(ablage, s.bestand); }
  catch { await protokoll("vertretung", k, "fehler", "Bestand nicht lesbar"); return { antwort: nichtLesbar() }; }
  const bestand = gelesen && gelesen.bestand;
  if (s.rolle !== "betreiber" && rollenSitzungOhneFaktor(s, wirksameRolle(s, bestand))) {
    await sitzungBeenden(merkmalAus(req));
    await protokoll("zweifaktor", k, "abgewiesen", `Pflicht: Sitzung ohne zweiten Faktor beendet (${art})`);
    return { antwort: antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.",
      zweifaktor: "neu-anmelden" }, 401) };
  }
  const v = einladungRechtePruefen(s, bestand);
  const wer = { rolle: s.rolle, person: s.person, mandantId: s.mandantId };
  if (!v.ok) {
    await protokoll("vertretung", k, "abgewiesen", `${art}: ${v.grund}`, wer);
    return { antwort: antwort({ fehler: "Eine Vertretung benennt oder widerspricht nur die Organisationsleitung." }, v.status) };
  }
  return { s, k, bestand, m: v.m, wer };
}

export default async (req) => {
  const pfad = new URL(req.url).pathname;
  if (!vertretungswegAn()) return antwort({ fehler: "Unbekannter Weg." }, 404);
  if (req.method !== "POST") return antwort({ fehler: "Nur POST." }, 405);
  if (!herkunftErlaubt(req)) return antwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
  const r = await rumpfLesen(req);
  if (r.antwort) return r.antwort;
  const rumpf = r.daten;
  const ablage = store();
  try {
    if (pfad === "/api/vertretung/benennen") {
      const l = await leitung(req, ablage, "benennen");
      if ("antwort" in l) return l.antwort;
      const { s, k, bestand, m, wer } = l;
      const bz = await bremse("einladung", k);
      if (!bz.frei) { await protokoll("vertretung", k, "gebremst", bz.grund); return zuVielAntwort(bz.wartet); }
      const f = await frischeBestaetigung(ablage, { sitzung: s, bestaetigung: rumpf.bestaetigung, k });
      if (!f.ok) {
        await protokoll("vertretung", k, "abgewiesen", `benennen: ${f.grund}`, wer);
        return antwort({ fehler: f.fehler, ...("bestaetigung" in f ? { bestaetigung: f.bestaetigung } : {}) }, f.status);
      }
      const betrieb = bestand.mandanten.indexOf(m);
      let code = null;
      for (let i = 0; i < 5 && !code; i += 1) {
        const c = _neuerCode();
        if (!(await kontoLesenStreng(ablage, ablageSchluessel(c)))) code = c;
      }
      if (!code) return antwort({ fehler: "Der Zugang ließ sich gerade nicht anlegen. Bitte erneut versuchen." }, 503);
      const schluessel = ablageSchluessel(code);
      const b = await benennungAnlegen(ablage, { raum: s.bestand, mandantId: m.id, betrieb, kennung: schluessel,
        von: String(s.person ?? k) });
      if (!b.ok) {
        if (b.grund === "epoche") return antwort({ fehler: "Gerade nicht möglich. Bitte später erneut versuchen." }, 503);
        await protokoll("vertretung", k, "abgewiesen", `benennen: ${b.grund}`, wer);
        if (b.grund === "kein-rueckrufweg")
          return antwort({ fehler: KEIN_RUECKRUFWEG, vertretung: "kein-rueckrufweg" }, 409);
        return antwort({ fehler: "Es sind bereits zwei Vertretungen benannt. Erst einer widersprechen, dann neu benennen.",
          vertretung: "hoechstzahl" }, 409);
      }
      try {
        await kontoSchreiben(ablage, schluessel, { name: m.name || s.bestand, bestand: s.bestand, rolle: VERTRETUNG_ROLLE,
          person: null, betrieb, mandantId: m.id, demo: false, gruppe: null, hinweis: null,
          angelegt: new Date().toISOString(), vertretung: b.id });
      } catch {
        await benennungWidersprechen(ablage, { raum: s.bestand, mandantId: m.id, betrieb, id: b.id, von: "anlegen-gescheitert" })
          .catch(() => {});
        await protokoll("vertretung", k, "fehler", `benennen: Zugang nicht angelegt · ${b.id}`, wer);
        return antwort({ fehler: "Der Zugang ließ sich gerade nicht anlegen. Bitte erneut versuchen." }, 503);
      }
      await protokoll("vertretung", k, "warnung", `benannt · ${b.id} · wartet auf verifizierten Rückruf`, wer);
      return antwort({ ok: true, id: b.id, zugangscode: code, wirksamFruehestens: new Date(b.wirksamFruehestensMs).toISOString(),
        hinweis: "Der Zugangscode erscheint genau einmal; bitte der Vertretung persönlich übergeben. Sie richtet damit sofort "
          + "ihren zweiten Faktor ein. Wirksam wird die Benennung erst nach einem verifizierten Rückruf über einen vorab "
          + "hinterlegten Kontaktweg zu einer anderen berechtigten Person (innerhalb von 72 Stunden) und frühestens 72 Stunden "
          + "nach der Benennung. Bis dahin kann jede Leitung widersprechen." });
    }

    if (pfad === "/api/vertretung/bestaetigen") {
      /* Betreiberentscheidung 03.12.2026 abends: kein Bestätigungscode mehr — fail-closed, ohne etwas zu lesen. */
      await protokoll("vertretung", kennung(req, null), "abgewiesen", "bestaetigen: nur per verifiziertem Rückruf");
      return antwort({ fehler: RUECKRUF_ERFORDERLICH, vertretung: "rueckruf-erforderlich" }, 409);
    }

    if (pfad === "/api/vertretung/widersprechen") {
      const l = await leitung(req, ablage, "widersprechen");
      if ("antwort" in l) return l.antwort;
      const { s, k, bestand, m, wer } = l;
      const id = typeof rumpf.id === "string" && rumpf.id ? rumpf.id : null;
      const e = await benennungWidersprechen(ablage, { raum: s.bestand, mandantId: m.id, betrieb: bestand.mandanten.indexOf(m),
        id, von: String(s.person ?? k) });
      /* L2 (Review E7-W): Der Zugangscode der widersprochenen Vertretung wird gesperrt (wie jede andere Sperre:
         `gesperrt` am Konto, frisch unter der Kontosperre) — er richtet keinen Faktor mehr ein und gibt nicht frei.
         Nur Codes der Rolle `freigabe` zu genau dieser Benennung. Scheitert das Sperren, bleibt der Widerspruch
         (die Benennung zählt nie mehr); die Antwort sagt es (503), ein erneuter Widerspruch holt es nach (gesperrtSoll
         enthält auch früher widersprochene Benennungen). */
      let offen = 0;
      for (const kennungV of e.gesperrtSoll) {
        try {
          await kontoAendern(ablage, kennungV, (alt) => (alt && alt.rolle === VERTRETUNG_ROLLE && !alt.gesperrt
            ? gesperrtesKonto(alt, "vertretung-widerspruch") : undefined));
        } catch { offen += 1; }
      }
      await protokoll("vertretung", k, offen ? "fehler" : "warnung",
        `widersprochen · ${e.widersprochen}${id ? ` · ${id}` : " · alle"}${offen ? ` · ${offen} Zugang nicht gesperrt` : ""}`, wer);
      if (offen) return antwort({ fehler: "Widersprochen, aber der Zugang der Vertretung ließ sich gerade nicht sperren. "
        + "Bitte erneut widersprechen.", widersprochen: e.widersprochen }, 503);
      return antwort({ ok: true, widersprochen: e.widersprochen });
    }
    return antwort({ fehler: "Unbekannter Weg." }, 404);
  } catch {
    return antwort({ fehler: "Interner Fehler." }, 500);
  }
};

export const config = { path: ["/api/vertretung/benennen", "/api/vertretung/bestaetigen", "/api/vertretung/widersprechen"],
  aktiv: () => vertretungswegAn() };
