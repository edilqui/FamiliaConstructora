import { create } from 'zustand';
import { User as FirebaseUser } from 'firebase/auth';
import { auth } from '../config/firebase';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { googleProvider, db } from '../config/firebase';
import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import { User } from '../types';

interface AuthState {
  user: User | null;
  firebaseUser: FirebaseUser | null;
  loading: boolean;
  initialized: boolean;
  connectionError: boolean; // No se pudo cargar la cuenta al abrir la app
  isPendingApproval: boolean; // Nuevo: indica si el usuario está pendiente de aprobación
  login: () => Promise<void>;
  logout: () => Promise<void>;
  initialize: () => void;
}

// Pasado este tiempo sin respuesta se ofrece reintentar, en vez de cargar para siempre
const START_LIMIT_MS = 15_000;

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  firebaseUser: null,
  loading: true,
  initialized: false,
  connectionError: false,
  isPendingApproval: false,

  initialize: () => {
    setTimeout(() => {
      if (!get().initialized) set({ connectionError: true });
    }, START_LIMIT_MS);

    const loadUser = async (firebaseUser: FirebaseUser | null) => {
      if (firebaseUser) {
        // Obtener o crear el documento del usuario en Firestore
        const userRef = doc(db, 'users', firebaseUser.uid);
        const userSnap = await getDoc(userRef);

        if (userSnap.exists()) {
          const userData = userSnap.data();

          // Si el usuario ya existe pero no tiene el campo 'approved',
          // asumimos que es un usuario antiguo (uno de los 4 hermanos) y lo marcamos como aprobado
          if (userData.approved === undefined) {
            // Actualizar usuario existente para agregar campo approved
            await setDoc(userRef, { approved: true }, { merge: true });
            userData.approved = true;
          }

          // Si el usuario no tiene rol, asumimos que es 'member' (usuarios antiguos)
          if (userData.role === undefined) {
            await setDoc(userRef, { role: 'member' }, { merge: true });
            userData.role = 'member';
          }

          const user: User = {
            id: userSnap.id,
            name: userData.name,
            email: userData.email,
            approved: userData.approved,
            role: userData.role || 'member',
            approvedBy: userData.approvedBy,
            approvedAt: userData.approvedAt?.toDate(),
            createdAt: userData.createdAt?.toDate(),
          };

          set({
            firebaseUser,
            user,
            loading: false,
            initialized: true,
            connectionError: false,
            isPendingApproval: !user.approved
          });
        } else {
          // Crear nuevo usuario en Firestore - PENDIENTE DE APROBACIÓN
          const newUser: User = {
            id: firebaseUser.uid,
            name: firebaseUser.displayName || 'Usuario',
            email: firebaseUser.email || '',
            approved: false, // Nuevo usuario NO está aprobado por defecto
            role: 'member', // Por defecto es miembro, se puede cambiar al aprobar
          };

          await setDoc(userRef, {
            ...newUser,
            createdAt: serverTimestamp(),
          });

          set({
            firebaseUser,
            user: newUser,
            loading: false,
            initialized: true,
            connectionError: false,
            isPendingApproval: true // Nuevo usuario está pendiente
          });
        }
      } else {
        set({
          firebaseUser: null,
          user: null,
          loading: false,
          initialized: true,
          connectionError: false,
          isPendingApproval: false
        });
      }
    };

    onAuthStateChanged(auth, (firebaseUser) => {
      loadUser(firebaseUser).catch((error) => {
        console.error('Error al cargar la cuenta:', error);
        set({ connectionError: true, initialized: false, loading: false });
      });
    });
  },

  login: async () => {
    try {
      set({ loading: true });
      await signInWithPopup(auth, googleProvider);
      // onAuthStateChanged se encargará de actualizar el estado
    } catch (error) {
      console.error('Error al iniciar sesión:', error);
      set({ loading: false });
      throw error;
    }
  },

  logout: async () => {
    try {
      await signOut(auth);
      set({ user: null, firebaseUser: null, isPendingApproval: false });
    } catch (error) {
      console.error('Error al cerrar sesión:', error);
      throw error;
    }
  },
}));
