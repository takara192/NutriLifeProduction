import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { notificationFromUrl, notificationId } from './notification-links';

function idFromPush(notification) {
  const data = notification.request.content.data;
  return notificationId(data?.notification_id) ?? notificationFromUrl(data?.url);
}

Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const show = Boolean(idFromPush(notification));
    return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: false, shouldSetBadge: false };
  },
});

export async function getDevicePushToken() {
  const projectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
  if (!projectId) throw new Error('Bản cài đặt này chưa được cấu hình Expo Push.');
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Lịch nhắc NutriMate',
      importance: Notifications.AndroidImportance.HIGH,
    });
  }
  let permission = await Notifications.getPermissionsAsync();
  if (!permission.granted && permission.ios?.status !== Notifications.IosAuthorizationStatus.PROVISIONAL) {
    permission = await Notifications.requestPermissionsAsync();
  }
  if (!permission.granted && permission.ios?.status !== Notifications.IosAuthorizationStatus.PROVISIONAL) {
    throw new Error('Hãy cho phép NutriMate gửi thông báo trong cài đặt thiết bị.');
  }
  return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
}

export function observePush(onOpen, onReceive) {
  let mounted = true;
  let lastHandled;
  function handle(response) {
    if (!mounted || !response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const id = idFromPush(response.notification);
    const key = id;
    if (!id || key === lastHandled) return;
    lastHandled = key;
    onOpen(id);
    Notifications.clearLastNotificationResponseAsync().catch(() => {});
  }

  const response = Notifications.addNotificationResponseReceivedListener(handle);
  const received = Notifications.addNotificationReceivedListener((notification) => {
    if (idFromPush(notification)) onReceive();
  });
  Notifications.getLastNotificationResponseAsync().then((initial) => {
    if (lastHandled === undefined) handle(initial);
  }).catch(() => {});
  return () => {
    mounted = false;
    response.remove();
    received.remove();
  };
}
