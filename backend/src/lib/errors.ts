export class AppError extends Error {
  constructor(
    public status: number,
    message: string,
    public code: string = "ERROR",
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const Errors = {
  notFound: (entity: string) => new AppError(404, `${entity} could not be found`, `${entity.toUpperCase()}_NOT_FOUND`),
  badRequest: (message: string, code = "BAD_REQUEST") => new AppError(400, message, code),
  forbidden: (message = "You do not have permission to perform this action") =>
    new AppError(403, message, "FORBIDDEN"),
  unauthorized: (message = "Authentication required") => new AppError(401, message, "UNAUTHORIZED"),
  conflict: (message: string, code = "CONFLICT") => new AppError(409, message, code),
  unprocessable: (message: string, code = "UNPROCESSABLE") => new AppError(422, message, code),
};
