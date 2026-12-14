/**
 * Client per il portale Argo didUP (area Studenti e Famiglie).
 *
 * Credenziali: quelle dell'ALUNNO (codice scuola + utente + password). E' l'unica
 * utenza che si autentica senza SPID/CIE, quindi l'unica automatizzabile: nessun
 * secondo fattore, nessuna approvazione da app. Con un'utenza che impone CIE/SPID
 * il flusso si fermerebbe al form di login.
 *
 * Login in puro HTTP: OIDC authorization code + PKCE (generata qui), form SSO
 * con codice scuola / utente / password, exchange del code e chiamata a
 * /famiglia/api/login che restituisce x-auth-token e codice ministeriale.
 * Nessun browser, nessuna dipendenza esterna.
 */

import { createHash, randomBytes } from "node:crypto";

import { inizioAnnoScolastico } from "./normalize.js";

const CLIENT_ID = "8aef9dcb-e948-462a-a239-646a54a44ddb";
const REDIRECT_URI = "https://www.portaleargo.it/famiglia/oidc-callback.html";
const SSO_BASE = "https://www.portaleargo.it";
const API_BASE = "https://didattica.portaleargo.it/famiglia/api";
/**
 * Versione dichiarata nell'header `argo-client-version`. Il portale si aspetta quella
 * dell'app didUP; se un giorno rifiuta le chiamate (401/403 o "aggiorna l'app"), basta
 * alzarla nel file .env senza toccare il codice: ARGO_CLIENT_VERSION=4.4.0
 */
export const DEFAULT_CLIENT_VERSION = "4.3.1";
const UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36";

/** Token OIDC scade: rinnoviamo un minuto prima. */
const EXPIRY_MARGIN_MS = 60_000;
const DASHBOARD_TTL_MS = 120_000;

export class ArgoError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "ArgoError";
    this.status = status;
  }
}

/**
 * Login completo con le credenziali dell'alunno. Ritorna la sessione pronta per le API.
 * Il form SSO a tre campi (codice scuola, utente, password) e' il motivo per cui questo
 * server esiste: gli accessi con CIE/SPID non sono riproducibili da uno script.
 */
export async function login(credentials) {
  const { codiceScuola, username, password } = credentials;
  const clientVersion = credentials.clientVersion || DEFAULT_CLIENT_VERSION;
  if (!codiceScuola || !username || !password) {
    throw new ArgoError("Servono CODICE_SCUOLA, USERNAME e PASSWORD.");
  }

  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const state = randomBytes(16).toString("hex");

  const jar = new Map();
  const cookieHeader = () =>
    [...jar].map(([k, v]) => `${k}=${v}`).join("; ");

  const request = async (url, init = {}) => {
    const res = await fetch(url, {
      ...init,
      redirect: "manual",
      signal: AbortSignal.timeout(30_000),
      headers: {
        "user-agent": UA,
        cookie: cookieHeader(),
        ...(init.headers ?? {}),
      },
    });
    for (const raw of res.headers.getSetCookie?.() ?? []) {
      const pair = raw.split(";")[0];
      const eq = pair.indexOf("=");
      if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
    return res;
  };

  const absolute = (loc) =>
    loc.startsWith("http") ? loc : new URL(loc, SSO_BASE).toString();

  // 1. authorize -> pagina di login
  let res = await request(
    `https://auth.portaleargo.it/oauth2/auth?client_id=${CLIENT_ID}` +
      `&redirect_uri=${encodeURIComponent(REDIRECT_URI)}&response_type=code` +
      `&scope=openid+profile&state=${state}` +
      `&code_challenge=${challenge}&code_challenge_method=S256`,
  );
  let next = res.headers.get("location");
  if (!next) throw new ArgoError("Il provider OIDC non ha rediretto al login.");

  // 2. form di login: campi nascosti (challenge, client_id, ...)
  const loginUrl = absolute(next);
  res = await request(loginUrl);
  const html = await res.text();
  const formHtml = html.match(/<form[^>]*id="loginForm"[\s\S]*?<\/form>/)?.[0] ?? "";
  const hidden = Object.fromEntries(
    [...formHtml.matchAll(/name="([^"]+)"\s+value="([^"]*)"/g)].map((m) => [m[1], m[2]]),
  );
  if (!hidden.challenge) {
    throw new ArgoError("Form di login Argo non riconosciuto (campi nascosti assenti).");
  }

  // 3. credenziali
  res = await request(`${SSO_BASE}/auth/sso/login`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      origin: SSO_BASE,
      referer: loginUrl,
    },
    body: new URLSearchParams({
      ...hidden,
      prefill: "false",
      remember_me: "false",
      famiglia_customer_code: codiceScuola,
      username,
      password,
      login: "true",
    }).toString(),
  });
  next = res.headers.get("location");
  if (!next) {
    throw new ArgoError("Credenziali rifiutate dal portale Argo (nessun redirect).");
  }

  // 4. catena login -> consent -> authorize -> callback?code=...
  let code = null;
  for (let step = 0; step < 8 && next && !code; step++) {
    const url = absolute(next);
    res = await request(url);
    const body = await res.text();
    code = new URL(url, SSO_BASE).searchParams.get("code");
    if (code) break;
    next = res.headers.get("location");
    if (!next) {
      // pagina di consenso con form da confermare
      const fields = Object.fromEntries(
        [...body.matchAll(/name="([^"]+)"\s+value="([^"]*)"/g)].map((m) => [m[1], m[2]]),
      );
      if (!fields.challenge) {
        throw new ArgoError("Flusso SSO interrotto: pagina inattesa dopo il login.");
      }
      res = await request(url, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          origin: SSO_BASE,
          referer: url,
        },
        body: new URLSearchParams({ ...fields, submit: "true" }).toString(),
      });
      next = res.headers.get("location");
    }
  }
  if (!code) throw new ArgoError("Autorizzazione OIDC non completata (nessun code).");

  // 5. code -> access token
  res = await request("https://auth.portaleargo.it/oauth2/token", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      origin: SSO_BASE,
      referer: `${SSO_BASE}/`,
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      redirect_uri: REDIRECT_URI,
      code,
      code_verifier: verifier,
      client_id: CLIENT_ID,
    }).toString(),
  });
  const token = await res.json().catch(() => null);
  if (!token?.access_token) {
    throw new ArgoError(
      `Scambio del code fallito (HTTP ${res.status}): ${token?.error ?? "risposta non valida"}`,
    );
  }

  // 6. access token -> x-auth-token + codice ministeriale
  res = await fetch(`${API_BASE}/login`, {
    method: "POST",
    headers: apiHeaders(token.access_token, null, clientVersion),
    body: "{}",
    signal: AbortSignal.timeout(30_000),
  });
  const loginJson = await res.json().catch(() => null);
  const profilo = loginJson?.data?.[0];
  if (!res.ok || !profilo?.token) {
    throw new ArgoError(`Login API fallito (HTTP ${res.status}): profilo non disponibile.`);
  }

  return {
    accessToken: token.access_token,
    authToken: profilo.token,
    codMin: profilo.codMin,
    clientVersion,
    expiresAt:
      Date.now() + Math.max(300, Number(token.expires_in) || 3600) * 1000 - EXPIRY_MARGIN_MS,
  };
}

function apiHeaders(accessToken, session, clientVersion = session?.clientVersion) {
  const headers = {
    authorization: `Bearer ${accessToken}`,
    "content-type": "application/json",
    "argo-client-version": clientVersion || DEFAULT_CLIENT_VERSION,
    "os-type": "WEB",
    origin: SSO_BASE,
    referer: `${SSO_BASE}/`,
    "user-agent": UA,
  };
  if (session) {
    headers["x-auth-token"] = session.authToken;
    headers["x-cod-min"] = session.codMin;
  }
  return headers;
}

/**
 * Sessione di lavoro: login lazy, un solo login in parallelo, rinnovo su 401.
 * `credentials`: { codiceScuola, username, password, clientVersion? } da loadConfig().
 */
export function createClient(credentials) {
  let session = null;
  let pending = null;
  let dashboardCache = null;
  let dashboardAt = 0;
  let profiloCache = null;
  let profiloAt = 0;

  const isValid = (s) => s && s.expiresAt > Date.now();

  /** Un solo login in parallelo, anche con richieste concorrenti. */
  function getSession(force = false) {
    if (!force && isValid(session)) return Promise.resolve(session);
    if (!pending) {
      pending = login(credentials)
        .then((fresh) => (session = fresh))
        .finally(() => {
          pending = null;
        });
    }
    return pending;
  }

  async function call(path, body, { retried = false } = {}) {
    const s = await getSession();
    const res = await fetch(API_BASE + path, {
      method: body === undefined ? "GET" : "POST",
      headers: apiHeaders(s.accessToken, s),
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });
    if (res.status === 401 && !retried) {
      session = null;
      await getSession(true);
      return call(path, body, { retried: true });
    }
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      throw new ArgoError(`Risposta non JSON da ${path} (HTTP ${res.status}).`, res.status);
    }
    if (!res.ok || json?.success === false) {
      const msg = json?.message ?? json?.detail ?? json?.status ?? `HTTP ${res.status}`;
      throw new ArgoError(`${path}: ${String(msg).slice(0, 300)}`, res.status);
    }
    return json;
  }

  return {
    call,
    /** Richiesta grezza (per download binari), con rinnovo del token una volta. */
    async raw(path, body, retried = false) {
      const s = await getSession();
      const res = await fetch(API_BASE + path, {
        method: "POST",
        headers: apiHeaders(s.accessToken, s),
        body: JSON.stringify(body ?? {}),
        signal: AbortSignal.timeout(60_000),
      });
      if (res.status === 401 && !retried) {
        session = null;
        await getSession(true);
        return this.raw(path, body, true);
      }
      return res;
    },
    /** Payload della dashboard: contiene registro, promemoria, voti, bacheca, note, assenze, docenti. */
    async dashboard({ force = false } = {}) {
      if (!force && dashboardCache && Date.now() - dashboardAt < DASHBOARD_TTL_MS) {
        return dashboardCache;
      }
      // dati dall'inizio dell'anno scolastico in corso: prima la data era fissa
      // (2026-09-01) e dal settembre successivo avrebbe mescolato due anni
      const json = await call("/dashboard/dashboard", {
        dataultimoaggiornamento: `${inizioAnnoScolastico()} 00:00:00`,
        opzioni: null,
      });
      const dati = json?.data?.dati?.[0];
      if (!dati) throw new ArgoError("Dashboard senza dati: profilo non associato a un alunno?");
      dashboardCache = dati;
      dashboardAt = Date.now();
      return dati;
    },
    invalidate() {
      dashboardCache = null;
      dashboardAt = 0;
    },
    async profilo({ force = false } = {}) {
      if (!force && profiloCache && Date.now() - profiloAt < DASHBOARD_TTL_MS) return profiloCache;
      const json = await call("/profilo");
      profiloCache = json.data;
      profiloAt = Date.now();
      return profiloCache;
    },
  };
}
