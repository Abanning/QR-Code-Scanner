// Local-only settings and decision log (nothing leaves the phone).
import AsyncStorage from '@react-native-async-storage/async-storage';

export interface LogEntry { time: string; label: string; verdict: string; action: string; }
const AUTO_OPEN = 'qrshield.autoOpen';
const LOG = 'qrshield.log';

export async function getAutoOpen(): Promise<boolean> {
  try { return (await AsyncStorage.getItem(AUTO_OPEN)) === 'true'; } catch { return false; }
}
export async function setAutoOpen(v: boolean) {
  try { await AsyncStorage.setItem(AUTO_OPEN, String(v)); } catch {}
}
export async function getLog(): Promise<LogEntry[]> {
  try { return JSON.parse((await AsyncStorage.getItem(LOG)) ?? '[]'); } catch { return []; }
}
export async function addLog(e: LogEntry) {
  try { const log = await getLog(); await AsyncStorage.setItem(LOG, JSON.stringify([e, ...log].slice(0, 50))); } catch {}
}
/** Deletes the whole decision log. The auto-open setting is kept. */
export async function clearLog() {
  try { await AsyncStorage.removeItem(LOG); } catch {}
}
