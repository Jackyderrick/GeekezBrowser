export class ServiceError extends Error {
  constructor(status, error, message) {
    super(message)
    this.status = status
    this.error = error
  }
}

export function fail(status, error, message) {
  throw new ServiceError(status, error, message)
}
