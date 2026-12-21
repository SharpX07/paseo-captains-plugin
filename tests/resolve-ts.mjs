// Lets node run the plugin's server modules in tests. They import siblings without an extension
// (the bundler resolves them), so a relative specifier that does not resolve as written is retried
// with .ts and .tsx. Use: node --experimental-transform-types --import ./tests/resolve-ts.mjs --test <file>
import { register } from "node:module";

register(
  `data:text/javascript,${encodeURIComponent(`
export async function resolve(specifier, context, next) {
  if (!specifier.startsWith(".") || /\\.[cm]?[jt]sx?$/.test(specifier)) return next(specifier, context);
  for (const extension of [".ts", ".tsx", "/index.ts"]) {
    try {
      return await next(specifier + extension, context);
    } catch {}
  }
  return next(specifier, context);
}
`)}`,
  import.meta.url,
);
