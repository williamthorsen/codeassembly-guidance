/** A command-line tool that can reach a production system, with where it keeps its credentials and what to deny. */
export interface ProductionCli {
  name: string;
  /** Config directories relative to the home directory, reported by presence only. */
  configDirs: readonly string[];
  /** Command prefixes that the baseline denies; empty when the tool's writes are not prefix-matchable. */
  denyPrefixes: readonly string[];
}

/**
 * The production CLIs that the presence report looks for and the baseline deny list covers. A tool whose reads are
 * useful and whose writes share a prefix with them, such as `aws`, is reported but not denied.
 */
export const PRODUCTION_CLIS: readonly ProductionCli[] = [
  { name: 'aws', configDirs: ['.aws'], denyPrefixes: [] },
  { name: 'az', configDirs: ['.azure'], denyPrefixes: [] },
  { name: 'firebase', configDirs: ['.config/firebase'], denyPrefixes: ['firebase deploy'] },
  { name: 'fly', configDirs: ['.fly'], denyPrefixes: ['fly deploy', 'flyctl deploy'] },
  { name: 'gcloud', configDirs: ['.config/gcloud'], denyPrefixes: [] },
  { name: 'heroku', configDirs: ['.local/share/heroku'], denyPrefixes: ['heroku'] },
  {
    name: 'kubectl',
    configDirs: ['.kube'],
    denyPrefixes: ['apply', 'create', 'delete', 'edit', 'patch', 'replace', 'rollout', 'scale', 'set'].map(
      (verb) => `kubectl ${verb}`,
    ),
  },
  { name: 'netlify', configDirs: ['.netlify', '.config/netlify'], denyPrefixes: ['netlify deploy'] },
  { name: 'stripe', configDirs: ['.config/stripe'], denyPrefixes: ['stripe'] },
  { name: 'supabase', configDirs: ['.supabase'], denyPrefixes: ['supabase db push'] },
  {
    name: 'terraform',
    configDirs: ['.terraform.d'],
    denyPrefixes: ['terraform apply', 'terraform destroy', 'terraform import'],
  },
  // A bare `vercel` deploys the current directory, so every form is denied.
  { name: 'vercel', configDirs: ['.vercel', 'Library/Application Support/com.vercel.cli'], denyPrefixes: ['vercel'] },
  { name: 'wrangler', configDirs: ['.wrangler'], denyPrefixes: ['wrangler deploy', 'wrangler publish'] },
];
