// Ephemeral workspace context. Private browsing can disable web storage.
const memory = new Map<string, string>();
export function remember(key: string, value: string) {
  memory.set(key, value);
  try {
    sessionStorage.setItem(key, value);
  } catch {}
}
export function recall(key: string) {
  if (memory.has(key)) return memory.get(key);
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}
export function plannerLink() {
  const url = recall("aqPlanner");
  return url && /^#map\/[a-z0-9-]+\/plan$/.test(url)
    ? url
    : "#map/bd-araihazar/plan";
}
