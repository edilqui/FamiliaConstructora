import { useState, useEffect, useMemo } from 'react';
import { collection, onSnapshot, query } from 'firebase/firestore';
import { auth, db } from '../config/firebase';
import { User, Project, Category, Transaction, DashboardData, UserStats, ProjectStats } from '../types';
import { toast } from '../store/useToastStore';
import { cashEffect } from '../lib/loans';
import { withCurrentNames } from '../lib/currentNames';

// Al cerrar sesión Firestore corta las suscripciones: eso no es un error para el usuario
const notifyLoadError = () => {
  if (auth.currentUser) toast('No se pudieron cargar los datos. Revisa tu conexión y vuelve a abrir la app.', { type: 'error' });
};

export const useDashboardData = (): DashboardData & { loading: boolean } => {
  const [users, setUsers] = useState<User[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [storedTransactions, setTransactions] = useState<Transaction[]>([]);
  const [stages, setStages] = useState<{ id: string; name: string }[]>([]);
  const [activities, setActivities] = useState<{ id: string; name: string }[]>([]);
  const [usersLoaded, setUsersLoaded] = useState(false);
  const [transactionsLoaded, setTransactionsLoaded] = useState(false);

  useEffect(() => {
    // Suscribirse a usuarios
    const usersQuery = query(collection(db, 'users'));
    // Con la caché vacía la primera respuesta llega sin datos: no significa que no haya
    const unsubUsers = onSnapshot(usersQuery, { includeMetadataChanges: true }, (snapshot) => {
      if (snapshot.empty && snapshot.metadata.fromCache) return;
      const usersData = snapshot.docs.map((doc) => ({
        ...doc.data(),
        id: doc.id,
      })) as User[];
      // Los pendientes de aprobación no cuentan para cuotas, saldos ni listas.
      // Sin el campo `approved` es un usuario antiguo, que se considera aprobado.
      setUsers(usersData.filter((u) => u.approved !== false));
      setUsersLoaded(true);
    }, (error) => {
      console.error('Error al cargar usuarios:', error);
      notifyLoadError();
    });

    // Suscribirse a proyectos
    const projectsQuery = query(collection(db, 'projects'));
    const unsubProjects = onSnapshot(projectsQuery, (snapshot) => {
      const projectsData = snapshot.docs.map((doc) => ({
        ...doc.data(),
        id: doc.id,
      })) as Project[];
      setProjects(projectsData);
    });

    // Suscribirse a categorías
    const categoriesQuery = query(collection(db, 'categories'));
    const unsubCategories = onSnapshot(
      categoriesQuery,
      (snapshot) => {
        const categoriesData = snapshot.docs.map((doc) => ({
          ...doc.data(),
          id: doc.id,
        })) as Category[];
        // Ordenar manualmente en el cliente
        categoriesData.sort((a, b) => a.order - b.order);
        setCategories(categoriesData);
        console.log('✅ Categorías cargadas:', categoriesData.length);
      },
      (error) => {
        console.error('❌ Error al cargar categorías:', error);
        setCategories([]);
      }
    );

    // Suscribirse a transacciones
    const transactionsQuery = query(collection(db, 'transactions'));
    const unsubTransactions = onSnapshot(transactionsQuery, { includeMetadataChanges: true }, (snapshot) => {
      if (snapshot.empty && snapshot.metadata.fromCache) return;
      const transactionsData = snapshot.docs.map((doc) => {
        const data = doc.data();
        return {
          ...data,
          id: doc.id,
          date: data.date?.toDate() || new Date(),
          createdAt: data.createdAt?.toDate() || new Date(),
          dueDate: data.dueDate?.toDate?.() ?? null,
        };
      }) as Transaction[];
      setTransactions(transactionsData);
      setTransactionsLoaded(true);
    }, (error) => {
      console.error('Error al cargar movimientos:', error);
      notifyLoadError();
    });

    // Etapas y actividades: solo para mostrar su nombre actual en los movimientos
    const subscribeNames = (name: string, set: (items: { id: string; name: string }[]) => void) =>
      onSnapshot(
        collection(db, name),
        (snapshot) => set(snapshot.docs.map((d) => ({ id: d.id, name: d.data().name }))),
        (error) => console.error(`Error al cargar ${name}:`, error),
      );
    const unsubStages = subscribeNames('stages', setStages);
    const unsubActivities = subscribeNames('activities', setActivities);

    return () => {
      unsubStages();
      unsubActivities();
      unsubUsers();
      unsubProjects();
      unsubCategories();
      unsubTransactions();
    };
  }, []);

  const transactions = useMemo(
    () => withCurrentNames(storedTransactions, { projects, categories, stages, activities }),
    [storedTransactions, projects, categories, stages, activities],
  );

  // Calcular total de aportes
  const totalContributions = transactions
    .filter((t) => t.type === 'contribution')
    .reduce((sum, t) => sum + t.amount, 0);

  // Calcular total de gastos
  const totalExpenses = transactions
    .filter((t) => t.type === 'expense')
    .reduce((sum, t) => sum + t.amount, 0);

  // Total en caja = Aportes + Préstamos recibidos - Gastos - Devoluciones
  const totalInBox = transactions.reduce((sum, t) => sum + cashEffect(t), 0);

  // Contar solo los miembros (no colaboradores) para la división de gastos
  const memberCount = users.filter((u) => u.role === 'member' || u.role === undefined).length || 4;

  // Calcular estadísticas por usuario
  const userStats: UserStats[] = users.map((user) => {
    const userContributions = transactions
      .filter((t) => t.type === 'contribution' && t.userId === user.id)
      .reduce((sum, t) => sum + t.amount, 0);

    const userExpenses = transactions
      .filter((t) => t.type === 'expense' && t.userId === user.id)
      .reduce((sum, t) => sum + t.amount, 0);

    // Determinar si es miembro o colaborador
    const isMember = user.role === 'member' || user.role === undefined;

    // Solo los miembros dividen gastos, los colaboradores no tienen cuota
    const share = isMember ? totalExpenses / memberCount : 0;

    // Balance: Miembros = aportado - cuota, Colaboradores = solo lo aportado (siempre positivo)
    const balance = isMember ? userContributions - share : userContributions;

    return {
      userId: user.id,
      userName: user.name,
      totalContributed: userContributions,
      totalExpenses: userExpenses,
      share,
      balance,
    };
  });

  // Calcular estadísticas por proyecto
  const projectStats: ProjectStats[] = projects.map((project) => {
    const projectTransactions = transactions.filter(
      (t) => t.type === 'expense' && t.projectId === project.id
    );

    const totalSpent = projectTransactions.reduce((sum, t) => sum + t.amount, 0);

    return {
      projectId: project.id,
      projectName: project.name,
      totalSpent,
      transactionCount: projectTransactions.length,
    };
  });

  // Separar miembros de colaboradores
  const members = users.filter((u) => u.role === 'member' || u.role === undefined);
  const collaborators = users.filter((u) => u.role === 'collaborator');

  // Stats solo de miembros (para división de gastos)
  const memberStats = userStats.filter((stat) => {
    const user = users.find((u) => u.id === stat.userId);
    return user?.role === 'member' || user?.role === undefined;
  });

  // Stats solo de colaboradores
  const collaboratorStats = userStats.filter((stat) => {
    const user = users.find((u) => u.id === stat.userId);
    return user?.role === 'collaborator';
  });

  return {
    users,
    members,
    collaborators,
    projects,
    categories,
    transactions,
    totalInBox,
    totalContributions,
    totalExpenses,
    userStats,
    memberStats,
    collaboratorStats,
    memberCount,
    projectStats,
    loading: !usersLoaded || !transactionsLoaded,
  };
};
