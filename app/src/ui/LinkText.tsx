// Domain-first display: the registered domain is shown first and large, then the full link with the
// registered domain highlighted, so tricks like paypal.com.account-verify.top are easy to spot.
import { StyleSheet, Text, View } from 'react-native';
import type { LinkParts } from '../core/display';
import { C } from './theme';

// Shows the raw text instead when the link has no host to split out.
export function LinkText({ link, fallback, label = 'Opens' }: { link?: LinkParts; fallback: string; label?: string }) {
  if (!link) return <Text style={s.opens} numberOfLines={2}>{fallback}</Text>;
  return (
    <View>
      <Text style={s.label}>{label}</Text>
      {/* A long name wraps, and if it must be cut, the start goes: the end is the part that tells you
          whose site it is (paypal.com.account-verify.top is account-verify.top). */}
      <Text style={s.opens} numberOfLines={2} ellipsizeMode="head" adjustsFontSizeToFit minimumFontScale={0.7}>{link.opens}</Text>
      <Text style={s.full} numberOfLines={3}>
        <Text style={s.quiet}>{link.before}</Text>
        <Text style={s.strong}>{link.domain}</Text>
        <Text style={s.quiet}>{link.after}</Text>
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  label: { color: C.dim, fontSize: 13, textTransform: 'uppercase', letterSpacing: 0.8 },
  opens: { color: C.text, fontSize: 26, fontWeight: '800', marginTop: 2 },
  full: { fontSize: 13, marginTop: 4 },
  quiet: { color: C.faint },
  strong: { color: C.text, fontWeight: '700' },
});
