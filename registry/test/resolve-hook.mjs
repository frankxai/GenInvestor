// Test-only. Shipped registry files import extensionlessly so they work in a stock
// Next app; Node's TypeScript stripping needs the extension, so this hook adds it.
export async function resolve(specifier, context, next) {
  if (/^\.\.?\//.test(specifier) && !/\.[cm]?[jt]sx?$/.test(specifier)) {
    try {
      return await next(`${specifier}.ts`, context);
    } catch {
      // fall through to the default resolution and its error
    }
  }
  return next(specifier, context);
}
