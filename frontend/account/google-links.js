const messages = {
  gmail_required: 'Chỉ chấp nhận tài khoản Google có địa chỉ @gmail.com.',
  cancelled: 'Bạn đã hủy đăng nhập Google.',
  invalid_state: 'Yêu cầu Google đã hết hạn hoặc không khớp trình duyệt. Hãy bắt đầu lại.',
  verification_failed: 'Không thể xác minh tài khoản Google. Hãy thử lại.',
  link_required: 'Email này đã có tài khoản NutriMate. Đăng nhập bằng mật khẩu rồi liên kết Google trong Bảo mật trên web.',
  account_changed: 'Thông tin tài khoản vừa thay đổi. Hãy đăng nhập lại.',
  email_mismatch: 'Hãy chọn tài khoản Google có cùng email với tài khoản NutriMate đang đăng nhập.',
  already_linked: 'Tài khoản này đã liên kết với một tài khoản Google khác.',
};

export const googleError = (code) => messages[code] ?? 'Đăng nhập Google chưa hoàn tất. Hãy thử lại.';

export function googleNativeResult(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'nutrimate:' || parsed.hostname !== 'oauth' || parsed.pathname !== '/google') return null;
    const error = parsed.searchParams.get('error');
    if (error) return { error: googleError(error) };
    const code = parsed.searchParams.get('code');
    return code && /^[A-Za-z0-9_-]{40,128}$/.test(code) ? { code } : null;
  } catch { return null; }
}
