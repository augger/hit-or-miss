/**
 * Tiny Upstash Redis REST client (no packages). Configured by the env vars
 * UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN (Render > Environment).
 */
const URL_ = process.env.UPSTASH_REDIS_REST_URL?.replace(/\/$/, '').replace(/^"|"$/g, '');
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN?.replace(/^"|"$/g, '');

export const upstashOn = Boolean(URL_ && TOKEN);

type Cmd = (string | number)[];

async function post(path: string, body: unknown): Promise<unknown> {
  const res = await fetch(`${URL_}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`Upstash HTTP ${res.status}`);
  return res.json();
}

/** Run one command. Returns its result (or throws). */
export async function redis<T = unknown>(cmd: Cmd): Promise<T> {
  const data = (await post('', cmd)) as { result: T; error?: string };
  if (data.error) throw new Error(data.error);
  return data.result;
}

/** Run many commands in one round trip. Returns each result in order. */
export async function pipeline(cmds: Cmd[]): Promise<unknown[]> {
  if (cmds.length === 0) return [];
  const data = (await post('/pipeline', cmds)) as { result?: unknown; error?: string }[];
  return data.map((d) => {
    if (d.error) throw new Error(d.error);
    return d.result;
  });
}
