// ================ خطأ مخصص (AppError) ================
// بنرميه لما نعرف نوع الخطأ: new AppError(401, "رسالة", "CODE").
// الـ errorHandler بيحوّله لرد JSON بالحالة والكود.

class AppError extends Error {
  constructor(status, message, code = "REQUEST_FAILED", options) {
    super(message, options);
    this.status = status;
    this.code = code;
  }
}
module.exports = AppError;
