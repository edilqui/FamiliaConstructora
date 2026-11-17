import type { Project, Transaction, User } from '../types';

export const isMemberUser = (u: User) => u.role === 'member' || u.role === undefined;

// Integrantes con cuota: los elegidos en el proyecto, o todos los miembros
export function projectParticipants(project: Project, users: User[]): User[] {
  const members = users.filter(isMemberUser);
  if (!project.hasQuota || !project.memberIds?.length) return members;
  const chosen = new Set(project.memberIds);
  return members.filter((u) => chosen.has(u.id));
}

// El proyecto principal recibe lo que sobra de cada aporte. Solo puede haber uno.
const isPrincipal = (p: Project) => !!p.hasQuota && p.status === 'active';

export interface ParticipantQuota {
  userId: string;
  name: string;
  expected: number; // Le corresponde
  given: number; // Ha dado a este proyecto
  remaining: number; // Le falta (0 si ya completó)
  surplus: number; // Dio de más (queda a favor en este proyecto)
}

export interface ProjectQuota {
  base: number; // Monto que se reparte
  baseIsBudget: boolean; // false: terminado o sin presupuesto, se reparte lo gastado
  spent: number;
  participants: ParticipantQuota[];
  othersGiven: number; // Aportes de colaboradores (solo en el proyecto principal)
  totalGiven: number;
  // Hay más de un proyecto principal: no se puede saber a cuál va lo que sobra
  ambiguous: boolean;
  isPrincipal: boolean;
}

/**
 * Los aportes no tienen proyecto: todo entra a la misma caja. Lo dado a cada proyecto
 * se deduce de lo gastado, porque cada gasto sí tiene proyecto:
 *  - A los proyectos terminados, en pausa o sin cuota, cada integrante les aporta su parte
 *    de lo que costaron (lo gastado ÷ sus integrantes).
 *  - Al proyecto principal (con cuota y activo) le corresponde lo que sobra de todo lo que
 *    cada persona ha aportado, después de cubrir su parte de los demás proyectos.
 */
export function computeProjectQuota(project: Project, transactions: Transaction[], users: User[], projects: Project[]): ProjectQuota {
  const spentOf = (id: string) => transactions
    .filter((t) => t.type === 'expense' && t.projectId === id)
    .reduce((s, t) => s + t.amount, 0);
  const spent = spentOf(project.id);
  const baseIsBudget = project.budget > 0 && project.status !== 'completed';
  const base = baseIsBudget ? project.budget : spent;

  const totalBy = new Map<string, number>();
  for (const t of transactions) {
    if (t.type === 'contribution') totalBy.set(t.userId, (totalBy.get(t.userId) ?? 0) + t.amount);
  }

  const principal = isPrincipal(project);
  const ambiguous = principal && projects.filter(isPrincipal).length > 1;

  // Parte de cada persona en los proyectos que no son principales
  const nonPrincipalShare = (userId: string) => projects
    .filter((p) => !isPrincipal(p))
    .reduce((sum, p) => {
      const people = projectParticipants(p, users);
      return people.some((u) => u.id === userId) ? sum + spentOf(p.id) / people.length : sum;
    }, 0);

  const people = projectParticipants(project, users);
  const expected = people.length > 0 ? base / people.length : 0;
  const participants = people
    .map((u) => {
      const total = totalBy.get(u.id) ?? 0;
      const given = principal
        ? Math.max(0, total - nonPrincipalShare(u.id))
        // Proyecto cerrado o de apoyo: se cubre con lo aportado, hasta su parte
        : Math.min(expected, total);
      return {
        userId: u.id,
        name: u.name,
        expected,
        given,
        remaining: Math.max(0, expected - given),
        surplus: Math.max(0, given - expected),
      };
    })
    .sort((a, b) => b.given - a.given);

  // Lo que aportan los colaboradores ayuda a completar el proyecto principal
  const othersGiven = principal
    ? Array.from(totalBy.entries())
      .filter(([id]) => users.some((u) => u.id === id && !isMemberUser(u)))
      .reduce((s, [, v]) => s + v, 0)
    : 0;
  const totalGiven = participants.reduce((s, p) => s + p.given, 0) + othersGiven;

  return { base, baseIsBudget, spent, participants, othersGiven, totalGiven, ambiguous, isPrincipal: principal };
}

export interface GoalPart {
  projectId: string;
  name: string;
  amount: number; // Parte de la persona en ese proyecto
  basis: 'budget' | 'spent'; // Presupuesto (proyecto principal) o lo que costó (los demás)
}

export interface ContributionGoal {
  goal: number; // Meta total de la persona
  contributed: number;
  remaining: number;
  percent: number; // 0-100
  parts: GoalPart[]; // De qué se compone la meta, mayor primero
}

/**
 * Meta de aportes de un miembro, con la misma lógica de la tabla por proyecto:
 * su parte del presupuesto del proyecto principal + su parte de lo que costaron
 * los demás proyectos (terminados, en pausa o de apoyo).
 * Así, "le falta" coincide con lo que le falta en el proyecto principal.
 */
export function computeContributionGoal(userId: string, transactions: Transaction[], users: User[], projects: Project[]): ContributionGoal {
  const spentOf = (id: string) => transactions
    .filter((t) => t.type === 'expense' && t.projectId === id)
    .reduce((s, t) => s + t.amount, 0);
  const parts: GoalPart[] = [];
  for (const p of projects) {
    const people = projectParticipants(p, users);
    if (!people.some((u) => u.id === userId)) continue;
    const principal = isPrincipal(p);
    const base = principal ? (p.budget > 0 ? p.budget : spentOf(p.id)) : spentOf(p.id);
    const amount = base / people.length;
    if (amount > 0) parts.push({ projectId: p.id, name: p.name.trim(), amount, basis: principal && p.budget > 0 ? 'budget' : 'spent' });
  }
  parts.sort((a, b) => b.amount - a.amount);
  const goal = parts.reduce((s, p) => s + p.amount, 0);
  const contributed = transactions
    .filter((t) => t.type === 'contribution' && t.userId === userId)
    .reduce((s, t) => s + t.amount, 0);
  return {
    goal,
    contributed,
    remaining: Math.max(0, goal - contributed),
    percent: goal > 0 ? Math.min(100, (contributed / goal) * 100) : 0,
    parts,
  };
}
