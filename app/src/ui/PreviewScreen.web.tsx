// Web build fallback: browsers do not allow one page to watch another site's navigation, so the
// safe preview exists only in the iOS and Android apps.
import { SafeAreaView, StyleSheet, Text, View } from 'react-native';
import type { Analysis } from '../core/analyze';
import type { PreviewResult } from '../core/previewPolicy';
import { C } from './theme';
import { Btn } from './Btn';

// Same props as the phone version, so App.tsx works unchanged in the web build.
export function PreviewScreen({ onClose }: { analysis: Analysis; onClose: (action: string, result?: PreviewResult) => void }) {
  return (
    <SafeAreaView style={s.wrap}>
      <View style={s.card}>
          <Text style={s.title}>Safe preview needs the phone app</Text>
          <Text style={s.body}>A web page cannot watch where another site goes, so the safe preview is only available in the iOS and Android apps.</Text>
          <Btn label="Close" color={C.raised} onPress={() => onClose('preview unavailable')} />
        </View>
      </SafeAreaView>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: C.bg, justifyContent: 'center', padding: 24 },
  card: { backgroundColor: C.card, borderRadius: 16, padding: 20, gap: 12 },
  title: { color: C.text, fontSize: 18, fontWeight: '700' },
  body: { color: C.dim, fontSize: 15, lineHeight: 21 },
});
