export function observePush() {
  return () => {};
}

export async function getDevicePushToken() {
  throw new Error('Đăng ký push chỉ có trên ứng dụng Android và iOS.');
}
