export function createNativeControl() {
  return { snapshot: async version => ({ warm: process.env.NATIVE_PROBE_MODE !== 'readiness-failure', accepting: true, phase: 'ready',
    control: { schema: 1, runtimeSha: version === '11111111-1111-1111-1111-111111111111' ? 'b'.repeat(64) : 'g'.repeat(64) },
    pool: { grants: [] }, slots: [] }) };
}
export const nativeWarm = (snapshot, runtimeSha) => snapshot.warm && snapshot.control.runtimeSha === runtimeSha;
export const nativeDrained = () => true;
