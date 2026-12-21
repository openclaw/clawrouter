// Expected outputs stay in the Python parent. The child receives only arguments.
const { source, format, inputs } = JSON.parse(await new Response(Deno.stdin.readable).text());
const write = console.log.bind(console);
const serialize = JSON.stringify.bind(JSON);

let invoke;
if (format === "esm") {
  const url = "data:text/javascript;charset=utf-8," + encodeURIComponent(source);
  invoke = (await import(url)).default;
} else if (format === "commonjs") {
  const module = { exports: {} };
  new Function("module", "exports", source)(module, module.exports);
  invoke = module.exports;
}
if (typeof invoke !== "function") throw new TypeError("expected a function export");
const results = inputs.map(args => {
  try {
    const value = invoke(...args);
    return value === undefined ? { undefined: true } : { value };
  } catch (err) {
    return { error: err.name };
  }
});
write(serialize(results));
