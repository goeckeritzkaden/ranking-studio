import { NextResponse } from "next/server";
import { HttpError } from "./auth";

/** Wrap a route handler: converts thrown HttpErrors into JSON responses. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
      if (e instanceof Error && e.message === "not_found") return NextResponse.json({ error: "Not found." }, { status: 404 });
      if (e instanceof Error && e.message === "forbidden") return NextResponse.json({ error: "You do not have access to this item." }, { status: 403 });
      console.error(e);
      return NextResponse.json({ error: "Something went wrong on our side. Please try again." }, { status: 500 });
    }
  };
}

export const json = (data: unknown, init?: ResponseInit) => NextResponse.json(data, init);
