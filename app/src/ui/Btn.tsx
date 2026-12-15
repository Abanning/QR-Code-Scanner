// The app's two kinds of action: a full button and a small text link.
import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';
import { C } from './theme';

interface Props { label: string; onPress: () => void; color?: string; outline?: boolean; disabled?: boolean; busy?: boolean; }

// Full-width button: filled by default, outline for secondary actions, a spinner while busy.
export function Btn({ label, onPress, color, outline, disabled, busy }: Props) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled || busy} onPress={onPress}
      style={({ pressed }) => [s.btn, outline ? s.outline : { backgroundColor: color ?? C.accent }, (pressed || disabled) && { opacity: 0.6 }]}>
      {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.text}>{label}</Text>}
    </Pressable>
  );
}

// Small text-only action for less common choices.
export function TextLink({ label, onPress }: { label: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" onPress={onPress} hitSlop={8}><Text style={s.link}>{label}</Text></Pressable>;
}

const s = StyleSheet.create({
  btn: { borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 4, minHeight: 50, justifyContent: 'center' },
  outline: { borderWidth: 1, borderColor: C.border },
  text: { color: '#fff', fontWeight: '600', fontSize: 16 },
  link: { color: C.dim, textAlign: 'center', marginTop: 10, textDecorationLine: 'underline' },
});
