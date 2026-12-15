// Safe preview (iOS and Android). The page loads in a sandboxed, incognito WebView that the user
// cannot tap or type into. Every navigation is cancelled and vetted by PreviewController before it
// may load (address checks + a headers-only request that catches downloads), app launches are
// stopped, and an injected monitor reports password fields and pop-up attempts. When the page has
// been quiet for 3 seconds, the WebView is removed and the result is shown.
// It is a full screen of its own rather than a Modal, because iOS cannot present a new modal while
// the verdict sheet is still animating away.
import { useEffect, useRef, useState, type ComponentType, type Ref } from 'react';
import { ActivityIndicator, Alert, BackHandler, Linking, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { WebView as RNCWebView, type WebViewProps } from 'react-native-webview';
import { analyze, type Analysis } from '../core/analyze';
import { PreviewController, type PreviewState } from '../core/previewController';
import type { PreviewResult } from '../core/previewPolicy';
import { MONITOR_JS } from '../core/monitorScript';
import { C } from './theme';
import { Btn, TextLink } from './Btn';
import { LinkText } from './LinkText';

// react-native-webview 14.0.1 types its class as WebView<P = undefined> with props WebViewProps & P,
// which TypeScript reduces to never. Re-type it with the same props and the one method we call.
interface WebViewHandle { stopLoading(): void }
const WebView = RNCWebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewHandle> }>;

const OUTCOME = {
  clean: { title: 'Looks safe', color: C.safe, line: 'No problems found while previewing: no app launches, downloads, risky redirects, or unexpected password requests.' },
  warn: { title: 'Be careful', color: C.warn, line: 'The preview saw something suspicious.' },
  block: { title: 'Blocked', color: C.block, line: 'The preview stopped something harmful.' },
  unreachable: { title: "Couldn't load", color: C.hidden, line: 'The page did not load, so nothing could be checked.' },
} as const;

interface Props { analysis: Analysis; onClose: (action: string, result?: PreviewResult) => void; }

// onClose receives the user's choice and, when the preview finished, its result.
export function PreviewScreen({ analysis, onClose }: Props) {
  const [state, setState] = useState<PreviewState>({ phase: 'checking', status: 'Checking the link…', hops: [] });
  const ctrl = useRef<PreviewController | null>(null);
  const web = useRef<WebViewHandle>(null);

  useEffect(() => {
    const c = new PreviewController(analysis, { analyze, setTimer: (f, ms) => setTimeout(f, ms), clearTimer: t => clearTimeout(t) }, setState);
    ctrl.current = c;
    c.begin();
    return () => c.cancel();
  }, [analysis]);

  const r = state.result;
  const cancel = () => { ctrl.current?.cancel(); onClose(r ? `preview ${r.outcome}` : 'preview cancelled', r); };
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { cancel(); return true; });
    return () => sub.remove();
  });
  const lastHop = state.hops[state.hops.length - 1];
  // Header: while running, the step being checked; when finished, where the link ended up (the last
  // page that actually loaded), or the link itself if it was stopped or never went anywhere else.
  const finalHop = r?.hops.find(h => h.url === r.finalUrl);
  const showEnd = !!r && !!finalHop && finalHop !== r.hops[0] && r.outcome !== 'block' && r.outcome !== 'unreachable';
  const head = r
    ? { link: showEnd ? finalHop!.analysis.link : analysis.link, label: showEnd ? 'Ended on' : 'Opens' }
    : { link: lastHop?.analysis.link ?? analysis.link, label: state.hops.length > 1 ? `Step ${state.hops.length}` : 'Checking' };
  const finish = (action: string) => onClose(action, r);
  const openFinal = async (action: string) => {
    const target = r?.finalUrl ?? analysis.openUrl ?? analysis.input;
    try { await Linking.openURL(target); } catch { Alert.alert('Could not open', target); }
    finish(action);
  };
  const openAnyway = () => Alert.alert('Open anyway?', 'The preview found warning signs. Only continue if you trust where the code came from.',
    [{ text: 'Cancel', style: 'cancel' }, { text: 'Open', style: 'destructive', onPress: () => openFinal('opened despite preview warning') }]);

  return (
    <SafeAreaView style={s.screen}>
        <StatusBar style="light" />
        <View style={s.top}>
          <Text style={s.title}>Safe preview</Text>
        </View>

        <View style={s.header}>
          <LinkText link={head.link} fallback={analysis.input} label={head.label} />
          {!r && <View style={s.statusRow}><ActivityIndicator color={C.dim} /><Text style={s.status}>{state.status}</Text></View>}
        </View>

        <View style={s.stage}>
          {!r && state.loadUrl ? (
            <View style={StyleSheet.absoluteFill} pointerEvents="none">
              <WebView
                ref={web}
                source={{ uri: state.loadUrl }}
                // Every origin reaches our handler; the library's default would hand non-web links
                // (intent://, other apps) straight to the operating system to open.
                originWhitelist={['*']}
                onShouldStartLoadWithRequest={req => ctrl.current?.shouldStart({ url: req.url, isTopFrame: req.isTopFrame, navigationType: req.navigationType }) ?? false}
                onLoadStart={e => { if (ctrl.current?.onLoadStart(e.nativeEvent.url)) web.current?.stopLoading(); }}
                onLoadEnd={e => ctrl.current?.onLoadEnd(e.nativeEvent.url)}
                onError={e => ctrl.current?.onLoadError(e.nativeEvent.description)}
                onHttpError={e => ctrl.current?.onHttpError(e.nativeEvent.url, e.nativeEvent.statusCode)}
                onMessage={e => ctrl.current?.onMessage(e.nativeEvent.data)}
                onOpenWindow={e => ctrl.current?.onOpenWindow(e.nativeEvent.targetUrl)}
                onFileDownload={e => ctrl.current?.onFileDownload(e.nativeEvent.downloadUrl)}
                injectedJavaScriptBeforeContentLoaded={MONITOR_JS}
                injectedJavaScript={MONITOR_JS}
                injectedJavaScriptForMainFrameOnly={false}
                injectedJavaScriptBeforeContentLoadedForMainFrameOnly={false}
                javaScriptEnabled
                javaScriptCanOpenWindowsAutomatically={false}
                setSupportMultipleWindows={false}
                incognito
                cacheEnabled={false}
                thirdPartyCookiesEnabled={false}
                sharedCookiesEnabled={false}
                allowFileAccess={false}
                allowFileAccessFromFileURLs={false}
                allowUniversalAccessFromFileURLs={false}
                allowsLinkPreview={false}
                allowsBackForwardNavigationGestures={false}
                allowsInlineMediaPlayback={false}
                mediaPlaybackRequiresUserAction
                geolocationEnabled={false}
                mixedContentMode="never"
                dataDetectorTypes="none"
                textInteractionEnabled={false}
                setBuiltInZoomControls={false}
                style={s.web}
              />
              <View style={s.shield}><Text style={s.shieldText}>Preview only: you can't tap or type here</Text></View>
            </View>
          ) : !r ? (
            <View style={s.placeholder}><Text style={s.placeholderText}>Checking the address before anything is loaded…</Text></View>
          ) : null}

          {r && (
            <ScrollView style={s.result} contentContainerStyle={{ gap: 10, paddingBottom: 12 }}>
              <View style={[s.badge, { backgroundColor: OUTCOME[r.outcome].color }]}><Text style={s.badgeText}>{OUTCOME[r.outcome].title}</Text></View>
              <Text style={s.line}>{OUTCOME[r.outcome].line}</Text>
              {r.domains.length > 1 && <Text style={s.path}>Path: {r.domains.join('  →  ')}</Text>}
              {r.findings.map((f, i) => (
                <View key={i} style={[s.finding, { borderLeftColor: f.level === 'block' ? C.block : f.level === 'warn' ? C.warn : C.faint }]}>
                  <Text style={s.findingText}>{f.text}</Text>
                </View>
              ))}
              <Text style={s.fine}>The preview watches redirects, app launches, downloads, pop-ups, and password fields for a few seconds. It cannot prove a page is honest, so still only sign in to sites you recognize.</Text>
            </ScrollView>
          )}
        </View>

        {/* Cancel sits at the bottom, not the top-right corner: host apps put their own buttons
            there (Expo Go's tools cog covered half of it), and the bottom is easier to reach. */}
        {!r && (
          <View style={s.actions}>
            <Btn label="Cancel preview" outline onPress={cancel} />
          </View>
        )}

        {r && (
          <View style={s.actions}>
            {r.outcome === 'clean' && <>
              <Btn label="Open in browser" color={C.safe} onPress={() => openFinal('opened after clean preview')} />
              <TextLink label="Done" onPress={() => finish(`preview ${r.outcome}`)} />
            </>}
            {r.outcome === 'warn' && <>
              <Btn label="Close" color={C.raised} onPress={() => finish(`preview ${r.outcome}`)} />
              <TextLink label="Open in browser anyway" onPress={openAnyway} />
            </>}
            {(r.outcome === 'block' || r.outcome === 'unreachable') && <Btn label="Close" color={C.raised} onPress={() => finish(`preview ${r.outcome}`)} />}
          </View>
        )}
      </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 40, paddingBottom: 4 },
  title: { color: C.text, fontSize: 20, fontWeight: '800' },
  header: { paddingHorizontal: 20, paddingVertical: 10, gap: 10 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  status: { color: C.dim, flexShrink: 1 },
  stage: { flex: 1, marginHorizontal: 12, borderRadius: 16, overflow: 'hidden', backgroundColor: C.card, borderWidth: 1, borderColor: C.border },
  web: { flex: 1, backgroundColor: '#fff' },
  shield: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(15,20,25,0.85)', paddingVertical: 8 },
  shieldText: { color: C.dim, textAlign: 'center', fontSize: 12 },
  placeholder: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  placeholderText: { color: C.dim, textAlign: 'center' },
  result: { flex: 1, padding: 16 },
  badge: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6 },
  badgeText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  line: { color: C.text, fontSize: 16, lineHeight: 22 },
  path: { color: C.dim, fontSize: 13 },
  finding: { borderLeftWidth: 3, paddingLeft: 10, paddingVertical: 2 },
  findingText: { color: C.text, fontSize: 15, lineHeight: 20 },
  fine: { color: C.faint, fontSize: 12, marginTop: 6 },
  actions: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 16, gap: 4 },
});
