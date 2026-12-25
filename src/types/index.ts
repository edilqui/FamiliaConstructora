export type UserRole = 'member' | 'collaborator';

export interface User {
  id: string;
  name: string;
  email: string;
  approved: boolean; // true si el usuario está aprobado para usar la app
  role: UserRole; // 'member' = participa en división de gastos, 'collaborator' = solo aporta
  approvedBy?: string; // userId del usuario que lo aprobó
  approvedAt?: Date; // Fecha de aprobación
  createdAt?: Date; // Fecha de creación del usuario
}

export interface Project {
  id: string;
  name: string;
  budget: number; // Presupuesto estimado (puede ser 0)
  status: 'active' | 'completed' | 'paused';
  // Reparte el presupuesto entre los integrantes (tabla "le corresponde / ha dado / le falta")
  hasQuota?: boolean;
  memberIds?: string[] | null; // Integrantes con cuota; vacío o null = todos los miembros
}

export interface Category {
  id: string;
  name: string;
  order: number; // Para ordenar las categorías
  isGroup: boolean; // true si es un grupo padre, false si es una categoría normal
  parentId: string | null; // null si es grupo, ID del grupo padre si es categoría
}

// loan: préstamo que recibe el grupo (entra a la caja, no es aporte de nadie)
// loan_repayment: devolución de un préstamo (sale de la caja, no es gasto de la obra)
export type TransactionType = 'expense' | 'contribution' | 'loan' | 'loan_repayment';

export interface Transaction {
  id: string;
  amount: number;
  project: string;
  type: TransactionType;
  projectId: string | null; // null for general contributions
  categoryId: string | null; // null for contributions, required for expenses
  categoryName: string; // Nombre de la categoría para mostrar
  userId: string; // Usuario que hace el aporte o gasto
  registeredBy: string; // Usuario que registra la transacción
  date: Date;
  description: string; // Nombre corto de la transacción
  notes?: string; // Notas adicionales (opcional)
  quantity?: number; // Cantidad de productos (opcional, para gastos detallados)
  unitPrice?: number; // Precio unitario (opcional, para gastos detallados)
  activityId?: string | null; // ID de actividad de obra (opcional)
  activityName?: string | null; // Nombre de la actividad (para mostrar)
  stageId?: string | null; // ID de etapa de obra (opcional)
  stageName?: string | null; // Nombre de la etapa (para mostrar)
  hasReceipt?: boolean; // true si hay foto de recibo en receipts/{id}
  linkedTransactionId?: string; // Pago directo: id de la otra mitad (aporte <-> gasto)
  // Préstamos y devoluciones
  lenderName?: string; // Quién prestó (nombre libre)
  lenderUserId?: string | null; // Si quien prestó usa la app
  dueDate?: Date | null; // Fecha acordada para devolver (opcional, solo préstamos)
  workerId?: string; // Pago o adelanto a un trabajador: se descuenta de lo que se le debe
  // Pagos de antes de llevar los días: a quién fueron. Son historial, no cuentan en el saldo
  workerShares?: { workerId: string; amount: number }[];
  forgiven?: boolean; // Devolución que no salió de la caja: el saldo se perdonó y pasó a ser aporte
  createdAt: Date;
}

export interface UserStats {
  userId: string;
  userName: string;
  totalContributed: number;
  totalExpenses: number;
  share: number; // Parte proporcional de gastos totales (total / 4)
  balance: number; // totalContributed - share
}

export interface ProjectStats {
  projectId: string;
  projectName: string;
  totalSpent: number;
  transactionCount: number;
}

export interface DashboardData {
  users: User[];
  members: User[]; // Solo usuarios con role='member'
  collaborators: User[]; // Solo usuarios con role='collaborator'
  projects: Project[];
  categories: Category[];
  transactions: Transaction[];
  totalInBox: number; // Total aportes - Total gastos
  totalContributions: number; // Total de aportes
  totalExpenses: number; // Total de gastos
  userStats: UserStats[]; // Todos los usuarios
  memberStats: UserStats[]; // Solo miembros (para división de gastos)
  collaboratorStats: UserStats[]; // Solo colaboradores
  memberCount: number; // Cantidad de miembros (para división)
  projectStats: ProjectStats[];
}

export type NotificationType = 'contribution_created' | 'expense_created' | 'loan_created' | 'transaction_edited' | 'transaction_deleted';

export interface Notification {
  id: string;
  type: NotificationType;
  message: string;
  createdBy: string; // userId del usuario que realizó la acción
  createdByName: string; // Nombre del usuario
  createdAt: Date;
  transactionId?: string; // ID de la transacción relacionada
  transactionDescription?: string; // Descripción de la transacción
  amount?: number; // Monto de la transacción
  projectName?: string; // Nombre del proyecto
  readBy: string[]; // Array de userIds que ya la leyeron/eliminaron
}

// --- AVANCE DE OBRA ---
export type StageStatus = 'pending' | 'in_progress' | 'completed' | 'paused';
export type ActivityStatus = 'pending' | 'in_progress' | 'completed';

export interface Stage {
  id: string;
  name: string;
  projectId: string;
  estimatedBudget: number;
  status: StageStatus;
  order: number;
  createdAt: Date;
  completedAt?: Date;
}

export interface Activity {
  id: string;
  name: string;
  stageId: string;
  projectId: string;
  estimatedBudget: number;
  status: ActivityStatus;
  progressPercent: number; // 0-100, avance físico
  order: number;
  createdAt: Date;
  completedAt?: Date;
  plannedStart?: string | null; // 'yyyy-MM-dd'
  plannedEnd?: string | null;
}

// --- BITÁCORA DE OBRA ---
export interface SiteLogEntry {
  id: string;
  date: string; // 'yyyy-MM-dd'
  text: string;
  hasPhoto: boolean;
  activityName?: string;
  authorId: string;
  authorName: string;
  createdAt: Date;
}

// --- REGISTRO DE CAMBIOS ---
export type AuditAction = 'create' | 'update' | 'delete' | 'approve' | 'role_change' | 'user_removed' | 'restore' | 'backup';

export interface AuditChange {
  field: string;
  from: string | number | null;
  to: string | number | null;
}

export interface AuditEntry {
  id: string;
  action: AuditAction;
  entityType: 'transaction' | 'user' | 'backup' | 'commitment' | 'payable' | 'project' | 'stage' | 'activity' | 'worker' | 'workday';
  entityId: string;
  summary: string; // Descripción del movimiento o nombre del usuario afectado
  transactionType: TransactionType | null;
  amount: number | null;
  changes: AuditChange[];
  actorId: string;
  actorName: string;
  createdAt: Date;
}

// --- COMPROMISOS DE APORTE ---
export interface CommitmentPeriod {
  from: string; // Mes en que empieza a regir, 'yyyy-MM'
  amount: number;
}

export interface Commitment {
  userId: string;
  periods: CommitmentPeriod[]; // Ordenados por mes
}

// --- TRABAJADORES ---
// paid: se le paga con plata. contribution: es de la familia y su trabajo cuenta como aporte suyo
export type WorkerKind = 'paid' | 'contribution';

export interface WorkerRate {
  from: string; // Día en que empieza a regir, 'yyyy-MM-dd'
  amount: number;
}

export interface Worker {
  id: string;
  name: string;
  kind: WorkerKind;
  userId: string | null; // Usuario al que se le anota el aporte (solo kind 'contribution')
  allowsExtras: boolean; // Recibe extras por fundición o descarga
  rates: WorkerRate[]; // Valor del día completo
  startDate: string; // Desde cuándo se avisa si falta anotar un día
  active: boolean;
}

// undated: días que se deben sin recordar cuáles fueron. Sin documento = sin anotar
export type WorkDayStatus = 'full' | 'half' | 'absent' | 'undated';

export interface WorkDay {
  id: string; // {workerId}_{fecha}, menos los 'undated'
  workerId: string;
  date: string; // 'yyyy-MM-dd'
  status: WorkDayStatus;
  amount: number; // Lo ganado ese día, sin extras
  extra: number;
  extraReason: string;
  note: string; // Motivo de la falta u observación
  count?: number; // Cantidad de días (solo 'undated')
  projectId: string | null;
  stageId?: string | null;
  stageName?: string | null;
  activityId?: string | null;
  activityName?: string | null;
}

// --- ESTIMADOR DE COSTOS ---
export interface EstimateItem {
  name: string;
  unit: string;
  quantity: number;
  unitPrice: number | null; // null: se usa la última compra registrada
}

export interface Estimate {
  id: string;
  name: string;
  activityId: string | null;
  wastePercent: number;
  laborCost: number;
  items: EstimateItem[];
}

// --- SIMULADOR DE ARRIENDO ---
export interface RentalScenario {
  projectId: string;
  totalCost: number;
  units: number;
  monthlyRentPerUnit: number;
  monthlyExpensesPerUnit: number;
  occupancyPercent: number;
  annualIncreasePercent: number;
}

// --- CUENTAS POR PAGAR ---
export interface Payable {
  id: string;
  supplierName: string;
  supplierPhone?: string;
  description: string;
  amount: number;
  dueDate: Date;
  status: 'pending' | 'paid';
  paidTransactionId?: string; // Gasto con el que se pagó
}

// --- ARQUEO DE CAJA ---
export interface CashCount {
  id: string;
  countedAmount: number; // Efectivo contado físicamente
  expectedAmount: number; // Saldo teórico de caja al momento del conteo
  difference: number; // countedAmount - expectedAmount (0 = cuadró)
  countedBy: string; // userId de quien contó
  countedByName: string;
  notes?: string;
  createdAt: Date;
}

// --- TAREAS / NOTAS ---
export interface Task {
  id: string;
  title: string;
  completed: boolean;
  createdAt: Date;
  createdBy: string; // userId del usuario que creó la tarea
  createdByName: string; // Nombre del usuario que creó la tarea
  completedAt?: Date;
}

// --- BRASS BIRMINGHAM ---
export type BrassEra = 'canal' | 'rail';
export type BrassGameStatus = 'active' | 'finished' | 'discarded';
// 'playing' = turno corriendo, 'paused' = cronómetro detenido,
// 'roundEnd' = ingresando gastos de la ronda, 'eraEnd' = pregunta de continuar a ferrocarril,
// 'scoring' = ingresando puntos de victoria finales
export type BrassPhase = 'playing' | 'paused' | 'roundEnd' | 'eraEnd' | 'scoring';

export interface BrassPlayer {
  userId: string;
  name: string;
  totalTimeMs: number; // tiempo acumulado de todos sus turnos
  turnCount: number;
  overtimeCount: number; // turnos en que superó el límite
  overtimeTotalMs: number; // total de tiempo en exceso
  points?: number; // PV finales (solo al terminar)
  position?: number; // 1 = ganador; empates comparten posición
  avgTurnMs?: number; // promedio por turno (calculado al guardar)
}

export interface BrassRoundRecord {
  era: BrassEra;
  round: number;
  spending: Record<string, number>; // userId -> monedas gastadas en la ronda
}

export interface BrassGame {
  id: string;
  status: BrassGameStatus;
  phase: BrassPhase;
  players: BrassPlayer[]; // el orden del array ES el orden de turno actual
  turnLimitSec: number;
  roundsPerEra: number;
  era: BrassEra;
  round: number; // 1-based dentro de la era
  currentPlayerIndex: number;
  turnStartedAt: number | null; // epoch ms; null si pausado o entre rondas
  turnAccumulatedMs: number; // tiempo del turno actual acumulado antes de pausas
  gameStartedAt: number; // epoch ms
  rounds: BrassRoundRecord[]; // gastos registrados de cada ronda
  undoSnapshot: string | null; // JSON del estado previo a "Siguiente jugador"
  undoAt: number | null; // epoch ms de cuándo se creó el snapshot
  playerCount: number;
  createdBy: string;
  updatedAt: Date;
  // Campos de resultado (al pasar a 'finished')
  finishedAt?: Date;
  durationMs?: number;
  playedRailEra?: boolean;
  winnerIds?: string[]; // array por si hay empate en PV
}
