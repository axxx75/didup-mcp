import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { parseEnv, loadConfig, ConfigError, ENV_PATH, ROOT } from "../src/config.js";

const scrivi = (testo) => {
  const dir = mkdtempSync(join(tmpdir(), "didup-env-"));
  const path = join(dir, ".env");
  writeFileSync(path, testo);
  return path;
};

test("parseEnv: commenti, export, apici, CRLF, # nei valori", () => {
  const vars = parseEnv(
    "﻿# commento\r\n" +
      "CODICE_SCUOLA=SS12345\r\n" +
      "export USERNAME = mario.rossi \r\n" +
      'PASSWORD="a b#c\\"d"\r\n' +
      "ALTRA='letterale\\n'\n" +
      "HASH=ab#c\n" +
      "NOTA=valore # commento in coda\n" +
      "VUOTA=\n" +
      "riga senza uguale\n",
  );
  assert.equal(vars.CODICE_SCUOLA, "SS12345");
  assert.equal(vars.USERNAME, "mario.rossi");
  assert.equal(vars.PASSWORD, 'a b#c"d');
  assert.equal(vars.ALTRA, "letterale\\n");
  assert.equal(vars.HASH, "ab#c");
  assert.equal(vars.NOTA, "valore");
  assert.equal(vars.VUOTA, "");
  assert.equal(Object.keys(vars).length, 7);
});

test("loadConfig: le credenziali vengono dal file, non dall'ambiente", () => {
  const prima = process.env.USERNAME;
  process.env.USERNAME = "utente_del_pc";
  try {
    const path = scrivi("CODICE_SCUOLA=SS12345\nUSERNAME=mario.rossi\nPASSWORD=segreta\nARGO_CLIENT_VERSION=4.4.0\n");
    const { credentials } = loadConfig(path);
    assert.deepEqual(credentials, {
      codiceScuola: "SS12345",
      username: "mario.rossi",
      password: "segreta",
      clientVersion: "4.4.0",
    });
  } finally {
    if (prima === undefined) delete process.env.USERNAME;
    else process.env.USERNAME = prima;
  }
});

test("loadConfig: campi mancanti e file assente danno errori chiari", () => {
  const path = scrivi("CODICE_SCUOLA=SS12345\nUSERNAME=\n");
  assert.throws(() => loadConfig(path), (e) => e instanceof ConfigError && /USERNAME, PASSWORD/.test(e.message));
  assert.throws(() => loadConfig(join(tmpdir(), "non-esiste", ".env")), /File \.env non trovato/);
});

test("loadConfig: il percorso predefinito è la cartella del progetto, non la cwd", () => {
  assert.equal(ENV_PATH, join(ROOT, ".env"));
  assert.ok(!ROOT.endsWith("src"));
});
