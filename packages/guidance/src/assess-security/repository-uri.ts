/** The URI of a reviewed repository's `origin` remote, as a SARIF log names the repository that it reviewed. */

/**
 * Returns the `origin` remote of the repository at `root` as an absolute URI without credentials, or null when git
 * cannot read it or the remote is not a URL.
 */
export function readRepositoryUri(root: string, git: (args: readonly string[], root: string) => string): string | null {
  let remote: string;
  try {
    remote = git(['remote', 'get-url', 'origin'], root).trim();
  } catch {
    return null;
  }
  return normalizeRemoteUrl(remote);
}

// region | Helpers

/** Matches an scp-style remote, `[user@]host:path`, whose path does not start with a slash. */
const SCP_REMOTE = /^(?:[^@/]+@)?(?<host>[^:/]+):(?!\/)(?<path>.+)$/;

/**
 * Returns a remote as an absolute URI without its userinfo, an scp-style remote rewritten as `https`, or null when it
 * is a local path or does not parse.
 */
function normalizeRemoteUrl(remote: string): string | null {
  const scp = SCP_REMOTE.exec(remote);
  if (scp?.groups !== undefined && !remote.includes('://')) {
    return `https://${scp.groups['host'] ?? ''}/${scp.groups['path'] ?? ''}`;
  }
  let url: URL;
  try {
    url = new URL(remote);
  } catch {
    return null;
  }
  if (url.protocol === 'file:') return null;
  url.username = '';
  url.password = '';
  return url.href;
}

// endregion | Helpers
