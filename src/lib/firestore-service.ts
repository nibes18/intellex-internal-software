import {
  collection,
  doc,
  getDocs,
  setDoc,
  updateDoc,
  onSnapshot,
  query,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, isFirebaseConfigured } from './firebase';
import type { Work, Payment, Student, Client, Alert, PointTransaction, EvidenceRecord } from '@/types';
import { historicalWorks, HISTORICAL_IMPORT_VERSION } from './historical-import';

// Every collection lives under one business: businesses/{businessId}/{collection}.
// Firestore rules only allow members of that business to read or write it.
export function businessCollection(businessId: string, name: string): string {
  return `businesses/${businessId}/${name}`;
}

export const COLLECTIONS = {
  WORKS: 'works',
  PAYMENTS: 'payments',
  STUDENTS: 'students',
  CLIENTS: 'clients',
  ALERTS: 'alerts',
  POINTS: 'point_transactions',
  EVIDENCE: 'evidence_records',
} as const;

// Helper to check if Firestore is accessible
export function canUseFirestore(): boolean {
  return Boolean(isFirebaseConfigured && db);
}

// Generate initial payments list from existing works
export function generateInitialPayments(worksList: Work[]): Payment[] {
  const payments: Payment[] = [];
  worksList.filter((w) => !w.isHistorical).forEach((w) => {
    if (w.advanceReceived > 0) {
      payments.push({
        id: `pay-adv-${w.id}`,
        paymentId: `PAY-${w.workId}-01`,
        workId: w.id,
        clientName: w.clientName,
        amount: w.advanceReceived,
        type: 'Advance',
        date: w.startDate,
        status: 'Received',
        paymentMethod: 'Bank Transfer',
        note: 'Advance payment recorded',
        createdBy: 'Owner',
        createdAt: w.createdAt,
      });
    }
    if (w.secondPayment > 0) {
      payments.push({
        id: `pay-sec-${w.id}`,
        paymentId: `PAY-${w.workId}-02`,
        workId: w.id,
        clientName: w.clientName,
        amount: w.secondPayment,
        type: 'Second Payment',
        date: w.updatedAt || w.startDate,
        status: 'Received',
        paymentMethod: 'UPI',
        note: 'Second stage payment',
        createdBy: 'Owner',
        createdAt: w.updatedAt || w.createdAt,
      });
    }
    if (w.finalPayment > 0) {
      payments.push({
        id: `pay-fin-${w.id}`,
        paymentId: `PAY-${w.workId}-03`,
        workId: w.id,
        clientName: w.clientName,
        amount: w.finalPayment,
        type: 'Final Payment',
        date: w.actualCompletionDate || w.updatedAt || w.startDate,
        status: 'Received',
        paymentMethod: 'Bank Transfer',
        note: 'Final settlement',
        createdBy: 'Owner',
        createdAt: w.actualCompletionDate || w.createdAt,
      });
    }
  });
  return payments;
}

/**
 * Upgrade historical works in an existing database to the current import version.
 * Records already on HISTORICAL_IMPORT_VERSION are left alone, so admin edits
 * made after the import are never overwritten. Documents use the work's stable
 * id (hist-N for WRK-000N), so running this again does not create duplicates.
 */
export async function syncHistoricalWorksInFirestore(businessId: string): Promise<number> {
  if (!canUseFirestore() || !db) return 0;
  // Preview deployments set this flag so they never write the historical import to the live database.
  if (process.env.NEXT_PUBLIC_DISABLE_HISTORICAL_SYNC === 'true') return 0;

  try {
    const snapshot = await getDocs(collection(db, businessCollection(businessId, COLLECTIONS.WORKS)));
    const existing = new Map<string, Work>();
    snapshot.forEach((d) => existing.set(d.id, d.data() as Work));

    const batch = writeBatch(db);
    let written = 0;
    historicalWorks.forEach((work) => {
      const current = existing.get(work.id);
      if (current && current.importVersion === HISTORICAL_IMPORT_VERSION) return;
      batch.set(doc(db!, businessCollection(businessId, COLLECTIONS.WORKS), work.id), work);
      written += 1;
    });

    if (written > 0) {
      await batch.commit();
      console.log(`[Firestore] Historical works upgraded to ${HISTORICAL_IMPORT_VERSION}: ${written} records`);
    }
    return written;
  } catch (error) {
    console.error('[Firestore] Error syncing historical works:', error);
    return 0;
  }
}

/**
 * Real-time subscription to a collection
 */
export function subscribeToCollection<T>(
  businessId: string,
  collectionName: string,
  onData: (data: T[]) => void,
  onError?: (error: Error) => void
): Unsubscribe | null {
  if (!canUseFirestore() || !db) return null;

  try {
    const q = query(collection(db, businessCollection(businessId, collectionName)));
    return onSnapshot(
      q,
      (snapshot) => {
        const items = snapshot.docs.map((d) => ({
          id: d.id,
          ...d.data(),
        })) as unknown as T[];
        onData(items);
      },
      (err) => {
        console.warn(`[Firestore] Listener error on ${collectionName}:`, err);
        onError?.(err);
      }
    );
  } catch (err) {
    console.warn(`[Firestore] Failed to subscribe to ${collectionName}:`, err);
    return null;
  }
}

/**
 * Record a payment in Firestore and update the associated work & client balances
 */
export async function recordPaymentInFirestore(businessId: string, paymentData: {
  workId: string;
  amount: number;
  type: 'Advance' | 'Second Payment' | 'Final Payment' | 'Other';
  paymentMethod: string;
  note?: string;
  date?: string;
  targetWork?: Work;
  targetClient?: Client;
}): Promise<Payment | null> {
  if (!canUseFirestore() || !db) return null;

  try {
    const today = paymentData.date || new Date().toISOString().split('T')[0];
    const newPaymentId = `pay-${Date.now()}`;
    const paymentRecord: Payment = {
      id: newPaymentId,
      paymentId: `PAY-${paymentData.targetWork?.workId || 'WORK'}-${Date.now().toString().slice(-4)}`,
      workId: paymentData.workId,
      clientName: paymentData.targetWork?.clientName || 'Client',
      amount: paymentData.amount,
      type: paymentData.type,
      date: today,
      status: 'Received',
      paymentMethod: paymentData.paymentMethod || 'UPI',
      note: paymentData.note || `${paymentData.type} payment recorded`,
      createdBy: 'Owner',
      createdAt: new Date().toISOString(),
    };

    const batch = writeBatch(db);

    // Save payment
    const paymentRef = doc(db, businessCollection(businessId, COLLECTIONS.PAYMENTS), newPaymentId);
    batch.set(paymentRef, paymentRecord);

    // Update work
    if (paymentData.targetWork) {
      let advanceReceived = paymentData.targetWork.advanceReceived;
      let secondPayment = paymentData.targetWork.secondPayment;
      let finalPayment = paymentData.targetWork.finalPayment;

      if (paymentData.type === 'Advance') {
        advanceReceived += paymentData.amount;
      } else if (paymentData.type === 'Second Payment') {
        secondPayment += paymentData.amount;
      } else if (paymentData.type === 'Final Payment') {
        finalPayment += paymentData.amount;
      } else {
        if (advanceReceived === 0) advanceReceived += paymentData.amount;
        else if (secondPayment === 0) secondPayment += paymentData.amount;
        else finalPayment += paymentData.amount;
      }

      const totalCollected = advanceReceived + secondPayment + finalPayment;
      const remainingPayment = Math.max(0, paymentData.targetWork.totalBudget - totalCollected);
      const totalExpenses =
        paymentData.targetWork.developerPayment +
        paymentData.targetWork.designerPayment +
        paymentData.targetWork.domainCost +
        paymentData.targetWork.hostingCost +
        paymentData.targetWork.otherExpenses;
      const actualProfit =
        paymentData.targetWork.currentStage === 'COMPLETED'
          ? Math.max(0, totalCollected - totalExpenses)
          : paymentData.targetWork.actualProfit;

      const workRef = doc(db, businessCollection(businessId, COLLECTIONS.WORKS), paymentData.workId);
      batch.update(workRef, {
        advanceReceived,
        secondPayment,
        finalPayment,
        remainingPayment,
        actualProfit,
        updatedAt: today,
      });
    }

    // Update client pending payment
    if (paymentData.targetClient) {
      const clientRef = doc(db, businessCollection(businessId, COLLECTIONS.CLIENTS), paymentData.targetClient.id);
      batch.update(clientRef, {
        pendingPayment: Math.max(0, paymentData.targetClient.pendingPayment - paymentData.amount),
      });
    }

    await batch.commit();
    return paymentRecord;
  } catch (error) {
    console.error('[Firestore] Error recording payment in Firestore:', error);
    return null;
  }
}

/**
 * Update a work document in Firestore
 */
export async function updateWorkInFirestore(businessId: string, workId: string, updates: Partial<Work>): Promise<boolean> {
  if (!canUseFirestore() || !db) return false;

  try {
    const workRef = doc(db, businessCollection(businessId, COLLECTIONS.WORKS), workId);
    await updateDoc(workRef, updates);
    return true;
  } catch (error) {
    console.error('[Firestore] Error updating work:', error);
    return false;
  }
}

/**
 * Add a new work document in Firestore
 */
export async function addWorkToFirestore(businessId: string, work: Work): Promise<boolean> {
  if (!canUseFirestore() || !db) return false;

  try {
    const workRef = doc(db, businessCollection(businessId, COLLECTIONS.WORKS), work.id);
    await setDoc(workRef, work);
    return true;
  } catch (error) {
    console.error('[Firestore] Error adding work:', error);
    return false;
  }
}

/**
 * Add a new student document in Firestore
 */
export async function addStudentToFirestore(businessId: string, student: Student): Promise<boolean> {
  if (!canUseFirestore() || !db) return false;

  try {
    const studentRef = doc(db, businessCollection(businessId, COLLECTIONS.STUDENTS), student.id);
    await setDoc(studentRef, student);
    return true;
  } catch (error) {
    console.error('[Firestore] Error adding student:', error);
    return false;
  }
}

/**
 * Add a new alert in Firestore
 */
export async function addAlertToFirestore(businessId: string, alert: Alert): Promise<boolean> {
  if (!canUseFirestore() || !db) return false;

  try {
    const alertRef = doc(db, businessCollection(businessId, COLLECTIONS.ALERTS), alert.id);
    await setDoc(alertRef, alert);
    return true;
  } catch (error) {
    console.error('[Firestore] Error adding alert:', error);
    return false;
  }
}

/**
 * Mark an alert as completed in Firestore
 */
export async function updateAlertInFirestore(businessId: string, alertId: string, updates: Partial<Alert>): Promise<boolean> {
  if (!canUseFirestore() || !db) return false;

  try {
    const alertRef = doc(db, businessCollection(businessId, COLLECTIONS.ALERTS), alertId);
    await updateDoc(alertRef, updates);
    return true;
  } catch (error) {
    console.error('[Firestore] Error updating alert:', error);
    return false;
  }
}

/**
 * Record a point transaction and update student points in Firestore
 */
export async function addPointTransactionToFirestore(
  businessId: string,
  studentId: string,
  transaction: PointTransaction,
  updatedPoints: { currentPoints: number; totalPositivePoints: number; totalNegativePoints: number }
): Promise<boolean> {
  if (!canUseFirestore() || !db) return false;

  try {
    const batch = writeBatch(db);
    const pointRef = doc(db, businessCollection(businessId, COLLECTIONS.POINTS), transaction.id);
    batch.set(pointRef, { ...transaction, studentId });

    const studentRef = doc(db, businessCollection(businessId, COLLECTIONS.STUDENTS), studentId);
    batch.update(studentRef, updatedPoints);

    await batch.commit();
    return true;
  } catch (error) {
    console.error('[Firestore] Error recording point transaction:', error);
    return false;
  }
}

/**
 * Record evidence in Firestore
 */
export async function addEvidenceToFirestore(
  businessId: string,
  studentId: string,
  evidence: EvidenceRecord
): Promise<boolean> {
  if (!canUseFirestore() || !db) return false;

  try {
    const evidenceRef = doc(db, businessCollection(businessId, COLLECTIONS.EVIDENCE), evidence.id);
    await setDoc(evidenceRef, { ...evidence, studentId });
    return true;
  } catch (error) {
    console.error('[Firestore] Error saving evidence:', error);
    return false;
  }
}

