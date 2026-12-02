// Global setup for the `integration` vitest project. The *.integration.test.ts
// files skip themselves when HUTCH_TEST_DATABASE_URL is unset, which is right
// on a laptop without Postgres and wrong in CI: a CI job that lost the variable
// would go green with every real-Postgres test skipped. So in CI, refuse.
export default function setup() {
  if (process.env.CI && !process.env.HUTCH_TEST_DATABASE_URL) {
    throw new Error(
      'CI is set but HUTCH_TEST_DATABASE_URL is not: the integration tests would all skip. ' +
        'Point it at the CI Postgres service (see .github/workflows/test.yml).',
    )
  }
}
