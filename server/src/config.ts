const need = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`Missing required environment variable ${k}`);
  return v;
};

const secret = need("JWT_SECRET");
if (secret.length < 32 || secret === "CHANGE_ME") {
  throw new Error("JWT_SECRET must be a random string of at least 32 characters");
}

export const config = {
  jwtSecret: secret,
  port: Number(process.env.PORT ?? 4100),
  uploadDir: process.env.UPLOAD_DIR ?? "./uploads",
  publicUrl: process.env.PUBLIC_URL ?? "http://127.0.0.1:4100",
  authRateLimit: Number(process.env.AUTH_RATE_LIMIT ?? 10),
  secureCookies: (process.env.PUBLIC_URL ?? "").startsWith("https://"),
};
