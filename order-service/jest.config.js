module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",

  // Test file patterns
  testMatch: ["<rootDir>/tests/**/*.test.ts", "<rootDir>/src/**/*.test.ts"],

  // Root directories for Jest to scan for files
  roots: ["<rootDir>/src", "<rootDir>/tests"],

  // Transform files with ts-jest
  transform: {
    "^.+\\.ts$": "ts-jest",
  },

  // File extensions to consider
  moduleFileExtensions: ["ts", "js", "json"],

  // Coverage collection
  collectCoverageFrom: ["src/**/*.ts", "!src/**/*.d.ts", "!src/**/*.test.ts"],

  coverageDirectory: "coverage",
  coverageReporters: ["text", "lcov", "html", "json"],

  // Coverage thresholds
  coverageThreshold: {
    global: {
      branches: 70,
      functions: 70,
      lines: 70,
      statements: 70,
    },
  },

  // Setup files to run before tests
  setupFilesAfterEnv: [],

  // Clear mocks between tests
  clearMocks: true,

  // Verbose output
  verbose: true,

  // Test timeout
  testTimeout: 10000,

  // Suppress console output during tests
  silent: true,

  // Module name mapping (if needed for path aliases)
  moduleNameMapper: {},

  // Global setup/teardown
  globalSetup: undefined,
  globalTeardown: undefined,
};
