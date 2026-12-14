// Opt-in Sentry agent tracing for local runs (the CLI and experiments/eval-walks).
//
// Off unless PERSONAUDIT_SENTRY_DSN is set. A distinct name from SENTRY_DSN on
// purpose: the web app and worker read SENTRY_DSN, and a .env that holds it
// must not quietly send every local walk to the production project.
//
// The production worker never calls this. Its scans run in an isolated child
// process (worker/src/job-process.ts), so tracing there is a separate decision.
//
// @sentry/node is an optional peer dependency: the published CLI does not
// install it, and asking for tracing without it prints one warning instead of
// failing the run.


type SentryModule = typeof import("@sentry/node");

let sentry: SentryModule | undefined;

export interface TracingOptions {
  dsn: string;
  environment?: string;
  release?: string;
}

/** Read the opt-in from the environment. Exported for tests. */
export function tracingOptionsFromEnv(env: NodeJS.ProcessEnv): TracingOptions | undefined {
  const dsn = env["PERSONAUDIT_SENTRY_DSN"]?.trim();
  if (!dsn) return undefined;
  return {
    dsn,
    environment: env["PERSONAUDIT_SENTRY_ENVIRONMENT"]?.trim() || "local",
    ...(env["PERSONAUDIT_SENTRY_RELEASE"]?.trim() ? { release: env["PERSONAUDIT_SENTRY_RELEASE"].trim() } : {}),
  };
}

/**
 * Start Sentry with agent tracing. Returns false (and warns once) when tracing
 * was asked for but @sentry/node is not installed. Safe to call twice.
 */
export async function initTracing(
  env: NodeJS.ProcessEnv = process.env,
  warn: (message: string) => void = (m) => console.warn(m),
  transport?: import("@sentry/node").NodeOptions["transport"],
): Promise<boolean> {
  const options = tracingOptionsFromEnv(env);
  if (!options) return false;
  if (sentry) return true;
  try {
    sentry = await import("@sentry/node");
  } catch {
    warn("PERSONAUDIT_SENTRY_DSN is set but @sentry/node is not installed; running without tracing.");
    return false;
  }
  const S = sentry;
  S.init({
    dsn: options.dsn,
    environment: options.environment,
    ...(options.release ? { release: options.release } : {}),
    ...(transport ? { transport } : {}),
    tracesSampleRate: 1.0,
    // The engine's walk and tool spans use the vendor-neutral OpenTelemetry
    // API (src/agent/telemetry.ts). v11 no longer registers a tracer provider
    // by default; without this those spans are no-ops.
    enableOpenTelemetrySetup: true,
    // v11 collects headers, cookies, query strings and gen AI content by
    // default. None of it is needed to read an agent trace.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      genAI: { inputs: false, outputs: false },
    },
    // Prompts and model output carry third-party page content. The engine also
    // passes recordInputs/recordOutputs false per call; this is the backstop.
    integrations: [S.vercelAIIntegration({ recordInputs: false, recordOutputs: false })],
    // Tracing only. Error events (unhandled rejections, console breadcrumbs)
    // would carry Playwright messages and finding text, so none are sent.
    beforeSend: () => null,
  });

  // One conversation per persona walk. The walk span (src/agent/telemetry.ts)
  // carries gen_ai.conversation.id; Sentry stamps it only on spans it already
  // knows the conversation for, so copy it down from the parent as each gen_ai
  // span starts. Spans started while the walk is active see it as their parent.
  S.getClient()?.on("spanStart", (span) => {
    const own = S.spanToJSON(span).attributes;
    const op = own["sentry.op"];
    if (typeof op !== "string" || !op.startsWith("gen_ai.") || own["gen_ai.conversation.id"]) return;
    const parent = S.getActiveSpan();
    if (!parent || parent === span) return;
    const id = S.spanToJSON(parent).attributes["gen_ai.conversation.id"];
    if (typeof id === "string") span.setAttribute("gen_ai.conversation.id", id);
  });
  return true;
}

/** Send buffered spans before the process exits. No-op when tracing is off. */
export async function flushTracing(timeoutMs = 5_000): Promise<void> {
  if (!sentry) return;
  await sentry.flush(timeoutMs);
}
