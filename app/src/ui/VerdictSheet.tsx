import { Alert, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { Analysis } from '../core/analyze';
import { C } from './theme';

const TITLES = { safe: 'Looks safe', warn: 'Be careful', block: 'Blocked', info: 'What this code does' } as const;
const COLORS = { safe: C.safe, warn: C.warn, block: C.block, info: C.info } as const;
const KIND_LABEL: Record<string, string> = { wifi: 'Wi-Fi network', phone: 'Phone number', sms: 'Text message', email: 'Email',
  otp: 'Two-factor setup', crypto: 'Crypto payment', contact: 'Contact card', geo: 'Location', text: 'Plain text', app_link: 'App link', url: 'Web link' };

interface Props { analysis: Analysis | null; onClose: (action: string) => void; onAlwaysOpen: () => void; }

export function VerdictSheet({ analysis: a, onClose, onAlwaysOpen }: Props) {
  if (!a) return null;
  const color = COLORS[a.verdict];
  const open = async (action: string) => {
    const target = a.openUrl ?? a.input;
    try { await Linking.openURL(target); } catch { Alert.alert('Could not open', target); }
    onClose(action);
  };
  const openAnyway = () => Alert.alert('Open anyway?', 'This link was flagged. Only continue if you trust where the code came from.',
    [{ text: 'Cancel', style: 'cancel' }, { text: 'Open', style: 'destructive', onPress: () => open('opened despite warning') }]);
  const canOpenInfo = a.verdict === 'info' && ['phone', 'sms', 'email', 'geo'].includes(a.kind);

  return (
    <Modal animationType="slide" transparent visible onRequestClose={() => onClose('cancelled')}>
      <View style={s.backdrop}>
        <View style={s.sheet}>
          <View style={[s.badge, { backgroundColor: color }]}><Text style={s.badgeText}>{TITLES[a.verdict]}</Text></View>
          <Text style={s.kind}>{KIND_LABEL[a.kind]}</Text>
          <Text style={s.host} numberOfLines={2}>{a.displayHost ?? a.input}</Text>
          {a.displayHost && <Text style={s.full} numberOfLines={3}>{a.input}</Text>}
          <ScrollView style={{ maxHeight: 220 }}>
            {a.details && Object.entries(a.details).map(([k, v]) => <Text key={k} style={s.detail}><Text style={s.dim}>{k}: </Text>{v}</Text>)}
            {a.findings.map((f, i) => (
              <Text key={i} style={[s.finding, { borderLeftColor: f.level === 'note' ? C.dim : COLORS[f.level === 'block' ? 'block' : 'warn'] }]}>{f.text}</Text>
            ))}
            {a.verdict === 'safe' && a.findings.length === 0 && <Text style={s.finding}>No warning signs found in this address.</Text>}
          </ScrollView>
          {a.score !== undefined && <Text style={s.score}>Model score {a.score.toFixed(2)} (warns above {a.threshold.toFixed(2)}) · {a.modelVersion}</Text>}

          {a.verdict === 'safe' && <>
            <Btn label="Open link" color={C.safe} onPress={() => open('opened once')} />
            <Btn label="Always open safe links" outline onPress={() => { onAlwaysOpen(); open('opened, auto-open turned on'); }} />
          </>}
          {canOpenInfo && <Btn label="Open" color={C.info} onPress={() => open('opened')} />}
          <Btn label={a.verdict === 'safe' || a.verdict === 'info' ? 'Cancel' : 'Close'} outline={a.verdict === 'safe'} color={a.verdict === 'safe' ? undefined : C.border} onPress={() => onClose('cancelled')} />
          {a.verdict === 'warn' && a.openUrl && <Pressable onPress={openAnyway}><Text style={s.anyway}>Open anyway</Text></Pressable>}
        </View>
      </View>
    </Modal>
  );
}

function Btn({ label, onPress, color, outline }: { label: string; onPress: () => void; color?: string; outline?: boolean }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.btn, outline ? s.btnOutline : { backgroundColor: color ?? C.accent }, pressed && { opacity: 0.7 }]}>
      <Text style={s.btnText}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: { backgroundColor: C.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 36, gap: 8 },
  badge: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6 },
  badgeText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  kind: { color: C.dim, marginTop: 4 },
  host: { color: C.text, fontSize: 22, fontWeight: '700' },
  full: { color: C.dim, fontSize: 12 },
  detail: { color: C.text, marginVertical: 2 },
  dim: { color: C.dim },
  finding: { color: C.text, borderLeftWidth: 3, borderLeftColor: C.safe, paddingLeft: 10, marginVertical: 4 },
  score: { color: C.dim, fontSize: 11, marginTop: 4 },
  btn: { borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 4 },
  btnOutline: { borderWidth: 1, borderColor: C.border },
  btnText: { color: '#fff', fontWeight: '600', fontSize: 16 },
  anyway: { color: C.dim, textAlign: 'center', marginTop: 10, textDecorationLine: 'underline' },
});
