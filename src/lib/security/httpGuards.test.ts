import assert from "node:assert/strict";
import test from "node:test";
import {
  assertSafePublicHttpUrl,
  isObviouslyUnsafeUrl,
  isPrivateOrReservedIp,
  resolveSafeRenderBaseUrl,
  verifyMutationRequest,
} from "./httpGuards";

test("isPrivateOrReservedIp blocks loopback, RFC1918, metadata, and IPv4-mapped IPv6", () => {
  for (const ip of [
    "127.0.0.1",
    "127.0.1.1",
    "10.0.0.1",
    "172.16.0.1",
    "192.168.1.10",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "::1",
    "fc00::1",
    "fe80::1",
    "::ffff:127.0.0.1",
    "::ffff:169.254.169.254",
  ]) {
    assert.equal(isPrivateOrReservedIp(ip), true, `Expected ${ip} to be blocked`);
  }

  for (const ip of ["8.8.8.8", "1.1.1.1", "93.184.216.34", "2606:2800:220:1:248:1893:25c8:1946"]) {
    assert.equal(isPrivateOrReservedIp(ip), false, `Expected ${ip} to be allowed`);
  }
});

test("isObviouslyUnsafeUrl rejects file://, localhost, private IPs, obfuscated decimal IPs, and credentials", async () => {
  const blocked = [
    "file:///etc/passwd",
    "javascript:alert(1)",
    "http://localhost:3000/api/projects",
    "http://127.0.0.1:3000/",
    "http://169.254.169.254/latest/meta-data/",
    "http://[::1]:3000/",
    "http://192.168.0.1/",
    "http://2130706433/",
    "http://0x7f000001/",
    "https://user:pass@example.com/",
    "http://metadata.google.internal/",
  ];

  for (const u of blocked) {
    assert.equal(isObviouslyUnsafeUrl(u), true, `Expected ${u} to be rejected`);
    await assert.rejects(() => assertSafePublicHttpUrl(u));
  }

  assert.equal(isObviouslyUnsafeUrl("https://www.lemonde.fr/article"), false);
});

test("verifyMutationRequest blocks cross-site requests and non-JSON simple POSTs", () => {
  const crossSite = new Request("http://localhost:3000/api/projects", {
    method: "POST",
    headers: {
      host: "localhost:3000",
      "sec-fetch-site": "cross-site",
      "content-type": "application/json",
    },
  });
  assert.equal(verifyMutationRequest(crossSite, { requireJson: true })?.status, 403);

  const evilOrigin = new Request("http://localhost:3000/api/projects", {
    method: "POST",
    headers: {
      host: "localhost:3000",
      origin: "https://evil.example",
      "content-type": "application/json",
    },
  });
  assert.equal(verifyMutationRequest(evilOrigin, { requireJson: true })?.status, 403);

  const simpleForm = new Request("http://localhost:3000/api/projects", {
    method: "POST",
    headers: {
      host: "localhost:3000",
      origin: "http://localhost:3000",
      "content-type": "text/plain",
    },
  });
  assert.equal(verifyMutationRequest(simpleForm, { requireJson: true })?.status, 415);

  const valid = new Request("http://localhost:3000/api/projects", {
    method: "POST",
    headers: {
      host: "localhost:3000",
      origin: "http://localhost:3000",
      "sec-fetch-site": "same-origin",
      "content-type": "application/json",
    },
  });
  assert.equal(verifyMutationRequest(valid, { requireJson: true }), null);
});

test("resolveSafeRenderBaseUrl refuses arbitrary external Host headers", () => {
  const prev = process.env.VOXCUT_BASE_URL;
  delete process.env.VOXCUT_BASE_URL;
  try {
    const spoofed = new Request("https://attacker.example/api/projects/p1/render");
    assert.equal(resolveSafeRenderBaseUrl(spoofed), "http://127.0.0.1:3000");

    const local = new Request("http://localhost:3000/api/projects/p1/render");
    assert.equal(resolveSafeRenderBaseUrl(local), "http://localhost:3000");
  } finally {
    if (prev !== undefined) process.env.VOXCUT_BASE_URL = prev;
  }
});
