const root = new URL('../', import.meta.url);
const files = new Map([
  ['scripts/deploy-native-cutover.mjs', 'control.mjs'],
  ['scripts/deploy-train-runtime.mjs', 'runtime.mjs'],
  ['scripts/codex-catalog.mjs', 'catalog.mjs'],
  ['test/helpers/native-codex.mjs', 'native-client.mjs'],
]);
export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && context.parentURL) {
    const resolved = new URL(specifier, context.parentURL);
    for (const [name, fixture] of files) if (resolved.href === new URL(name, root).href)
      return { url: new URL('fixtures/' + fixture, import.meta.url).href, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
