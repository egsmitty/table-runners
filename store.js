// Where trophy cabinets are kept. A store knows two things: get(code) and put(code, data, rev).
// `rev` is the number of the version that was read: put() only succeeds if nobody has saved since, so two
// tables can never overwrite each other. Use rev 0 for a new cabinet.
import { readFile, rename, writeFile } from 'node:fs/promises';
import { neon, neonConfig } from '@neondatabase/serverless';

export function memoryStore(kept = new Map()) {
  return {
    async get(code) {
      return structuredClone(kept.get(code) ?? null);
    },
    async put(code, data, rev) {
      if ((kept.get(code)?.rev ?? 0) !== rev) return false;
      kept.set(code, structuredClone({ data, rev: rev + 1 }));
      return true;
    },
  };
}

// For development: everything in one JSON file. One thing at a time, or two saves could mix.
export function fileStore(path) {
  let last = Promise.resolve();
  const read = async () => {
    try {
      return new Map(Object.entries(JSON.parse(await readFile(path, 'utf8'))));
    } catch (err) {
      if (err.code === 'ENOENT') return new Map();
      throw err;
    }
  };
  const inTurn = (fn) => {
    const mine = last.then(fn);
    last = mine.catch(() => {});
    return mine;
  };
  return {
    get: (code) => inTurn(async () => memoryStore(await read()).get(code)),
    put: (code, data, rev) => inTurn(async () => {
      const kept = await read();
      if (!(await memoryStore(kept).put(code, data, rev))) return false;
      await writeFile(`${path}.new`, JSON.stringify(Object.fromEntries(kept)));
      await rename(`${path}.new`, path); // never leaves half a file behind
      return true;
    }),
  };
}

// Neon: free Postgres that is asked over HTTPS, so there is no connection to keep open while everything sleeps.
export function neonStore(url, wait = 10_000) {
  const { hostname, port } = new URL(url);
  // A stand-in for tests listens on this computer. The real address is worked out by Neon's own driver.
  if (hostname === 'localhost') neonConfig.fetchEndpoint = `http://localhost:${port}/sql`;
  const sql = neon(url);
  const ask = (text, values = []) => sql.query(text, values, { fetchOptions: { signal: AbortSignal.timeout(wait) } });
  let table;
  // Made on first use. If that fails, the next question tries again.
  const ready = () => (table ??= ask('CREATE TABLE IF NOT EXISTS cabinets (code text PRIMARY KEY, rev integer NOT NULL, data jsonb NOT NULL, saved_at timestamptz NOT NULL DEFAULT now())').catch((err) => {
    table = null;
    throw err;
  }));
  return {
    async get(code) {
      await ready();
      const [row] = await ask('SELECT rev, data FROM cabinets WHERE code = $1', [code]);
      return row ? { rev: row.rev, data: row.data } : null;
    },
    async put(code, data, rev) {
      await ready();
      const rows = rev
        ? await ask('UPDATE cabinets SET data = $2::jsonb, rev = rev + 1, saved_at = now() WHERE code = $1 AND rev = $3 RETURNING rev', [code, JSON.stringify(data), rev])
        : await ask('INSERT INTO cabinets (code, rev, data) VALUES ($1, 1, $2::jsonb) ON CONFLICT DO NOTHING RETURNING rev', [code, JSON.stringify(data)]);
      return rows.length === 1;
    },
  };
}

// Database errors can quote the address, and the password is in there.
export const safeText = (err) => String(err?.message ?? err).replace(/postgres(ql)?:\/\/\S+/gi, '(database address)').slice(0, 300);

// One variable decides: CABINET_DB. Without it there are no cabinets, and nothing pretends otherwise.
export function openStore(env = process.env, log = console.log) {
  const value = env.CABINET_DB?.trim();
  if (!value) return null;
  const url = value.match(/postgres(?:ql)?:\/\/[^\s'"]+/)?.[0]; // also when the whole psql command was pasted
  try {
    if (url) return neonStore(url);
    if (value.startsWith('file:') && !env.RENDER) return fileStore(value.slice(5));
  } catch { /* said below, without the address in it */ }
  log(env.RENDER && value.startsWith('file:') ? 'Trophy cabinet is off: files do not survive on Render, so CABINET_DB must be a database address.' : 'Trophy cabinet is off: CABINET_DB is not an address that starts with postgresql://');
  return null;
}
