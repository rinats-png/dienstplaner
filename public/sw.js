/* ==========================================================================
   DIENSTARBEITER

   Bis hierher tat diese Datei genau eines: Push-Mitteilungen entgegennehmen.
   Registriert wurde sie nur, wenn jemand Benachrichtigungen einschaltete.
   Ohne Netz zeigte die Anwendung die Fehlerseite des Browsers.

   Das trifft genau die Lage, für die CENTRIC gebaut ist. Ein Kellergeschoss
   im Pflegeheim, ein Parkhaus im Objektschutz, ein Funkloch auf der Fahrt
   zur Wache — und die Frage ist immer dieselbe: Wann fange ich an, und mit
   wem?

   Was jetzt ohne Netz geht:
     die Anwendung startet
     der zuletzt geladene Plan ist lesbar
     die Anwendung sagt, dass sie offline ist und wie alt der Stand ist

   Stempeln geht ohne Netz (WP-07) — aber nicht über diese Datei. Die
   Anwendung legt jedes Stempeln als Ereignis mit eigener Kennung im
   Stempelpuffer ab (src/stempelpuffer.js, IndexedDB) und sendet es selbst,
   sobald Netz da ist: beim Start, bei „online", im Vordergrund. Hier wird
   /api/stempeln nie abgefangen und nie aus einem Speicher beantwortet — eine
   gespeicherte Antwort wäre eine Quittung für einen Stempel, den der Server
   nie gesehen hat. Hintergrundsynchronisation (Background Sync) wird nicht
   genutzt: Safari/iOS kennt sie nicht, und der Dienstarbeiter müsste dafür
   den Zugang selbst halten.

   Was sonst nicht geht, und zwar mit Absicht: schreiben. Ein Schichttausch, der
   offline „gespeichert" aussieht und beim nächsten Netz mit dem Stand von
   drei anderen kollidiert, richtet mehr Schaden an als eine ehrliche
   Absage. Wer offline etwas ändert, sichert es als Datei — dafür gibt es
   die Leiste „Nicht gespeichert".

   ---------------------------------------------------------------------------
   Zwei Speicher, zwei Regeln

   schale  — Gerüst und Bauteile. Die Dateinamen tragen einen Hashwert des
             Inhalts, sind also unveränderlich: einmal geholt, für immer gültig.
   daten   — die letzte Antwort auf GET /api/bestand. Sie enthält
             Personaldaten und wird beim Abmelden gelöscht.
   ========================================================================== */

/* Die Fassungsnummer ist der einzige Hebel, mit dem sich ein festsitzender
   Zwischenspeicher lösen lässt. Der Browser holt sich diese Datei neu, wenn
   sich ihr Inhalt ändert — und beim Aktivieren wirft der Dienstarbeiter dann
   jeden Speicher weg, der nicht auf die neue Fassung lautet.

   Die Fassung wird nicht von Hand gezählt (WP-37): Beim Bauen ersetzt
   werkzeug/sw-fassung.mjs den Platzhalter durch einen Hashwert über den
   gesamten Bau (Dateinamen der Bauteile, Startseite, diese Datei). Jede neue
   Auslieferung ist damit eine neue Fassung, und jeder Speicher der alten
   wird beim Aktivieren verworfen. Im Entwicklungsbetrieb bleibt der
   Platzhalter stehen — er ist ein gültiger Name. */
const FASSUNG = "__CENTRIC_BUILD__";
const SCHALE = `centric-schale-${FASSUNG}`;
const DATEN = `centric-daten-${FASSUNG}`;
/* Zählt Löschläufe (Abmelden, 401/403, offline-verboten), damit eine laufende
   /api/bestand-Antwort oder eine Migration keinen geräumten Bestand zurückschreibt. */
let datenLoeschStand = 0;
/* ID 74: Nachgeladene Kernbauteile (App-*.js, App-*.css) und Schriften (*.woff2) aus dem Bau. */
const BAU_BAUTEILE = /* __CENTRIC_BAUTEILE__ */ [];

/* Was schon beim Einrichten geholt wird. Die Bauteile kommen beim ersten
   Aufruf dazu — ihre Namen kennt niemand vorher, sie entstehen beim Bauen. */
const GERUEST = [
  "/",
  "/manifest.webmanifest",
  "/icon-c15-192.png",
  "/favicon-32.png",
  "/favicon-16.png",
  "/apple-touch-icon.png",
];
/* Crystal 1.5: Die fünf unveränderten Marken-SVGs werden für den Offlinebetrieb vorgehalten. */
const WORTMARKEN = [
  "/marke/centric15-logo.svg",
  "/marke/centric15-icon.svg",
  "/marke/centric15-inverse.svg",
  "/marke/amber-inverse.svg",
  "/marke/amber-icon.svg",
  "/icon.svg",
];
/* Unveränderliche PNG-App-Symbole mit Versionsnamen (CR13-01): Cache-zuerst. */
const IMMUTABLE_ICONS = [
  "/icon-c15-192.png",
  "/icon-c15-512.png",
  "/icon-c15-192-maskierbar.png",
  "/icon-c15-512-maskierbar.png",
];
/* Veränderliche Gerüstdateien (Marken-SVGs, Manifest, Favicons, Touch-Icon): Netz zuerst + Cache aktualisieren (CR13-03). */
const GERUEST_NETZ_ZUERST = [...new Set([...WORTMARKEN, "/manifest.webmanifest", "/favicon-32.png", "/favicon-16.png", "/apple-touch-icon.png"])];
GERUEST.push(...WORTMARKEN);

/**
 * Welche Bauteile lädt die Seite? Steht in der Startseite.
 *
 * Die Namen entstehen erst beim Bauen — sie tragen einen Hashwert des
 * Inhalts. Statt sie in einer zweiten Liste zu pflegen, die irgendwann
 * abweicht, wird die Startseite gelesen und ausgewertet. Eine Quelle.
 *
 * Ohne diesen Schritt war die Schale zwar gespeichert, die Bauteile aber
 * nicht: Beim allerersten Aufruf holt der Browser sie, bevor der
 * Dienstarbeiter die Kontrolle hat. Ohne Netz blieb die Seite dann leer.
 *
 * Die Startseite wird erst abgelegt, wenn alle ihre Bauteile im Speicher
 * liegen. Sonst stünde nach einer Auslieferung mit abgerissener Verbindung
 * eine neue Seite ohne ihre Skripte da — offline eine weiße Seite.
 */
const IST_HTML_TYP = /text\/html|application\/xhtml\+xml/i;
const BAUTEIL_MIME_OK = /(?:javascript|ecmascript|css|font|image|wasm|json|octet-stream)/i;

async function geruestSpeichern(c, antwort, zusatz = []) {
  const html = await antwort.clone().text();
  const bauteile = new Set();
  for (const m of html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) bauteile.add(m[1]);
  for (const u of zusatz) if (typeof u === "string" && u.startsWith("/assets/")) bauteile.add(u);
  await Promise.all([...bauteile].map(async (u) => {
    if (await c.match(u)) return;
    const lade = async () => {
      const r = await fetch(u, { cache: "reload" });
      const typ = r && r.headers ? (r.headers.get("content-type") || "") : "";
      if (!r || !r.ok || r.redirected || IST_HTML_TYP.test(typ) || !BAUTEIL_MIME_OK.test(typ)) {
        throw new Error(`Bauteil nicht cachebar: ${u}`);
      }
      await c.put(u, r);
    };
    if (u.endsWith(".woff2")) await lade().catch(() => {});
    else await lade();
  }));
  await c.put("/", antwort);
}

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(SCHALE);
    /* Einzeln und mit cache:"reload": Fehlt ein Bild, scheitert nicht die ganze
       Einrichtung, und ein alter HTTP-Cache-Eintrag zieht nicht in die neue Schale (CR13-02). */
    await Promise.all(GERUEST.filter((u) => u !== "/").map((u) =>
      fetch(u, { cache: "reload" })
        .then((r) => {
          const typ = r && r.headers ? (r.headers.get("content-type") || "") : "";
          return r.ok && !r.redirected && !IST_HTML_TYP.test(typ) ? c.put(u, r) : undefined;
        })
        .catch(() => {})));
    try {
      const a = await fetch("/", { cache: "reload" });
      const aTyp = a && a.headers ? (a.headers.get("content-type") || "") : "";
      if (!a.ok || a.redirected || !IST_HTML_TYP.test(aTyp)) throw new Error("Startseite nicht erreichbar");
      await geruestSpeichern(c, a, BAU_BAUTEILE);
    } catch (fehler) {
      /* Beim Update zählt Vollständigkeit: Die Einrichtung scheitert, der alte
         Dienstarbeiter samt Speicher bleibt, der Browser versucht es wieder.
         Beim ersten Mal gibt es nichts zu bewahren. */
      if (self.registration && self.registration.active) { await caches.delete(SCHALE); throw fehler; }
    }
    /* Erstbesuch übernimmt sofort für den ersten Offline-Start. Beim Update
       wartet die neue Fassung in „waiting“, bis das Update-Banner (ID 77)
       die Aktivierung anfordert. */
    if (!self.registration || !self.registration.active) {
      await self.skipWaiting();
    }
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    const stand = datenLoeschStand;
    const namen = await caches.keys();
    /* Der jüngste Bestand zieht in die neue Fassung um (er bleibt an seine
       Sitzung gebunden). Sonst wäre nach jeder Auslieferung offline kein
       Plan mehr lesbar (CR13-10: jüngsten x-centric-geholt wählen). */
    let juengster = null;
    let juengsterZeit = -1;
    for (const name of namen) {
      if (!name.startsWith("centric-daten-") || name === DATEN) continue;
      const alt = await (await caches.open(name)).match("bestand");
      if (!alt) continue;
      const t = Date.parse(alt.headers.get("x-centric-geholt") || "") || 0;
      if (!juengster || t > juengsterZeit) { juengster = alt; juengsterZeit = t; }
    }
    if (juengster && datenLoeschStand === stand) {
      const neu = await caches.open(DATEN);
      const sitzung = juengster.headers.get(SITZUNGSKOPF);
      if (datenLoeschStand === stand && !(await neu.match("bestand"))) {
        await neu.put("bestand", juengster);
        if (datenLoeschStand !== stand && typeof neu.delete === "function") {
          const aktuell = await neu.match("bestand").catch(() => null);
          if (aktuell && aktuell.headers.get(SITZUNGSKOPF) === sitzung) await neu.delete("bestand").catch(() => {});
        }
      }
    }
    for (const name of namen)
      if (name.startsWith("centric-") && name !== SCHALE && name !== DATEN)
        await caches.delete(name);
    await self.clients.claim();
  })());
});

async function datenCachesLoeschen() {
  datenLoeschStand += 1;
  if (typeof caches.keys === "function" && typeof caches.delete === "function") {
    const namen = await caches.keys();
    await Promise.all(namen.filter((n) => n.startsWith("centric-daten-")).map((n) => caches.delete(n)));
    return;
  }
  if (typeof caches.delete === "function") await caches.delete(DATEN);
}

/** Die Oberfläche bittet ums Aufräumen (beim Abmelden) oder ums Umschalten auf die neue Fassung (ID 77). */
self.addEventListener("message", (e) => {
  if (!e.data) return;
  if (e.data.art === "daten-loeschen") {
    e.waitUntil(datenCachesLoeschen());
  } else if (e.data.art === "aktivieren" || e.data.type === "SKIP_WAITING") {
    e.waitUntil(self.skipWaiting());
  }
});

/* Wem gehört ein gespeicherter Bestand? Abgelegt wird nur ein Hashwert der
   Sitzungskennung, nie die Kennung selbst. */
const SITZUNGSKOPF = "x-centric-sitzung";
async function sitzungsmarke(req) {
  try {
    const a = req.headers && req.headers.get("authorization");
    if (!a || !a.trim()) return null;
    const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(a.trim()));
    return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch { return null; }
}

const istBauteil = (url) =>
  url.pathname.startsWith("/assets/") || url.pathname.endsWith(".woff2");

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;                 // Schreiben nie abfangen
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;  // Fremdes nie anfassen
  /* Von der Schnittstelle nur der Bestand — /api/stempeln und alles andere
     geht immer unmittelbar ans Netz (WP-07), auch in Groß-/Kleinschreibungs-Varianten. */
  if (url.pathname.toLowerCase().startsWith("/api/") && url.pathname !== "/api/bestand") return;

  /* --- Gerüst: Netz zuerst, sonst die gespeicherte Seite ---------------
     Netz zuerst, damit eine neue Fassung sofort ankommt. Der Rückfall
     greift nur, wenn wirklich nichts geht. */
  if (req.mode === "navigate") {
    /* Nur die Anwendung selbst. Seiten, die der Server erzeugt (Einrichten,
       Kalender-Feed, Zustellung, Lage, Starten), gehen unmittelbar ans Netz:
       sie können Zugangsdaten oder Personendaten enthalten und dürfen weder
       als Gerüst gespeichert noch offline an ihrer Stelle gezeigt werden. */
    if (url.pathname !== "/" && url.pathname !== "/index.html") return;
    e.respondWith((async () => {
      try {
        const netz = await fetch(req);
        /* Nur eine erfolgreiche, unveränderte HTML-Antwort wird zum Gerüst —
           keine Fehlerseite, keine Weiterleitung. */
        if (netz.ok && !netz.redirected && /text\/html/i.test(netz.headers.get("content-type") || "")) {
          const kopie = netz.clone();
          e.waitUntil(caches.open(SCHALE).then((c) => geruestSpeichern(c, kopie)).catch(() => {}));
        }
        /* Während einer Auslieferung antwortet der Vorschaltrechner kurz mit
           502/503/504 und leerer Seite. Dann die gespeicherte Anwendung. */
        if (netz.status >= 502 && netz.status <= 504) {
          const da = await (await caches.open(SCHALE)).match("/");
          if (da) return da;
        }
        return netz;
      } catch {
        const c = await caches.open(SCHALE);
        return (await c.match("/")) || Response.error();
      }
    })());
    return;
  }

  /* --- Marken-SVGs, Manifest & Favicon (CR13-03): Netz zuerst, bei Erfolg
     in SCHALE aktualisieren, offline die gespeicherte Datei ausliefern. */
  if (GERUEST_NETZ_ZUERST.includes(url.pathname)) {
    e.respondWith((async () => {
      const c = await caches.open(SCHALE);
      try {
        const netz = await fetch(req);
        const typ = netz.headers ? (netz.headers.get("content-type") || "") : "";
        if (netz.ok && !netz.redirected && !IST_HTML_TYP.test(typ)) c.put(url.pathname, netz.clone()).catch(() => {});
        if (netz.status >= 502 && netz.status <= 504) {
          const da = await c.match(url.pathname);
          if (da) return da;
        }
        return netz;
      } catch (fehler) {
        const da = await c.match(url.pathname);
        if (da) return da;
        throw fehler;
      }
    })());
    return;
  }

  /* --- Versionierte App-Symbole (CR13-01/03): Speicher zuerst. */
  if (IMMUTABLE_ICONS.includes(url.pathname)) {
    e.respondWith((async () => {
      const c = await caches.open(SCHALE);
      const da = await c.match(url.pathname);
      if (da) return da;
      const netz = await fetch(req);
      const typ = netz.headers ? (netz.headers.get("content-type") || "") : "";
      if (netz.ok && !netz.redirected && !IST_HTML_TYP.test(typ)) c.put(url.pathname, netz.clone()).catch(() => {});
      return netz;
    })());
    return;
  }

  /* --- Bauteile: Speicher zuerst --------------------------------------
     Der Dateiname trägt einen Hashwert des Inhalts. Ändert sich der
     Inhalt, ändert sich der Name — eine gespeicherte Datei kann deshalb
     nie veraltet sein. HTML-Fehler-/Fallbackseiten werden nie als Bauteil
     abgelegt (PROD-20). */
  if (istBauteil(url)) {
    e.respondWith((async () => {
      const c = await caches.open(SCHALE);
      const da = await c.match(req);
      if (da) return da;
      const netz = await fetch(req);
      const typ = netz.headers ? (netz.headers.get("content-type") || "") : "";
      if (netz.ok && !netz.redirected && !IST_HTML_TYP.test(typ) && BAUTEIL_MIME_OK.test(typ)) c.put(req, netz.clone()).catch(() => {});
      return netz;
    })());
    return;
  }

  /* --- Der Bestand: Netz zuerst, sonst der letzte Stand ----------------
     Und wenn er aus dem Speicher kommt, steht das in der Antwort. Ein
     Plan, der aussieht wie der aktuelle und drei Tage alt ist, wäre
     schlimmer als gar keiner. */
  if (url.pathname === "/api/bestand") {
    e.respondWith((async () => {
      /* Auch während der asynchronen Sitzungsprüfung kann eine Abmeldung eintreffen. */
      const stand = datenLoeschStand;
      const sitzung = await sitzungsmarke(req);
      const offlineWert = req.headers ? String(req.headers.get("x-centric-offline-erlaubt") || "").trim().toLowerCase() : "";
      const offlineGesperrt = offlineWert === "nein";
      try {
        const netz = await fetch(req);
        /* SI-P9: Ohne „Zugang merken“ (geteilter Stationsrechner) oder bei abgewiesener Sitzung (401/403) keinen Bestand offline halten. */
        if (offlineGesperrt || netz.status === 401 || netz.status === 403) {
          await datenCachesLoeschen().catch(() => {});
          return netz;
        }
        /* Nur eine vollständige 200-Antwort (kein 204/206), nicht weitergeleitet, kein HTML, auf eine Anfrage mit Sitzung
           und ohne zwischenzeitliches Abmelden/Löschen (datenLoeschStand).
           WP-48.8: nie ein Abruf über das Lesefenster (von/bis) — er ist ein Ausschnitt und darf offline nie als Bestand erscheinen. */
        const typ = netz.headers ? (netz.headers.get("content-type") || "") : "";
        if (netz.status === 200 && !netz.redirected && !/text\/html/i.test(typ) && sitzung && !url.searchParams.has("von") && !url.searchParams.has("bis") && datenLoeschStand === stand) {
          try {
            const kopie = netz.clone();
            const kopf = new Headers(kopie.headers);
            kopf.set("x-centric-geholt", new Date().toISOString());
            kopf.set(SITZUNGSKOPF, sitzung);
            const rumpf = await kopie.blob();
            if (datenLoeschStand === stand) {
              const c = await caches.open(DATEN);
              if (datenLoeschStand === stand) {
                await c.put("bestand", new Response(rumpf, { status: 200, headers: kopf }));
                if (datenLoeschStand !== stand && typeof c.delete === "function") {
                  const aktuell = await c.match("bestand").catch(() => null);
                  if (aktuell && aktuell.headers.get(SITZUNGSKOPF) === sitzung) await c.delete("bestand").catch(() => {});
                }
              }
            }
          } catch { /* Speicherfehler darf die frische Netzantwort nicht stören */ }
        }
        return netz;
      } catch (fehler) {
        if (offlineGesperrt) {
          await datenCachesLoeschen().catch(() => {});
          throw fehler;
        }
        if (!sitzung || datenLoeschStand !== stand) throw fehler;
        const c = await caches.open(DATEN);
        const alt = await c.match("bestand");
        /* Der Stand gehört der Sitzung, mit der er geholt wurde. Wer sich mit
           einem anderen Zugang meldet (Rollenwechsel), bekommt ihn nie zu
           sehen — auch dann nicht, wenn das Aufräumen beim Abmelden ausblieb. */
        if (datenLoeschStand !== stand || !alt || alt.headers.get(SITZUNGSKOPF) !== sitzung) throw fehler;
        const kopf = new Headers(alt.headers);
        kopf.delete(SITZUNGSKOPF);
        kopf.set("x-centric-offline", "ja");
        /* Ein bereits gelesener Cache-Treffer bleibt nach caches.delete verwendbar. */
        const rumpf = await alt.blob();
        if (datenLoeschStand !== stand) throw fehler;
        return new Response(rumpf, { status: 200, headers: kopf });
      }
    })());
  }
});

/* ==========================================================================
   PUSH-MITTEILUNGEN
   Entgegennehmen, anzeigen, bei Klick öffnen.
   ========================================================================== */
/* WP-30: Der Server schickt nur einen Hinweis {titel, text, ziel} ohne
   Personen- und Inhaltsdaten (server/lib/zustellregeln.mjs). Dieser Teil der
   Datei ist von der Zwischenspeicherung oben getrennt: Er liest und schreibt
   keinen Speicher (caches), fängt keine Anfrage ab und hält den Inhalt einer
   Benachrichtigung nirgends fest — er zeigt sie an und ist fertig. Beim
   Klick wird nur ein Pfad der eigenen Herkunft geöffnet, nie eine fremde
   Adresse, die jemand in die Nutzlast geschrieben hätte. */
const kurz = (t, n) => String(t == null ? "" : t).slice(0, n);
/* Kein „//…“ am Anfang: das wäre eine protokollrelative fremde Adresse (Nachtrag Opus-Review B5).
   W5: dazu genau die Verknüpfungsadresse „/?ansicht=<stichwort>“ (src/verknuepfung.js, wie die Manifest-Verknüpfungen). */
const STICHWORT = /^[a-z]{1,20}$/;
const eigenerPfad = (z) => (typeof z === "string" && (/^\/(?!\/)[A-Za-z0-9/_-]{0,80}$/.test(z) || /^\/\?ansicht=[a-z]{1,20}$/.test(z)) ? z : "/");
/* W5: Der Server schickt `ziel` als Stichwort der Ansicht (zustellregeln.mjs, pushZiel) — bis hierher öffnete jeder Klick
   „/“. Jetzt die Verknüpfungsadresse; welche Ansicht die Person sehen darf, entscheidet die Oberfläche (Navigation samt Rechten). */
const klickziel = (z) => (typeof z === "string" && STICHWORT.test(z) ? "/?ansicht=" + z : eigenerPfad(z));

self.addEventListener("push", (e) => {
  if (!e.data) return;
  let d = {};
  try { d = e.data.json(); } catch { d = { titel: "CENTRIC", text: "" }; }
  if (!d || typeof d !== "object") d = {};
  e.waitUntil(self.registration.showNotification(kurz(d.titel, 120) || "CENTRIC", {
    body: kurz(d.text, 200),
    icon: "/icon-c15-192.png",
    badge: "/favicon-32.png",
    tag: typeof d.ziel === "string" && STICHWORT.test(d.ziel) ? d.ziel : "centric",
    data: { ziel: klickziel(d.ziel) },
    lang: "de",
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const ziel = eigenerPfad(e.notification.data && e.notification.data.ziel);
  e.waitUntil((async () => {
    const fenster = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    /* Ursprung als Präfix samt „/“ — „includes“ träfe auch fremde Adressen,
       die den eigenen Ursprung irgendwo enthalten (SI-04). */
    for (const f of fenster) if (f.url.startsWith(self.location.origin + "/")) {
      /* W5: Das offene Fenster wechselt selbst in die Ansicht (persoenliche-wirkung.js) — kein Neuladen, keine verlorene Eingabe. */
      if (ziel !== "/") f.postMessage({ art: "verknuepfung-oeffnen", adresse: ziel });
      return f.focus();
    }
    return self.clients.openWindow(ziel);
  })());
});
