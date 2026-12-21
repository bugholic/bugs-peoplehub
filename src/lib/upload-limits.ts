/**
 * Upload size limits, shared by the API routes and the client components (no server imports here).
 *
 * Vercel rejects any function request body over 4.5 MB with a plain-text 413 before our handler
 * runs, and the multipart envelope adds a little on top of the file, so no limit may go above 4 MB.
 */
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
export const MAX_BANNER_BYTES = 4 * 1024 * 1024;
export const MAX_POLICY_BYTES = 4 * 1024 * 1024;

export const formatBytes = (n: number) =>
  n >= 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(1).replace(/\.0$/, "")} MB` : `${Math.ceil(n / 1024)} KB`;
