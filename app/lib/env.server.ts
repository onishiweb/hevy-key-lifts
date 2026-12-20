// Read lazily so a missing variable fails the request that needs it,
// not the whole server at import time.
function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable ${name}`);
  return value;
}

export const env = {
  get hevyClientId() {
    return required("HEVY_CLIENT_ID");
  },
  get hevyClientSecret() {
    return required("HEVY_CLIENT_SECRET");
  },
  get hevyRedirectUri() {
    return required("HEVY_REDIRECT_URI");
  },
  get tokenEncryptionKey() {
    return required("TOKEN_ENCRYPTION_KEY");
  },
  get sessionSecret() {
    return required("SESSION_SECRET");
  },
  get isProduction() {
    return process.env.NODE_ENV === "production";
  },
};
