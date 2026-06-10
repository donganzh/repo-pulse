export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly title: string,
    detail?: string,
  ) {
    super(detail ?? title);
    this.name = "AppError";
  }
}

export interface Problem {
  title: string;
  status: number;
  detail?: string;
}

export function toProblem(err: unknown): Problem {
  if (err instanceof AppError) {
    return { title: err.title, status: err.status, detail: err.message };
  }
  // Unexpected errors: never leak internals to the client.
  return { title: "Internal Server Error", status: 500 };
}
