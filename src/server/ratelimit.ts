import { HttpError } from "./auth";

/**
 * In-memory sliding-window limiter for bursts (per server instance). The
 * durable limits (renders per hour, active renders) are enforced against the
 * database in the route handlers, so they hold across instances.
 */
const buckets = new Map<string, number[]>();

export function rateLimit(key: string, max: number, windowMs: number) {
  const t = Date.now();
  const arr = (buckets.get(key) ?? []).filter((x) => t - x < windowMs);
  if (arr.length >= max) {
    const wait = Math.ceil((windowMs - (t - arr[0])) / 1000);
    throw new HttpError(429, `You're doing that too quickly. Try again in ${wait}s.`, "rate_limited");
  }
  arr.push(t);
  buckets.set(key, arr);
}
