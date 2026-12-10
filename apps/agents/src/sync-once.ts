import { syncRwaAssets } from './sync.js';

async function main() {
  const result = await syncRwaAssets(true);
  console.log(JSON.stringify(result, null, 2));
}

main().catch((err) => {
  console.error('[sync-once] Fatal error:', err);
  process.exit(1);
});
