// Camera screen: asks for camera permission, then reports each QR code it reads.
// While paused (a verdict card is open), codes in view are ignored.
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { C } from './theme';

interface Props { paused: boolean; onScanned: (data: string) => void; onBack: () => void; }

export function ScanScreen({ paused, onScanned, onBack }: Props) {
  const [permission, requestPermission] = useCameraPermissions();
  if (!permission) return <View style={s.center} />;
  if (!permission.granted) {
    return (
      <View style={s.center}>
        <Text style={s.text}>The camera is used only to read QR codes. Nothing is recorded or uploaded.</Text>
        <Pressable style={s.btn} onPress={requestPermission}><Text style={s.btnText}>Allow camera</Text></Pressable>
        <Pressable onPress={onBack}><Text style={s.link}>Back</Text></Pressable>
      </View>
    );
  }
  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <CameraView style={{ flex: 1 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={paused ? undefined : ({ data }) => onScanned(data)} />
      <View style={s.overlay} pointerEvents="none"><View style={s.frame} /><Text style={s.hint}>Point at a QR code</Text></View>
      <Pressable style={s.back} onPress={onBack}><Text style={s.btnText}>Done</Text></Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 },
  text: { color: C.text, textAlign: 'center', fontSize: 16 },
  btn: { backgroundColor: C.accent, borderRadius: 12, paddingVertical: 14, paddingHorizontal: 28 },
  btnText: { color: '#fff', fontWeight: '600', fontSize: 16 },
  link: { color: C.dim },
  overlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  frame: { width: 240, height: 240, borderWidth: 3, borderColor: '#fff', borderRadius: 20 },
  hint: { color: '#fff', marginTop: 16, fontSize: 16 },
  back: { position: 'absolute', bottom: 48, alignSelf: 'center', backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 999, paddingVertical: 12, paddingHorizontal: 32 },
});
