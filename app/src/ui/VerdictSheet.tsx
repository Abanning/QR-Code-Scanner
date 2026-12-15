// The verdict card shown after every check: the verdict, the registered domain first, the reasons,
// and the actions (open, Reveal destination, Safe preview).
import { Alert, Linking, Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { Analysis, Finding } from '../core/analyze';
import { C, VERDICT_COLOR } from './theme';
import { Btn, TextLink } from './Btn';
import { LinkText } from './LinkText';

const TITLES = { safe: 'Looks safe', warn: 'Be careful', block: 'Blocked', info: 'What this code does', hidden: 'Destination hidden' } as const;
const KIND_LABEL: Record<string, string> = { wifi: 'Wi-Fi network', phone: 'Phone number', sms: 'Text message', email: 'Email',
  otp: 'Two-factor setup', crypto: 'Crypto payment', contact: 'Contact card', geo: 'Location', text: 'Plain text', app_link: 'App link', url: 'Web link' };
const SOURCE_LABEL: Partial<Record<NonNullable<Finding['source']>, string>> = { model: 'Model', blocklist: 'Blocklist', service: 'Link service', reveal: 'Revealed', rule: 'Rule' };

interface Props {
  analysis: Analysis | null; busy?: boolean; revealError?: string;
  onClose: (action: string) => void; onAlwaysOpen: () => void; onReveal: () => void; onPreview: () => void;
}

export function VerdictSheet({ analysis: a, busy, revealError, onClose, onAlwaysOpen, onReveal, onPreview }: Props) {
  if (!a) return null;
  const color = VERDICT_COLOR[a.verdict];
  const open = async (action: string) => {
    const target = a.openUrl ?? a.input;
    try { await Linking.openURL(target); } catch { Alert.alert('Could not open', target); }
    onClose(action);
  };
  const openAnyway = () => Alert.alert('Open anyway?', 'This link was flagged. Only continue if you trust where the code came from.',
    [{ text: 'Cancel', style: 'cancel' }, { text: 'Open', style: 'destructive', onPress: () => open('opened despite warning') }]);
  const isWeb = a.kind === 'url' && !!a.openUrl;
  const canOpenInfo = a.verdict === 'info' && ['phone', 'sms', 'email', 'geo'].includes(a.kind);

  return (
    <Modal animationType="slide" transparent visible onRequestClose={() => onClose('cancelled')}>
      <View style={s.backdrop}>
        <View style={s.sheet}>
          <View style={s.row}>
            <View style={[s.badge, { backgroundColor: color }]}><Text style={s.badgeText}>{TITLES[a.verdict]}</Text></View>
            <Text style={s.kind}>{a.service ? a.service.name : KIND_LABEL[a.kind]}</Text>
          </View>

          {isWeb ? <LinkText link={a.link} fallback={a.input} /> : <Text style={s.plain} numberOfLines={3}>{a.input}</Text>}
          {a.revealedFrom && <Text style={s.from} numberOfLines={1}>Revealed from {a.revealedFrom}</Text>}

          <ScrollView style={s.list} contentContainerStyle={{ gap: 6 }}>
            {a.details && Object.entries(a.details).map(([k, v]) => <Text key={k} style={s.detail}><Text style={s.dim}>{k}: </Text>{v}</Text>)}
            {a.findings.map((f, i) => (
              <View key={i} style={[s.finding, { borderLeftColor: f.level === 'block' ? C.block : f.level === 'warn' ? C.warn : C.faint }]}>
                <Text style={s.findingText}>{f.text}</Text>
                {f.source && SOURCE_LABEL[f.source] && <Text style={s.source}>{SOURCE_LABEL[f.source]}</Text>}
              </View>
            ))}
            {a.verdict === 'safe' && a.findings.length === 0 && <Text style={s.findingText}>No warning signs in this address.</Text>}
            {revealError && <View style={[s.finding, { borderLeftColor: C.hidden }]}><Text style={s.findingText}>{revealError}</Text></View>}
          </ScrollView>
          {a.score !== undefined && <Text style={s.score}>Model score {a.score.toFixed(2)} (warns above {a.threshold.toFixed(2)}) · {a.modelVersion}</Text>}

          {a.verdict === 'safe' && <>
            <Btn label="Open link" color={C.safe} onPress={() => open('opened once')} />
            <Btn label="Preview safely first" outline onPress={onPreview} />
            <Btn label="Always open safe links" outline onPress={() => { onAlwaysOpen(); open('opened, auto-open turned on'); }} />
            <TextLink label="Cancel" onPress={() => onClose('cancelled')} />
          </>}

          {a.verdict === 'hidden' && <>
            {busy && <Text style={s.busy}>Asking {a.service?.name ?? 'the link service'} where this goes…</Text>}
            <Btn label="Reveal destination" color={C.accent} busy={busy} onPress={onReveal} />
            <Text style={s.caption}>Asks the link service for the address only. The page is not opened, but the service sees the request.</Text>
            <Btn label="Safe preview" outline disabled={busy} onPress={onPreview} />
            <TextLink label="Cancel" onPress={() => onClose('cancelled')} />
          </>}

          {a.verdict === 'warn' && <>
            <Btn label="Close" color={C.raised} onPress={() => onClose('cancelled')} />
            {isWeb && <Btn label="Safe preview" outline onPress={onPreview} />}
            {isWeb && <TextLink label="Open anyway" onPress={openAnyway} />}
          </>}

          {a.verdict === 'block' && <Btn label="Close" color={C.raised} onPress={() => onClose('cancelled')} />}

          {a.verdict === 'info' && <>
            {canOpenInfo && <Btn label="Open" color={C.info} onPress={() => open('opened')} />}
            <Btn label="Close" color={C.raised} onPress={() => onClose('cancelled')} />
          </>}
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: { backgroundColor: C.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 36, gap: 10, maxHeight: '92%' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  badge: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6 },
  badgeText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  kind: { color: C.dim, flexShrink: 1 },
  plain: { color: C.text, fontSize: 18, fontWeight: '700' },
  from: { color: C.dim, fontSize: 12 },
  list: { maxHeight: 240 },
  detail: { color: C.text },
  dim: { color: C.dim },
  finding: { borderLeftWidth: 3, borderLeftColor: C.safe, paddingLeft: 10, paddingVertical: 2 },
  findingText: { color: C.text, fontSize: 15, lineHeight: 20 },
  source: { color: C.faint, fontSize: 11, marginTop: 2 },
  score: { color: C.faint, fontSize: 11 },
  busy: { color: C.dim, textAlign: 'center' },
  caption: { color: C.faint, fontSize: 12, textAlign: 'center', marginTop: -2 },
});
