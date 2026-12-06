/**
 * Run every check step concurrently. Each step's output is buffered and
 * printed only if the step fails, so failures are not interleaved with the
 * other steps' output. Each step's result line is printed as soon as the
 * step finishes. Every step starts at once, so the time since the check
 * started is also the step's own duration. Exits non-zero if any step
 * fails.
 */

const STEPS = ["generate-docs", "typecheck", "lint", "test", "test:worker"];

const checkStart = performance.now();

function elapsed(): string {
  return `${((performance.now() - checkStart) / 1000).toFixed(1)}s`;
}

interface StepResult {
  step: string;
  ok: boolean;
  output: string;
}

async function runStep(step: string): Promise<StepResult> {
  const proc = Bun.spawn(["bun", "run", step], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  const ok = exitCode === 0;
  console.log(`${ok ? "ok  " : "FAIL"}  ${step} (${elapsed()})`);
  return { step, ok, output: stdout + stderr };
}

const results = await Promise.all(STEPS.map(runStep));
const failed = results.filter((result) => !result.ok);

for (const { step, output } of failed) {
  console.log(`\n===== ${step} output =====`);
  console.log(output);
}

console.log(`\nTotal: ${elapsed()}`);

if (failed.length > 0) {
  process.exit(1);
}
