/**
 * Whether a build carries the sample data: only on Vercel, and never from `main`.
 * Off when the branch is unknown, so production can't get it by accident.
 */
export const sampleDataInBuild = (env: Record<string, string | undefined>) =>
  env.VERCEL === '1' && Boolean(env.VERCEL_GIT_COMMIT_REF) && env.VERCEL_GIT_COMMIT_REF !== 'main';
