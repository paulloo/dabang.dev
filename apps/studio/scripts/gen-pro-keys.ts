// Usage: bun run pro:keys <kid>   e.g. pro-test-1 / pro-prod-1
// Prints the private JWK (-> `wrangler secret put PRO_SIGNING_JWK`) and the
// public JWKS (-> VITE_PRO_PUBLIC_JWKS). Generate one pair per environment.
export {}; // Makes this a module so top-level await is allowed.
const kid = process.argv[2];
if (!kid) {
  console.error("Usage: bun run pro:keys <kid>");
  process.exit(1);
}

const pair = (await crypto.subtle.generateKey(
  { name: "ECDSA", namedCurve: "P-256" },
  true,
  ["sign", "verify"],
)) as CryptoKeyPair;
const privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
const publicJwk = await crypto.subtle.exportKey("jwk", pair.publicKey);

console.log("PRO_SIGNING_KID=" + kid);
console.log("PRO_SIGNING_JWK=" + JSON.stringify(privateJwk));
console.log(
  "VITE_PRO_PUBLIC_JWKS=" +
    JSON.stringify({ keys: [{ kty: publicJwk.kty, crv: publicJwk.crv, x: publicJwk.x, y: publicJwk.y, kid }] }),
);
