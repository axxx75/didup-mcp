/**
 * Configurazione: le credenziali si leggono SEMPRE dal file `.env` nella cartella del
 * progetto, mai dalle variabili d'ambiente del processo.
 *
 * Motivo: `USERNAME` esiste gia' nell'ambiente su Windows (e su molti desktop Linux) e,
 * con `node --env-file`, la variabile di sistema vince su quella del file. Il server
 * finiva per fare il login con il nome dell'utente del PC. Leggendo il file in modo
 * esplicito il problema sparisce, qualunque sia la cartella da cui il client MCP avvia
 * il server.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Cartella del progetto (quella che contiene `src/`). */
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const ENV_PATH = resolve(ROOT, ".env");

export class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = "ConfigError";
  }
}

/**
 * Parser minimale per file .env: `CHIAVE=valore`, commenti con `#`, righe vuote,
 * prefisso `export`, valori tra apici singoli o doppi (dentro i doppi: \n, \t, \", \\).
 * Un `#` dentro un valore senza apici fa parte del valore solo se non e' preceduto da
 * uno spazio, come in dotenv: `PASSWORD=ab#c` -> `ab#c`, `PASSWORD=abc # nota` -> `abc`.
 */
export function parseEnv(text) {
  const out = {};
  const righe = String(text ?? "").replace(/^\uFEFF/, "").split(/\r?\n/);
  for (const riga of righe) {
    const m = riga.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    const [, chiave, grezzo] = m;
    out[chiave] = valoreEnv(grezzo);
  }
  return out;
}

const ESCAPE = { n: "\n", t: "\t", '"': '"', "\\": "\\" };

/** Valore di una riga .env: tra apici (con escape nei doppi) oppure nudo. */
function valoreEnv(grezzo) {
  const apice = grezzo[0];
  if (apice === "'") {
    const fine = grezzo.indexOf("'", 1);
    if (fine > 0) return grezzo.slice(1, fine);
  } else if (apice === '"') {
    let out = "";
    for (let i = 1; i < grezzo.length; i++) {
      const c = grezzo[i];
      if (c === "\\" && i + 1 < grezzo.length && grezzo[i + 1] in ESCAPE) {
        out += ESCAPE[grezzo[++i]];
      } else if (c === '"') {
        return out;
      } else {
        out += c;
      }
    }
    // apice non chiuso: si tratta come valore nudo
  }
  return grezzo.replace(/\s+#.*$/, "").trim();
}

/**
 * Legge `.env` e restituisce credenziali e opzioni. Lancia ConfigError con un messaggio
 * utile se il file manca o se mancano campi obbligatori.
 */
export function loadConfig(path = ENV_PATH) {
  let testo;
  try {
    testo = readFileSync(path, "utf8");
  } catch (e) {
    if (e.code === "ENOENT") {
      throw new ConfigError(
        `File .env non trovato: ${path}\n` +
          "Copia .env.example in .env e inserisci le credenziali dell'alunno " +
          "(CODICE_SCUOLA, USERNAME, PASSWORD).",
      );
    }
    throw new ConfigError(`Impossibile leggere ${path}: ${e.message}`);
  }
  const vars = parseEnv(testo);
  const credentials = {
    codiceScuola: vars.CODICE_SCUOLA?.trim() || undefined,
    username: vars.USERNAME?.trim() || undefined,
    password: vars.PASSWORD || undefined,
    clientVersion: vars.ARGO_CLIENT_VERSION?.trim() || undefined,
  };
  const mancanti = [
    ["CODICE_SCUOLA", credentials.codiceScuola],
    ["USERNAME", credentials.username],
    ["PASSWORD", credentials.password],
  ]
    .filter(([, v]) => !v)
    .map(([k]) => k);
  if (mancanti.length) {
    throw new ConfigError(
      `Nel file ${path} mancano: ${mancanti.join(", ")}.\n` +
        "Servono le credenziali dell'alunno (senza SPID/CIE).",
    );
  }
  return { path, credentials };
}
