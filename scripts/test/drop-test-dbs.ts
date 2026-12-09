/**
 * Drops databases the test suite left behind (e.g. after Ctrl-C):
 * `cofounder_test_<12 hex>` only, and only when nothing is connected to them.
 *
 *   npm run test:cleanup
 */
import postgres from "postgres";
import { ADMIN_URL, leftoverTestDatabases } from "../../tests/helpers/db";

async function main() {
  const names = await leftoverTestDatabases();
  if (names.length === 0) {
    console.log("No leftover test databases.");
  } else {
    const admin = postgres(ADMIN_URL, { max: 1, onnotice: () => {}, ssl: false });
    for (const name of names) {
      try {
        await admin.unsafe(`drop database if exists "${name}"`);
        console.log(`Dropped ${name}`);
      } catch (error) {
        console.log(`Kept ${name}: ${(error as Error).message}`);
      }
    }
    await admin.end({ timeout: 5 });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
