import React, { useEffect, useRef, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';
import * as ImagePicker from 'expo-image-picker';
import { Button } from './components';
import { productStyles as p } from './product-ui';
import { styles as s } from './styles';

const moduleName = 'WorkoutNative';
const CameraView = Platform.OS === 'android' && requireOptionalNativeModule(moduleName)
  ? requireNativeViewManager(moduleName) : null;
export const cameraSupported = Boolean(CameraView);
const issues = {
  VIEW: 'Giữ toàn thân trong khung hình và đặt máy đúng góc.',
  READY: 'Về tư thế bắt đầu và giữ yên.',
  RANGE: 'Thực hiện đủ biên độ động tác.',
  ALIGNMENT: 'Điều chỉnh tư thế theo bài minh họa.',
  VISIBILITY: 'Cải thiện ánh sáng để camera thấy rõ tư thế.',
};

export function WorkoutCamera({ step, onResult, onFallback }) {
  const [granted, setGranted] = useState(null);
  const [status, setStatus] = useState(null);
  const latest = useRef(null);
  const complete = useRef(false);
  useEffect(() => {
    let active = true;
    ImagePicker.requestCameraPermissionsAsync().then((permission) => {
      if (active) setGranted(permission.granted);
    }).catch(() => { if (active) setGranted(false); });
    return () => { active = false; };
  }, []);
  function finish() {
    if (complete.current || !latest.current?.analysis.count) return;
    complete.current = true;
    const { analysis, elapsed, value } = latest.current;
    onResult({ analysis, seconds: step.snapshot.measurement === 'SECONDS' ? analysis.count : elapsed, value });
  }
  return <View style={s.form}>
    <Text style={s.muted}>Đặt máy {step.snapshot.cameraAngle === 'FRONT' ? 'chính diện' : 'ngang bên hông'} để thấy toàn thân.</Text>
    {CameraView && granted && <CameraView style={p.image} step={JSON.stringify(step)}
      onObservation={({ nativeEvent }) => {
        if (complete.current) return;
        const next = JSON.parse(nativeEvent.status);
        const analysis = JSON.parse(nativeEvent.analysis);
        latest.current = { analysis, elapsed: nativeEvent.elapsed, value: next.value };
        setStatus(next);
        if (next.complete) finish();
      }} onCaptureError={({ nativeEvent }) => onFallback(nativeEvent.message)} />}
    {granted === null && <Text style={s.muted}>Đang kiểm tra quyền camera…</Text>}
    {!CameraView && <Text style={s.muted}>Thiết bị này chưa có bộ phân tích camera.</Text>}
    {granted === false && <Text style={s.muted}>Camera chưa được cấp quyền.</Text>}
    {status && <>
      <Text style={s.sectionTitle}>{status.running ? status.value + '/' + step.target : status.ready ?? 'Chờ tư thế'}</Text>
      {status.issue && <Text style={s.muted}>{issues[status.issue]}</Text>}
      {status.stalled && <Text style={s.muted}>Chưa ghi nhận thêm động tác. Có thể kết thúc hiệp và kiểm tra kết quả.</Text>}
    </>}
    <View style={s.actions}>
      <Button disabled={!status?.running || !latest.current?.analysis.count} onPress={finish}>Kiểm tra kết quả AI</Button>
      <Button kind="secondary" onPress={() => onFallback()}>Tập thông thường</Button>
    </View>
  </View>;
}
