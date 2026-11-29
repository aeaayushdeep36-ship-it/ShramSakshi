/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  testMatch: ['**/__tests__/**/*.test.ts'],
  // Engine and db layers are framework-free TS; no RN transform needed for Phase 1.
  transformIgnorePatterns: ['/node_modules/'],
};
