import { create, getNumericDate, verify } from "https://deno.land/x/djwt@v3.0.2/mod.ts";

export { getNumericDate };

async function staffSigningKey(usages: KeyUsage[]): Promise<CryptoKey> {
  const secret = Deno.env.get("STAFF_JWT_SECRET");
  if (!secret) throw new Error("STAFF_JWT_SECRET must be set");
  return await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    usages,
  );
}

export async function signStaffJwt(payload: Record<string, unknown>): Promise<string> {
  const key = await staffSigningKey(["sign"]);
  return await create({ alg: "HS256", typ: "JWT" }, payload, key);
}

export async function verifyStaffJwt(token: string): Promise<Record<string, unknown>> {
  const key = await staffSigningKey(["verify"]);
  const payload = await verify(token, key);
  return payload as Record<string, unknown>;
}
