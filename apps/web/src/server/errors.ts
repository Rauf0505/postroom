/** HTTP errors thrown by server services and mapped to JSON by the route wrapper. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export class BadRequestError extends ApiError {
  constructor(message: string | string[]) {
    super(400, Array.isArray(message) ? message.join(' ') : message, message);
  }
}

export class UnauthorizedError extends ApiError {
  constructor(message = 'Sign in required.') {
    super(401, message);
  }
}

export class ForbiddenError extends ApiError {
  constructor(message = 'You do not have permission to do that.') {
    super(403, message);
  }
}

export class NotFoundError extends ApiError {
  constructor(message = 'Not found.') {
    super(404, message);
  }
}

export class ConflictError extends ApiError {
  constructor(message: string) {
    super(409, message);
  }
}

export class TooManyRequestsError extends ApiError {
  constructor(message = 'Too many requests. Try again later.') {
    super(429, message);
  }
}

export class ServiceUnavailableError extends ApiError {
  constructor(message = 'This service is not configured.') {
    super(503, message);
  }
}
