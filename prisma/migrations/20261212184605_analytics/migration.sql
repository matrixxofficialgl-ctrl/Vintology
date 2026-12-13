-- CreateTable
CREATE TABLE "analytics_daily" (
    "day" DATE NOT NULL,
    "metric" TEXT NOT NULL,
    "dimension" TEXT NOT NULL DEFAULT '',
    "count" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "analytics_daily_pkey" PRIMARY KEY ("day","metric","dimension")
);

-- CreateTable
CREATE TABLE "analytics_visitors" (
    "day" DATE NOT NULL,
    "scope" TEXT NOT NULL,
    "hash" TEXT NOT NULL,

    CONSTRAINT "analytics_visitors_pkey" PRIMARY KEY ("day","scope","hash")
);

-- CreateTable
CREATE TABLE "analytics_salts" (
    "day" DATE NOT NULL,
    "salt" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "analytics_salts_pkey" PRIMARY KEY ("day")
);

-- CreateIndex
CREATE INDEX "analytics_daily_metric_dimension_day_idx" ON "analytics_daily"("metric", "dimension", "day");
