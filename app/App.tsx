import { useEffect, useRef, useState } from 'react';
import { Alert, Linking, Pressable, SafeAreaView, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as ImagePicker from 'expo-image-picker';
import * as Clipboard from 'expo-clipboard';
import { scanFromURLAsync } from 'expo-camera';
import { analyze, type Analysis } from './src/core/analyze';
import { addLog, getAutoOpen, getLog, setAutoOpen, type LogEntry } from './src/storage';
import { ScanScreen } from './src/ui/ScanScreen';
import { VerdictSheet } from './src/ui/VerdictSheet';
import { C } from './src/ui/theme';

export default function App() {
  const [screen, setScreen] = useState<'home' | 'scan'>('home');
  const [result, setResult] = useState<Analysis | null>(null);
  const [autoOpen, setAuto] = useState(false);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [pasted, setPasted] = useState('');
  // The camera keeps reporting the same code while it is in frame, so ignore a repeat of the
  // last code for 3 seconds after its verdict sheet closes.
  const lastScan = useRef<{ data: string; until: number }>({ data: '', until: 0 });

  useEffect(() => { getAutoOpen().then(setAuto); getLog().then(setLog); }, []);

  const record = async (a: Analysis, action: string) => {
    await addLog({ time: new Date().toISOString(), label: a.displayHost ?? a.kind, verdict: a.verdict, action });
    setLog(await getLog());
  };

  const check = async (data: string) => {
    const a = analyze(data);
    if (a.verdict === 'safe' && autoOpen && a.findings.length === 0 && a.openUrl) {
      await record(a, 'auto-opened');
      Linking.openURL(a.openUrl).catch(() => Alert.alert('Could not open', a.openUrl));
      return;
    }
    setResult(a);
  };

  const uploadImage = async () => {
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    if (picked.canceled || !picked.assets?.length) return;
    try {
      const codes = await scanFromURLAsync(picked.assets[0].uri, ['qr']);
      if (!codes.length) return Alert.alert('No QR code found', 'Try a sharper or closer image of the code.');
      check(codes[0].data);
    } catch { Alert.alert('Could not read the image'); }
  };

  const onCameraScan = (data: string) => {
    if (data === lastScan.current.data && Date.now() < lastScan.current.until) return;
    lastScan.current = { data, until: Date.now() + 3000 };
    check(data);
  };
  const closeSheet = async (action: string) => {
    if (result) await record(result, action);
    lastScan.current = { data: lastScan.current.data, until: Date.now() + 3000 };
    setResult(null);
  };
  const toggleAuto = async (v: boolean) => { setAuto(v); await setAutoOpen(v); };

  if (screen === 'scan') {
    return (<>
      <ScanScreen paused={!!result} onScanned={onCameraScan} onBack={() => setScreen('home')} />
      <VerdictSheet analysis={result} onClose={closeSheet} onAlwaysOpen={() => toggleAuto(true)} />
    </>);
  }

  return (
    <SafeAreaView style={s.safe}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
        <Text style={s.title}>QR Shield</Text>
        <Text style={s.sub}>Checks a QR code before you open it. Everything runs on this phone.</Text>

        <Pressable style={[s.big, { backgroundColor: C.accent }]} onPress={() => setScreen('scan')}><Text style={s.bigText}>Scan a QR code</Text></Pressable>
        <Pressable style={[s.big, s.outline]} onPress={uploadImage}><Text style={s.bigText}>Check a QR image</Text></Pressable>

        <View style={s.card}>
          <Text style={s.label}>Or check a link</Text>
          <TextInput style={s.input} value={pasted} onChangeText={setPasted} placeholder="https://..." placeholderTextColor={C.dim}
            autoCapitalize="none" autoCorrect={false} keyboardType="url" onSubmitEditing={() => pasted && check(pasted)} />
          <View style={s.row}>
            <Pressable style={s.small} onPress={async () => setPasted(await Clipboard.getStringAsync())}><Text style={s.smallText}>Paste</Text></Pressable>
            <Pressable style={[s.small, { backgroundColor: C.accent }]} onPress={() => pasted && check(pasted)}><Text style={s.smallText}>Check</Text></Pressable>
          </View>
        </View>

        <View style={[s.card, s.row, { justifyContent: 'space-between' }]}>
          <View style={{ flex: 1 }}>
            <Text style={s.label}>Auto-open safe links</Text>
            <Text style={s.dim}>Skips the confirmation only when no warning sign is found.</Text>
          </View>
          <Switch value={autoOpen} onValueChange={toggleAuto} />
        </View>

        <Text style={[s.label, { marginTop: 8 }]}>Recent checks</Text>
        {log.length === 0 && <Text style={s.dim}>Nothing scanned yet.</Text>}
        {log.slice(0, 10).map((e, i) => (
          <View key={i} style={s.logRow}>
            <View style={[s.dot, { backgroundColor: (C as any)[e.verdict] ?? C.dim }]} />
            <Text style={s.logText} numberOfLines={1}>{e.label}</Text>
            <Text style={s.dim}>{e.action}</Text>
          </View>
        ))}
      </ScrollView>
      <VerdictSheet analysis={result} onClose={closeSheet} onAlwaysOpen={() => toggleAuto(true)} />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  page: { padding: 20, gap: 12, paddingTop: 40 },
  title: { color: C.text, fontSize: 32, fontWeight: '800' },
  sub: { color: C.dim, fontSize: 15, marginBottom: 8 },
  big: { borderRadius: 16, paddingVertical: 20, alignItems: 'center' },
  outline: { borderWidth: 1, borderColor: C.border, backgroundColor: C.card },
  bigText: { color: '#fff', fontSize: 18, fontWeight: '700' },
  card: { backgroundColor: C.card, borderRadius: 16, padding: 16, gap: 10 },
  label: { color: C.text, fontWeight: '600', fontSize: 16 },
  dim: { color: C.dim, fontSize: 13 },
  input: { backgroundColor: C.bg, color: C.text, borderRadius: 10, padding: 12, borderWidth: 1, borderColor: C.border },
  row: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  small: { flex: 1, borderRadius: 10, paddingVertical: 12, alignItems: 'center', borderWidth: 1, borderColor: C.border },
  smallText: { color: '#fff', fontWeight: '600' },
  logRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: C.border },
  dot: { width: 10, height: 10, borderRadius: 5 },
  logText: { color: C.text, flex: 1 },
});
