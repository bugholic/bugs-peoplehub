import { createAuthClient } from "better-auth/react";
import { organizationClient } from "better-auth/client/plugins";
import { oauthProviderClient } from "@better-auth/oauth-provider/client";

/** Browser client for /api/auth. oauthProviderClient resumes an MCP client's authorization after sign-in. */
export const authClient = createAuthClient({ plugins: [organizationClient(), oauthProviderClient()] });

/** Message of a Better Auth client error. */
export const authError = (error: { message?: string; statusText?: string } | null | undefined) =>
  error?.message || error?.statusText || "Something went wrong";

export async function signOut() {
  await authClient.signOut();
  // Full load: drops every client cache that belonged to the signed-out user.
  window.location.assign("/sign-in");
}
