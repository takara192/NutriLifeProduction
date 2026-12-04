export class ApiError extends Error {
  constructor(status, code, message, fields = {}) {
    super(message);
    Object.assign(this, { status, code, fields });
  }
}
export const invalid = (path, message) =>
  new ApiError(422, "VALIDATION_ERROR", "Vui lòng kiểm tra dữ liệu đã nhập.", {
    [path]: message,
  });
