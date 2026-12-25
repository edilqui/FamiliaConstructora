import { collection, doc, query, where, getDocs, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '../config/firebase';
import { commitBatch } from './firestoreWrites';
import { addAuditEntry } from './auditService';
import type { Project, User } from '../types';

interface CreateProjectParams {
  name: string;
  budget: number;
  status: 'active' | 'paused' | 'completed';
  hasQuota: boolean;
  memberIds: string[] | null;
}

interface Actor {
  id: string;
  name: string;
}

const STATUS_LABELS = { active: 'Activo', paused: 'Pausado', completed: 'Terminado' };

// Lo que cambia la cuota de cada integrante debe quedar en el registro de cambios.
// Los nombres se guardan como texto para que se entiendan aunque alguien salga de la app.
const auditValues = (project: CreateProjectParams, memberNames: Map<string, string>) => ({
  name: project.name,
  budget: project.budget,
  projectStatus: STATUS_LABELS[project.status],
  hasQuota: project.hasQuota ? 'Sí' : 'No',
  members: project.memberIds?.length
    ? project.memberIds.map((id) => memberNames.get(id) ?? 'Usuario').sort().join(', ')
    : 'Todos',
});

/**
 * Crea un nuevo proyecto
 */
export const createProject = async (params: CreateProjectParams, actor: Actor): Promise<void> => {
  const { name, budget, status, hasQuota, memberIds } = params;

  const projectRef = doc(collection(db, 'projects'));
  const batch = writeBatch(db);
  batch.set(projectRef, {
    name,
    budget,
    status,
    hasQuota,
    memberIds,
    totalSpent: 0,
    createdAt: serverTimestamp(),
  });
  addAuditEntry(batch, {
    action: 'create',
    entityType: 'project',
    entityId: projectRef.id,
    summary: name,
    changes: [{ field: 'budget', from: null, to: budget }],
    actorId: actor.id,
    actorName: actor.name,
  });
  await commitBatch(batch);
};

/**
 * Actualiza un proyecto existente
 */
export const updateProject = async (before: Project, params: CreateProjectParams, users: User[], actor: Actor): Promise<void> => {
  const { name, budget, status, hasQuota, memberIds } = params;

  const batch = writeBatch(db);
  batch.update(doc(db, 'projects', before.id), {
    name,
    budget,
    status,
    hasQuota,
    memberIds,
    updatedAt: serverTimestamp(),
  });

  const memberNames = new Map(users.map((u) => [u.id, u.name]));
  const from = auditValues({ ...before, hasQuota: !!before.hasQuota, memberIds: before.memberIds ?? null }, memberNames);
  const to = auditValues(params, memberNames);
  const changes = (Object.keys(to) as (keyof typeof to)[])
    .filter((field) => (from[field] ?? null) !== (to[field] ?? null))
    .map((field) => ({ field, from: from[field] ?? null, to: to[field] ?? null }));
  if (changes.length > 0) {
    addAuditEntry(batch, {
      action: 'update',
      entityType: 'project',
      entityId: before.id,
      summary: name,
      changes,
      actorId: actor.id,
      actorName: actor.name,
    });
  }
  await commitBatch(batch);
};

/**
 * Obtiene el número de transacciones que usan un proyecto
 */
export const getProjectUsageCount = async (projectId: string): Promise<number> => {
  const transactionsRef = collection(db, 'transactions');
  const q = query(transactionsRef, where('projectId', '==', projectId));
  const snapshot = await getDocs(q);
  return snapshot.size;
};

/**
 * Obtiene estadísticas de un proyecto
 */
export const getProjectStats = async (projectId: string): Promise<{
  totalSpent: number;
  transactionCount: number;
  contributionCount: number;
  expenseCount: number;
}> => {
  const transactionsRef = collection(db, 'transactions');
  const q = query(transactionsRef, where('projectId', '==', projectId));
  const snapshot = await getDocs(q);

  let totalSpent = 0;
  let contributionCount = 0;
  let expenseCount = 0;

  snapshot.forEach((doc) => {
    const transaction = doc.data();
    if (transaction.type === 'expense') {
      totalSpent += transaction.amount;
      expenseCount++;
    } else if (transaction.type === 'contribution') {
      contributionCount++;
    }
  });

  return {
    totalSpent,
    transactionCount: snapshot.size,
    contributionCount,
    expenseCount,
  };
};

/**
 * Elimina un proyecto si no está en uso
 * @returns { success: boolean, message: string, usageCount?: number }
 */
export const deleteProject = async (project: Project, actor: Actor): Promise<{ success: boolean; message: string; usageCount?: number }> => {
  try {
    // Verificar si el proyecto está en uso
    const usageCount = await getProjectUsageCount(project.id);

    if (usageCount > 0) {
      return {
        success: false,
        message: `No se puede eliminar. Este proyecto tiene ${usageCount} transacción(es) asociadas.`,
        usageCount,
      };
    }

    // Si no está en uso, eliminar
    const batch = writeBatch(db);
    batch.delete(doc(db, 'projects', project.id));
    addAuditEntry(batch, {
      action: 'delete',
      entityType: 'project',
      entityId: project.id,
      summary: project.name,
      changes: [{ field: 'budget', from: project.budget ?? null, to: null }],
      actorId: actor.id,
      actorName: actor.name,
    });
    await commitBatch(batch);

    return {
      success: true,
      message: 'Proyecto eliminado exitosamente',
    };
  } catch (error) {
    console.error('Error al eliminar proyecto:', error);
    return {
      success: false,
      message: 'Error al eliminar el proyecto. Intenta nuevamente.',
    };
  }
};

/**
 * Obtiene estadísticas para todos los proyectos
 */
export const getAllProjectsStats = async (projects: Project[]): Promise<Map<string, {
  totalSpent: number;
  transactionCount: number;
  contributionCount: number;
  expenseCount: number;
}>> => {
  const projectsStats = new Map();

  // Obtener todas las transacciones una sola vez
  const transactionsRef = collection(db, 'transactions');
  const snapshot = await getDocs(transactionsRef);

  // Inicializar stats para cada proyecto
  projects.forEach((project) => {
    projectsStats.set(project.id, {
      totalSpent: 0,
      transactionCount: 0,
      contributionCount: 0,
      expenseCount: 0,
    });
  });

  // Calcular stats por proyecto
  snapshot.forEach((doc) => {
    const transaction = doc.data();
    const projectId = transaction.projectId;

    if (projectId && projectsStats.has(projectId)) {
      const stats = projectsStats.get(projectId);
      stats.transactionCount++;

      if (transaction.type === 'expense') {
        stats.totalSpent += transaction.amount;
        stats.expenseCount++;
      } else if (transaction.type === 'contribution') {
        stats.contributionCount++;
      }
    }
  });

  return projectsStats;
};
