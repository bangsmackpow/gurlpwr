export class ApiError extends Error {
	readonly status: number;

	constructor(message: string, status = 502) {
		super(message);
		this.name = "ApiError";
		this.status = status;
	}
}

export class UpstreamError extends ApiError {
	constructor(message: string, status = 502) {
		super(message, status);
		this.name = "UpstreamError";
	}
}

export class BadRequestError extends ApiError {
	constructor(message: string) {
		super(message, 400);
		this.name = "BadRequestError";
	}
}

export function errorMessage(error: unknown): string {
	if (error instanceof Error) return error.message;
	return String(error);
}
