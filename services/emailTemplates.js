// ================ شكل رسائل الإيميل ================
// قالب إيميل كود التفعيل/الاستعادة (إنجليزي + عربي)، ومحمي من حقن HTML في الاسم.

// بيمنع أي كود HTML خبيث في اسم المستخدم.
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// نصوص الإيميل حسب الغرض: verify للتفعيل، reset لاستعادة الباسورد.
const copy = {
  verify: { subject: "Vehicle Finder - Your verification code", ar: "رمز تفعيل حسابك", en: "Your account verification code" },
  reset: { subject: "Vehicle Finder - Your password reset code", ar: "رمز إعادة تعيين كلمة المرور", en: "Your password reset code" },
};
// بيبني الإيميل (موضوع + نص + HTML) من الاسم والكود والمدة.
function otpEmail({ name, code, minutes, purpose }) {
  const text = copy[purpose] || copy.verify;
  const safeName = escapeHtml(name || "");
  return {
    subject: text.subject,
    text: `Vehicle Finder\n\n${text.en}: ${code}\nThis code expires in ${minutes} minutes. If you did not request it, ignore this email.\n\n${text.ar}: ${code}\nينتهي الرمز خلال ${minutes} دقائق. إذا لم تطلبه فتجاهل هذه الرسالة.`,
    html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;border:1px solid #e5e7eb;border-radius:12px">
<h2 style="margin:0 0 8px">Vehicle Finder</h2>
<p style="margin:0 0 16px;color:#374151">Hello ${safeName},<br>${text.en}:</p>
<p style="font-size:34px;letter-spacing:8px;font-weight:700;text-align:center;background:#f3f4f6;border-radius:8px;padding:12px;margin:0 0 16px">${escapeHtml(code)}</p>
<p style="margin:0 0 16px;color:#374151">This code expires in ${minutes} minutes. If you did not request it, ignore this email.</p>
<hr style="border:none;border-top:1px solid #e5e7eb;margin:16px 0">
<p dir="rtl" style="margin:0;color:#374151">${text.ar}: <b>${escapeHtml(code)}</b><br>ينتهي الرمز خلال ${minutes} دقائق. إذا لم تطلبه فتجاهل هذه الرسالة.</p>
</div>`,
  };
}
module.exports = { otpEmail };
