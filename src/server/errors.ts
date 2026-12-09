import { ZodError } from "zod";

/** Errors that carry an HTTP status and a message that is safe to show the user. */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string
  ) {
    super(message);
  }
}

export class ConfigError extends HttpError {
  constructor(message: string) {
    super(503, message, "not_configured");
  }
}

export function errorResponse(error: unknown): Response {
  if (error instanceof ZodError) {
    const detail = error.issues
      .slice(0, 3)
      .map((i) => `${i.path.join(".") || "body"}: ${i.message}`)
      .join("; ");
    return Response.json({ error: `Invalid request. ${detail}`, code: "invalid" }, { status: 400 });
  }
  if (error instanceof SyntaxError) {
    return Response.json({ error: "Invalid JSON body.", code: "invalid" }, { status: 400 });
  }
  if (error instanceof HttpError) {
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  }
  console.error(error);
  return Response.json({ error: "Something went wrong on our side." }, { status: 500 });
}

/** Wrap a route handler so thrown errors become JSON responses. */
export function route<Args extends unknown[]>(fn: (...args: Args) => Promise<Response>) {
  return async (...args: Args): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (error) {
      return errorResponse(error);
    }
  };
}
