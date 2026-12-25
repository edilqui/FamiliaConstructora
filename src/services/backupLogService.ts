import { collection, onSnapshot, query, where, writeBatch } from 'firebase/firestore';
import { db } from '../config/firebase';
import { commitBatch } from './firestoreWrites';
import { addAuditEntry } from './auditService';

// La fecha de la última copia sale del registro de cambios: la ven todos los miembros
export const logBackupCreated = async (totalDocuments: number, actor: { id: string; name: string }): Promise<void> => {
  const batch = writeBatch(db);
  addAuditEntry(batch, {
    action: 'backup',
    entityType: 'backup',
    entityId: new Date().toISOString(),
    summary: `${totalDocuments} documentos guardados`,
    actorId: actor.id,
    actorName: actor.name,
  });
  await commitBatch(batch);
};

/** Fecha de la última copia, o null si no se ha registrado ninguna */
export const subscribeLastBackup = (callback: (date: Date | null) => void) =>
  onSnapshot(
    query(collection(db, 'auditLog'), where('action', '==', 'backup')),
    { includeMetadataChanges: true },
    (snapshot) => {
      // Sin respuesta del servidor, "vacío" no significa que no haya copias
      if (snapshot.empty && snapshot.metadata.fromCache) return;
      const times = snapshot.docs.map((d) => (d.data().createdAt?.toDate() ?? new Date()).getTime());
      callback(times.length ? new Date(Math.max(...times)) : null);
    },
    (error) => console.error('Error al consultar la última copia:', error),
  );
