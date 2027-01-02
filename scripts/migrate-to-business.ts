// One-time migration: copies the old top-level collections into one business.
//
//   works, payments, alerts (and clients, students, point_transactions, evidence_records
//   if they exist)   ->   businesses/<id>/<collection>/<same document id>
//
// SAFE BY DEFAULT
//   - Without --commit it is a dry run: it only reads and prints counts.
//   - It COPIES. The original top-level documents stay where they are.
//   - Documents that already exist at the destination are skipped (re-running is safe),
//     unless you pass --overwrite.
//   - --delete-source removes the originals, and only after every document is confirmed
//     at the destination. Take a Firestore export first.
//
//   Dry run:  npm run migrate:business -- --owner-email you@intellex.in
//   Apply:    npm run migrate:business -- --owner-email you@intellex.in --commit
//   Cleanup:  npm run migrate:business -- --owner-email you@intellex.in --commit --delete-source
//
// Options: --business intellex   --name "Intellex"   --budget 10
import { ensureBusiness, ensureOwner, getAdmin, parseArgs, validBusinessId } from './lib/admin';

const COLLECTIONS = ['works', 'payments', 'alerts', 'clients', 'students', 'point_transactions', 'evidence_records'];
const BATCH = 400;

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const businessId = String(args.business || 'intellex');
  const name = String(args.name || 'Intellex');
  const ownerEmail = String(args['owner-email'] || '');
  const budget = Number(args.budget ?? 10);
  const commit = args.commit === true;
  const overwrite = args.overwrite === true;
  const deleteSource = args['delete-source'] === true;

  if (!validBusinessId(businessId) || !ownerEmail.includes('@')) {
    console.error('Usage: npm run migrate:business -- --owner-email <email> [--business intellex] [--name "Intellex"] [--commit] [--overwrite] [--delete-source]');
    process.exit(1);
  }
  if (deleteSource && !commit) {
    console.error('--delete-source only works together with --commit.');
    process.exit(1);
  }

  const admin = await getAdmin();
  const { db } = admin;
  console.log(`Firebase project: ${admin.projectId}`);
  console.log(commit ? 'MODE: COMMIT (writing to Firestore)' : 'MODE: DRY RUN (nothing is written)');
  console.log(`Destination: businesses/${businessId}\n`);

  const created = await ensureBusiness(admin, businessId, { name, monthlyAiBudget: budget, historicalImport: true }, commit);
  console.log(created ? `${commit ? 'Created' : 'Would create'} business "${name}"` : 'Business already exists; left as is');
  console.log(await ensureOwner(admin, businessId, ownerEmail, commit));
  console.log('');

  let allConfirmed = true;
  for (const col of COLLECTIONS) {
    const source = await db.collection(col).get();
    if (source.empty) {
      console.log(`${col.padEnd(20)} 0 documents, skipped`);
      continue;
    }
    const destination = db.collection(`businesses/${businessId}/${col}`);
    const existing = new Set((await destination.select().get()).docs.map((d) => d.id));
    const toCopy = source.docs.filter((d) => overwrite || !existing.has(d.id));
    if (commit) {
      for (let i = 0; i < toCopy.length; i += BATCH) {
        const batch = db.batch();
        toCopy.slice(i, i + BATCH).forEach((d) => batch.set(destination.doc(d.id), d.data()));
        await batch.commit();
      }
    }
    const after = commit ? new Set((await destination.select().get()).docs.map((d) => d.id)) : existing;
    const missing = source.docs.filter((d) => !after.has(d.id)).length;
    console.log(
      `${col.padEnd(20)} ${source.size} at source, ${toCopy.length} ${commit ? 'copied' : 'to copy'}, ` +
        `${source.size - toCopy.length} already there${commit ? `, ${missing} missing after copy` : ''}`
    );
    if (commit && missing > 0) allConfirmed = false;

    if (commit && deleteSource) {
      if (missing > 0) {
        console.log(`${''.padEnd(20)} NOT deleting ${col}: ${missing} documents are not at the destination`);
        continue;
      }
      for (let i = 0; i < source.docs.length; i += BATCH) {
        const batch = db.batch();
        source.docs.slice(i, i + BATCH).forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
      console.log(`${''.padEnd(20)} deleted ${source.size} originals from /${col}`);
    }
  }

  console.log('');
  if (!commit) console.log('Dry run finished. Review the counts, then run again with --commit.');
  else if (!allConfirmed) console.log('Finished with documents missing at the destination. Nothing was deleted for those collections. Run again.');
  else console.log('Finished. Sign in as the owner and check Works, Finance and Alerts before deploying the new firestore.rules.');
}

main().catch((err) => {
  console.error('Migration failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
