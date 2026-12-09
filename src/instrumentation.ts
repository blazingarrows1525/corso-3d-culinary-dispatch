export async function register() {
  if (
    process.env.NEXT_RUNTIME !== "nodejs" ||
    process.env.NEXT_PHASE?.includes("build")
  ) {
    return;
  }

  const { validateSecretsConfigured } = await import("@/lib/security");
  validateSecretsConfigured();

  if (process.env.NODE_ENV !== "production" || process.env.CORSO_DB_PATH === ":memory:") {
    return;
  }

  try {
    const { getDb } = await import("@/lib/db");
    const { listMenuItems, listRestaurants } = await import("@/lib/queries");
    const { getMlGatesSnapshot } = await import("@/lib/ml/snapshot");
    const warm = Promise.allSettled([
      getDb(),
      listRestaurants(),
      listMenuItems({ featuredOnly: true }),
      getMlGatesSnapshot(),
    ]);
    await Promise.race([
      warm,
      new Promise<void>((resolve) => setTimeout(resolve, 2500)),
    ]);
  } catch {
    // Non-fatal boot warmup
  }
}
