// Adds a new business and its first owner.
//
//   npm run create:business -- --id acme --name "Acme Traders" --owner-email owner@acme.com --commit
//
// Without --commit it only prints what it would do.
import { ensureBusiness, ensureOwner, getAdmin, parseArgs, validBusinessId } from './lib/admin';

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const id = String(args.id || '');
  const name = String(args.name || '');
  const ownerEmail = String(args['owner-email'] || '');
  const budget = Number(args.budget ?? 10);
  const commit = args.commit === true;
  if (!validBusinessId(id) || !name || !ownerEmail.includes('@') || !(budget >= 0)) {
    console.error('Usage: npm run create:business -- --id <lowercase-id> --name "<Name>" --owner-email <email> [--budget <USD per month>] [--commit]');
    process.exit(1);
  }
  const admin = await getAdmin();
  console.log(`Firebase project: ${admin.projectId}${commit ? '' : '   (dry run, nothing is written)'}`);
  const created = await ensureBusiness(admin, id, { name, monthlyAiBudget: budget, historicalImport: false }, commit);
  console.log(created ? `${commit ? 'Created' : 'Would create'} business "${name}" (${id}), AI budget $${budget}/month` : `Business ${id} already exists; left as is`);
  console.log(await ensureOwner(admin, id, ownerEmail, commit));
  if (!commit) console.log('Run again with --commit to apply.');
}

main().catch((err) => {
  console.error('Failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
