import { User, UserRole, UserSession, AppModule, AppAction } from '../types';

// Matriz de Controle de Acesso Baseada em Papéis (RBAC)
const ROLE_PERMISSIONS: Record<UserRole, Record<AppModule, Record<AppAction, boolean>>> = {
  Administrador: {
    clients: { create: true, read: true, update: true, delete: true, export: true },
    processes: { create: true, read: true, update: true, delete: true, export: true },
    cases: { create: true, read: true, update: true, delete: true, export: true },
    movements: { create: true, read: true, update: true, delete: true, export: true },
    tasks: { create: true, read: true, update: true, delete: true, export: true },
    calendar: { create: true, read: true, update: true, delete: true, export: true },
    financial: { create: true, read: true, update: true, delete: true, export: true },
    documents: { create: true, read: true, update: true, delete: true, export: true },
    users: { create: true, read: true, update: true, delete: true, export: true },
    settings: { create: true, read: true, update: true, delete: true, export: true },
    reports: { create: true, read: true, update: true, delete: true, export: true },
    audit: { create: true, read: true, update: true, delete: true, export: true },
  },
  Advogado: {
    clients: { create: true, read: true, update: true, delete: true, export: true },
    processes: { create: true, read: true, update: true, delete: true, export: true },
    cases: { create: true, read: true, update: true, delete: true, export: true },
    movements: { create: true, read: true, update: true, delete: true, export: true },
    tasks: { create: true, read: true, update: true, delete: true, export: true },
    calendar: { create: true, read: true, update: true, delete: true, export: true },
    financial: { create: true, read: true, update: false, delete: false, export: true }, // Permissão parcial
    documents: { create: true, read: true, update: true, delete: true, export: true },
    users: { create: false, read: true, update: false, delete: false, export: false },
    settings: { create: false, read: false, update: false, delete: false, export: false },
    reports: { create: true, read: true, update: false, delete: false, export: true },
    audit: { create: false, read: true, update: false, delete: false, export: false },
  },
  Assistente: {
    clients: { create: true, read: true, update: true, delete: false, export: false },
    processes: { create: false, read: true, update: true, delete: false, export: false },
    cases: { create: true, read: true, update: true, delete: false, export: false },
    movements: { create: true, read: true, update: false, delete: false, export: false },
    tasks: { create: true, read: true, update: true, delete: false, export: false },
    calendar: { create: true, read: true, update: true, delete: false, export: false },
    financial: { create: false, read: false, update: false, delete: false, export: false }, // Bloqueio total
    documents: { create: true, read: true, update: false, delete: false, export: false },
    users: { create: false, read: false, update: false, delete: false, export: false },
    settings: { create: false, read: false, update: false, delete: false, export: false },
    reports: { create: false, read: false, update: false, delete: false, export: false },
    audit: { create: false, read: false, update: false, delete: false, export: false },
  },
  Estagiário: {
    clients: { create: false, read: true, update: false, delete: false, export: false }, // Somente consulta
    processes: { create: false, read: true, update: false, delete: false, export: false }, // Somente consulta
    cases: { create: false, read: true, update: false, delete: false, export: false }, // Somente consulta
    movements: { create: true, read: true, update: false, delete: false, export: false }, // Lança andamentos supervisionados
    tasks: { create: true, read: true, update: true, delete: false, export: false },
    calendar: { create: false, read: true, update: false, delete: false, export: false },
    financial: { create: false, read: false, update: false, delete: false, export: false }, // Bloqueio total
    documents: { create: false, read: true, update: false, delete: false, export: false },
    users: { create: false, read: false, update: false, delete: false, export: false },
    settings: { create: false, read: false, update: false, delete: false, export: false },
    reports: { create: false, read: false, update: false, delete: false, export: false },
    audit: { create: false, read: false, update: false, delete: false, export: false },
  }
};

// Verificação de permissão no backend/serviço
export function hasPermission(role: UserRole, module: AppModule, action: AppAction): boolean {
  return ROLE_PERMISSIONS[role]?.[module]?.[action] ?? false;
}

// Assertivo: Interrompe a execução caso o usuário não tenha privilégio
export function assertPermission(user: User, module: AppModule, action: AppAction): void {
  if (!hasPermission(user.role, module, action)) {
    throw new Error(
      `Acesso Negado: O perfil '${user.role}' não possui permissão para executar a ação '${action}' no módulo '${module}'.`
    );
  }
}

// Gerenciador de Sessão Ativa
const SESSION_KEY = 'lexflow_auth_session';

export function getActiveSession(): UserSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session: UserSession = JSON.parse(raw);
    if (new Date(session.expiresAt).getTime() < Date.now()) {
      localStorage.removeItem(SESSION_KEY);
      localStorage.removeItem('lexflow_admin_token');
      localStorage.removeItem('lexflow_staff_token');
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

export function saveSession(user: User): UserSession {
  // Sessão válida por 8 horas
  const expiresAt = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString();
  const token = `sess_${Math.random().toString(36).substring(2)}_${Date.now()}`;
  const session: UserSession = {
    token,
    user,
    expiresAt
  };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));

  // Remove credenciais locais incompatíveis com o novo contexto de sessão.
  // Nota arquitetural: A credencial compartilhada do backend é uma limitação da arquitetura local e não equivale a autenticação individual.
  if (user.role !== 'Administrador') {
    localStorage.removeItem('lexflow_admin_token');
  }
  if (user.role !== 'Administrador' && user.role !== 'Advogado' && user.role !== 'Assistente') {
    localStorage.removeItem('lexflow_staff_token');
  }

  return session;
}

export function clearSession(): void {
  localStorage.removeItem(SESSION_KEY);
  localStorage.removeItem('lexflow_admin_token');
  localStorage.removeItem('lexflow_staff_token');
}
