/* W36-PLAYWRIGHT-ISOLATION: Hilfsfunktionen für kollisionsfreie Loopback-Ports in E2E-Läufen.
   Alle Testserver binden ausschließlich auf 127.0.0.1 (W247). Bekannte Fetch-/Browser-Sperrports
   (undici / Fetch-Standard „bad ports“, darunter 4190) sowie reservierte Projektports (4189, 4299)
   werden grundsätzlich gemieden. */
import net from "node:net";

/** Fetch-Standard / undici „bad ports“ sowie reservierte Projektports (4189, 4190, 4299). */
export const GEBLOCKTE_PORTS = Object.freeze(new Set([
  1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79,
  87, 95, 101, 102, 103, 104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137,
  139, 143, 161, 179, 389, 427, 465, 512, 513, 514, 515, 526, 530, 531, 532,
  540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993, 995, 1719, 1720, 1723,
  2049, 3659, 4045, 4189, 4190, 4299, 5060, 5061, 6000, 6566, 6665, 6666, 6667,
  6668, 6669, 6697, 10080,
]));

/** Prüft, ob ein Port ungültig, im Fetch-/Browser-Sperrsatz oder in `meiden` enthalten ist. */
export function istPortGesperrt(port, meiden = []) {
  const n = Number(port);
  if (!Number.isInteger(n) || n < 1 || n > 65535) return true;
  if (GEBLOCKTE_PORTS.has(n)) return true;
  for (const m of meiden) if (Number(m) === n) return true;
  return false;
}

/** Öffnet kurz einen Loopback-Listener auf Port `port` (0 = OS wählt freien Port) und gibt ihn samt Schließfunktion zurück. */
function loopbackReservieren(port) {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.once("error", reject);
    srv.listen(port, "127.0.0.1", () => {
      const addr = srv.address();
      const gebunden = addr && typeof addr === "object" ? addr.port : 0;
      const schliessen = () => new Promise((ok) => {
        try { srv.close(() => ok()); } catch { ok(); }
      });
      resolve({ port: gebunden, schliessen });
    });
  });
}

/** Liefert einen garantiert freien, nicht gesperrten Loopback-Einzelport (127.0.0.1). */
export async function freierPort({ meiden = [], maxVersuche = 40 } = {}) {
  for (let i = 0; i < maxVersuche; i++) {
    const probe = await loopbackReservieren(0);
    const kandidat = probe.port;
    await probe.schliessen();
    if (!istPortGesperrt(kandidat, meiden)) return kandidat;
  }
  throw new Error(`Keinen freien, nicht gesperrten Loopback-Port nach ${maxVersuche} Versuchen gefunden.`);
}

/** Liefert den Startport eines zusammenhängenden Blocks aus `groesse` freien, nicht gesperrten Loopback-Ports
 *  (Standard 10, passend für global-setup.mjs: PORT .. PORT + 8). */
export async function freierPortBlock(groesse = 10, { meiden = [], maxVersuche = 40 } = {}) {
  const breite = Number(groesse);
  if (!Number.isInteger(breite) || breite < 1 || breite > 100) {
    throw new Error(`Ungültige Portblockgröße: ${groesse}`);
  }
  for (let i = 0; i < maxVersuche; i++) {
    const start = await freierPort({ meiden });
    if (start + breite - 1 > 65535) continue;
    let gesperrt = false;
    for (let offset = 0; offset < breite; offset++) {
      if (istPortGesperrt(start + offset, meiden)) { gesperrt = true; break; }
    }
    if (gesperrt) continue;
    const offen = [];
    let ok = true;
    try {
      for (let offset = 0; offset < breite; offset++) {
        offen.push(await loopbackReservieren(start + offset));
      }
    } catch {
      ok = false;
    } finally {
      for (const h of offen) await h.schliessen();
    }
    if (ok) return start;
  }
  throw new Error(`Keinen freien Portblock der Größe ${breite} nach ${maxVersuche} Versuchen gefunden.`);
}
