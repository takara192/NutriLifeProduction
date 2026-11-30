export interface FieldIssue {
  field: string;
  code: string;
  message: string;
}

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly errors?: readonly FieldIssue[];
  readonly currentRevision?: number;

  constructor(status: number, code: string, message: string, details?: {
    errors?: readonly FieldIssue[];
    currentRevision?: number;
  }) {
    super(message);
    this.status = status;
    this.code = code;
    this.errors = details?.errors;
    this.currentRevision = details?.currentRevision;
  }
}

export function unauthorized(): HttpError {
  return new HttpError(401, "UNAUTHENTICATED", "Vui lòng đăng nhập để tiếp tục.");
}

export function notFound(): HttpError {
  return new HttpError(404, "NOT_FOUND", "Không tìm thấy tài nguyên.");
}
