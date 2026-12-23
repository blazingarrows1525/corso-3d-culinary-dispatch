/**
 * Connects the live site to the Postgres address saved as DATABASE_URL in .env.local:
 * tests it, prepares the tables and menu, saves it on Vercel as a secret, then redeploys.
 * The address is never printed. Needs `vercel login` and a linked project.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { parseEnv } from "node:util";

const LIVE = "corso-3d-culinary-dispatch.vercel.app";
const stop = (message) => {
  console.error(`Stopped: ${message}`);
  process.exit(1);
};
const run = (step, command, options) => {
  console.log(`\n${step}`);
  if (spawnSync(command, { shell: true, stdio: "inherit", ...options }).status !== 0) stop(`"${step}" did not work.`);
};

const local = fs.existsSync(".env.local") ? parseEnv(fs.readFileSync(".env.local", "utf8")) : {};
const url = local.DATABASE_URL?.trim() ?? "";
if (!/^postgres(ql)?:\/\/[^/]+@[^/]+\//.test(url)) stop("DATABASE_URL in .env.local is not a Postgres address.");

run("1 of 3: Testing the database and preparing the menu", "npm run --silent db:seed", {
  env: { ...process.env, ...local, DATABASE_URL: url },
});
run("2 of 3: Saving the address on Vercel", "vercel env add DATABASE_URL production --sensitive --force --yes", {
  input: url,
  stdio: ["pipe", "inherit", "inherit"],
});
run("3 of 3: Redeploying the live site", `vercel redeploy ${LIVE} --target production`);

const health = await fetch(`https://${LIVE}/api/health`, { cache: "no-store" }).then((r) => r.json(), () => null);
if (health?.dialect !== "postgres") stop("the live site is still not using the database.");
console.log("\nDone. The live site now keeps orders and sign-ins.");
