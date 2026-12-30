import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { verifyPublication } from "../scripts/verify_sports_publication.mjs";

const url = "https://example.test/reports/sports_desks.json";
const body = JSON.stringify({ publication_run_id: "new", score: 21 });
const payload = { pathname: "reports/sports_desks.json",
  sha256: createHash("sha256").update(body).digest("hex") };

function simulate(read) {
  const state = { elapsed: 0, warnings: [], requests: [] };
  state.run = () => verifyPublication(url, payload, "new", {
    request: async (path, options) => {
      state.requests.push({ path, options });
      return read(state);
    },
    wait: async ms => { state.elapsed += ms; },
    warn: line => state.warnings.push(line),
  });
  return state;
}

test("fresh public body succeeds immediately", async () => {
  const s = simulate(() => new Response(body));
  await s.run();
  assert.equal(s.elapsed, 0);
  assert.equal(s.requests.length, 1);
  assert.equal(s.requests[0].path, url);
  assert.equal(s.requests[0].options.cache, "no-store");
});

test("an older HTTP 200 for a full minute clears without a second upload", async () => {
  const s = simulate(({ elapsed }) => new Response(elapsed <= 60000 ?
    '{"publication_run_id":"old"}' : body));
  await s.run();
  assert.ok(s.elapsed > 60000);
  assert.match(s.warnings[0], /observed run=old/);
});

test("transient read errors recover", async () => {
  const s = simulate(({ requests }) => {
    if (requests.length === 1) throw new DOMException("timeout", "TimeoutError");
    if (requests.length === 2) return new Response(null, { status: 503 });
    return new Response(body);
  });
  await s.run();
  assert.equal(s.requests.length, 3);
});

for (const [name, read] of [
  ["changed bytes with same run ID", () => new Response(body + " ")],
  ["old publication", () => new Response('{"publication_run_id":"old"}')],
  ["invalid JSON", () => new Response("<html>")],
  ["failed status with correct body", () => new Response(body, { status: 500 })],
]) {
  test("rejects " + name, async () => {
    const s = simulate(read);
    await assert.rejects(s.run(), /Failed verification/);
    assert.equal(s.elapsed, 80000);
  });
}
