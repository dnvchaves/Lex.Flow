import React, { useState, useEffect, useCallback, useRef } from 'react';
import { 
  Client, Process, ProcessMovement, Task, CalendarEvent, 
  FinancialTransaction, User, AuditLog, Notification, LegalDocument, 
  OfficeSettings, ClientPortalLink, UserRole, CaseFolder 
} from './types';
import { 
  INITIAL_SETTINGS, INITIAL_USERS, INITIAL_CLIENTS, 
  INITIAL_PROCESSES, INITIAL_CASES, INITIAL_MOVEMENTS, 
  INITIAL_TASKS, INITIAL_EVENTS, INITIAL_TRANSACTIONS, 
  INITIAL_AUDIT_LOGS, INITIAL_NOTIFICATIONS, INITIAL_DOCUMENTS, 
  getStoredEntity, persistenceManager 
} from './services/db';
import {
  BatchWriteOperation,
  executeConfirmedMutation,
  appendAuditLogAsync,
  formatPersistenceErrorMessage
} from './services/persistence';
import { 
  getActiveSession, saveSession, clearSession, assertPermission, hasPermission 
} from './services/auth';
import { 
  canGeneratePortalLinkForProcess,
  createPortalLink,
  extractPortalTokenFromBrowserLocation,
  isConfidentialProcessUpdateInFlight,
  revokePortalLink,
  updateProcessWithConfidentialRevocationAsync
} from './services/portalService';
import {
  generateUniqueMovementId
} from './services/movementIdGenerator';
import { 
  DatabaseSnapshot, 
  createExportBackup, 
  downloadBackupPackage, 
  applyImportedSnapshotAsync, 
  restorePreImportSafetyBackup 
} from './services/dataBackupService';

import { 
  subscribeToAuthState, 
  evaluateUserClaims, 
  logoutUser, 
  auth,
  db,
  AuthAuthorizationState 
} from './services/firebaseAuth';

// Component Imports
import Login from './components/Login';
import Dashboard from './components/Dashboard';
import Clients from './components/Clients';
import Processes from './components/Processes';
import CaseFolderView from './components/CaseFolderView';
import Tasks from './components/Tasks';
import CalendarView from './components/CalendarView';
import Financial from './components/Financial';
import Documents from './components/Documents';
import UsersPermissions from './components/UsersPermissions';
import AuditLogs from './components/AuditLogs';
import Configuracoes from './components/Configuracoes';
import PortalPublicRoute from './components/PortalPublicRoute';
import ConfirmModal from './components/ConfirmModal';
import SeedDemoModal from './components/SeedDemoModal';
import { SeedExecutionResult } from './services/seedService';

// Icons
import { 
  Scale, Users, Briefcase, CheckSquare, Calendar as CalendarIcon, 
  DollarSign, FileText, BarChart, Shield, Bell, Search, Menu, X, 
  LogOut, ShieldAlert, RefreshCw, CheckCircle, AlertCircle, Settings as SettingsIcon,
  UserCheck, Download, FolderKanban, Loader2
} from 'lucide-react';

export default function App() {
  // Database States
  const [settings, setSettings] = useState<OfficeSettings>(() => getStoredEntity('settings', INITIAL_SETTINGS));
  const [users, setUsers] = useState<User[]>(() => getStoredEntity('users', INITIAL_USERS));
  const [clients, setClients] = useState<Client[]>(() => getStoredEntity('clients', INITIAL_CLIENTS));
  const [cases, setCases] = useState<CaseFolder[]>(() => getStoredEntity('cases', INITIAL_CASES));
  const [processes, setProcesses] = useState<Process[]>(() => getStoredEntity('processes', INITIAL_PROCESSES));
  const [movements, setMovements] = useState<ProcessMovement[]>(() => getStoredEntity('movements', INITIAL_MOVEMENTS));
  const [portalLinks, setPortalLinks] = useState<ClientPortalLink[]>(() => getStoredEntity('portal_links', []));
  const [tasks, setTasks] = useState<Task[]>(() => getStoredEntity('tasks', INITIAL_TASKS));
  const [events, setEvents] = useState<CalendarEvent[]>(() => getStoredEntity('events', INITIAL_EVENTS));
  const [transactions, setTransactions] = useState<FinancialTransaction[]>(() => getStoredEntity('transactions', INITIAL_TRANSACTIONS));
  const [logs, setLogs] = useState<AuditLog[]>(() => getStoredEntity('logs', INITIAL_AUDIT_LOGS));
  const [notifications, setNotifications] = useState<Notification[]>(() => getStoredEntity('notifications', INITIAL_NOTIFICATIONS));
  const [documents, setDocuments] = useState<LegalDocument[]>(() => getStoredEntity('documents', INITIAL_DOCUMENTS));

  // Selection states
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);

  // Estados oficiais do Firebase Authentication & Autorização Zero-Trust
  const [isAuthChecking, setIsAuthChecking] = useState<boolean>(true);
  const [firebaseAuthState, setFirebaseAuthState] = useState<AuthAuthorizationState | null>(null);
  const [isRefreshingClaims, setIsRefreshingClaims] = useState<boolean>(false);

  // Estados de Hidratação do Cloud Firestore (Etapa 4.1.34)
  const [isDataHydrating, setIsDataHydrating] = useState<boolean>(false);
  const [isDataHydrated, setIsDataHydrated] = useState<boolean>(false);
  const [hydrationError, setHydrationError] = useState<string | null>(null);
  const hasHydratedRef = useRef<boolean>(false);

  // Usuário ativo no sistema (somente populado se o Firebase confirmar a claim 'owner: true')
  const [currentUser, setCurrentUser] = useState<User | null>(null);

  // Navigation & Tab state
  const [activeTab, setActiveTab] = useState<string>('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [activePortalToken, setActivePortalToken] = useState<string | null>(null);

  // Global Search states
  const [globalQuery, setGlobalQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{
    clients: Client[];
    cases: CaseFolder[];
    processes: Process[];
    tasks: Task[];
  }>({ clients: [], cases: [], processes: [], tasks: [] });
  const [searchFocused, setSearchFocused] = useState(false);

  // Notification Drawer state
  const [notifOpen, setNotifOpen] = useState(false);

  // Toast Feedback Alert
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'info' | 'error' } | null>(null);
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);
  const [isSeedModalOpen, setIsSeedModalOpen] = useState(false);

  const handleSeedSuccess = async (seedResult: SeedExecutionResult) => {
    showToast(`Carga de dados de demonstração concluída (${seedResult.insertedCount} inseridos, ${seedResult.updatedCount} preservados).`, 'success');
    if (currentUser) {
      await runFirestoreHydration(currentUser);
    }
  };

  // Extrator robusto de token de acompanhamento a partir de Hash, Path ou Query String
  // Permite acesso público direto ao Portal do Cliente sem acionar o guardião de login administrativo
  useEffect(() => {
    const detectPortalRoute = () => {
      setActivePortalToken(extractPortalTokenFromBrowserLocation(window.location));
    };

    window.addEventListener('hashchange', detectPortalRoute);
    window.addEventListener('popstate', detectPortalRoute);
    detectPortalRoute();

    return () => {
      window.removeEventListener('hashchange', detectPortalRoute);
      window.removeEventListener('popstate', detectPortalRoute);
    };
  }, []);

  // Nota arquitetural (Etapa 4.1.48 + 4.1.50):
  // Toda criação, atualização e exclusão persiste diretamente no Cloud Firestore
  // via createDocAsync / updateDocAsync / deleteDocAsync / commitBatchAsync.
  // O Portal do Cliente consulta diretamente o Cloud Firestore via Netlify Function (/api/portal/:token),
  // eliminando sincronização secundária e stores locais em JSON.

  const showToast = (message: string, type: 'success' | 'info' | 'error' = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  // Helper de registro de auditoria pontual e append-only (Etapa 4.1.48)
  const logAudit = async (
    action: string,
    entity: string,
    details: string,
    entityId?: string,
    changes?: string
  ): Promise<boolean> => {
    if (!currentUser) return false;
    try {
      const persistedLog = await appendAuditLogAsync(
        persistenceManager,
        persistenceManager.getMode() !== 'firestore' || hasHydratedRef.current,
        {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action,
          entity,
          entityId,
          details,
          changes
        }
      );
      setLogs(prev => [persistedLog, ...prev]);
      return true;
    } catch (err: any) {
      console.error('[LexFlow Audit Persistence Error]:', err);
      showToast(
        formatPersistenceErrorMessage(err, 'Falha ao gravar registro de auditoria no Cloud Firestore.'),
        'error'
      );
      return false;
    }
  };

  // Hidratação segura dos dados do Cloud Firestore para o proprietário autenticado
  const runFirestoreHydration = useCallback(async (ownerUser: User) => {
    setIsDataHydrating(true);
    setHydrationError(null);
    try {
      // Ativa explicitamente o adaptador Firestore no gerenciador singleton
      persistenceManager.useFirestoreAdapter(db);

      // Executa a hidratação remota de todas as coleções autorizadas
      const data = await persistenceManager.hydrateAll(INITIAL_SETTINGS);
      if (data) {
        if (data.settings) setSettings(data.settings);
        if (Array.isArray(data.users) && data.users.length > 0) {
          setUsers(data.users);
        } else {
          setUsers([ownerUser]);
        }
        setClients(data.clients || []);
        setCases(data.cases || []);
        setProcesses(data.processes || []);
        setMovements(data.movements || []);
        setPortalLinks(data.portalLinks || []);
        setTasks(data.tasks || []);
        setEvents(data.events || []);
        setTransactions(data.transactions || []);
        setLogs(data.logs || []);
        setNotifications(data.notifications || []);
        setDocuments(data.documents || []);
      }

      hasHydratedRef.current = true;
      setIsDataHydrated(true);
      console.log('[LexFlow Persistence] Hidratação remota do Cloud Firestore concluída com sucesso.');
    } catch (err: any) {
      console.error('[LexFlow Persistence Error] Falha na hidratação remota do Firestore:', err);
      hasHydratedRef.current = false;
      setIsDataHydrated(false);
      setHydrationError(
        formatPersistenceErrorMessage(
          err,
          'Falha ao sincronizar dados com o Cloud Firestore. Verifique a conexão e permissões do projeto.'
        )
      );
    } finally {
      setIsDataHydrating(false);
    }
  }, []);

  // Monitoramento oficial do ciclo de vida da sessão via Firebase Authentication
  useEffect(() => {
    const unsubscribe = subscribeToAuthState(async (fbUser) => {
      if (!fbUser) {
        setFirebaseAuthState(null);
        setCurrentUser(null);
        hasHydratedRef.current = false;
        setIsDataHydrated(false);
        setIsAuthChecking(false);
        persistenceManager.useLocalAdapter();
        return;
      }

      try {
        const authState = await evaluateUserClaims(fbUser);
        setFirebaseAuthState(authState);

        if (authState.isOwner) {
          // Usuário autenticado com credencial criptográfica de Proprietário (owner: true e email_verified: true)
          const ownerUser: User = {
            id: fbUser.uid,
            name: fbUser.displayName || 'Advogado Proprietário',
            email: fbUser.email || '',
            role: 'Administrador',
            status: 'Ativo',
            createdAt: new Date().toISOString()
          };
          saveSession(ownerUser);
          setCurrentUser(ownerUser);

          // Dispara hidratação remota do Firestore com fail-closed
          await runFirestoreHydration(ownerUser);
        } else {
          // Autenticado no Google, porém sem a custom claim 'owner: true'
          // Bloqueia acesso ao painel do escritório conforme princípio Zero-Trust
          clearSession();
          setCurrentUser(null);
          hasHydratedRef.current = false;
          setIsDataHydrated(false);
          persistenceManager.useLocalAdapter();
        }
      } catch (err) {
        console.error('[LexFlow Firebase Auth] Erro ao avaliar credenciais do usuário:', err);
        setFirebaseAuthState(null);
        setCurrentUser(null);
        hasHydratedRef.current = false;
        setIsDataHydrated(false);
        persistenceManager.useLocalAdapter();
      } finally {
        setIsAuthChecking(false);
      }
    });

    return () => unsubscribe();
  }, [runFirestoreHydration]);

  // Revalidação manual de Custom Claims pelo usuário
  const handleRefreshClaims = async () => {
    if (!auth.currentUser) return;
    setIsRefreshingClaims(true);
    try {
      const state = await evaluateUserClaims(auth.currentUser);
      setFirebaseAuthState(state);
      if (state.isOwner) {
        const ownerUser: User = {
          id: auth.currentUser.uid,
          name: auth.currentUser.displayName || 'Advogado Proprietário',
          email: auth.currentUser.email || '',
          role: 'Administrador',
          status: 'Ativo',
          createdAt: new Date().toISOString()
        };
        saveSession(ownerUser);
        setCurrentUser(ownerUser);
        showToast('Permissão de Proprietário confirmada com sucesso!', 'success');
        await runFirestoreHydration(ownerUser);
      } else {
        showToast('A conta ainda não possui a claim "owner: true" atribuída pelo backend.', 'info');
      }
    } catch (err: any) {
      showToast(err.message || 'Erro ao consultar permissões.', 'error');
    } finally {
      setIsRefreshingClaims(false);
    }
  };

  // Autenticação: Logout Real no Firebase Auth
  const handleLogout = async () => {
    try {
      await logoutUser();
    } catch (err) {
      console.error('[LexFlow Auth] Erro ao deslogar do Firebase:', err);
    }
    clearSession();
    persistenceManager.useLocalAdapter();
    hasHydratedRef.current = false;
    setIsDataHydrated(false);
    setHydrationError(null);
    setFirebaseAuthState(null);
    setCurrentUser(null);
    showToast('Sessão encerrada com segurança.', 'info');
  };

  // Busca global multientidade
  useEffect(() => {
    if (!globalQuery.trim()) {
      setSearchResults({ clients: [], cases: [], processes: [], tasks: [] });
      return;
    }
    const q = globalQuery.toLowerCase();
    const matchedClients = clients.filter(c => c.name.toLowerCase().includes(q) || c.document.includes(q));
    const matchedCases = cases.filter(c => c.code.toLowerCase().includes(q) || c.title.toLowerCase().includes(q) || c.description.toLowerCase().includes(q));
    const matchedProcesses = processes.filter(p => p.number.includes(q) || p.contraryParty.toLowerCase().includes(q));
    const matchedTasks = tasks.filter(t => t.title.toLowerCase().includes(q) || t.description.toLowerCase().includes(q));

    setSearchResults({
      clients: matchedClients,
      cases: matchedCases,
      processes: matchedProcesses,
      tasks: matchedTasks
    });
  }, [globalQuery, clients, cases, processes, tasks]);

  // MUTATIONS COM INTEGRIDADE RELACIONAL, RBAC E PERSISTÊNCIA CONFIRMADA (ETAPA 4.1.48)
  const isReadyToPersist = () =>
    persistenceManager.getMode() !== 'firestore' || hasHydratedRef.current;

  // 1. Clientes
  const handleAddClient = async (clientInput: Omit<Client, 'id' | 'createdAt'>): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      assertPermission(currentUser, 'clients', 'create');

      // Verificação de Duplicidade: CPF/CNPJ
      const cleanDoc = clientInput.document.replace(/\D/g, '');
      const docExists = clients.some(c => c.document.replace(/\D/g, '') === cleanDoc);
      if (docExists) {
        showToast('Aviso de Duplicidade: Já existe um cliente cadastrado com este documento (CPF/CNPJ).', 'error');
        return false;
      }

      const newClient: Client = {
        ...clientInput,
        id: `cli-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        createdAt: new Date().toISOString()
      };

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.createDocAsync('clients', newClient.id, newClient),
        applyLocalState: () => {
          setClients(prev => [newClient, ...prev]);
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Criação de Cliente',
          entity: 'Cliente',
          entityId: newClient.id,
          details: `Cadastrou o cliente: ${newClient.name} (${newClient.type})`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Cliente cadastrado com sucesso!',
        failureContext: 'Não foi possível salvar o cliente no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  const handleUpdateClient = async (updatedClient: Client): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      assertPermission(currentUser, 'clients', 'update');

      const existing = clients.find(c => c.id === updatedClient.id);
      const clientWithMeta: Client = {
        ...updatedClient,
        createdAt: existing?.createdAt || updatedClient.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      const deleteFields: string[] = [];
      if (clientWithMeta.type === 'PF') {
        if (clientWithMeta.tradeName === undefined) deleteFields.push('tradeName');
        if (clientWithMeta.representativeName === undefined) deleteFields.push('representativeName');
        if (clientWithMeta.representativeCpf === undefined) deleteFields.push('representativeCpf');
      } else {
        if (clientWithMeta.rg === undefined) deleteFields.push('rg');
        if (clientWithMeta.dob === undefined) deleteFields.push('dob');
      }

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () =>
          persistenceManager.updateDocAsync('clients', clientWithMeta.id, clientWithMeta, {
            deleteFields
          }),
        applyLocalState: () => {
          setClients(prev => prev.map(c => c.id === clientWithMeta.id ? clientWithMeta : c));
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Alteração de Cliente',
          entity: 'Cliente',
          entityId: clientWithMeta.id,
          details: `Atualizou dados cadastrais de: ${clientWithMeta.name}`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Dados do cliente atualizados.',
        failureContext: 'Não foi possível atualizar os dados do cliente no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  const handleDeleteClient = async (id: string): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      assertPermission(currentUser, 'clients', 'delete');

      // Verificação de Integridade Relacional: Cliente -> Processos
      const hasLinkedProcesses = processes.some(p => p.clientId === id);
      if (hasLinkedProcesses) {
        showToast('Restrição Relacional: Não é permitido excluir um cliente que possui processos ativos vinculados.', 'error');
        return false;
      }

      const clientName = clients.find(c => c.id === id)?.name || 'Cliente';

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.deleteDocAsync('clients', id),
        applyLocalState: () => {
          setClients(prev => prev.filter(c => c.id !== id));
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Exclusão de Cliente',
          entity: 'Cliente',
          entityId: id,
          details: `Removeu o cadastro de: ${clientName}`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Cliente excluído com sucesso.',
        successToastType: 'info',
        failureContext: 'Não foi possível excluir o cliente do Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  // 1.1 Pastas de Casos
  const handleAddCase = async (caseInput: Omit<CaseFolder, 'id' | 'createdAt'>): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      assertPermission(currentUser, 'cases', 'create');

      const newCase: CaseFolder = {
        ...caseInput,
        id: `case-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        createdAt: new Date().toISOString()
      };

      const ops: BatchWriteOperation[] = [
        { type: 'create', collection: 'cases', docId: newCase.id, data: newCase }
      ];
      if (newCase.processIds && newCase.processIds.length > 0) {
        for (const procId of newCase.processIds) {
          ops.push({
            type: 'update',
            collection: 'processes',
            docId: procId,
            data: { caseId: newCase.id }
          });
        }
      }

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.commitBatchAsync(ops),
        applyLocalState: () => {
          setCases(prev => [newCase, ...prev]);
          if (newCase.processIds && newCase.processIds.length > 0) {
            setProcesses(prev => prev.map(p =>
              newCase.processIds.includes(p.id) ? { ...p, caseId: newCase.id } : p
            ));
          }
        },
        applyPartialState: (details) => {
          const caseConfirmed = details.confirmedOperations.some(
            op => op.collection === 'cases' && op.docId === newCase.id
          );
          if (caseConfirmed) {
            setCases(prev => [newCase, ...prev]);
          }
          const confirmedProcIds = new Set(
            details.confirmedOperations
              .filter(op => op.collection === 'processes')
              .map(op => op.docId)
          );
          if (confirmedProcIds.size > 0) {
            setProcesses(prev => prev.map(p =>
              confirmedProcIds.has(p.id) ? { ...p, caseId: newCase.id } : p
            ));
          }
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Criação de Pasta do Caso',
          entity: 'Caso',
          entityId: newCase.id,
          details: `Criou a pasta [${newCase.code}] "${newCase.title}"`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Pasta do Caso cadastrada com sucesso!',
        failureContext: 'Não foi possível salvar a Pasta do Caso no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  const handleUpdateCase = async (updatedCase: CaseFolder): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      assertPermission(currentUser, 'cases', 'update');

      const existing = cases.find(c => c.id === updatedCase.id);
      const caseWithMeta: CaseFolder = {
        ...updatedCase,
        createdAt: existing?.createdAt || updatedCase.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      const ops: BatchWriteOperation[] = [
        {
          type: 'update',
          collection: 'cases',
          docId: caseWithMeta.id,
          data: caseWithMeta,
          deleteFields: caseWithMeta.estimatedValue === undefined ? ['estimatedValue'] : undefined
        }
      ];

      if (caseWithMeta.processIds) {
        for (const p of processes) {
          if (caseWithMeta.processIds.includes(p.id)) {
            if (p.caseId !== caseWithMeta.id) {
              ops.push({
                type: 'update',
                collection: 'processes',
                docId: p.id,
                data: { caseId: caseWithMeta.id }
              });
            }
          } else if (p.caseId === caseWithMeta.id) {
            ops.push({
              type: 'update',
              collection: 'processes',
              docId: p.id,
              data: {},
              deleteFields: ['caseId']
            });
          }
        }
      }

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.commitBatchAsync(ops),
        applyLocalState: () => {
          setCases(prev => prev.map(c => c.id === caseWithMeta.id ? caseWithMeta : c));
          if (caseWithMeta.processIds) {
            setProcesses(prev => prev.map(p => {
              if (caseWithMeta.processIds.includes(p.id)) {
                return { ...p, caseId: caseWithMeta.id };
              } else if (p.caseId === caseWithMeta.id) {
                return { ...p, caseId: undefined };
              }
              return p;
            }));
          }
        },
        applyPartialState: (details) => {
          if (details.confirmedOperations.some(op => op.collection === 'cases' && op.docId === caseWithMeta.id)) {
            setCases(prev => prev.map(c => c.id === caseWithMeta.id ? caseWithMeta : c));
          }
          const confirmedProcIds = new Set(
            details.confirmedOperations
              .filter(op => op.collection === 'processes')
              .map(op => op.docId)
          );
          if (confirmedProcIds.size > 0 && caseWithMeta.processIds) {
            setProcesses(prev => prev.map(p => {
              if (!confirmedProcIds.has(p.id)) return p;
              if (caseWithMeta.processIds.includes(p.id)) {
                return { ...p, caseId: caseWithMeta.id };
              }
              if (p.caseId === caseWithMeta.id) {
                return { ...p, caseId: undefined };
              }
              return p;
            }));
          }
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Alteração de Pasta do Caso',
          entity: 'Caso',
          entityId: caseWithMeta.id,
          details: `Atualizou dados da pasta [${caseWithMeta.code}] "${caseWithMeta.title}"`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Pasta do Caso atualizada com sucesso!',
        failureContext: 'Não foi possível atualizar a Pasta do Caso no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  const handleDeleteCase = async (id: string): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      assertPermission(currentUser, 'cases', 'delete');

      const caseCode = cases.find(c => c.id === id)?.code || 'Caso';
      const ops: BatchWriteOperation[] = [
        { type: 'delete', collection: 'cases', docId: id }
      ];
      processes.filter(p => p.caseId === id).forEach(p =>
        ops.push({ type: 'update', collection: 'processes', docId: p.id, data: {}, deleteFields: ['caseId'] })
      );
      tasks.filter(t => t.caseId === id).forEach(t =>
        ops.push({ type: 'update', collection: 'tasks', docId: t.id, data: {}, deleteFields: ['caseId'] })
      );
      events.filter(e => e.caseId === id).forEach(e =>
        ops.push({ type: 'update', collection: 'calendar_events', docId: e.id, data: {}, deleteFields: ['caseId'] })
      );
      transactions.filter(tr => tr.caseId === id).forEach(tr =>
        ops.push({ type: 'update', collection: 'financial_transactions', docId: tr.id, data: {}, deleteFields: ['caseId'] })
      );
      documents.filter(d => d.caseId === id).forEach(d =>
        ops.push({ type: 'update', collection: 'documents', docId: d.id, data: {}, deleteFields: ['caseId'] })
      );

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.commitBatchAsync(ops),
        applyLocalState: () => {
          setCases(prev => prev.filter(c => c.id !== id));
          setProcesses(prev => prev.map(p => p.caseId === id ? { ...p, caseId: undefined } : p));
          setTasks(prev => prev.map(t => t.caseId === id ? { ...t, caseId: undefined } : t));
          setEvents(prev => prev.map(e => e.caseId === id ? { ...e, caseId: undefined } : e));
          setTransactions(prev => prev.map(tr => tr.caseId === id ? { ...tr, caseId: undefined } : tr));
          setDocuments(prev => prev.map(d => d.caseId === id ? { ...d, caseId: undefined } : d));
        },
        applyPartialState: (details) => {
          const confirmedByCol = (col: string) =>
            new Set(details.confirmedOperations.filter(op => op.collection === col).map(op => op.docId));
          const caseRemoved = confirmedByCol('cases').has(id);
          const procIds = confirmedByCol('processes');
          const taskIds = confirmedByCol('tasks');
          const eventIds = confirmedByCol('calendar_events');
          const trxIds = confirmedByCol('financial_transactions');
          const docIds = confirmedByCol('documents');

          if (caseRemoved) setCases(prev => prev.filter(c => c.id !== id));
          if (procIds.size > 0) setProcesses(prev => prev.map(p => procIds.has(p.id) ? { ...p, caseId: undefined } : p));
          if (taskIds.size > 0) setTasks(prev => prev.map(t => taskIds.has(t.id) ? { ...t, caseId: undefined } : t));
          if (eventIds.size > 0) setEvents(prev => prev.map(e => eventIds.has(e.id) ? { ...e, caseId: undefined } : e));
          if (trxIds.size > 0) setTransactions(prev => prev.map(tr => trxIds.has(tr.id) ? { ...tr, caseId: undefined } : tr));
          if (docIds.size > 0) setDocuments(prev => prev.map(d => docIds.has(d.id) ? { ...d, caseId: undefined } : d));
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Exclusão de Pasta do Caso',
          entity: 'Caso',
          entityId: id,
          details: `Excluiu a pasta [${caseCode}]`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Pasta do Caso excluída com sucesso.',
        successToastType: 'info',
        failureContext: 'Não foi possível excluir a Pasta do Caso no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  // 2. Processos
  const handleAddProcess = async (procInput: Omit<Process, 'id' | 'createdAt'>): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      assertPermission(currentUser, 'processes', 'create');

      // Verificação de Integridade Relacional: Cliente deve existir
      const clientExists = clients.some(c => c.id === procInput.clientId);
      if (!clientExists) {
        showToast('Erro: O cliente selecionado não existe na base de dados.', 'error');
        return false;
      }

      // Verificação de Duplicidade: Número do Processo (CNJ)
      const cleanNum = procInput.number.trim().toLowerCase();
      const numExists = processes.some(p => p.number.trim().toLowerCase() === cleanNum);
      if (numExists) {
        showToast('Aviso de Duplicidade: Já existe um processo cadastrado com este número CNJ.', 'error');
        return false;
      }

      const nowIso = new Date().toISOString();
      const newProc: Process = {
        ...procInput,
        id: `prc-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        responsibleLawyerId: currentUser.id,
        responsibleLawyerName: currentUser.name,
        createdAt: nowIso
      };

      const portalLink = canGeneratePortalLinkForProcess(newProc)
        ? createPortalLink(newProc.id, newProc.clientId, settings.portalLinkExpirationDays)
        : null;
      const defaultMov: ProcessMovement = {
        id: generateUniqueMovementId(),
        processId: newProc.id,
        date: newProc.distributionDate,
        title: 'Ação Distribuída Eletronicamente',
        description: `Processo distribuído perante o tribunal ${newProc.court} - ${newProc.office}.`,
        type: 'Petição',
        registeredByUserId: currentUser.id,
        registeredByName: currentUser.name,
        visibleToClient: false,
        createdAt: nowIso
      };

      const ops: BatchWriteOperation[] = [
        { type: 'create', collection: 'processes', docId: newProc.id, data: newProc },
        ...(portalLink
          ? [{ type: 'create' as const, collection: 'portal_links', docId: portalLink.id, data: portalLink }]
          : []),
        { type: 'create', collection: 'movements', docId: defaultMov.id, data: defaultMov }
      ];

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.commitBatchAsync(ops),
        applyLocalState: () => {
          setProcesses(prev => [newProc, ...prev]);
          if (portalLink) {
            setPortalLinks(prev => [portalLink, ...prev]);
          }
          setMovements(prev => [defaultMov, ...prev]);
        },
        applyPartialState: (details) => {
          if (details.confirmedOperations.some(op => op.collection === 'processes' && op.docId === newProc.id)) {
            setProcesses(prev => [newProc, ...prev]);
          }
          if (portalLink && details.confirmedOperations.some(op => op.collection === 'portal_links' && op.docId === portalLink.id)) {
            setPortalLinks(prev => [portalLink, ...prev]);
          }
          if (details.confirmedOperations.some(op => op.collection === 'movements' && op.docId === defaultMov.id)) {
            setMovements(prev => [defaultMov, ...prev]);
          }
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Criação de Processo',
          entity: 'Processo',
          entityId: newProc.id,
          details: `Registrou a ação nº ${newProc.number} (Foro: ${newProc.court})${newProc.confidential ? ' [Segredo de Justiça — sem portal público]' : ''}`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: portalLink
          ? 'Processo cadastrado e link do portal gerado!'
          : 'Processo sigiloso cadastrado sem link público do portal (Segredo de Justiça).',
        failureContext: 'Não foi possível salvar o processo no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  const handleUpdateProcess = async (updatedProc: Process): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      assertPermission(currentUser, 'processes', 'update');

      const existing = processes.find(p => p.id === updatedProc.id);
      const procWithMeta: Process = {
        ...updatedProc,
        createdAt: existing?.createdAt || updatedProc.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      const outcome = await updateProcessWithConfidentialRevocationAsync({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        procWithMeta,
        existingProcess: existing,
        portalLinks,
        currentUser,
        onProcessPersisted: (persistedProc) => {
          setProcesses(prev => prev.map(p => p.id === persistedProc.id ? persistedProc : p));
        },
        onLinksRevoked: (revokedLinkIds, revokedAt, revokedByUserId, revokedByAuthorizationVersion) => {
          setPortalLinks(prev =>
            prev.map(l =>
              revokedLinkIds.has(l.id)
                ? {
                    ...l,
                    isActive: false,
                    revokedAt,
                    revokedByUserId,
                    ...(typeof revokedByAuthorizationVersion === 'number'
                      ? { revokedByAuthorizationVersion }
                      : {})
                  }
                : l
            )
          );
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  const handleDeleteProcess = async (id: string): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      assertPermission(currentUser, 'processes', 'delete');

      const procNumber = processes.find(p => p.id === id)?.number || 'Processo';
      const linkedMovementIds = movements.filter(m => m.processId === id).map(m => m.id);
      const linkedTaskIds = tasks.filter(t => t.processId === id).map(t => t.id);
      const linkedEventIds = events.filter(e => e.processId === id).map(e => e.id);
      const linkedLinkIds = portalLinks.filter(l => l.processId === id).map(l => l.id);

      const ops: BatchWriteOperation[] = [
        { type: 'delete', collection: 'processes', docId: id },
        ...linkedMovementIds.map(mId => ({ type: 'delete' as const, collection: 'movements', docId: mId })),
        ...linkedTaskIds.map(tId => ({ type: 'delete' as const, collection: 'tasks', docId: tId })),
        ...linkedEventIds.map(eId => ({ type: 'delete' as const, collection: 'calendar_events', docId: eId })),
        ...linkedLinkIds.map(lId => ({ type: 'delete' as const, collection: 'portal_links', docId: lId }))
      ];

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.commitBatchAsync(ops),
        applyLocalState: () => {
          setProcesses(prev => prev.filter(p => p.id !== id));
          setMovements(prev => prev.filter(m => m.processId !== id));
          setTasks(prev => prev.filter(t => t.processId !== id));
          setEvents(prev => prev.filter(e => e.processId !== id));
          setPortalLinks(prev => prev.filter(l => l.processId !== id));
        },
        applyPartialState: (details) => {
          const confirmedByCol = (col: string) =>
            new Set(details.confirmedOperations.filter(op => op.collection === col).map(op => op.docId));
          const deletedProcs = confirmedByCol('processes');
          const deletedMovs = confirmedByCol('movements');
          const deletedTasks = confirmedByCol('tasks');
          const deletedEvents = confirmedByCol('calendar_events');
          const deletedLinks = confirmedByCol('portal_links');

          if (deletedProcs.has(id)) {
            setProcesses(prev => prev.filter(p => p.id !== id));
          }
          if (deletedMovs.size > 0) {
            setMovements(prev => prev.filter(m => !deletedMovs.has(m.id)));
          }
          if (deletedTasks.size > 0) {
            setTasks(prev => prev.filter(t => !deletedTasks.has(t.id)));
          }
          if (deletedEvents.size > 0) {
            setEvents(prev => prev.filter(e => !deletedEvents.has(e.id)));
          }
          if (deletedLinks.size > 0) {
            setPortalLinks(prev => prev.filter(l => !deletedLinks.has(l.id)));
          }
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Exclusão de Processo',
          entity: 'Processo',
          entityId: id,
          details: `Removeu o processo nº ${procNumber} e todos os seus vínculos`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Processo excluído com sucesso.',
        successToastType: 'info',
        failureContext: 'Não foi possível excluir o processo no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  // 3. Andamentos
  const handleAddMovement = async (movInput: Omit<ProcessMovement, 'id' | 'createdAt'>): Promise<ProcessMovement | undefined> => {
    try {
      if (!currentUser) return undefined;
      assertPermission(currentUser, 'movements', 'create');

      const newMov: ProcessMovement = {
        ...movInput,
        id: generateUniqueMovementId(),
        registeredByUserId: currentUser.id,
        registeredByName: currentUser.name,
        createdAt: new Date().toISOString()
      };
      const procNum = processes.find(p => p.id === newMov.processId)?.number || '';

      const outcome = await executeConfirmedMutation<ProcessMovement>({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: async () => {
          await persistenceManager.createDocAsync('movements', newMov.id, newMov);
          return newMov;
        },
        applyLocalState: (savedMov) => {
          setMovements(prev => [savedMov, ...prev]);
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Inclusão de Andamento',
          entity: 'Andamento',
          entityId: newMov.id,
          details: `Lançou "${newMov.title}" no processo ${procNum} (${newMov.visibleToClient ? 'Público' : 'Privado'})`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Andamento registrado na timeline!',
        failureContext: 'Não foi possível salvar o andamento no Cloud Firestore.'
      });

      return outcome.ok ? outcome.result : undefined;
    } catch (err: any) {
      showToast(err.message, 'error');
      return undefined;
    }
  };

  const handleRecordWhatsAppSent = async (movementId: string, phone: string): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      const now = new Date().toISOString();
      const mov = movements.find(m => m.id === movementId);

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () =>
          persistenceManager.updateDocAsync('movements', movementId, {
            whatsappSentAt: now,
            whatsappSentTo: phone
          }),
        applyLocalState: () => {
          setMovements(prev => prev.map(m => m.id === movementId ? { ...m, whatsappSentAt: now, whatsappSentTo: phone } : m));
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Envio de WhatsApp',
          entity: 'Comunicação',
          entityId: movementId,
          details: `Disparou envio assistido da movimentação "${mov?.title || movementId}" via WhatsApp para ${phone}`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Atualização preparada no WhatsApp e registrada no histórico!',
        failureContext: 'Não foi possível registrar o envio no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  const handleDeleteMovement = async (id: string): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      assertPermission(currentUser, 'movements', 'delete');

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.deleteDocAsync('movements', id),
        applyLocalState: () => {
          setMovements(prev => prev.filter(m => m.id !== id));
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Exclusão de Andamento',
          entity: 'Andamento',
          entityId: id,
          details: `Removeu andamento processual ID ${id}`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Andamento excluído.',
        successToastType: 'info',
        failureContext: 'Não foi possível excluir o andamento no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  const handleUpdateMovement = async (updatedMov: ProcessMovement): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      assertPermission(currentUser, 'movements', 'update');

      const existing = movements.find(m => m.id === updatedMov.id);
      const movWithMeta: ProcessMovement = {
        ...updatedMov,
        createdAt: existing?.createdAt || updatedMov.createdAt || new Date().toISOString()
      };
      const procNum = processes.find(p => p.id === movWithMeta.processId)?.number || '';

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.updateDocAsync('movements', movWithMeta.id, movWithMeta),
        applyLocalState: () => {
          setMovements(prev => prev.map(m => m.id === movWithMeta.id ? movWithMeta : m));
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Alteração de Andamento',
          entity: 'Andamento',
          entityId: movWithMeta.id,
          details: `Editou o andamento "${movWithMeta.title}" no processo ${procNum}`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Andamento atualizado com sucesso.',
        failureContext: 'Não foi possível atualizar o andamento no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  // Portal do Cliente
  const portalLinkGenerationInFlightRef = useRef<Set<string>>(new Set());

  const handleGeneratePortalLink = async (processId: string, clientId: string): Promise<boolean> => {
    if (portalLinkGenerationInFlightRef.current.has(processId)) {
      showToast('Já existe geração de link em andamento para este processo. Aguarde a conclusão.', 'error');
      return false;
    }

    if (isConfidentialProcessUpdateInFlight(processId)) {
      showToast('O processo está em atualização de sigilo. Aguarde a conclusão antes de gerar um link.', 'error');
      return false;
    }

    portalLinkGenerationInFlightRef.current.add(processId);
    try {
      if (!currentUser) return false;
      if (currentUser.role !== 'Administrador' && currentUser.role !== 'Advogado') {
        throw new Error('Apenas Administradores e Advogados possuem permissão para gerar links de acesso para clientes.');
      }

      if (!isReadyToPersist()) {
        showToast('A camada de persistência ainda está sincronizando. Tente novamente em instantes.', 'error');
        return false;
      }

      // Consulta autoritativa na camada de persistência antes de emitir link (fail-closed)
      let persistedProcess: Process | null = null;
      let persistedLinks: ClientPortalLink[] = [];
      try {
        const [fetchedProc, fetchedLinks] = await Promise.all([
          persistenceManager.getDocAsync<Process>('processes', processId, null as any),
          persistenceManager.getCollectionAsync<ClientPortalLink>('portal_links')
        ]);
        if (!Array.isArray(fetchedLinks)) {
          throw new Error('Coleção portal_links indisponível na persistência.');
        }
        persistedProcess = fetchedProc ?? null;
        persistedLinks = fetchedLinks;
      } catch {
        showToast('Falha ao validar estado autoritativo do processo na persistência. Link não gerado.', 'error');
        return false;
      }

      const reactProcess = processes.find(p => p.id === processId) || null;
      if (!persistedProcess && !reactProcess) {
        showToast('Processo não encontrado na camada de persistência.', 'error');
        return false;
      }

      if (
        (persistedProcess && !canGeneratePortalLinkForProcess(persistedProcess)) ||
        (reactProcess && !canGeneratePortalLinkForProcess(reactProcess))
      ) {
        showToast('Processos marcados em Segredo de Justiça ou com revogação pendente não podem gerar link público para o Portal do Cliente.', 'error');
        return false;
      }

      if (isConfidentialProcessUpdateInFlight(processId)) {
        showToast('Atualização de sigilo iniciada concorrentemente. Operação abortada por segurança.', 'error');
        return false;
      }

      const rawPersistedVer = persistedProcess?.portalAuthorizationVersion;
      const rawReactVer = reactProcess?.portalAuthorizationVersion;
      const persistedVer = rawPersistedVer === undefined ? 0 : rawPersistedVer;
      const reactVer = rawReactVer === undefined ? 0 : rawReactVer;

      if (
        typeof persistedVer !== 'number' ||
        !Number.isInteger(persistedVer) ||
        persistedVer < 0 ||
        typeof reactVer !== 'number' ||
        !Number.isInteger(reactVer) ||
        reactVer < 0
      ) {
        showToast('Versão de autorização do portal inválida ou corrompida.', 'error');
        return false;
      }

      if (persistedProcess && reactProcess && persistedVer !== reactVer) {
        showToast('O estado do processo foi atualizado concorrentemente. Recarregue os dados antes de gerar novo link.', 'error');
        return false;
      }

      const effectiveAuthVersion = persistedProcess ? persistedVer : reactVer;
      const mergedExistingActiveLinks = new Map<string, ClientPortalLink>();
      for (const l of [...persistedLinks, ...portalLinks]) {
        if (l && l.processId === processId && (l.isActive === true || !l.revokedAt)) {
          if (
            typeof l.authorizationVersion === 'number' &&
            Number.isInteger(l.authorizationVersion) &&
            l.authorizationVersion > effectiveAuthVersion
          ) {
            showToast('Divergência de versão detectada nos links persistidos deste processo.', 'error');
            return false;
          }
          mergedExistingActiveLinks.set(l.id, l);
        }
      }

      const nowIso = new Date().toISOString();
      const newLink = createPortalLink(
        processId,
        clientId,
        settings.portalLinkExpirationDays || 30,
        effectiveAuthVersion
      );
      const existingLinksToRevoke = Array.from(mergedExistingActiveLinks.values());

      const ops: BatchWriteOperation[] = [
        { type: 'create', collection: 'portal_links', docId: newLink.id, data: newLink },
        ...existingLinksToRevoke.map(l => ({
          type: 'update' as const,
          collection: 'portal_links',
          docId: l.id,
          data: {
            isActive: false,
            revokedAt: nowIso,
            revokedByUserId: currentUser.id,
            revokedByAuthorizationVersion: effectiveAuthVersion
          }
        }))
      ];

      const procNum = persistedProcess?.number || reactProcess?.number || 'Processo';

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.commitBatchAsync(ops),
        applyLocalState: () => {
          setPortalLinks(prev => [
            newLink,
            ...prev.map(l => l.processId === processId ? { ...l, isActive: false, revokedAt: nowIso, revokedByUserId: currentUser.id } : l)
          ]);
        },
        applyPartialState: (details) => {
          const newLinkConfirmed = details.confirmedOperations.some(
            op => op.type === 'create' && op.collection === 'portal_links' && op.docId === newLink.id
          );
          const revokedIds = new Set(
            details.confirmedOperations
              .filter(op => op.type === 'update' && op.collection === 'portal_links')
              .map(op => op.docId)
          );
          if (newLinkConfirmed || revokedIds.size > 0) {
            setPortalLinks(prev => {
              const updated = prev.map(l =>
                revokedIds.has(l.id) ? { ...l, isActive: false, revokedAt: nowIso, revokedByUserId: currentUser.id } : l
              );
              return newLinkConfirmed ? [newLink, ...updated] : updated;
            });
          }
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Geração de Link Portal',
          entity: 'PortalToken',
          entityId: newLink.id,
          details: `Gerou novo link seguro de acompanhamento para processo ${procNum}`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Novo link exclusivo do portal gerado com sucesso!',
        failureContext: 'Não foi possível gravar o novo link do portal no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    } finally {
      portalLinkGenerationInFlightRef.current.delete(processId);
    }
  };

  const handleRevokePortalLink = async (linkId: string): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      if (currentUser.role !== 'Administrador' && currentUser.role !== 'Advogado') {
        throw new Error('Apenas Administradores e Advogados possuem permissão para revogar links do portal.');
      }

      const target = portalLinks.find(l => l.id === linkId);
      if (!target) return false;
      const revoked = revokePortalLink(target, currentUser.id);

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () =>
          persistenceManager.updateDocAsync('portal_links', linkId, {
            isActive: revoked.isActive,
            revokedAt: revoked.revokedAt,
            revokedByUserId: revoked.revokedByUserId
          }),
        applyLocalState: () => {
          setPortalLinks(prev => prev.map(l => l.id === linkId ? revoked : l));
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Revogação de Link Portal',
          entity: 'PortalToken',
          entityId: linkId,
          details: `Revogou o link de acesso ID ${linkId}`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Link de acesso revogado com sucesso.',
        successToastType: 'info',
        failureContext: 'Não foi possível revogar o link do portal no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  // 4. Tarefas
  const handleAddTask = async (taskInput: Omit<Task, 'id' | 'createdAt'>): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      assertPermission(currentUser, 'tasks', 'create');

      const newTask: Task = {
        ...taskInput,
        id: `tsk-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        createdAt: new Date().toISOString()
      };

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.createDocAsync('tasks', newTask.id, newTask),
        applyLocalState: () => {
          setTasks(prev => [newTask, ...prev]);
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Criação de Tarefa',
          entity: 'Tarefa',
          entityId: newTask.id,
          details: `Criou a tarefa: "${newTask.title}" (Prazo: ${newTask.dueDate})`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Tarefa criada com sucesso!',
        failureContext: 'Não foi possível salvar a tarefa no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  const handleUpdateTask = async (updatedTask: Task): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      assertPermission(currentUser, 'tasks', 'update');

      const existing = tasks.find(t => t.id === updatedTask.id);
      const taskWithMeta: Task = {
        ...updatedTask,
        createdAt: existing?.createdAt || updatedTask.createdAt || new Date().toISOString()
      };
      const deleteFields: string[] = [];
      if (taskWithMeta.processId === undefined) deleteFields.push('processId');
      if (taskWithMeta.clientId === undefined) deleteFields.push('clientId');
      if (taskWithMeta.dueTime === undefined) deleteFields.push('dueTime');

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () =>
          persistenceManager.updateDocAsync('tasks', taskWithMeta.id, taskWithMeta, {
            deleteFields
          }),
        applyLocalState: () => {
          setTasks(prev => prev.map(t => t.id === taskWithMeta.id ? taskWithMeta : t));
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Alteração de Tarefa',
          entity: 'Tarefa',
          entityId: taskWithMeta.id,
          details: `Modificou a tarefa "${taskWithMeta.title}" para status '${taskWithMeta.status}'`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Tarefa atualizada.',
        failureContext: 'Não foi possível atualizar a tarefa no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  const handleDeleteTask = async (id: string): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      assertPermission(currentUser, 'tasks', 'delete');

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.deleteDocAsync('tasks', id),
        applyLocalState: () => {
          setTasks(prev => prev.filter(t => t.id !== id));
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Exclusão de Tarefa',
          entity: 'Tarefa',
          entityId: id,
          details: `Excluiu a tarefa ID ${id}`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Tarefa excluída.',
        successToastType: 'info',
        failureContext: 'Não foi possível excluir a tarefa no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  // 5. Calendário
  const handleAddEvent = async (eventInput: Omit<CalendarEvent, 'id' | 'createdAt'>): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      assertPermission(currentUser, 'calendar', 'create');

      const eventConflict = events.some(
        e => e.date === eventInput.date && e.time === eventInput.time && e.title.trim().toLowerCase() === eventInput.title.trim().toLowerCase()
      );
      if (eventConflict) {
        showToast('Aviso de Conflito: Já existe um compromisso com o mesmo título cadastrado neste horário.', 'error');
        return false;
      }

      const newEv: CalendarEvent = {
        ...eventInput,
        id: `evt-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        createdAt: new Date().toISOString()
      };

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.createDocAsync('calendar_events', newEv.id, newEv),
        applyLocalState: () => {
          setEvents(prev => [newEv, ...prev]);
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Agendamento',
          entity: 'Evento',
          entityId: newEv.id,
          details: `Agendou "${newEv.title}" para ${newEv.date} às ${newEv.time}`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Compromisso agendado no calendário!',
        failureContext: 'Não foi possível salvar o compromisso no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  const handleDeleteEvent = async (id: string): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      assertPermission(currentUser, 'calendar', 'delete');

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.deleteDocAsync('calendar_events', id),
        applyLocalState: () => {
          setEvents(prev => prev.filter(e => e.id !== id));
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Cancelamento de Evento',
          entity: 'Evento',
          entityId: id,
          details: `Cancelou o evento ID ${id}`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Compromisso cancelado.',
        successToastType: 'info',
        failureContext: 'Não foi possível cancelar o compromisso no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  // 6. Financeiro
  const handleAddTransaction = async (trnInput: Omit<FinancialTransaction, 'id' | 'createdAt'>): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      assertPermission(currentUser, 'financial', 'create');

      const newTrn: FinancialTransaction = {
        ...trnInput,
        id: `trn-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        registeredByUserId: currentUser.id,
        createdAt: new Date().toISOString()
      };

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.createDocAsync('financial_transactions', newTrn.id, newTrn),
        applyLocalState: () => {
          setTransactions(prev => [newTrn, ...prev]);
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Lançamento Financeiro',
          entity: 'Financeiro',
          entityId: newTrn.id,
          details: `Registrou ${newTrn.type} de R$ ${newTrn.value} (${newTrn.description})`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Lançamento financeiro gravado!',
        failureContext: 'Não foi possível salvar o lançamento financeiro no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  const handleDeleteTransaction = async (id: string): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      assertPermission(currentUser, 'financial', 'delete');

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.deleteDocAsync('financial_transactions', id),
        applyLocalState: () => {
          setTransactions(prev => prev.filter(t => t.id !== id));
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Exclusão Financeira',
          entity: 'Financeiro',
          entityId: id,
          details: `Excluiu lançamento financeiro ID ${id}`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Lançamento removido.',
        successToastType: 'info',
        failureContext: 'Não foi possível excluir o lançamento financeiro no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  // 7. Documentos
  const handleAddDocument = async (docInput: Omit<LegalDocument, 'id' | 'uploadDate'>): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      assertPermission(currentUser, 'documents', 'create');

      const newDoc: LegalDocument = {
        ...docInput,
        id: `doc-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        uploadedByUserId: currentUser.id,
        uploadDate: new Date().toISOString().split('T')[0]
      };

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.createDocAsync('documents', newDoc.id, newDoc),
        applyLocalState: () => {
          setDocuments(prev => [newDoc, ...prev]);
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Anexação de Documento',
          entity: 'Documento',
          entityId: newDoc.id,
          details: `Anexou o arquivo "${newDoc.name}"`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Documento anexado com sucesso!',
        failureContext: 'Não foi possível gravar o documento no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  const handleDeleteDocument = async (id: string): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      assertPermission(currentUser, 'documents', 'delete');

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.deleteDocAsync('documents', id),
        applyLocalState: () => {
          setDocuments(prev => prev.filter(d => d.id !== id));
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Exclusão de Documento',
          entity: 'Documento',
          entityId: id,
          details: `Removeu o documento ID ${id}`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Documento excluído.',
        successToastType: 'info',
        failureContext: 'Não foi possível excluir o documento no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  // 8. Usuários e Equipe
  const handleAddUser = async (userInput: Omit<User, 'id'>): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      assertPermission(currentUser, 'users', 'create');

      const newUser: User = {
        ...userInput,
        id: `usr-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`
      };

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.createDocAsync('users', newUser.id, newUser),
        applyLocalState: () => {
          setUsers(prev => [...prev, newUser]);
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Criação de Usuário',
          entity: 'Usuário',
          entityId: newUser.id,
          details: `Adicionou o membro ${newUser.name} como ${newUser.role}`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Novo membro adicionado à equipe!',
        failureContext: 'Não foi possível salvar o membro da equipe no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  const handleUpdateUser = async (updatedUser: User): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      assertPermission(currentUser, 'users', 'update');

      const existing = users.find(u => u.id === updatedUser.id);
      const userWithMeta: User = {
        ...updatedUser,
        createdAt: existing?.createdAt || updatedUser.createdAt || new Date().toISOString()
      };

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.updateDocAsync('users', userWithMeta.id, userWithMeta),
        applyLocalState: () => {
          setUsers(prev => prev.map(u => u.id === userWithMeta.id ? userWithMeta : u));
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Alteração de Usuário',
          entity: 'Usuário',
          entityId: userWithMeta.id,
          details: `Modificou papel/status do membro ${userWithMeta.name} (${userWithMeta.status})`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Informações do membro atualizadas.',
        failureContext: 'Não foi possível atualizar o membro da equipe no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  // 9. Configurações
  const handleSaveSettings = async (newSettings: OfficeSettings): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      assertPermission(currentUser, 'settings', 'update');

      const settingsPayload = { ...newSettings, id: 'default' };
      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.updateDocAsync('office_settings', 'default', settingsPayload),
        applyLocalState: () => {
          setSettings(newSettings);
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Configurações',
          entity: 'Configurações',
          details: 'Atualizou os parâmetros institucionais do escritório'
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Configurações do escritório salvas com sucesso!',
        failureContext: 'Não foi possível salvar as configurações no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  // 10. Backup Completo JSON com Checksum e Metadados
  const handleExportFullBackup = async (): Promise<boolean> => {
    const snapshot: DatabaseSnapshot = {
      settings,
      users,
      clients,
      cases,
      processes,
      movements,
      portalLinks,
      tasks,
      events,
      transactions,
      documents,
      logs,
      notifications
    };
    const backupPkg = createExportBackup(snapshot, currentUser);
    downloadBackupPackage(backupPkg);
    const auditOk = await logAudit(
      'Exportação de Dados',
      'Sistema',
      `Exportou snapshot local v${backupPkg.metadata.schemaVersion} para JSON (Checksum SHA-256: ${backupPkg.metadata.checksum.slice(0, 10)}...)`
    );
    if (auditOk) {
      showToast(
        `Snapshot atual exportado para JSON local (v${backupPkg.metadata.schemaVersion}) com checksum SHA-256!`,
        'success'
      );
    }
    return auditOk;
  };

  const handleApplyImport = async (snapshot: DatabaseSnapshot): Promise<boolean> => {
    if (persistenceManager.getMode() === 'firestore') {
      showToast(
        'Restauração em lote no Cloud Firestore não está habilitada nesta versão (a rotina de importação grava apenas em armazenamento local). Nenhum dado remoto ou local foi sobrescrito.',
        'error'
      );
      return false;
    }
    try {
      await applyImportedSnapshotAsync(snapshot, true);
      await logAudit(
        'Importação de Dados',
        'Sistema',
        `Restaurou backup local com sucesso: ${snapshot.clients.length} clientes, ${snapshot.cases.length} casos, ${snapshot.processes.length} processos.`
      );
      showToast('Backup local validado e restaurado! Recarregando sistema...', 'success');
      window.location.reload();
      return true;
    } catch (err: any) {
      await logAudit('Falha de Importação', 'Sistema', `Erro ao aplicar backup local: ${err.message}. Dados anteriores preservados.`);
      showToast(`Falha na restauração: ${err.message}`, 'error');
      return false;
    }
  };

  const handleRestoreSafetyBackup = async (): Promise<boolean> => {
    if (persistenceManager.getMode() === 'firestore') {
      showToast(
        'O backup automático pré-importação refere-se apenas ao armazenamento local e não pode reverter documentos do Cloud Firestore. Nenhum dado foi alterado.',
        'error'
      );
      return false;
    }
    const restored = restorePreImportSafetyBackup();
    if (restored) {
      await logAudit('Restauração de Segurança', 'Sistema', 'Reverteu armazenamento local para o backup de segurança automático anterior à importação.');
      showToast('Backup local de segurança restaurado! Recarregando...', 'success');
      window.location.reload();
      return true;
    }
    showToast('Nenhum backup de segurança anterior foi encontrado no navegador.', 'error');
    return false;
  };


  // 11. Restauração de Fábrica (Demo)
  const handleResetDatabase = () => {
    setIsResetConfirmOpen(true);
  };

  const handleQuickNavigate = (tab: string) => {
    setActiveTab(tab);
    setSearchFocused(false);
    setGlobalQuery('');
    setMobileMenuOpen(false);
  };

  // ROTA DO PORTAL DO CLIENTE (Acesso Público Sanitizado via Endpoint do Servidor)
  if (activePortalToken) {
    const handleExitPortal = () => {
      window.location.hash = '';
      if (window.location.pathname.startsWith('/acompanhar') || window.location.pathname.startsWith('/portal')) {
        window.history.replaceState(null, '', '/');
      }
      setActivePortalToken(null);
    };

    return (
      <PortalPublicRoute
        token={activePortalToken}
        isAuthenticatedUser={Boolean(currentUser)}
        onExitPortal={handleExitPortal}
      />
    );
  }

  // 1. CARREGAMENTO INICIAL DA SESSÃO SEGURA
  if (isAuthChecking) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex flex-col items-center justify-center p-6 text-center">
        <div className="max-w-md bg-slate-900 border border-slate-800 p-8 rounded-2xl shadow-2xl space-y-4">
          <div className="w-12 h-12 bg-blue-950 text-blue-400 border border-blue-800 rounded-xl flex items-center justify-center mx-auto">
            <Scale size={24} className="animate-pulse" />
          </div>
          <h2 className="text-lg font-bold text-white">LexFlow</h2>
          <p className="text-xs text-slate-400">Verificando sessão segura com Firebase Authentication...</p>
        </div>
      </div>
    );
  }

  // 2. TELA DE LOGIN REAL (Caso o usuário não esteja autenticado no Firebase)
  if (!firebaseAuthState?.isAuthenticated) {
    return <Login onLoginSuccess={() => {}} />;
  }

  // 3. TELA DE AUTORIZAÇÃO PENDENTE (Autenticado no Google, aguardando claim de Proprietário)
  if (!firebaseAuthState.isOwner || !currentUser) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex flex-col items-center justify-center p-6 text-center">
        <div className="max-w-md bg-slate-900 border border-slate-800 p-8 rounded-2xl shadow-2xl space-y-5 text-left">
          <div className="flex items-center gap-3 border-b border-slate-800 pb-4">
            <div className="w-10 h-10 bg-amber-950/80 text-amber-400 border border-amber-800/80 rounded-xl flex items-center justify-center shrink-0">
              <ShieldAlert size={22} />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">Identidade Autenticada</h2>
              <p className="text-[11px] text-slate-400">Aguardando autorização de Proprietário</p>
            </div>
          </div>

          <div className="space-y-3 text-xs text-slate-300 leading-relaxed">
            <p>
              Sua conta Google <span className="font-bold text-white font-mono bg-slate-950 px-1.5 py-0.5 rounded border border-slate-800">{firebaseAuthState.email}</span> foi autenticada com sucesso pelo Firebase Authentication.
            </p>
            <div className="bg-slate-950/70 p-3.5 rounded-xl border border-slate-800 text-[11px] text-slate-400 space-y-1.5">
              <span className="font-semibold text-amber-400 uppercase tracking-wider text-[10px] block">Política Zero-Trust LexFlow:</span>
              <p>
                O acesso às informações confidenciais do escritório exige a Custom Claim criptográfica <code className="text-blue-400">owner: true</code> e e-mail verificado.
              </p>
              <p>
                Esta trava garante que contas não autorizadas não visualizem clientes, processos ou finanças.
              </p>
            </div>
            <p className="text-[11px] text-slate-400">
              Se você é o advogado titular, solicite a atribuição da claim no backend seguro ou clique abaixo para revalidar seu token.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-2 pt-2">
            <button
              onClick={handleRefreshClaims}
              disabled={isRefreshingClaims}
              className="w-full sm:flex-1 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-50"
            >
              <RefreshCw size={14} className={isRefreshingClaims ? 'animate-spin' : ''} />
              {isRefreshingClaims ? 'Verificando...' : 'Revalidar Acesso'}
            </button>
            <button
              onClick={handleLogout}
              className="w-full sm:w-auto py-2.5 px-4 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white font-semibold text-xs rounded-xl flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <LogOut size={14} />
              Sair
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 4. TELA DE CARREGAMENTO E HIDRATAÇÃO DO FIRESTORE
  if (isDataHydrating) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex flex-col items-center justify-center p-6 text-center">
        <div className="max-w-md bg-slate-900 border border-slate-800 p-8 rounded-2xl shadow-2xl space-y-4">
          <div className="w-12 h-12 bg-blue-950 text-blue-400 border border-blue-800 rounded-xl flex items-center justify-center mx-auto">
            <Scale size={24} className="animate-pulse" />
          </div>
          <h2 className="text-lg font-bold text-white">LexFlow</h2>
          <p className="text-xs text-slate-400">Sincronizando base de dados segura com Cloud Firestore...</p>
        </div>
      </div>
    );
  }

  // 5. TELA DE ERRO CONTROLADO DE SINCRONIZAÇÃO REMOTA (Fail-Closed)
  if (hydrationError) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex flex-col items-center justify-center p-6 text-center">
        <div className="max-w-md bg-slate-900 border border-slate-800 p-8 rounded-2xl shadow-2xl space-y-5 text-left">
          <div className="flex items-center gap-3 border-b border-slate-800 pb-4">
            <div className="w-10 h-10 bg-red-950/80 text-red-400 border border-red-800/80 rounded-xl flex items-center justify-center shrink-0">
              <ShieldAlert size={22} />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">Falha na Conexão com Firestore</h2>
              <p className="text-[11px] text-slate-400">Proteção de dados ativada (Fail-Closed)</p>
            </div>
          </div>

          <div className="space-y-3 text-xs text-slate-300 leading-relaxed">
            <p>
              Não foi possível sincronizar os registros remotos do Cloud Firestore com segurança:
            </p>
            <div className="bg-slate-950/70 p-3.5 rounded-xl border border-red-900/40 text-[11px] text-red-300 font-mono break-words">
              {hydrationError}
            </div>
            <p className="text-[11px] text-slate-400">
              Nenhuma alteração foi gravada automaticamente. Verifique sua conexão de rede e se as permissões de acesso ao banco de dados estão ativas.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-2 pt-2">
            <button
              onClick={() => currentUser && runFirestoreHydration(currentUser)}
              className="w-full sm:flex-1 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <RefreshCw size={14} />
              Tentar Novamente
            </button>
            <button
              onClick={handleLogout}
              className="w-full sm:w-auto py-2.5 px-4 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white font-semibold text-xs rounded-xl flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <LogOut size={14} />
              Sair
            </button>
          </div>
        </div>
      </div>
    );
  }

  const unreadCount = notifications.filter(n => !n.read).length;

  return (
    <div className="h-screen h-[100dvh] bg-slate-50 text-slate-900 font-sans flex flex-col overflow-hidden">
      
      {/* Toast Alert Flutuante */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-60 flex items-center gap-2.5 bg-slate-900 border border-slate-800 text-white px-4 py-3 rounded-xl shadow-2xl animate-fade-in text-xs font-semibold">
          {toast.type === 'success' ? <CheckCircle size={15} className="text-emerald-400" /> : 
           toast.type === 'error' ? <AlertCircle size={15} className="text-red-400" /> : 
           <AlertCircle size={15} className="text-blue-400" />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Cabeçalho Corporativo */}
      <header className="bg-slate-900 text-white h-16 shrink-0 border-b border-slate-800 flex items-center justify-between px-4 z-40 shadow-sm">
        
        {/* Esquerda: Logo e Toggle */}
        <div className="flex items-center gap-3">
          <button 
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="hidden sm:block p-1.5 hover:bg-slate-800 rounded-lg text-slate-300 hover:text-white cursor-pointer"
            title="Recolher / Expandir Menu"
          >
            <Menu size={20} />
          </button>
          <button 
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="sm:hidden p-1.5 hover:bg-slate-800 rounded-lg text-slate-300 hover:text-white cursor-pointer"
            title="Menu Mobile"
          >
            <Menu size={20} />
          </button>
          
          <div className="flex items-center gap-2">
            <div className="p-1.5 bg-blue-600 rounded-lg text-white shadow-xs">
              <Scale size={18} />
            </div>
            <div>
              <span className="font-extrabold text-sm tracking-tight block leading-tight">LexFlow</span>
              <span className="text-[10px] text-slate-400 hidden md:block">Gestão Jurídica</span>
            </div>
          </div>
        </div>

        {/* Centro: Busca Global */}
        <div className="relative max-w-md w-full mx-4 hidden md:block">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-500">
            <Search size={15} />
          </div>
          <input
            type="text"
            placeholder="Pesquisar em clientes, processos ou tarefas..."
            value={globalQuery}
            onChange={(e) => setGlobalQuery(e.target.value)}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setTimeout(() => setSearchFocused(false), 250)}
            className="w-full pl-9 pr-4 py-1.5 bg-slate-950 border border-slate-800 focus:border-blue-500 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-hidden transition-all"
          />

          {/* Resultados da Busca Global */}
          {searchFocused && globalQuery && (
            <div className="absolute left-0 right-0 mt-2 bg-white rounded-xl shadow-2xl border border-slate-200 text-slate-800 text-xs overflow-hidden z-50 p-2 space-y-2">
              {searchResults.clients.length > 0 && (
                <div>
                  <span className="text-[9px] font-bold text-slate-400 uppercase px-2 py-0.5 block">Clientes</span>
                  {searchResults.clients.map(c => (
                    <div 
                      key={c.id} 
                      onClick={() => handleQuickNavigate('clientes')}
                      className="p-2 hover:bg-slate-50 rounded-lg cursor-pointer flex justify-between items-center"
                    >
                      <span className="font-bold text-slate-800">{c.name}</span>
                      <span className="text-[10px] text-slate-400 font-mono">{c.document}</span>
                    </div>
                  ))}
                </div>
              )}

              {searchResults.cases.length > 0 && (
                <div>
                  <span className="text-[9px] font-bold text-slate-400 uppercase px-2 py-0.5 block">Pastas de Casos</span>
                  {searchResults.cases.map(cs => (
                    <div 
                      key={cs.id} 
                      onClick={() => {
                        setSelectedCaseId(cs.id);
                        handleQuickNavigate('casos');
                      }}
                      className="p-2 hover:bg-slate-50 rounded-lg cursor-pointer flex justify-between items-center"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-slate-800">{cs.title}</span>
                        <span className="text-[10px] font-mono font-bold px-1 rounded bg-slate-100 text-slate-700">{cs.code}</span>
                      </div>
                      <span className="text-[10px] text-emerald-600 font-semibold">{cs.status}</span>
                    </div>
                  ))}
                </div>
              )}

              {searchResults.processes.length > 0 && (
                <div>
                  <span className="text-[9px] font-bold text-slate-400 uppercase px-2 py-0.5 block">Processos</span>
                  {searchResults.processes.map(p => (
                    <div 
                      key={p.id} 
                      onClick={() => handleQuickNavigate('processos')}
                      className="p-2 hover:bg-slate-50 rounded-lg cursor-pointer flex justify-between items-center"
                    >
                      <span className="font-bold font-mono text-slate-800">{p.number}</span>
                      <span className="text-[10px] text-blue-600 font-semibold">{p.area}</span>
                    </div>
                  ))}
                </div>
              )}

              {searchResults.tasks.length > 0 && (
                <div>
                  <span className="text-[9px] font-bold text-slate-400 uppercase px-2 py-0.5 block">Tarefas</span>
                  {searchResults.tasks.map(t => (
                    <div 
                      key={t.id} 
                      onClick={() => handleQuickNavigate('tarefas')}
                      className="p-2 hover:bg-slate-50 rounded-lg cursor-pointer flex justify-between items-center"
                    >
                      <span className="font-bold text-slate-800">{t.title}</span>
                      <span className="text-[10px] text-slate-400">Prazo: {t.dueDate}</span>
                    </div>
                  ))}
                </div>
              )}

              {searchResults.clients.length === 0 && searchResults.cases.length === 0 && searchResults.processes.length === 0 && searchResults.tasks.length === 0 && (
                <div className="p-3 text-center text-slate-400 italic">
                  Nenhum registro encontrado para "{globalQuery}".
                </div>
              )}
            </div>
          )}
        </div>

        {/* Direita: Perfil, Seletor RBAC, Notificações e Logout */}
        <div className="flex items-center gap-3">

          {/* Identificação Segura de Papel do Usuário */}
          <div className="hidden lg:flex items-center gap-1.5 text-xs bg-slate-950 px-2.5 py-1 rounded-lg border border-slate-800">
            <span className="text-[10px] text-slate-400 font-bold uppercase">Papel:</span>
            <span className="text-white text-xs font-bold">{currentUser.role}</span>
          </div>

          {/* Sino de Notificações */}
          <div className="relative">
            <button 
              onClick={() => setNotifOpen(!notifOpen)}
              className="p-1.5 hover:bg-slate-800 rounded-lg text-slate-300 hover:text-white cursor-pointer relative"
              title="Notificações"
            >
              <Bell size={18} />
              {unreadCount > 0 && (
                <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-red-500 ring-2 ring-slate-900 animate-pulse"></span>
              )}
            </button>

            {notifOpen && (
              <div className="absolute right-0 mt-3 bg-white text-slate-900 rounded-xl shadow-2xl border border-slate-200 w-80 z-50 text-left overflow-hidden">
                <div className="p-3.5 bg-slate-50 border-b border-slate-100 flex justify-between items-center text-xs font-bold text-slate-700">
                  <span>Notificações ({unreadCount})</span>
                  <button 
                    onClick={async () => {
                      const unreadList = notifications.filter(n => !n.read);
                      if (unreadList.length === 0) return;
                      const ops: BatchWriteOperation[] = unreadList.map(n => ({
                        type: 'update',
                        collection: 'notifications',
                        docId: n.id,
                        data: { read: true }
                      }));
                      await executeConfirmedMutation({
                        manager: persistenceManager,
                        isHydrated: isReadyToPersist(),
                        executePersistence: () => persistenceManager.commitBatchAsync(ops),
                        applyLocalState: () => {
                          setNotifications(prev => prev.map(n => ({ ...n, read: true })));
                        },
                        applyPartialState: (details) => {
                          const confirmedNotifIds = new Set(
                            details.confirmedOperations
                              .filter(op => op.collection === 'notifications')
                              .map(op => op.docId)
                          );
                          if (confirmedNotifIds.size > 0) {
                            setNotifications(prev =>
                              prev.map(n => (confirmedNotifIds.has(n.id) ? { ...n, read: true } : n))
                            );
                          }
                        },
                        auditLog: {
                          userId: currentUser.id,
                          userName: currentUser.name,
                          userRole: currentUser.role,
                          action: 'Leitura de Notificações',
                          entity: 'Notificação',
                          details: `Marcou ${unreadList.length} notificação(ões) como lida(s)`
                        },
                        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
                        onToast: showToast,
                        successToast: 'Notificações marcadas como lidas.',
                        failureContext: 'Não foi possível atualizar as notificações no Cloud Firestore.'
                      });
                    }}
                    className="text-[10px] text-blue-600 hover:underline cursor-pointer"
                  >
                    Marcar lidas
                  </button>
                </div>
                <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                  {notifications.map(n => (
                    <div key={n.id} className={`p-3 text-xs ${n.read ? 'bg-white text-slate-500' : 'bg-blue-50/20 text-slate-800 font-semibold'}`}>
                      <h5 className="font-bold">{n.title}</h5>
                      <p className="mt-0.5 text-[11px] text-slate-500">{n.description}</p>
                    </div>
                  ))}
                  {notifications.length === 0 && (
                    <p className="p-4 text-center italic text-slate-400">Nenhuma notificação no momento.</p>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Informações do Usuário & Logout */}
          <div className="flex items-center gap-2 pl-2 border-l border-slate-800">
            <div className="text-right hidden sm:block">
              <span className="text-xs font-bold text-slate-200 block leading-tight">{currentUser.name}</span>
              <span className="text-[10px] font-semibold text-blue-400">{currentUser.role}</span>
            </div>
            <button
              onClick={handleLogout}
              className="p-1.5 text-slate-400 hover:text-red-400 hover:bg-slate-800 rounded-lg cursor-pointer transition-colors"
              title="Sair da Sessão"
            >
              <LogOut size={16} />
            </button>
          </div>

        </div>

      </header>

      {/* Layout Principal com Sidebar e Viewport */}
      <div className="flex-1 flex overflow-hidden min-h-0 relative">
        
        {/* SIDEBAR DESKTOP */}
        <aside 
          aria-label="Menu Lateral Principal"
          className={`bg-slate-900 border-r border-slate-800 text-slate-400 flex flex-col justify-between transition-all shrink-0 z-30 hidden sm:flex h-full min-h-0 select-none ${
            sidebarOpen ? 'w-60' : 'w-16'
          }`}
        >
          <div className="py-3 flex-1 overflow-y-auto min-h-0 space-y-1">
            <SidebarBtn active={activeTab === 'dashboard'} icon={<BarChart size={16} />} label="Dashboard" collapsed={!sidebarOpen} onClick={() => setActiveTab('dashboard')} />
            <SidebarBtn active={activeTab === 'casos'} icon={<FolderKanban size={16} />} label="Pastas de Casos" collapsed={!sidebarOpen} onClick={() => { setSelectedCaseId(null); setActiveTab('casos'); }} />
            <SidebarBtn active={activeTab === 'clientes'} icon={<Users size={16} />} label="Clientes" collapsed={!sidebarOpen} onClick={() => setActiveTab('clientes')} />
            <SidebarBtn active={activeTab === 'processos'} icon={<Briefcase size={16} />} label="Processos" collapsed={!sidebarOpen} onClick={() => setActiveTab('processos')} />
            <SidebarBtn active={activeTab === 'tarefas'} icon={<CheckSquare size={16} />} label="Tarefas & Prazos" collapsed={!sidebarOpen} onClick={() => setActiveTab('tarefas')} />
            <SidebarBtn active={activeTab === 'calendario'} icon={<CalendarIcon size={16} />} label="Calendário" collapsed={!sidebarOpen} onClick={() => setActiveTab('calendario')} />
            {hasPermission(currentUser.role, 'financial', 'read') && (
              <SidebarBtn active={activeTab === 'financeiro'} icon={<DollarSign size={16} />} label="Financeiro" collapsed={!sidebarOpen} onClick={() => setActiveTab('financeiro')} />
            )}
            <SidebarBtn active={activeTab === 'documentos'} icon={<FileText size={16} />} label="Documentos" collapsed={!sidebarOpen} onClick={() => setActiveTab('documentos')} />
            <SidebarBtn active={activeTab === 'relatorios'} icon={<BarChart size={16} />} label="Relatórios & Auditoria" collapsed={!sidebarOpen} onClick={() => setActiveTab('relatorios')} />
            <SidebarBtn active={activeTab === 'usuarios'} icon={<Shield size={16} />} label="Equipe & Permissões" collapsed={!sidebarOpen} onClick={() => setActiveTab('usuarios')} />
            <SidebarBtn active={activeTab === 'configuracoes'} icon={<SettingsIcon size={16} />} label="Configurações" collapsed={!sidebarOpen} onClick={() => setActiveTab('configuracoes')} />
          </div>

          {sidebarOpen && (
            <div className="p-3.5 bg-slate-950/60 border-t border-slate-800 text-[10px] text-slate-500 text-center font-medium shrink-0">
              <span>{settings.tradeName}</span>
              <span className="block text-[9px] text-slate-600 mt-0.5">Versão 2.0 (Produção)</span>
            </div>
          )}
        </aside>

        {/* SIDEBAR MOBILE OVERLAY */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 bg-slate-950/60 z-50 sm:hidden flex" onClick={() => setMobileMenuOpen(false)}>
            <div 
              className="w-64 bg-slate-900 h-full p-4 flex flex-col justify-between text-slate-400 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex flex-col flex-1 min-h-0 space-y-3">
                <div className="flex justify-between items-center pb-2 border-b border-slate-800 shrink-0">
                  <span className="font-extrabold text-white text-sm">Menu de Navegação</span>
                  <button onClick={() => setMobileMenuOpen(false)} className="text-slate-400 p-1 hover:text-white cursor-pointer">
                    <X size={18} />
                  </button>
                </div>
                <div className="space-y-1 overflow-y-auto flex-1 min-h-0 pr-1">
                  <SidebarBtn active={activeTab === 'dashboard'} icon={<BarChart size={16} />} label="Dashboard" collapsed={false} onClick={() => { handleQuickNavigate('dashboard'); setMobileMenuOpen(false); }} />
                  <SidebarBtn active={activeTab === 'casos'} icon={<FolderKanban size={16} />} label="Pastas de Casos" collapsed={false} onClick={() => { setSelectedCaseId(null); handleQuickNavigate('casos'); setMobileMenuOpen(false); }} />
                  <SidebarBtn active={activeTab === 'clientes'} icon={<Users size={16} />} label="Clientes" collapsed={false} onClick={() => { handleQuickNavigate('clientes'); setMobileMenuOpen(false); }} />
                  <SidebarBtn active={activeTab === 'processos'} icon={<Briefcase size={16} />} label="Processos" collapsed={false} onClick={() => { handleQuickNavigate('processos'); setMobileMenuOpen(false); }} />
                  <SidebarBtn active={activeTab === 'tarefas'} icon={<CheckSquare size={16} />} label="Tarefas & Prazos" collapsed={false} onClick={() => { handleQuickNavigate('tarefas'); setMobileMenuOpen(false); }} />
                  <SidebarBtn active={activeTab === 'calendario'} icon={<CalendarIcon size={16} />} label="Calendário" collapsed={false} onClick={() => { handleQuickNavigate('calendario'); setMobileMenuOpen(false); }} />
                  {hasPermission(currentUser.role, 'financial', 'read') && (
                    <SidebarBtn active={activeTab === 'financeiro'} icon={<DollarSign size={16} />} label="Financeiro" collapsed={false} onClick={() => { handleQuickNavigate('financeiro'); setMobileMenuOpen(false); }} />
                  )}
                  <SidebarBtn active={activeTab === 'documentos'} icon={<FileText size={16} />} label="Documentos" collapsed={false} onClick={() => { handleQuickNavigate('documentos'); setMobileMenuOpen(false); }} />
                  <SidebarBtn active={activeTab === 'relatorios'} icon={<BarChart size={16} />} label="Relatórios & Auditoria" collapsed={false} onClick={() => { handleQuickNavigate('relatorios'); setMobileMenuOpen(false); }} />
                  <SidebarBtn active={activeTab === 'usuarios'} icon={<Shield size={16} />} label="Equipe & Permissões" collapsed={false} onClick={() => { handleQuickNavigate('usuarios'); setMobileMenuOpen(false); }} />
                  <SidebarBtn active={activeTab === 'configuracoes'} icon={<SettingsIcon size={16} />} label="Configurações" collapsed={false} onClick={() => { handleQuickNavigate('configuracoes'); setMobileMenuOpen(false); }} />
                </div>
              </div>
              <button 
                onClick={handleLogout}
                className="w-full py-2 bg-red-950/40 text-red-400 hover:bg-red-900/50 hover:text-red-300 border border-red-900/50 rounded-lg text-xs font-bold flex items-center justify-center gap-2 mt-3 shrink-0 cursor-pointer transition-colors"
              >
                <LogOut size={14} /> Sair
              </button>
            </div>
          </div>
        )}

        {/* VIEWPORT PRINCIPAL */}
        <main className="flex-1 overflow-y-auto min-h-0 min-w-0 p-4 sm:p-6 lg:p-8">
          <div className="max-w-7xl mx-auto space-y-6">
            
            {activeTab === 'dashboard' && (
              <Dashboard 
                clients={clients}
                cases={cases}
                processes={processes}
                tasks={tasks}
                events={events}
                transactions={transactions}
                logs={logs}
                onNavigate={handleQuickNavigate}
                onResetData={handleResetDatabase}
                onOpenQuickEvent={() => setActiveTab('calendario')}
                onOpenQuickTask={() => setActiveTab('tarefas')}
                currentUser={currentUser}
                onOpenSeedDemo={() => setIsSeedModalOpen(true)}
              />
            )}

            {activeTab === 'casos' && (
              <CaseFolderView 
                cases={cases}
                clients={clients}
                processes={processes}
                movements={movements}
                tasks={tasks}
                events={events}
                transactions={transactions}
                documents={documents}
                users={users}
                currentUser={currentUser}
                selectedCaseId={selectedCaseId}
                onSelectCase={setSelectedCaseId}
                onAddCase={handleAddCase}
                onUpdateCase={handleUpdateCase}
                onDeleteCase={handleDeleteCase}
                onAddMovement={handleAddMovement}
                onAddTask={handleAddTask}
                onUpdateTask={handleUpdateTask}
                onAddEvent={handleAddEvent}
                onAddTransaction={handleAddTransaction}
                onAddDocument={handleAddDocument}
                onUpdateClient={handleUpdateClient}
                onRecordWhatsAppSent={handleRecordWhatsAppSent}
                onNavigate={(tab, targetId) => {
                  setActiveTab(tab);
                  if (tab === 'casos' && targetId) {
                    setSelectedCaseId(targetId);
                  }
                }}
              />
            )}

            {activeTab === 'clientes' && (
              <Clients 
                clients={clients}
                cases={cases}
                processes={processes}
                tasks={tasks}
                transactions={transactions}
                currentUser={currentUser}
                onAddClient={handleAddClient}
                onUpdateClient={handleUpdateClient}
                onDeleteClient={handleDeleteClient}
                onNavigateToProcess={(procId) => setActiveTab('processos')}
                onNavigateToCase={(caseId) => {
                  setSelectedCaseId(caseId);
                  setActiveTab('casos');
                }}
              />
            )}

            {activeTab === 'processos' && (
              <Processes 
                processes={processes}
                cases={cases}
                clients={clients}
                movements={movements}
                users={users}
                transactions={transactions}
                documents={documents}
                portalLinks={portalLinks}
                currentUser={currentUser}
                onAddProcess={handleAddProcess}
                onUpdateProcess={handleUpdateProcess}
                onDeleteProcess={handleDeleteProcess}
                onAddMovement={handleAddMovement}
                onUpdateMovement={handleUpdateMovement}
                onDeleteMovement={handleDeleteMovement}
                onAddDocument={handleAddDocument}
                onGeneratePortalLink={handleGeneratePortalLink}
                onRevokePortalLink={handleRevokePortalLink}
                onNavigateToPortal={(token) => {
                  setActivePortalToken(token);
                  window.location.hash = `/portal/${token}`;
                }}
                onNavigateToCase={(caseId) => {
                  setSelectedCaseId(caseId);
                  setActiveTab('casos');
                }}
                onUpdateClient={handleUpdateClient}
                onRecordWhatsAppSent={handleRecordWhatsAppSent}
              />
            )}

            {activeTab === 'tarefas' && (
              <Tasks 
                tasks={tasks}
                processes={processes}
                clients={clients}
                users={users}
                onAddTask={handleAddTask}
                onUpdateTask={handleUpdateTask}
                onDeleteTask={handleDeleteTask}
              />
            )}

            {activeTab === 'calendario' && (
              <CalendarView 
                events={events}
                clients={clients}
                processes={processes}
                users={users}
                onAddEvent={handleAddEvent}
                onDeleteEvent={handleDeleteEvent}
              />
            )}

            {activeTab === 'financeiro' && (
              <Financial 
                transactions={transactions}
                clients={clients}
                processes={processes}
                currentUser={currentUser}
                onAddTransaction={handleAddTransaction}
                onDeleteTransaction={handleDeleteTransaction}
              />
            )}

            {activeTab === 'documentos' && (
              <Documents 
                documents={documents}
                clients={clients}
                processes={processes}
                onAddDocument={handleAddDocument}
                onDeleteDocument={handleDeleteDocument}
              />
            )}

            {activeTab === 'relatorios' && (
              <AuditLogs 
                logs={logs}
                clients={clients}
                processes={processes}
                tasks={tasks}
                transactions={transactions}
              />
            )}

            {activeTab === 'usuarios' && (
              <UsersPermissions 
                users={users}
                currentUser={currentUser}
                onAddUser={handleAddUser}
                onUpdateUser={handleUpdateUser}
              />
            )}

            {activeTab === 'configuracoes' && (
              <Configuracoes 
                settings={settings}
                currentUser={currentUser!}
                onSaveSettings={handleSaveSettings}
                onResetDatabase={handleResetDatabase}
                onExportFullBackup={handleExportFullBackup}
                onApplyImport={handleApplyImport}
                onRestoreSafetyBackup={handleRestoreSafetyBackup}
                onShowToast={showToast}
              />
            )}

          </div>
        </main>

      </div>

      {/* Confirmação de Redefinição da Base */}
      <ConfirmModal
        isOpen={isResetConfirmOpen}
        title="Restaurar Dados Originais de Fábrica"
        message={
          persistenceManager.getMode() === 'firestore'
            ? 'A restauração de fábrica via navegador não está habilitada com Cloud Firestore ativo.'
            : 'Atenção: Deseja redefinir todas as tabelas e dados para os registros originais de demonstração?'
        }
        details={
          persistenceManager.getMode() === 'firestore'
            ? 'No modo Cloud Firestore, esta ação não executa limpeza nem recriação de coleções remotas. Os dados existentes serão mantidos sem alteração.'
            : 'Todas as alterações da sessão local atual serão limpas para o estado inicial.'
        }
        confirmLabel={persistenceManager.getMode() === 'firestore' ? 'Entendi' : 'Sim, Restaurar Dados'}
        onConfirm={async () => {
          if (persistenceManager.getMode() === 'firestore') {
            setIsResetConfirmOpen(false);
            showToast(
              'Restauração de fábrica remota desativada no modo Cloud Firestore. Nenhum dado remoto ou local foi alterado.',
              'error'
            );
            return;
          }
          await logAudit('Redefinição Local', 'Sistema', 'Restaurou armazenamento local para os dados originais de fábrica.');
          persistenceManager.clearAll();
          window.location.reload();
        }}
        onCancel={() => setIsResetConfirmOpen(false)}
      />

      {/* Modal de Carga Controlada de Demonstração (Etapa 4.1.43) */}
      <SeedDemoModal
        isOpen={isSeedModalOpen}
        currentUser={currentUser}
        onClose={() => setIsSeedModalOpen(false)}
        onSuccess={handleSeedSuccess}
      />
    </div>
  );
}

// Botão de navegação lateral
function SidebarBtn({
  active,
  icon,
  label,
  collapsed,
  onClick
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  collapsed: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`w-full py-2.5 px-3.5 flex items-center gap-3 transition-colors cursor-pointer text-xs font-semibold rounded-lg ${
        active 
          ? 'bg-blue-600 text-white font-bold shadow-xs' 
          : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
      }`}
      title={collapsed ? label : undefined}
    >
      <span className={active ? 'text-white' : 'text-slate-400'}>{icon}</span>
      {!collapsed && <span className="truncate">{label}</span>}
    </button>
  );
}
