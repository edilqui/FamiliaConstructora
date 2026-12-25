import { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useAuthStore } from './store/useAuthStore';
import Layout from './components/Layout';
import Dashboard from './features/Dashboard';
import Expenses from './features/Expenses';
import PendingApproval from './features/PendingApproval';
import Login from './features/Login';
import { Loader2, WifiOff } from 'lucide-react';
import { lazyPage } from './lib/lazyPage';

// Inicio y Movimientos vienen con la app; lo demás se descarga al abrirlo
const Finances = lazyPage(() => import('./features/Finances'));
const Estimator = lazyPage(() => import('./features/Estimator'));
const RentalSimulator = lazyPage(() => import('./features/RentalSimulator'));
const Settings = lazyPage(() => import('./features/Settings'));
const CategoriesManager = lazyPage(() => import('./features/CategoriesManager'));
const ProjectsManager = lazyPage(() => import('./features/ProjectsManager'));
const TasksManager = lazyPage(() => import('./features/TasksManager'));
const ProjectExpenses = lazyPage(() => import('./features/ProjectExpenses'));
const UserContributions = lazyPage(() => import('./features/UserContributions'));
const UserApprovalManager = lazyPage(() => import('./features/UserApprovalManager'));
const BackupManager = lazyPage(() => import('./features/BackupManager'));
const AuditLog = lazyPage(() => import('./features/AuditLog'));
const Payables = lazyPage(() => import('./features/Payables'));
const Loans = lazyPage(() => import('./features/Loans'));
const BrassBirmingham = lazyPage(() => import('./features/BrassBirmingham'));
const BrassHistory = lazyPage(() => import('./features/BrassHistory'));
const ConstructionManager = lazyPage(() => import('./features/ConstructionManager'));
const Workers = lazyPage(() => import('./features/Workers'));
const WorkerDetail = lazyPage(() => import('./features/WorkerDetail'));
const WorkersReport = lazyPage(() => import('./features/WorkersReport'));
const SiteLog = lazyPage(() => import('./features/SiteLog'));
const ActivityDetail = lazyPage(() => import('./features/ActivityDetail'));

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading, initialized, isPendingApproval } = useAuthStore();

  if (!initialized || loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
      </div>
    );
  }

  // Si no hay usuario, redirigir a login
  if (!user) {
    return <Navigate to="/login" replace />;
  }

  // Si el usuario está pendiente de aprobación, redirigir a pantalla de espera
  if (isPendingApproval) {
    return <Navigate to="/pending-approval" replace />;
  }

  return <>{children}</>;
}

// Pantallas de administración: un colaborador no entra aunque tenga el enlace
function MemberRoute({ children }: { children: React.ReactNode }) {
  const user = useAuthStore((state) => state.user);
  if (user?.role === 'collaborator') return <Navigate to="/" replace />;
  return <ProtectedRoute>{children}</ProtectedRoute>;
}

function App() {
  const initialize = useAuthStore((state) => state.initialize);
  const { user, initialized, isPendingApproval, connectionError } = useAuthStore();

  useEffect(() => {
    initialize();
  }, [initialize]);

  if (!initialized && connectionError) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-8 text-center bg-gray-50">
        <WifiOff className="w-10 h-10 text-gray-400" />
        <div>
          <h1 className="text-lg font-bold text-gray-900">No pudimos abrir tu cuenta</h1>
          <p className="text-sm text-gray-600 mt-1">Revisa tu internet y vuelve a intentarlo. Tus datos están a salvo.</p>
        </div>
        <button
          onClick={() => window.location.reload()}
          className="min-h-11 px-6 bg-blue-600 text-white font-bold rounded-xl"
        >
          Reintentar
        </button>
      </div>
    );
  }

  if (!initialized) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
      </div>
    );
  }

  return (
    <BrowserRouter>
      <Routes>
        <Route
          path="/login"
          element={user ? <Navigate to="/" replace /> : <Login />}
        />
        <Route
          path="/pending-approval"
          element={
            // Solo mostrar si hay usuario Y está pendiente
            user && isPendingApproval ? (
              <PendingApproval />
            ) : user ? (
              <Navigate to="/" replace />
            ) : (
              <Navigate to="/login" replace />
            )
          }
        />
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <Layout>
                <Dashboard />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/expenses"
          element={
            <ProtectedRoute>
              <Layout>
                <Expenses />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/project/:projectId"
          element={
            <ProtectedRoute>
              <Layout>
                <ProjectExpenses />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/user/:userId/contributions"
          element={
            <ProtectedRoute>
              <Layout>
                <UserContributions />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/balance"
          element={
            <ProtectedRoute>
              <Layout>
                <Finances />
              </Layout>
            </ProtectedRoute>
          }
        />
        {/* Enlaces guardados de cuando Reportes era una pestaña aparte */}
        <Route path="/statistics" element={<Navigate to="/balance?tab=statistics" replace />} />
        <Route
          path="/settings"
          element={
            <ProtectedRoute>
              <Layout>
                <Settings />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/categories"
          element={
            <MemberRoute>
              <Layout>
                <CategoriesManager />
              </Layout>
            </MemberRoute>
          }
        />
        <Route
          path="/settings/projects"
          element={
            <MemberRoute>
              <Layout>
                <ProjectsManager />
              </Layout>
            </MemberRoute>
          }
        />
        <Route
          path="/settings/tasks"
          element={
            <MemberRoute>
              <Layout>
                <TasksManager />
              </Layout>
            </MemberRoute>
          }
        />
        <Route
          path="/settings/access-control"
          element={
            <MemberRoute>
              <Layout>
                <UserApprovalManager />
              </Layout>
            </MemberRoute>
          }
        />
        <Route
          path="/finanzas/prestamos"
          element={
            <ProtectedRoute>
              <Layout>
                <Loans />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/payables"
          element={
            <ProtectedRoute>
              <Layout>
                <Payables />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/history"
          element={
            <ProtectedRoute>
              <Layout>
                <AuditLog />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/backup"
          element={
            <MemberRoute>
              <Layout>
                <BackupManager />
              </Layout>
            </MemberRoute>
          }
        />
        <Route
          path="/settings/brass"
          element={
            <MemberRoute>
              <Layout>
                <BrassBirmingham />
              </Layout>
            </MemberRoute>
          }
        />
        <Route
          path="/settings/brass/history"
          element={
            <MemberRoute>
              <Layout>
                <BrassHistory />
              </Layout>
            </MemberRoute>
          }
        />
        <Route
          path="/activity/:activityId"
          element={
            <ProtectedRoute>
              <Layout>
                <ActivityDetail />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/finanzas/simulador"
          element={
            <ProtectedRoute>
              <Layout>
                <RentalSimulator />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/obra/estimador"
          element={
            <ProtectedRoute>
              <Layout>
                <Estimator />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/obra/trabajadores"
          element={
            <ProtectedRoute>
              <Layout>
                <Workers />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/obra/trabajadores/resumen"
          element={
            <ProtectedRoute>
              <Layout>
                <WorkersReport />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/obra/trabajadores/:workerId"
          element={
            <ProtectedRoute>
              <Layout>
                <WorkerDetail />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/obra/bitacora"
          element={
            <ProtectedRoute>
              <Layout>
                <SiteLog />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/obra"
          element={
            <ProtectedRoute>
              <Layout>
                <ConstructionManager />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
