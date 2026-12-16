/*
 * Interface text (English). Job and step titles come from the server job types
 * (server/jobs/types/*), so nothing is needed here for new jobs.
 */
const text = {
  'nav.dashboard': 'Dashboard',
  'nav.projects': 'Projects',
  'nav.jobs': 'Jobs',
  'nav.settings': 'Settings',
  'nav.collapse': 'Collapse sidebar',
  'nav.expand': 'Expand sidebar',

  'status.queued': 'queued',
  'status.running': 'running',
  'status.succeeded': 'succeeded',
  'status.failed': 'failed',
  'status.cancelled': 'cancelled',
  'status.pending': 'pending',
  'status.skipped': 'skipped',
  'status.creating': 'creating',
  'status.ready': 'ready',

  'group.general': 'General',
  'group.repos': 'Repositories',
  'group.plugins': 'Plugins',
  'group.tools': 'Tools',
  'group.database': 'Database (MySQL / MariaDB)',

  'setting.projects_dir': 'Projects folder',
  'setting.projects_dir.help': 'New sites are created in this folder.',
  'setting.dev_port_start': 'First dev server port',
  'setting.dev_port_start.help': 'Each project gets a free port starting from this number.',
  'setting.default_locale': 'Default site language',
  'setting.skeleton_package': 'Webrium skeleton package (Composer)',
  'setting.skeleton_repo': 'Skeleton repository (optional)',
  'setting.skeleton_repo.help': 'If set, it is cloned instead of running composer create-project.',
  'setting.org_plugins_repo': 'org-plugins repository',
  'setting.system_docs_repo': 'system-docs repository',
  'setting.webrium_docs_repo': 'Webrium docs repository',
  'setting.default_plugins': 'Default plugins',
  'setting.default_plugins.help': 'Comma separated. Installed on every new project.',
  'setting.php_bin': 'PHP',
  'setting.composer_bin': 'Composer',
  'setting.node_bin': 'Node.js',
  'setting.npm_bin': 'npm',
  'setting.git_bin': 'Git',
  'setting.db_host': 'Host',
  'setting.db_host.help': 'Use 127.0.0.1, not localhost.',
  'setting.db_port': 'Port',
  'setting.db_username': 'Username',
  'setting.db_password': 'Password',
};

export function t(key, fallback) {
  return text[key] ?? fallback ?? key;
}

export const jobTitle = (job) => job.title;
export const stepTitle = (job, step) => step.title;

export const formatDate = (iso) =>
  iso ? new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'medium', hour12: false }) : '—';
