import { Prisma } from "@/generated/prisma/client";
import { dbUnscoped } from "./prisma";

/**
 * Optional string[] fields of the OAuth provider, stored as Json? columns because the provider
 * treats null (unrestricted) differently from [], which a Prisma list column can't express.
 */
const NULLABLE_LISTS = new Set([
  "scopes",
  "clientCredentialsScopes",
  "contacts",
  "postLogoutRedirectUris",
  "grantTypes",
  "responseTypes",
  "allowedScopes",
  "resources",
  "requestedUserInfoClaims",
]);
const OAUTH_MODELS = new Set(["OauthClient", "OauthResource", "OauthRefreshToken", "OauthAccessToken", "OauthConsent"]);

/** The client Better Auth writes through: Prisma refuses a literal null on a Json column. */
export const authDb = dbUnscoped.$extends({
  query: {
    $allModels: {
      async $allOperations({ model, args, query }) {
        const { data } = args as { data?: Record<string, unknown> };
        if (data && OAUTH_MODELS.has(model)) {
          for (const key of Object.keys(data)) if (data[key] === null && NULLABLE_LISTS.has(key)) data[key] = Prisma.DbNull;
        }
        return query(args);
      },
    },
  },
});
