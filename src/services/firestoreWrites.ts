import {
  doc,
  deleteDoc as fsDeleteDoc,
  setDoc as fsSetDoc,
  updateDoc as fsUpdateDoc,
  type CollectionReference, type DocumentData, type DocumentReference, type UpdateData, type WithFieldValue, type WriteBatch,
} from 'firebase/firestore';
import { settleWrite } from '../lib/offlineWrites';

// Mismas funciones de Firestore, pero sin quedarse esperando cuando no hay internet.
// Los servicios deben usar estas (menos la restauración de copias, que exige conexión).

export const commitBatch = (batch: WriteBatch): Promise<void> => settleWrite(batch.commit());

export const setDoc = (ref: DocumentReference, data: WithFieldValue<DocumentData>): Promise<void> =>
  settleWrite(fsSetDoc(ref, data));

export const updateDoc = (ref: DocumentReference, data: UpdateData<DocumentData>): Promise<void> =>
  settleWrite(fsUpdateDoc(ref, data));

export const deleteDoc = (ref: DocumentReference): Promise<void> => settleWrite(fsDeleteDoc(ref));

export const addDoc = async (parent: CollectionReference, data: WithFieldValue<DocumentData>): Promise<DocumentReference> => {
  const ref = doc(parent);
  await settleWrite(fsSetDoc(ref, data));
  return ref;
};
