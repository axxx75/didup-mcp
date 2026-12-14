#!/usr/bin/env node
/**
 * Cache locale: TUTTE le sezioni del portale in un file JSON, con un solo login.
 *
 *   node src/snapshot.js                                    -> data/argo.json
 *   node src/snapshot.js --out ~/hud/argo.json
 *   node src/snapshot.js --giorni 30 --no-orario
 *   node src/snapshot.js --quiet                            -> nessun output se va bene
 *
 * Pensato per essere lanciato da un cron o da un pulsante di refresh:
 * scrive in modo atomico (file temporaneo + rename) e prende un lock per non
 * sovrapporsi a un'altra esecuzione. Exit 0 = cache aggiornata, 1 = errore.
 */
import { mkdir, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import { createClient } from "./argo.js";
import { loadConfig } from "./config.js";
import { prendiLock, lasciaLock } from "./lock.js";
import * as norm from "./normalize.js";

const argv = process.argv.slice(2);
const opt = (nome, predefinito) => {
  const i = argv.indexOf(`--${nome}`);
  return i >= 0 ? argv[i + 1] : predefinito;
};
const flag = (nome) => argv.includes(`--${nome}`);

const out = resolve(opt("out", "data/argo.json"));
const giorni = Number(opt("giorni", 14));
const conOrario = !flag("no-orario");
const quieto = flag("quiet");
const lockPath = `${out}.lock`;

const log = (...args) => {
  if (!quieto) console.error(...args);
};

// Credenziali SEMPRE dal file .env del progetto (vedi src/config.js).
let credenziali;
try {
  credenziali = loadConfig().credentials;
} catch (e) {
  console.error(e.message);
  process.exit(1);
}

await mkdir(dirname(out), { recursive: true });
const lock = await prendiLock(lockPath);
if (!lock.preso) {
  // un'altra esecuzione è in corso: la cache attuale è valida, non aspettiamo
  log(`Cache già in aggiornamento (lock ${lockPath}, PID ${lock.pid ?? "?"}).`);
  if (quieto) console.log(out);
  process.exit(0);
}
if (lock.orfano) {
  // stderr anche con --quiet: un lock orfano vuol dire che un'esecuzione è morta male
  console.error(`Lock orfano rimosso (PID ${lock.orfano.pid ?? "?"}, ${lock.orfano.motivo}).`);
}
// Ctrl-C o kill: il lock va rilasciato anche se l'esecuzione viene interrotta
for (const [segnale, codice] of [["SIGINT", 130], ["SIGTERM", 143], ["SIGHUP", 129]]) {
  process.once(segnale, async () => {
    await lasciaLock(lockPath);
    process.exit(codice);
  });
}

const t0 = performance.now();
const tmp = `${out}.${process.pid}.tmp`;
let cache;
try {
  const argo = createClient(credenziali);
  const oggi = norm.oggi();
  const dal = norm.sposta(oggi, -giorni);

  const profilo = norm.profilo(await argo.profilo());
  const dati = await argo.dashboard();
  const registro = norm.registro(dati.registro, { dataDa: dal, limit: 500 });

  /** Ogni sezione è indipendente: se una non risponde, la cache resta valida. */
  const sezione = async (nome, fn, predefinito) => {
    try {
      return await fn();
    } catch (e) {
      log(`${nome}: ${e.message}`);
      return predefinito;
    }
  };

  cache = {
    generato: new Date().toISOString(),
    fonte: "Argo didUP",
    profilo,
    finestra: { dal, al: oggi, giorni },
    compiti: registro.voci.filter((v) => v.compiti),
    attivita: registro.voci.filter((v) => v.attivita),
    promemoria: norm.promemoria(dati.promemoria, { limit: 100 }).voci,
    voti: norm.voti(dati, { limit: 30 }),
    assenze: norm.assenze(dati, { limit: 100 }),
    note: norm.note(dati, { limit: 30 }).note,
    docenti: norm.docenti(dati).docenti,
    bacheca: norm.bacheca(dati.bacheca, { limit: 15, viste: false }).circolari,
    scrutinio: await sezione("scrutinio", async () =>
      norm.scrutinio(await argo.call("/famiglia/votiscrutinio", {})), { periodi: [] }),
    ricevimento: await sezione("ricevimento", async () =>
      norm.ricevimento((await argo.call("/ricevimento/load", {})).data, { limit: 40 }),
      { disponibilita: [], prenotazioni: [] }),
    pagamenti: await sezione("pagamenti", async () => {
      const pkScheda = profilo.pkScheda;
      if (!pkScheda) throw new Error("scheda alunno assente");
      return norm.pagamenti(await argo.call("/pagamenti/listatassealunni", { pkScheda }));
    }, { voci: [] }),
    iniziative: await sezione("iniziative", async () =>
      norm.iniziative(await argo.call("/attivita/lista", {})), { iniziative: [] }),
    corsiRecupero: await sezione("corsi_recupero", async () =>
      norm.corsiRecupero(await argo.call("/famiglia/corsirecupero", {})), { corsi: [] }),
    novita: await sezione("novita", async () =>
      norm.novita(await argo.call("/dashboard/what", {})), null),
    mensa: await sezione("mensa", async () => {
      try {
        return norm.mensa(await argo.call("/famiglia/mensa", {}));
      } catch (e) {
        return { attiva: false, messaggio: e.message, giorni: [] };
      }
    }, { attiva: false, giorni: [] }),
  };

  if (conOrario) {
    // l'orario non ha un endpoint settimanale: una chiamata per giorno
    cache.orario = {};
    for (let i = 0; i < 7; i++) {
      const giorno = norm.sposta(oggi, i);
      try {
        const json = await argo.call("/famiglia/orario-giorno", { datGiorno: giorno });
        const slot = norm.orario(giorno, json.data);
        if (slot.ore.length) cache.orario[giorno] = slot.ore;
      } catch (e) {
        log(`orario ${giorno}: ${e.message}`);
      }
    }
  }

  cache.ms = Math.round(performance.now() - t0);
  cache.conteggi = {
    compiti: cache.compiti.length,
    attivita: cache.attivita.length,
    promemoria: cache.promemoria.length,
    voti: cache.voti.voti.length,
    note: cache.note.length,
    docenti: cache.docenti.length,
    bacheca: cache.bacheca.length,
    orario: Object.keys(cache.orario ?? {}).length,
  };

  // scrittura atomica: chi legge non vede mai un file a metà
  await writeFile(tmp, JSON.stringify(cache, null, 1), { mode: 0o600 });
  await rename(tmp, out);
} catch (e) {
  log(`Errore: ${e.message}`);
  await unlink(tmp).catch(() => {});
  await lasciaLock(lockPath);
  process.exit(1);
}

await lasciaLock(lockPath);

if (quieto) {
  console.log(out);
} else {
  console.log(JSON.stringify({ file: out, generato: cache.generato, ms: cache.ms, ...cache.conteggi }, null, 1));
}
