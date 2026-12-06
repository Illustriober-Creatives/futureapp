import type { FastifyReply, FastifyRequest } from "fastify";
import jwt from "jsonwebtoken";
import { config } from "./config.js";

export const COOKIE = "listi_token";
const MAX_AGE_S = 60 * 60 * 24 * 30;

declare module "fastify" {
  interface FastifyRequest {
    userId: string;
  }
}

export function setSession(reply: FastifyReply, userId: string) {
  const token = jwt.sign({ sub: userId }, config.jwtSecret, { expiresIn: MAX_AGE_S });
  reply.setCookie(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: config.secureCookies,
    path: "/",
    maxAge: MAX_AGE_S,
  });
}

export function clearSession(reply: FastifyReply) {
  reply.clearCookie(COOKIE, { path: "/" });
}

export async function requireUser(req: FastifyRequest, reply: FastifyReply) {
  const token = req.cookies[COOKIE];
  if (!token) return reply.code(401).send({ error: "Not signed in" });
  try {
    const p = jwt.verify(token, config.jwtSecret) as { sub: string };
    req.userId = p.sub;
  } catch {
    return reply.code(401).send({ error: "Session expired" });
  }
}
