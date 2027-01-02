// Runs against the Firestore emulator:  npm run test:rules
import { after, before, test } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';

let env: RulesTestEnvironment;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'adminlink-rules-test',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'businesses/biz-a'), { name: 'Alpha' });
    await setDoc(doc(db, 'businesses/biz-b'), { name: 'Beta' });
    await setDoc(doc(db, 'businesses/biz-a/members/alice'), { role: 'owner' });
    await setDoc(doc(db, 'businesses/biz-a/members/mia'), { role: 'manager' });
    await setDoc(doc(db, 'businesses/biz-a/members/vic'), { role: 'viewer' });
    await setDoc(doc(db, 'businesses/biz-b/members/bob'), { role: 'owner' });
    await setDoc(doc(db, 'businesses/biz-a/works/w1'), { projectName: 'A work' });
    await setDoc(doc(db, 'businesses/biz-b/works/w1'), { projectName: 'B work' });
    await setDoc(doc(db, 'businesses/biz-a/payments/p1'), { amount: 100 });
    await setDoc(doc(db, 'businesses/biz-b/memory/m1'), { text: 'B secret' });
    await setDoc(doc(db, 'businesses/biz-a/memory/m1'), { text: 'A fact' });
    await setDoc(doc(db, 'businesses/biz-a/chats/c1'), { uid: 'alice' });
    await setDoc(doc(db, 'businesses/biz-a/usage/u1'), { costUsd: 1 });
    await setDoc(doc(db, 'works/legacy'), { projectName: 'old top-level work' });
    await setDoc(doc(db, 'users/alice'), { businessIds: ['biz-a'] });
  });
});

after(async () => {
  await env.cleanup();
});

const as = (uid: string) => env.authenticatedContext(uid).firestore();

test('signed-out users can read nothing', async () => {
  const db = env.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(db, 'businesses/biz-a')));
  await assertFails(getDocs(collection(db, 'businesses/biz-a/works')));
  await assertFails(getDoc(doc(db, 'works/legacy')));
});

test('a member of A cannot read or write anything in B', async () => {
  const alice = as('alice');
  await assertSucceeds(getDocs(collection(alice, 'businesses/biz-a/works')));
  await assertFails(getDoc(doc(alice, 'businesses/biz-b')));
  await assertFails(getDocs(collection(alice, 'businesses/biz-b/works')));
  await assertFails(getDoc(doc(alice, 'businesses/biz-b/works/w1')));
  await assertFails(getDoc(doc(alice, 'businesses/biz-b/memory/m1')));
  await assertFails(getDocs(collection(alice, 'businesses/biz-b/members')));
  await assertFails(setDoc(doc(alice, 'businesses/biz-b/works/x'), { projectName: 'intruder' }));
  await assertFails(updateDoc(doc(alice, 'businesses/biz-b/works/w1'), { projectName: 'changed' }));
});

test('nobody can make themselves a member or change a role from the browser', async () => {
  await assertFails(setDoc(doc(as('alice'), 'businesses/biz-b/members/alice'), { role: 'owner' }));
  await assertFails(setDoc(doc(as('vic'), 'businesses/biz-a/members/vic'), { role: 'owner' }));
  await assertFails(setDoc(doc(as('stranger'), 'businesses/new-biz'), { name: 'mine' }));
  await assertFails(setDoc(doc(as('alice'), 'users/alice'), { businessIds: ['biz-a', 'biz-b'] }));
});

test('roles: viewer reads, manager edits works, only owner touches payments and deletes', async () => {
  await assertSucceeds(getDoc(doc(as('vic'), 'businesses/biz-a/works/w1')));
  await assertFails(setDoc(doc(as('vic'), 'businesses/biz-a/works/new'), { projectName: 'x' }));
  await assertSucceeds(setDoc(doc(as('mia'), 'businesses/biz-a/works/new'), { projectName: 'x' }));
  await assertFails(deleteDoc(doc(as('mia'), 'businesses/biz-a/works/new')));
  await assertSucceeds(deleteDoc(doc(as('alice'), 'businesses/biz-a/works/new')));
  await assertFails(getDoc(doc(as('mia'), 'businesses/biz-a/payments/p1')));
  await assertSucceeds(getDoc(doc(as('alice'), 'businesses/biz-a/payments/p1')));
});

test('memory is readable by owner and manager only and never writable from the browser', async () => {
  await assertSucceeds(getDoc(doc(as('mia'), 'businesses/biz-a/memory/m1')));
  await assertFails(getDoc(doc(as('vic'), 'businesses/biz-a/memory/m1')));
  await assertFails(setDoc(doc(as('alice'), 'businesses/biz-a/memory/m2'), { text: 'x' }));
});

test('chats, usage and the old top-level collections are closed to the browser', async () => {
  const alice = as('alice');
  await assertFails(getDoc(doc(alice, 'businesses/biz-a/chats/c1')));
  await assertFails(getDoc(doc(alice, 'businesses/biz-a/usage/u1')));
  await assertFails(getDoc(doc(alice, 'works/legacy')));
  await assertFails(setDoc(doc(alice, 'works/legacy2'), { a: 1 }));
  await assertSucceeds(getDoc(doc(alice, 'users/alice')));
  await assertFails(getDoc(doc(as('bob'), 'users/alice')));
});
