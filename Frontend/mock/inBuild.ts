/**
 * Whether a build carries the sample data: only pull request previews on Vercel.
 * `staging` uses the staging API (vercel.json). Off when the branch is unknown, so production can't get it by accident.
 */
export const sampleDataInBuild = (env: Record<string, string | undefined>) =>
  env.VERCEL === '1' && !['staging', 'main', '', undefined].includes(env.VERCEL_GIT_COMMIT_REF);
