#!/usr/bin/env node
'use strict';

const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PostgreSqlContainer } = require('@testcontainers/postgresql');

const repoRoot = path.resolve(__dirname, '../..');
const coldRuns = Number(process.env.SCHEDULER_BENCH_COLD_RUNS ?? 3);
const warmIterations = Number(
  process.env.SCHEDULER_BENCH_WARM_ITERATIONS ?? 20,
);
const childSource = String.raw`
const fs = require('node:fs');
const path = require('node:path');
require(require.resolve('reflect-metadata', { paths: [process.env.SHOPCITY_BENCH_ROOT] }));
const { performance } = require('node:perf_hooks');
const { randomUUID } = require('node:crypto');
const repoRoot = process.env.SHOPCITY_BENCH_ROOT;
const variant = process.env.SHOPCITY_BENCH_VARIANT;
const warmIterations = Number(process.env.SHOPCITY_BENCH_WARM_ITERATIONS);
const startedAt = performance.now();
const cpuStartedAt = process.cpuUsage();

(async () => {
  const { NestFactory } = require(require.resolve('@nestjs/core', { paths: [repoRoot] }));
  const { ScheduledJobsService } = require(path.join(
    repoRoot,
    'dist/src/modules/scheduled-jobs/scheduled-jobs.service.js',
  ));
  const { PrismaService } = require(path.join(
    repoRoot,
    'dist/src/database/prisma.service.js',
  ));
  let RootModule;

  if (variant === 'full-app') {
    RootModule = require(path.join(repoRoot, 'dist/src/app.module.js')).AppModule;
  } else {
    const { Module } = require(require.resolve('@nestjs/common', { paths: [repoRoot] }));
    const { ConfigModule } = require(require.resolve('@nestjs/config', { paths: [repoRoot] }));
    const { LoggerModule } = require(require.resolve('nestjs-pino', { paths: [repoRoot] }));
    const { envValidationSchema } = require(path.join(
      repoRoot,
      'dist/src/config/env.validation.js',
    ));
    const { ScheduledJobsModule } = require(path.join(
      repoRoot,
      'dist/src/modules/scheduled-jobs/scheduled-jobs.module.js',
    ));
    class SchedulerDependencyGraphBenchmarkModule {}
    Module({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          cache: true,
          expandVariables: true,
          ignoreEnvFile: true,
          validationSchema: envValidationSchema,
        }),
        LoggerModule.forRoot({ pinoHttp: { level: 'silent' } }),
        ScheduledJobsModule,
      ],
    })(SchedulerDependencyGraphBenchmarkModule);
    RootModule = SchedulerDependencyGraphBenchmarkModule;
  }

  const app = await NestFactory.createApplicationContext(RootModule, { logger: false });
  const bootstrapMs = performance.now() - startedAt;
  const bootstrapCpu = process.cpuUsage(cpuStartedAt);
  const jobs = app.get(ScheduledJobsService, { strict: false });
  const prisma = app.get(PrismaService, { strict: false });
  const f0WarmMs = [];
  const f0WarmCpuUserMs = [];
  const f0WarmCpuSystemMs = [];
  const f10WarmMs = [];
  const f10WarmCpuUserMs = [];
  const f10WarmCpuSystemMs = [];

  for (let index = 0; index < warmIterations; index += 1) {
    const start = performance.now();
    const cpuStart = process.cpuUsage();
    const result = await jobs.run(
      'F0',
      'bench:' + variant + ':F0:' + randomUUID(),
    );
    if (result.status !== 'COMPLETED') throw new Error('F0 benchmark run did not complete');
    const cpuElapsed = process.cpuUsage(cpuStart);
    f0WarmMs.push(performance.now() - start);
    f0WarmCpuUserMs.push(cpuElapsed.user / 1000);
    f0WarmCpuSystemMs.push(cpuElapsed.system / 1000);
  }
  for (let index = 0; index < warmIterations; index += 1) {
    const start = performance.now();
    const cpuStart = process.cpuUsage();
    const result = await jobs.run(
      'F10',
      'bench:' + variant + ':F10:' + randomUUID(),
    );
    if (result.status !== 'COMPLETED') throw new Error('F10 benchmark run did not complete');
    const cpuElapsed = process.cpuUsage(cpuStart);
    f10WarmMs.push(performance.now() - start);
    f10WarmCpuUserMs.push(cpuElapsed.user / 1000);
    f10WarmCpuSystemMs.push(cpuElapsed.system / 1000);
  }

  const preflightStart = performance.now();
  const f0Preflight = await prisma.$queryRawUnsafe(
    'SELECT shopcity_scheduler.f0_has_eligible_work(statement_timestamp()) AS eligible',
  );
  const f0PreflightMs = performance.now() - preflightStart;
  const f10PreflightStart = performance.now();
  const f10Preflight = await prisma.$queryRawUnsafe(
    'SELECT shopcity_scheduler.f10_has_eligible_non_sms_work(statement_timestamp(), 60000) AS eligible',
  );
  const f10PreflightMs = performance.now() - f10PreflightStart;

  const projectModules = Object.keys(require.cache)
    .filter((filename) => filename.startsWith(path.join(repoRoot, 'dist') + path.sep))
    .map((filename) => fs.statSync(filename).size);
  const memoryAfterWarm = process.memoryUsage();
  const output = {
    variant,
    bootstrapMs,
    bootstrapCpuUserMs: bootstrapCpu.user / 1000,
    bootstrapCpuSystemMs: bootstrapCpu.system / 1000,
    rssAfterWarmBytes: memoryAfterWarm.rss,
    heapUsedAfterWarmBytes: memoryAfterWarm.heapUsed,
    loadedProjectModuleCount: projectModules.length,
    loadedProjectModuleBytes: projectModules.reduce((total, bytes) => total + bytes, 0),
    f0WarmMs,
    f0WarmCpuUserMs,
    f0WarmCpuSystemMs,
    f10WarmMs,
    f10WarmCpuUserMs,
    f10WarmCpuSystemMs,
    f0PreflightMs,
    f0PreflightEligible: f0Preflight[0]?.eligible ?? null,
    f10PreflightMs,
    f10PreflightEligible: f10Preflight[0]?.eligible ?? null,
  };
  await app.close();
  process.stdout.write(JSON.stringify(output));
})().catch((error) => {
  process.stderr.write(String(error?.stack ?? error) + '\n');
  process.exitCode = 1;
});
`;

function percentile(values, p) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)];
}

function summarize(values, unit = 'ms') {
  const suffix = unit[0].toUpperCase() + unit.slice(1);
  return {
    samples: values.length,
    [`median${suffix}`]: percentile(values, 0.5),
    [`p95${suffix}`]: percentile(values, 0.95),
    [`max${suffix}`]: values.length ? Math.max(...values) : null,
  };
}

function safeEnvironment(databaseUrl, scratchDir, variant) {
  return {
    PATH: process.env.PATH ?? '',
    HOME: process.env.HOME ?? scratchDir,
    TMPDIR: scratchDir,
    NODE_ENV: 'test',
    DATABASE_URL: databaseUrl,
    SMS_PROVIDER_MODE: 'disabled',
    SCHEDULER_SECRET: 'local-benchmark-only-secret-not-for-use',
    SCHEDULER_ENVIRONMENT: 'test',
    SHOPCITY_DEPLOYMENT_ENV: 'test',
    LOG_LEVEL: 'silent',
    SHOPCITY_BENCH_ROOT: repoRoot,
    SHOPCITY_BENCH_VARIANT: variant,
    SHOPCITY_BENCH_WARM_ITERATIONS: String(warmIterations),
  };
}

async function main() {
  if (!Number.isInteger(coldRuns) || coldRuns < 1 || coldRuns > 20) {
    throw new Error(
      'SCHEDULER_BENCH_COLD_RUNS must be an integer from 1 to 20',
    );
  }
  if (
    !Number.isInteger(warmIterations) ||
    warmIterations < 1 ||
    warmIterations > 500
  ) {
    throw new Error(
      'SCHEDULER_BENCH_WARM_ITERATIONS must be an integer from 1 to 500',
    );
  }
  for (const file of [
    'dist/src/app.module.js',
    'dist/src/modules/scheduled-jobs/scheduled-jobs.module.js',
  ]) {
    if (!fs.existsSync(path.join(repoRoot, file))) {
      throw new Error(
        'Build the Nest application with npm run build before benchmarking',
      );
    }
  }

  const scratchDir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'shopcity-scheduler-bench-'),
  );
  const temporaryPrismaDir = path.join(scratchDir, 'prisma');
  fs.mkdirSync(temporaryPrismaDir, { recursive: true });
  fs.copyFileSync(
    path.join(repoRoot, 'prisma/schema.prisma'),
    path.join(temporaryPrismaDir, 'schema.prisma'),
  );
  fs.cpSync(
    path.join(repoRoot, 'prisma/migrations'),
    path.join(temporaryPrismaDir, 'migrations'),
    { recursive: true },
  );

  let container;
  try {
    container = await new PostgreSqlContainer('postgres:16-alpine').start();
    const databaseUrl = container.getConnectionUri();
    const migrationEnv = safeEnvironment(databaseUrl, scratchDir, 'migration');
    execFileSync(
      path.join(repoRoot, 'node_modules/.bin/prisma'),
      [
        'migrate',
        'deploy',
        '--schema',
        path.join(temporaryPrismaDir, 'schema.prisma'),
      ],
      { cwd: scratchDir, env: migrationEnv, stdio: 'ignore' },
    );

    const samples = { 'full-app': [], 'scheduler-dependency-graph': [] };
    for (const variant of Object.keys(samples)) {
      for (let run = 0; run < coldRuns; run += 1) {
        const childEnv = safeEnvironment(databaseUrl, scratchDir, variant);
        const result = spawnSync(process.execPath, ['-e', childSource], {
          cwd: scratchDir,
          env: childEnv,
          encoding: 'utf8',
          maxBuffer: 16 * 1024 * 1024,
          timeout: 180_000,
        });
        if (result.status !== 0) {
          const detail = (result.stderr ?? '').replaceAll(
            databaseUrl,
            '[local database URL redacted]',
          );
          throw new Error(
            `${variant} cold run ${run + 1} failed (${result.status ?? result.signal}): ${detail.slice(-4000)}`,
          );
        }
        samples[variant].push(JSON.parse(result.stdout));
      }
    }

    const report = {};
    for (const [variant, rows] of Object.entries(samples)) {
      report[variant] = {
        bootstrap: summarize(rows.map((row) => row.bootstrapMs)),
        bootstrapCpuUser: summarize(rows.map((row) => row.bootstrapCpuUserMs)),
        bootstrapCpuSystem: summarize(
          rows.map((row) => row.bootstrapCpuSystemMs),
        ),
        rssAfterWarmBytes: summarize(
          rows.map((row) => row.rssAfterWarmBytes),
          'bytes',
        ),
        heapUsedAfterWarmBytes: summarize(
          rows.map((row) => row.heapUsedAfterWarmBytes),
          'bytes',
        ),
        loadedProjectModuleCount: summarize(
          rows.map((row) => row.loadedProjectModuleCount),
          'count',
        ),
        loadedProjectModuleBytes: summarize(
          rows.map((row) => row.loadedProjectModuleBytes),
          'bytes',
        ),
        f0Warm: summarize(rows.flatMap((row) => row.f0WarmMs)),
        f0WarmCpuUser: summarize(rows.flatMap((row) => row.f0WarmCpuUserMs)),
        f0WarmCpuSystem: summarize(
          rows.flatMap((row) => row.f0WarmCpuSystemMs),
        ),
        f10Warm: summarize(rows.flatMap((row) => row.f10WarmMs)),
        f10WarmCpuUser: summarize(rows.flatMap((row) => row.f10WarmCpuUserMs)),
        f10WarmCpuSystem: summarize(
          rows.flatMap((row) => row.f10WarmCpuSystemMs),
        ),
        f0Preflight: summarize(rows.map((row) => row.f0PreflightMs)),
        f10Preflight: summarize(rows.map((row) => row.f10PreflightMs)),
        noWorkResults: rows.map((row) => ({
          f0Eligible: row.f0PreflightEligible,
          f10NonSmsEligible: row.f10PreflightEligible,
        })),
      };
    }

    process.stdout.write(
      JSON.stringify(
        {
          scope:
            'local isolated Testcontainers PostgreSQL 16; Nest application contexts only; no HTTP listener or remote provider',
          coldRunsPerVariant: coldRuns,
          warmIterationsPerFlowPerRun: warmIterations,
          variants: report,
          caveats: [
            'The scheduler-dependency-graph composition is an assessment harness, not a deployable scheduler-only HTTP module.',
            'Warm calls use empty F0/F10 application work; only ScheduledJobRun evidence rows are created.',
            'No Vercel CPU billing, route/Fastify overhead, realistic backlog dataset, or shared database behavior is measured.',
            'Loaded project-module bytes are a require-cache proxy, not a deployment bundle size.',
          ],
        },
        null,
        2,
      ) + '\n',
    );
  } finally {
    await container?.stop();
    fs.rmSync(scratchDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
