import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

// Public Blob overwrites can take 60 seconds to propagate. Read the same
// canonical path as the site, without uploading again on a stale response.
const delays = [0, 3, 7, 10, 15, 15, 15, 15];

export async function verifyPublication(url, payload, runId, {
  request = fetch, wait = sleep, warn = console.warn,
} = {}) {
  let detail;
  for (const [index, seconds] of delays.entries()) {
    if (seconds) await wait(seconds * 1000);
    try {
      const response = await request(url, {
        cache: "no-store",
        headers: { "Cache-Control": "no-cache" },
        signal: AbortSignal.timeout(10_000),
        redirect: "error",
      });
      detail = `HTTP ${response.status}`;
      if (response.status === 200) {
        const body = Buffer.from(await response.arrayBuffer());
        const hash = createHash("sha256").update(body).digest("hex");
        if (hash === payload.sha256) return;
        let observed = "unknown";
        try {
          const id = JSON.parse(body.toString("utf8"))?.publication_run_id;
          if (typeof id === "string" && /^[a-zA-Z0-9-]{1,80}$/.test(id)) observed = id;
        } catch {
          observed = "invalid-json";
        }
        detail += `, observed run=${observed}, SHA-256=${hash}`;
      } else {
        await response.body?.cancel();
      }
    } catch (error) {
      detail = `read failed (${error.name})`;
    }
    warn(`${payload.pathname} read ${index + 1}/${delays.length}, expected run=${runId}: ${detail}`);
  }
  throw new Error(`Failed verification for ${payload.pathname}, expected SHA-256=${payload.sha256}: ${detail}`);
}
