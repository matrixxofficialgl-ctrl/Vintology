// Runs in each test worker before modules load.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgresql://test:test@localhost:5434/vintology_test";
process.env.VT_DISABLE_RATE_LIMIT = "1";
process.env.APP_URL = "http://localhost:3000";
