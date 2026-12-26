/**
 * Runtime base-path helpers for deployments under a subpath, such as a
 * GitHub Pages project site. Vite exposes the configured base as
 * `import.meta.env.BASE_URL`.
 */
function normalizeBase(base: string | undefined): string {
  if (!base || base === '/') return '/';
  return base.endsWith('/') ? base : `${base}/`;
}

/** Prefix a public asset or endpoint path with the configured base path. */
export function withBasePath(path: string, base: string | undefined = import.meta.env.BASE_URL): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith('//')) return path;
  return `${normalizeBase(base)}${path.replace(/^\/+/, '')}`;
}
