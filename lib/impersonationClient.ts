import { persistImpersonationSession } from "./impersonationSession";

export interface StartImpersonationResult {
  token: string;
  impersonationId: string;
  expiresAt: string;
  target: { staffId: string; fullName: string; email: string };
}

async function postFunction<T>(name: string, accessToken: string, body: unknown): Promise<T> {
  const baseUrl = process.env.NEXT_PUBLIC_FUNCTIONS_URL;
  if (!baseUrl) throw new Error("NEXT_PUBLIC_FUNCTIONS_URL is not set");
  const response = await fetch(`${baseUrl}/${name}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "request_failed");
  return data as T;
}

export async function startImpersonation(
  accessToken: string,
  input: { targetStaffId: string; reason: string },
): Promise<StartImpersonationResult> {
  const result = await postFunction<StartImpersonationResult>("start-impersonation", accessToken, input);
  if (!result.token || !result.impersonationId || !result.expiresAt) {
    throw new Error("request_failed");
  }
  persistImpersonationSession(result.token, result.expiresAt);
  return result;
}

export async function endImpersonation(
  accessToken: string,
  impersonationId: string,
): Promise<{ ended: boolean; impersonationId: string; endedAt: string }> {
  return postFunction("end-impersonation", accessToken, { impersonationId });
}
