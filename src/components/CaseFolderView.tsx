import React, { useState, useMemo, useRef } from 'react';
import { 
  CaseFolder, CaseNote, CaseStatus, Client, Process, ProcessMovement, 
  Task, CalendarEvent, FinancialTransaction, LegalDocument, User, PriorityLevel,
  CaseNextAction, NextActionStatus 
} from '../types';
import ConfirmModal from './ConfirmModal';
import { WhatsAppShareModal } from './WhatsAppShareModal';
import MovementAssistant, {
  INITIAL_MOVEMENT_ASSISTANT_STATE,
  MovementAssistantState,
  resolveActiveDeadline
} from './MovementAssistant';
import { todayLocalISO, toLocalISODate } from '../services/brazilianCalendar';
import {
  MovementTemplate,
  applyTemplateToForm,
  buildDeadlineEventPayload,
  findDuplicateMovement
} from '../services/movementTemplates';
import { 
  FolderKanban, Plus, Search, Filter, Briefcase, Users, Scale, 
  CheckSquare, Calendar as CalendarIcon, DollarSign, FileText, 
  Clock, ArrowRight, ArrowLeft, Edit, Trash2, Tag, AlertTriangle, 
  CheckCircle, ChevronRight, MessageSquare, ExternalLink, Shield, 
  UserCheck, Download, Eye, EyeOff, Paperclip, AlertCircle, Hash, 
  TrendingUp, TrendingDown, Layers, MapPin, Printer, Share2, Sparkles, X, ChevronDown, MessageCircle,
  Target, Bell, Check, Info
} from 'lucide-react';

interface CaseFolderViewProps {
  cases: CaseFolder[];
  clients: Client[];
  processes: Process[];
  movements: ProcessMovement[];
  tasks: Task[];
  events: CalendarEvent[];
  transactions: FinancialTransaction[];
  documents: LegalDocument[];
  users: User[];
  currentUser: User;
  selectedCaseId?: string | null;
  onSelectCase?: (caseId: string | null) => void;
  onAddCase: (caseData: Omit<CaseFolder, 'id' | 'createdAt'>) => Promise<boolean | void> | void;
  onUpdateCase: (caseFolder: CaseFolder) => Promise<boolean | void> | void;
  onDeleteCase: (id: string) => Promise<boolean | void> | void;
  // Integrações com entidades de origem
  onAddMovement: (mov: Omit<ProcessMovement, 'id' | 'createdAt'>) => Promise<ProcessMovement | undefined | void> | ProcessMovement | void;
  onAddTask: (task: Omit<Task, 'id' | 'createdAt'>) => Promise<boolean | void> | void;
  onUpdateTask: (task: Task) => Promise<boolean | void> | void;
  onAddEvent: (event: Omit<CalendarEvent, 'id' | 'createdAt'>) => Promise<boolean | void> | void;
  onAddTransaction: (trx: Omit<FinancialTransaction, 'id' | 'createdAt'>) => Promise<boolean | void> | void;
  onAddDocument: (doc: Omit<LegalDocument, 'id' | 'uploadDate'>) => Promise<boolean | void> | void;
  onNavigate: (tab: string, targetId?: string) => void;
  onUpdateClient?: (client: Client) => Promise<boolean | void> | void;
  onRecordWhatsAppSent?: (movementId: string, phone: string) => Promise<boolean | void> | void;
}

export default function CaseFolderView({
  cases,
  clients,
  processes,
  movements,
  tasks,
  events,
  transactions,
  documents,
  users,
  currentUser,
  selectedCaseId: externalSelectedCaseId,
  onSelectCase: externalOnSelectCase,
  onAddCase,
  onUpdateCase,
  onDeleteCase,
  onAddMovement,
  onAddTask,
  onUpdateTask,
  onAddEvent,
  onAddTransaction,
  onAddDocument,
  onNavigate,
  onUpdateClient,
  onRecordWhatsAppSent
}: CaseFolderViewProps) {
  // Estado local ou controlado de caso ativo
  const [internalSelectedCaseId, setInternalSelectedCaseId] = useState<string | null>(null);
  const activeCaseId = externalSelectedCaseId !== undefined ? externalSelectedCaseId : internalSelectedCaseId;

  const setActiveCaseId = (id: string | null) => {
    if (externalOnSelectCase) {
      externalOnSelectCase(id);
    }
    setInternalSelectedCaseId(id);
  };

  // Filtros da listagem
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('todos');
  const [areaFilter, setAreaFilter] = useState<string>('todos');
  const [lawyerFilter, setLawyerFilter] = useState<string>('todos');
  const [priorityFilter, setPriorityFilter] = useState<string>('todos');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');

  // Aba interna ativa no detalhe do caso
  const [detailTab, setDetailTab] = useState<
    'visao_geral' | 'processos' | 'tarefas' | 'andamentos' | 'agenda' | 'financeiro' | 'documentos' | 'notas'
  >('visao_geral');

  // Modais de Criação e Edição da Pasta
  const [isCaseModalOpen, setIsCaseModalOpen] = useState(false);
  const [isEditMode, setIsEditMode] = useState(false);
  const [editingCase, setEditingCase] = useState<CaseFolder | null>(null);

  // Modais de ações rápidas dentro da pasta
  const [isNewTaskModalOpen, setIsNewTaskModalOpen] = useState(false);
  const [isNewMovementModalOpen, setIsNewMovementModalOpen] = useState(false);
  const [isNewEventModalOpen, setIsNewEventModalOpen] = useState(false);
  const [isNewTransactionModalOpen, setIsNewTransactionModalOpen] = useState(false);
  const [isNewDocumentModalOpen, setIsNewDocumentModalOpen] = useState(false);
  const [isNewNoteModalOpen, setIsNewNoteModalOpen] = useState(false);
  const [isLinkProcessModalOpen, setIsLinkProcessModalOpen] = useState(false);
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [isNextActionModalOpen, setIsNextActionModalOpen] = useState(false);

  // Estados de formulário da Próxima Providência
  const [nextActionDesc, setNextActionDesc] = useState('');
  const [nextActionResponsibleId, setNextActionResponsibleId] = useState('');
  const [nextActionStatus, setNextActionStatus] = useState<NextActionStatus>('Pendente');
  const [nextActionTargetDate, setNextActionTargetDate] = useState('');
  const [nextActionNotes, setNextActionNotes] = useState('');

  // Filtro de Linha do Tempo Unificada
  const [timelineFilter, setTimelineFilter] = useState<'todos' | 'andamento' | 'tarefa' | 'evento' | 'financeiro' | 'documento' | 'nota'>('todos');

  // Modal de inspeção do registro original
  const [inspectedRecord, setInspectedRecord] = useState<{
    type: 'processo' | 'tarefa' | 'andamento' | 'evento' | 'transacao' | 'documento';
    data: any;
  } | null>(null);

  // WhatsApp Share states
  const [isWhatsAppModalOpen, setIsWhatsAppModalOpen] = useState(false);
  const [whatsAppMovement, setWhatsAppMovement] = useState<ProcessMovement | null>(null);
  const [whatsAppProcess, setWhatsAppProcess] = useState<Process | null>(null);
  const [recentSavedCaseMovement, setRecentSavedCaseMovement] = useState<ProcessMovement | null>(null);
  const [showPostSaveCasePrompt, setShowPostSaveCasePrompt] = useState(false);

  const handleOpenWhatsAppModal = (mov: ProcessMovement, proc?: Process | null) => {
    setWhatsAppMovement(mov);
    const targetProc = proc || processes.find(p => p.id === mov.processId) || null;
    setWhatsAppProcess(targetProc);
    setIsWhatsAppModalOpen(true);
  };

  // Modal de confirmação de exclusão e estados de envio/erro
  const [deletingCaseId, setDeletingCaseId] = useState<string | null>(null);
  const [isSubmittingModal, setIsSubmittingModal] = useState(false);
  const [deletingNoteId, setDeletingNoteId] = useState<string | null>(null);
  const [togglingProcessId, setTogglingProcessId] = useState<string | null>(null);
  const [isTogglingNextAction, setIsTogglingNextAction] = useState(false);
  const modalSubmitLockRef = useRef(false);
  const nextActionToggleLockRef = useRef(false);
  const deletingNoteLockRef = useRef<Set<string>>(new Set());
  const processLinkLockRef = useRef<Set<string>>(new Set());
  const [modalError, setModalError] = useState('');

  // Estados dos formulários de Caso
  const [formCode, setFormCode] = useState('');
  const [formTitle, setFormTitle] = useState('');
  const [formClientId, setFormClientId] = useState('');
  const [formProcessIds, setFormProcessIds] = useState<string[]>([]);
  const [formLawyerId, setFormLawyerId] = useState('');
  const [formArea, setFormArea] = useState('Direito Cível');
  const [formStatus, setFormStatus] = useState<CaseStatus>('Em andamento');
  const [formPriority, setFormPriority] = useState<PriorityLevel>('Média');
  const [formDescription, setFormDescription] = useState('');
  const [formStartDate, setFormStartDate] = useState(todayLocalISO());
  const [formEstimatedValue, setFormEstimatedValue] = useState('');
  const [formTags, setFormTags] = useState('');

  // Estados de formulário rápido de Tarefa
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDesc, setTaskDesc] = useState('');
  const [taskDueDate, setTaskDueDate] = useState(todayLocalISO());
  const [taskDueTime, setTaskDueTime] = useState('18:00');
  const [taskPriority, setTaskPriority] = useState<PriorityLevel>('Média');
  const [taskResponsibleId, setTaskResponsibleId] = useState(currentUser.id);
  const [taskProcessId, setTaskProcessId] = useState('');

  // Estados de formulário rápido de Andamento
  const [movProcessId, setMovProcessId] = useState('');
  const [movDate, setMovDate] = useState(todayLocalISO());
  const [movTitle, setMovTitle] = useState('');
  const [movDesc, setMovDesc] = useState('');
  const [movType, setMovType] = useState('Movimentação');
  const [movVisibleToClient, setMovVisibleToClient] = useState(false);
  const [movObservations, setMovObservations] = useState('');
  const [movAssistant, setMovAssistant] = useState<MovementAssistantState>(INITIAL_MOVEMENT_ASSISTANT_STATE);
  const [deadlineNotice, setDeadlineNotice] = useState<{ tone: 'success' | 'warning'; text: string } | null>(null);

  // Estados de formulário rápido de Evento/Agenda
  const [evtTitle, setEvtTitle] = useState('');
  const [evtType, setEvtType] = useState<'audiência' | 'reunião' | 'prazo' | 'compromisso' | 'diligência'>('prazo');
  const [evtDate, setEvtDate] = useState(todayLocalISO());
  const [evtTime, setEvtTime] = useState('14:00');
  const [evtDuration, setEvtDuration] = useState('60');
  const [evtLocation, setEvtLocation] = useState('');
  const [evtDesc, setEvtDesc] = useState('');
  const [evtProcessId, setEvtProcessId] = useState('');

  // Estados de formulário rápido de Financeiro
  const [trxType, setTrxType] = useState<'receita' | 'despesa'>('receita');
  const [trxDesc, setTrxDesc] = useState('');
  const [trxCategory, setTrxCategory] = useState('Honorários Contratuais');
  const [trxValue, setTrxValue] = useState('');
  const [trxDueDate, setTrxDueDate] = useState(todayLocalISO());
  const [trxStatus, setTrxStatus] = useState<'Pendente' | 'Pago'>('Pendente');
  const [trxProcessId, setTrxProcessId] = useState('');

  // Estados de formulário rápido de Documento
  const [docName, setDocName] = useState('');
  const [docType, setDocType] = useState('PDF');
  const [docProcessId, setDocProcessId] = useState('');

  // Estados de formulário rápido de Nota
  const [noteTitle, setNoteTitle] = useState('');
  const [noteCategory, setNoteCategory] = useState<'Estratégia' | 'Reunião' | 'Tese Jurídica' | 'Parecer' | 'Geral'>('Estratégia');
  const [noteContent, setNoteContent] = useState('');

  // Helper de formatação de moeda
  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val);
  };

  // Helper de formatação de data
  const formatDate = (isoString?: string) => {
    if (!isoString) return '-';
    try {
      const parts = isoString.split('T')[0].split('-');
      if (parts.length === 3) {
        return `${parts[2]}/${parts[1]}/${parts[0]}`;
      }
      return isoString;
    } catch {
      return isoString;
    }
  };

  // Helper de formatação de data e hora com timestamp completo
  const formatDateTime = (isoString?: string) => {
    if (!isoString) return '-';
    try {
      const date = new Date(isoString);
      if (isNaN(date.getTime())) return isoString;
      return date.toLocaleDateString('pt-BR', { 
        day: '2-digit', 
        month: '2-digit', 
        year: 'numeric', 
        hour: '2-digit', 
        minute: '2-digit' 
      });
    } catch {
      return isoString;
    }
  };

  // Objeto do Caso Ativo (quando visualizando detalhe)
  const currentCase = useMemo(() => {
    if (!activeCaseId) return null;
    return cases.find(c => c.id === activeCaseId) || null;
  }, [cases, activeCaseId]);

  // Cliente vinculado ao caso atual
  const currentClient = useMemo(() => {
    if (!currentCase) return null;
    return clients.find(c => c.id === currentCase.clientId) || null;
  }, [currentCase, clients]);

  // Processos vinculados ao caso atual (busca por case.processIds ou process.caseId)
  const caseProcesses = useMemo(() => {
    if (!currentCase) return [];
    return processes.filter(p => 
      currentCase.processIds.includes(p.id) || p.caseId === currentCase.id
    );
  }, [currentCase, processes]);

  const caseProcessIdSet = useMemo(() => {
    return new Set(caseProcesses.map(p => p.id));
  }, [caseProcesses]);

  // Tarefas vinculadas ao caso atual (ESTRITAMENTE isoladas pelo caseId ou processos deste caso)
  const caseTasks = useMemo(() => {
    if (!currentCase) return [];
    return tasks.filter(t => 
      t.caseId === currentCase.id || 
      (t.processId && caseProcessIdSet.has(t.processId))
    );
  }, [currentCase, tasks, caseProcessIdSet]);

  // Andamentos vinculados ao caso atual
  const caseMovements = useMemo(() => {
    if (!currentCase) return [];
    return movements
      .filter(m => caseProcessIdSet.has(m.processId))
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [currentCase, movements, caseProcessIdSet]);

  // Eventos/Compromissos vinculados ao caso atual (ESTRITAMENTE isolados pelo caseId ou processos deste caso)
  const caseEvents = useMemo(() => {
    if (!currentCase) return [];
    return events.filter(e => 
      e.caseId === currentCase.id || 
      (e.processId && caseProcessIdSet.has(e.processId))
    ).sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  }, [currentCase, events, caseProcessIdSet]);

  // Lançamentos financeiros vinculados ao caso atual (ESTRITAMENTE isolados pelo caseId ou processos deste caso)
  const caseTransactions = useMemo(() => {
    if (!currentCase) return [];
    return transactions.filter(t => 
      t.caseId === currentCase.id || 
      (t.processId && caseProcessIdSet.has(t.processId))
    ).sort((a, b) => new Date(b.dueDate).getTime() - new Date(a.dueDate).getTime());
  }, [currentCase, transactions, caseProcessIdSet]);

  // Documentos vinculados ao caso atual (ESTRITAMENTE isolados pelo caseId ou processos deste caso)
  const caseDocuments = useMemo(() => {
    if (!currentCase) return [];
    return documents.filter(d => 
      d.caseId === currentCase.id || 
      (d.processId && caseProcessIdSet.has(d.processId))
    ).sort((a, b) => new Date(b.uploadDate).getTime() - new Date(a.uploadDate).getTime());
  }, [currentCase, documents, caseProcessIdSet]);

  // Métricas financeiras do caso
  const financialSummary = useMemo(() => {
    const receitasPagas = caseTransactions
      .filter(t => t.type === 'receita' && t.status === 'Pago')
      .reduce((sum, t) => sum + t.value, 0);

    const receitasPendentes = caseTransactions
      .filter(t => t.type === 'receita' && (t.status === 'Pendente' || t.status === 'Vencido'))
      .reduce((sum, t) => sum + t.value, 0);

    const despesasPagas = caseTransactions
      .filter(t => t.type === 'despesa' && t.status === 'Pago')
      .reduce((sum, t) => sum + t.value, 0);

    const despesasPendentes = caseTransactions
      .filter(t => t.type === 'despesa' && (t.status === 'Pendente' || t.status === 'Vencido'))
      .reduce((sum, t) => sum + t.value, 0);

    const saldoLiquido = receitasPagas - despesasPagas;

    return {
      receitasPagas,
      receitasPendentes,
      despesasPagas,
      despesasPendentes,
      saldoLiquido,
      totalGeral: receitasPagas + receitasPendentes
    };
  }, [caseTransactions]);

  // Métricas de tarefas do caso
  const tasksSummary = useMemo(() => {
    const pendentes = caseTasks.filter(t => t.status === 'A fazer' || t.status === 'Em andamento');
    const concluidas = caseTasks.filter(t => t.status === 'Concluída');
    const atrasadas = pendentes.filter(t => new Date(t.dueDate).getTime() < new Date().setHours(0,0,0,0));
    return {
      total: caseTasks.length,
      pendentes: pendentes.length,
      concluidas: concluidas.length,
      atrasadas: atrasadas.length
    };
  }, [caseTasks]);

  // Alertas e indicadores operacionais da pasta do caso
  const caseAlerts = useMemo(() => {
    if (!currentCase) return { overdueTasks: [], upcomingEvents: [], pendingFinancial: 0 };
    const today = todayLocalISO();
    const in7Days = toLocalISODate(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));

    const overdueTasks = caseTasks.filter(t => t.status !== 'Concluída' && t.status !== 'Cancelada' && t.dueDate < today);
    const upcomingEvents = caseEvents.filter(e => e.date >= today && e.date <= in7Days);
    const pendingFinancial = caseTransactions.filter(t => t.type === 'receita' && t.status === 'Vencido').length;

    return { overdueTasks, upcomingEvents, pendingFinancial };
  }, [currentCase, caseTasks, caseEvents, caseTransactions]);

  // Ações de Próxima Providência do Caso
  const handleOpenNextActionModal = () => {
    if (!currentCase) return;
    setNextActionDesc(currentCase.nextAction?.description || '');
    setNextActionResponsibleId(currentCase.nextAction?.responsibleId || currentCase.responsibleLawyerId || currentUser.id);
    setNextActionStatus(currentCase.nextAction?.status || 'Pendente');
    setNextActionTargetDate(currentCase.nextAction?.targetDate || '');
    setNextActionNotes(currentCase.nextAction?.notes || '');
    setIsNextActionModalOpen(true);
  };

  const handleSaveNextAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (modalSubmitLockRef.current || isSubmittingModal || !currentCase || !nextActionDesc.trim()) return;

    const respUser = users.find(u => u.id === nextActionResponsibleId);
    const responsibleName = respUser ? respUser.name : currentUser.name;

    const updatedAction: CaseNextAction = {
      description: nextActionDesc.trim(),
      responsibleId: nextActionResponsibleId,
      responsibleName,
      status: nextActionStatus,
      targetDate: nextActionTargetDate || undefined,
      notes: nextActionNotes.trim() || undefined,
      updatedAt: new Date().toISOString()
    };

    modalSubmitLockRef.current = true;
    setIsSubmittingModal(true);
    try {
      const ok = await onUpdateCase({
        ...currentCase,
        nextAction: updatedAction,
        updatedAt: new Date().toISOString()
      });
      if (ok !== false) {
        setIsNextActionModalOpen(false);
      }
    } finally {
      modalSubmitLockRef.current = false;
      setIsSubmittingModal(false);
    }
  };

  const handleToggleNextActionComplete = async () => {
    if (nextActionToggleLockRef.current || isTogglingNextAction || !currentCase || !currentCase.nextAction) return;
    nextActionToggleLockRef.current = true;
    setIsTogglingNextAction(true);
    try {
      const newStatus: NextActionStatus = currentCase.nextAction.status === 'Concluída' ? 'Em andamento' : 'Concluída';
      await onUpdateCase({
        ...currentCase,
        nextAction: {
          ...currentCase.nextAction,
          status: newStatus,
          updatedAt: new Date().toISOString()
        },
        updatedAt: new Date().toISOString()
      });
    } finally {
      nextActionToggleLockRef.current = false;
      setIsTogglingNextAction(false);
    }
  };

  // Linha do Tempo Unificada (Timeline 360° com distinção cronológica e de origem)
  const unifiedTimeline = useMemo(() => {
    if (!currentCase) return [];

    interface TimelineItem {
      id: string;
      eventDate: string; // Data efetiva do acontecimento
      recordedAt: string; // Data em que o registro foi incluído no sistema
      type: 'andamento' | 'tarefa' | 'evento' | 'financeiro' | 'documento' | 'nota' | 'providencia';
      title: string;
      description: string;
      author?: string;
      badge: string;
      badgeColor: string;
      originSource: string; // Manual, Integração PJe, Comunicação WhatsApp, etc.
      subtext?: string;
      whatsappSentAt?: string;
      whatsappSentTo?: string;
      originalRecord: any;
    }

    const itemMap = new Map<string, TimelineItem>();

    // 1. Andamentos
    caseMovements.forEach(m => {
      const proc = processes.find(p => p.id === m.processId);
      const isExternalPJe = m.source === 'integracao_pje';
      const key = `tl-mov-${m.id}`;
      itemMap.set(key, {
        id: key,
        eventDate: m.date,
        recordedAt: m.createdAt,
        type: 'andamento',
        title: m.title,
        description: m.description,
        author: m.registeredByName,
        badge: isExternalPJe ? 'Integração PJe' : 'Andamento Manual',
        badgeColor: isExternalPJe 
          ? 'bg-cyan-100 text-cyan-800 border-cyan-300' 
          : 'bg-blue-100 text-blue-700 border-blue-200',
        originSource: isExternalPJe ? 'Sincronização Tribunal (PJe)' : 'Registro Manual da Equipe',
        subtext: proc ? `Processo nº ${proc.number}` : undefined,
        whatsappSentAt: m.whatsappSentAt,
        whatsappSentTo: m.whatsappSentTo,
        originalRecord: m
      });
    });

    // 2. Tarefas
    caseTasks.forEach(t => {
      const key = `tl-tsk-${t.id}`;
      itemMap.set(key, {
        id: key,
        eventDate: t.completedAt ? t.completedAt.split('T')[0] : t.dueDate,
        recordedAt: t.createdAt,
        type: 'tarefa',
        title: `Tarefa: ${t.title}`,
        description: t.description || `Prazo limite: ${formatDate(t.dueDate)} | Prioridade: ${t.priority}`,
        author: t.responsibleName,
        badge: `Tarefa (${t.status})`,
        badgeColor: t.status === 'Concluída' 
          ? 'bg-emerald-100 text-emerald-700 border-emerald-200' 
          : 'bg-amber-100 text-amber-700 border-amber-200',
        originSource: 'Gestão Interna de Tarefas',
        originalRecord: t
      });
    });

    // 3. Agenda / Audiências / Compromissos
    caseEvents.forEach(e => {
      const key = `tl-evt-${e.id}`;
      itemMap.set(key, {
        id: key,
        eventDate: e.date,
        recordedAt: e.createdAt,
        type: 'evento',
        title: `${e.type.toUpperCase()}: ${e.title}`,
        description: `${e.time ? `Horário: ${e.time} | ` : ''}${e.location ? `Local: ${e.location} | ` : ''}${e.description || ''}`,
        author: e.responsibleName,
        badge: `Agenda (${e.type})`,
        badgeColor: 'bg-purple-100 text-purple-700 border-purple-200',
        originSource: 'Agenda do Escritório',
        originalRecord: e
      });
    });

    // 4. Lançamentos Financeiros
    caseTransactions.forEach(t => {
      const key = `tl-trx-${t.id}`;
      itemMap.set(key, {
        id: key,
        eventDate: t.paymentDate || t.dueDate,
        recordedAt: t.createdAt,
        type: 'financeiro',
        title: `${t.type === 'receita' ? 'Receita' : 'Despesa'}: ${t.description}`,
        description: `Valor: ${formatCurrency(t.value)} | Vencimento: ${formatDate(t.dueDate)} | Status: ${t.status}`,
        author: t.type === 'receita' ? 'Recebimento' : 'Despesa/Custas',
        badge: `${t.type === 'receita' ? '+' : '-'}${formatCurrency(t.value)}`,
        badgeColor: t.type === 'receita' 
          ? 'bg-emerald-100 text-emerald-800 border-emerald-300' 
          : 'bg-rose-100 text-rose-800 border-rose-300',
        originSource: 'Módulo Financeiro',
        originalRecord: t
      });
    });

    // 5. Documentos
    caseDocuments.forEach(d => {
      const key = `tl-doc-${d.id}`;
      itemMap.set(key, {
        id: key,
        eventDate: d.uploadDate,
        recordedAt: d.uploadDate,
        type: 'documento',
        title: `Documento Anexado: ${d.name}`,
        description: `Formato: ${d.type} | Tamanho: ${d.size}`,
        badge: 'Peça/Arquivo',
        badgeColor: 'bg-slate-100 text-slate-700 border-slate-200',
        originSource: 'Dossiê Documental',
        originalRecord: d
      });
    });

    // 6. Anotações do Caso
    if (currentCase.notes) {
      currentCase.notes.forEach(n => {
        const key = `tl-nte-${n.id}`;
        itemMap.set(key, {
          id: key,
          eventDate: n.createdAt.split('T')[0],
          recordedAt: n.createdAt,
          type: 'nota',
          title: `Anotação: ${n.title}`,
          description: n.content,
          author: n.authorName,
          badge: `Nota (${n.category})`,
          badgeColor: 'bg-amber-100 text-amber-800 border-amber-300',
          originSource: 'Notas Estratégicas da Pasta',
          originalRecord: n
        });
      });
    }

    // Ordenar timeline por data do acontecimento decrescente
    const allItems = Array.from(itemMap.values()).sort(
      (a, b) => new Date(b.eventDate).getTime() - new Date(a.eventDate).getTime()
    );

    // Aplicar filtro de categoria se selecionado
    if (timelineFilter === 'todos') {
      return allItems;
    }
    return allItems.filter(item => item.type === timelineFilter);
  }, [currentCase, caseMovements, caseTasks, caseEvents, caseTransactions, caseDocuments, processes, timelineFilter]);

  // Lista de casos filtrados para a tela principal
  const filteredCases = useMemo(() => {
    return cases.filter(c => {
      const client = clients.find(cl => cl.id === c.clientId);
      const matchesSearch = 
        c.code.toLowerCase().includes(searchTerm.toLowerCase()) ||
        c.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (client && client.name.toLowerCase().includes(searchTerm.toLowerCase())) ||
        (client && client.document.toLowerCase().includes(searchTerm.toLowerCase())) ||
        c.responsibleLawyerName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        c.area.toLowerCase().includes(searchTerm.toLowerCase()) ||
        c.description.toLowerCase().includes(searchTerm.toLowerCase());

      const matchesStatus = statusFilter === 'todos' || c.status === statusFilter;
      const matchesArea = areaFilter === 'todos' || c.area === areaFilter;
      const matchesLawyer = lawyerFilter === 'todos' || c.responsibleLawyerId === lawyerFilter;
      const matchesPriority = priorityFilter === 'todos' || c.priority === priorityFilter;

      return matchesSearch && matchesStatus && matchesArea && matchesLawyer && matchesPriority;
    });
  }, [cases, clients, searchTerm, statusFilter, areaFilter, lawyerFilter, priorityFilter]);

  // Estatísticas globais do módulo
  const globalStats = useMemo(() => {
    const totalCasos = cases.length;
    const ativos = cases.filter(c => c.status === 'Ativo' || c.status === 'Em andamento' || c.status === 'Aguardando decisão').length;
    const totalProcessos = new Set(cases.flatMap(c => c.processIds)).size;
    const valorTotalEstimado = cases.reduce((sum, c) => sum + (c.estimatedValue || 0), 0);
    return { totalCasos, ativos, totalProcessos, valorTotalEstimado };
  }, [cases]);

  // Áreas jurídicas únicas para filtro
  const uniqueAreas = useMemo(() => {
    return Array.from(new Set(cases.map(c => c.area).filter(Boolean)));
  }, [cases]);

  // Abrir modal de criação de pasta
  const handleOpenNewCaseModal = () => {
    setModalError('');
    setIsEditMode(false);
    setEditingCase(null);
    const nextNum = cases.length + 1;
    setFormCode(`CAS-2026-${String(nextNum).padStart(3, '0')}`);
    setFormTitle('');
    setFormClientId(clients[0]?.id || '');
    setFormProcessIds([]);
    setFormLawyerId(currentUser.id || users[0]?.id || '');
    setFormArea('Direito Cível');
    setFormStatus('Em andamento');
    setFormPriority('Média');
    setFormDescription('');
    setFormStartDate(todayLocalISO());
    setFormEstimatedValue('');
    setFormTags('');
    setIsCaseModalOpen(true);
  };

  // Abrir modal de edição de pasta
  const handleOpenEditCaseModal = (caseFolder: CaseFolder) => {
    setModalError('');
    setIsEditMode(true);
    setEditingCase(caseFolder);
    setFormCode(caseFolder.code);
    setFormTitle(caseFolder.title);
    setFormClientId(caseFolder.clientId);
    setFormProcessIds(caseFolder.processIds || []);
    setFormLawyerId(caseFolder.responsibleLawyerId);
    setFormArea(caseFolder.area);
    setFormStatus(caseFolder.status);
    setFormPriority(caseFolder.priority);
    setFormDescription(caseFolder.description);
    setFormStartDate(caseFolder.startDate || todayLocalISO());
    setFormEstimatedValue(caseFolder.estimatedValue ? String(caseFolder.estimatedValue) : '');
    setFormTags(caseFolder.tags ? caseFolder.tags.join(', ') : '');
    setIsCaseModalOpen(true);
  };

  // Submeter modal de caso (Etapa 4.1.48 + 4.1.50.8: trava síncrona contra duplo envio)
  const handleSubmitCaseForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingModal || modalSubmitLockRef.current) return;
    if (!formTitle.trim() || !formClientId) {
      setModalError('Preencha o título e o cliente titular do caso.');
      return;
    }

    const lawyerObj = users.find(u => u.id === formLawyerId);
    const lawyerName = lawyerObj ? lawyerObj.name : currentUser.name;

    const tagsArray = formTags
      .split(',')
      .map(t => t.trim())
      .filter(t => t.length > 0);

    const parsedValue = formEstimatedValue ? parseFloat(formEstimatedValue.replace(/[^\d.-]/g, '')) : undefined;

    modalSubmitLockRef.current = true;
    setModalError('');
    setIsSubmittingModal(true);
    try {
      let ok: boolean | void = true;
      if (isEditMode && editingCase) {
        const updated: CaseFolder = {
          ...editingCase,
          code: formCode.trim() || editingCase.code,
          title: formTitle.trim(),
          clientId: formClientId,
          processIds: formProcessIds,
          responsibleLawyerId: formLawyerId,
          responsibleLawyerName: lawyerName,
          area: formArea,
          status: formStatus,
          priority: formPriority,
          description: formDescription.trim(),
          startDate: formStartDate,
          estimatedValue: isNaN(parsedValue as number) ? undefined : parsedValue,
          tags: tagsArray,
          updatedAt: new Date().toISOString()
        };
        ok = await onUpdateCase(updated);
      } else {
        const newCaseData: Omit<CaseFolder, 'id' | 'createdAt'> = {
          code: formCode.trim() || `CAS-2026-${String(cases.length + 1).padStart(3, '0')}`,
          title: formTitle.trim(),
          clientId: formClientId,
          processIds: formProcessIds,
          responsibleLawyerId: formLawyerId,
          responsibleLawyerName: lawyerName,
          area: formArea,
          status: formStatus,
          priority: formPriority,
          description: formDescription.trim(),
          startDate: formStartDate,
          estimatedValue: isNaN(parsedValue as number) ? undefined : parsedValue,
          tags: tagsArray,
          notes: []
        };
        ok = await onAddCase(newCaseData);
      }

      if (ok === false) {
        setModalError('Não foi possível confirmar o salvamento da pasta do caso no Cloud Firestore. Seus dados foram preservados.');
        return;
      }

      setIsCaseModalOpen(false);
    } catch (err: any) {
      setModalError(err?.message || 'Erro ao salvar pasta do caso.');
    } finally {
      modalSubmitLockRef.current = false;
      setIsSubmittingModal(false);
    }
  };

  // Criar nova Tarefa vinculada ao Caso (Etapa 4.1.48)
  const handleQuickAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingModal || modalSubmitLockRef.current || !currentCase || !taskTitle.trim()) return;

    const lawyerObj = users.find(u => u.id === taskResponsibleId);
    const responsibleName = lawyerObj ? lawyerObj.name : currentUser.name;

    modalSubmitLockRef.current = true;
    setModalError('');
    setIsSubmittingModal(true);
    try {
      const ok = await onAddTask({
        title: taskTitle.trim(),
        description: taskDesc.trim(),
        caseId: currentCase.id,
        processId: taskProcessId || (caseProcesses[0]?.id || undefined),
        clientId: currentCase.clientId,
        responsibleId: taskResponsibleId,
        responsibleName,
        priority: taskPriority,
        dueDate: taskDueDate,
        dueTime: taskDueTime,
        status: 'A fazer',
        category: 'Pasta do Caso'
      });

      if (ok === false) {
        setModalError('Não foi possível confirmar o salvamento da tarefa no Cloud Firestore.');
        return;
      }

      setTaskTitle('');
      setTaskDesc('');
      setIsNewTaskModalOpen(false);
    } catch (err: any) {
      setModalError(err?.message || 'Erro ao confirmar o salvamento da tarefa.');
    } finally {
      modalSubmitLockRef.current = false;
      setIsSubmittingModal(false);
    }
  };

  // Criar novo Andamento vinculado ao Caso (Etapa 4.1.48)
  // Aplica um modelo de andamento aos campos do formulário (sem apagar descrição já digitada)
  const handleApplyMovementTemplate = (t: MovementTemplate) => {
    const applied = applyTemplateToForm(t, movDesc, movAssistant.templateId);
    setMovType(applied.type);
    setMovTitle(applied.title);
    setMovDesc(applied.description);
  };

  // Atalhos do modal de andamento: Ctrl/Cmd + Enter registra; Esc fecha
  const handleMovementFormKeyDown = (e: React.KeyboardEvent<HTMLFormElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      if (!isSubmittingModal) e.currentTarget.requestSubmit();
    } else if (e.key === 'Escape' && !isSubmittingModal) {
      e.stopPropagation();
      setIsNewMovementModalOpen(false);
    }
  };

  const handleQuickAddMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingModal || modalSubmitLockRef.current || !currentCase || !movTitle.trim()) return;
    const targetProcessId = movProcessId || caseProcesses[0]?.id;
    if (!targetProcessId) return;

    modalSubmitLockRef.current = true;
    setModalError('');
    setIsSubmittingModal(true);
    try {
      const created = await onAddMovement({
        processId: targetProcessId,
        date: movDate,
        title: movTitle.trim(),
        description: movDesc.trim(),
        type: movType,
        registeredByUserId: currentUser.id,
        registeredByName: currentUser.name,
        visibleToClient: movVisibleToClient,
        observations: movObservations.trim() || undefined
      });

      if (!created) {
        setModalError('Não foi possível confirmar o andamento no Cloud Firestore.');
        return;
      }

      setRecentSavedCaseMovement(created);
      setShowPostSaveCasePrompt(true);

      // Prazo sugerido aceito: cria o evento na agenda (o andamento já está salvo, então uma falha aqui só avisa)
      const targetProcess = caseProcesses.find(p => p.id === targetProcessId);
      const deadline = resolveActiveDeadline(movAssistant, movDate, targetProcess?.number, targetProcess?.court);
      if (deadline && movAssistant.createEvent) {
        try {
          const eventOk = await onAddEvent(
            buildDeadlineEventPayload({
              template: deadline.template,
              rule: deadline.rule,
              dueISO: deadline.dueISO,
              baseISO: movDate,
              processNumber: targetProcess?.number,
              caseId: currentCase.id,
              processId: targetProcessId,
              clientId: currentCase.clientId,
              responsibleId: currentUser.id,
              responsibleName: currentUser.name
            })
          );
          setDeadlineNotice(
            eventOk === false
              ? { tone: 'warning', text: 'Andamento registrado, mas o prazo NÃO foi criado na agenda. Cadastre-o manualmente.' }
              : { tone: 'success', text: `Andamento registrado e prazo "${deadline.rule.label}" criado na agenda para ${deadline.dueISO.split('-').reverse().join('/')}.` }
          );
        } catch {
          setDeadlineNotice({ tone: 'warning', text: 'Andamento registrado, mas o prazo NÃO foi criado na agenda. Cadastre-o manualmente.' });
        }
      } else {
        setDeadlineNotice(null);
      }
      setMovAssistant(INITIAL_MOVEMENT_ASSISTANT_STATE);

      setMovTitle('');
      setMovDesc('');
      setMovVisibleToClient(false);
      setMovObservations('');
      setIsNewMovementModalOpen(false);
    } catch (err: any) {
      setModalError(err?.message || 'Erro ao confirmar o andamento processual.');
    } finally {
      modalSubmitLockRef.current = false;
      setIsSubmittingModal(false);
    }
  };

  // Criar novo Evento/Prazo vinculado ao Caso (Etapa 4.1.48)
  const handleQuickAddEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingModal || modalSubmitLockRef.current || !currentCase || !evtTitle.trim()) return;

    modalSubmitLockRef.current = true;
    setModalError('');
    setIsSubmittingModal(true);
    try {
      const ok = await onAddEvent({
        title: evtTitle.trim(),
        type: evtType,
        date: evtDate,
        time: evtTime,
        duration: parseInt(evtDuration) || 60,
        location: evtLocation.trim() || undefined,
        description: evtDesc.trim() || undefined,
        caseId: currentCase.id,
        processId: evtProcessId || (caseProcesses[0]?.id || undefined),
        clientId: currentCase.clientId,
        responsibleId: currentUser.id,
        responsibleName: currentUser.name
      });

      if (ok === false) {
        setModalError('Não foi possível confirmar o agendamento no Cloud Firestore.');
        return;
      }

      setEvtTitle('');
      setEvtLocation('');
      setEvtDesc('');
      setIsNewEventModalOpen(false);
    } catch (err: any) {
      setModalError(err?.message || 'Erro ao confirmar o agendamento na agenda.');
    } finally {
      modalSubmitLockRef.current = false;
      setIsSubmittingModal(false);
    }
  };

  // Criar novo Lançamento Financeiro vinculado ao Caso (Etapa 4.1.48)
  const handleQuickAddTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingModal || modalSubmitLockRef.current || !currentCase || !trxDesc.trim() || !trxValue) return;

    const parsedVal = parseFloat(trxValue.replace(/[^\d.-]/g, ''));
    if (isNaN(parsedVal) || parsedVal <= 0) {
      setModalError('Informe um valor positivo válido.');
      return;
    }

    modalSubmitLockRef.current = true;
    setModalError('');
    setIsSubmittingModal(true);
    try {
      const ok = await onAddTransaction({
        caseId: currentCase.id,
        type: trxType,
        description: trxDesc.trim(),
        clientId: currentCase.clientId,
        processId: trxProcessId || (caseProcesses[0]?.id || undefined),
        category: trxCategory,
        value: parsedVal,
        dueDate: trxDueDate,
        paymentDate: trxStatus === 'Pago' ? trxDueDate : undefined,
        status: trxStatus,
        registeredByUserId: currentUser.id
      });

      if (ok === false) {
        setModalError('Não foi possível confirmar o lançamento financeiro no Cloud Firestore.');
        return;
      }

      setTrxDesc('');
      setTrxValue('');
      setIsNewTransactionModalOpen(false);
    } catch (err: any) {
      setModalError(err?.message || 'Erro ao confirmar o lançamento financeiro.');
    } finally {
      modalSubmitLockRef.current = false;
      setIsSubmittingModal(false);
    }
  };

  // Criar novo Documento vinculado ao Caso (Etapa 4.1.48)
  const handleQuickAddDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingModal || modalSubmitLockRef.current || !currentCase || !docName.trim()) return;

    modalSubmitLockRef.current = true;
    setModalError('');
    setIsSubmittingModal(true);
    try {
      const ok = await onAddDocument({
        name: docName.trim().endsWith(`.${docType.toLowerCase()}`) ? docName.trim() : `${docName.trim()}.${docType.toLowerCase()}`,
        size: `${(Math.random() * 3 + 0.8).toFixed(1)} MB`,
        type: docType,
        caseId: currentCase.id,
        processId: docProcessId || (caseProcesses[0]?.id || undefined),
        clientId: currentCase.clientId,
        fileUrl: '#',
        uploadedByUserId: currentUser.id
      });

      if (ok === false) {
        setModalError('Não foi possível confirmar o anexo do documento no Cloud Firestore.');
        return;
      }

      setDocName('');
      setIsNewDocumentModalOpen(false);
    } catch (err: any) {
      setModalError(err?.message || 'Erro ao confirmar o anexo do documento.');
    } finally {
      modalSubmitLockRef.current = false;
      setIsSubmittingModal(false);
    }
  };

  // Criar nova Anotação do Caso (Etapa 4.1.48)
  const handleQuickAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingModal || modalSubmitLockRef.current || !currentCase || !noteTitle.trim() || !noteContent.trim()) return;

    const newNote: CaseNote = {
      id: `note-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      caseId: currentCase.id,
      authorId: currentUser.id,
      authorName: currentUser.name,
      title: noteTitle.trim(),
      content: noteContent.trim(),
      category: noteCategory,
      createdAt: new Date().toISOString()
    };

    const updatedNotes = [newNote, ...(currentCase.notes || [])];
    modalSubmitLockRef.current = true;
    setModalError('');
    setIsSubmittingModal(true);
    try {
      const ok = await onUpdateCase({
        ...currentCase,
        notes: updatedNotes,
        updatedAt: new Date().toISOString()
      });

      if (ok === false) {
        setModalError('Não foi possível confirmar a gravação da anotação no Cloud Firestore.');
        return;
      }

      setNoteTitle('');
      setNoteContent('');
      setIsNewNoteModalOpen(false);
    } catch (err: any) {
      setModalError(err?.message || 'Erro ao confirmar a gravação da anotação.');
    } finally {
      modalSubmitLockRef.current = false;
      setIsSubmittingModal(false);
    }
  };

  // Excluir anotação do caso com trava síncrona contra cliques repetidos
  const handleDeleteNote = async (noteId: string) => {
    if (!currentCase || deletingNoteLockRef.current.has(noteId)) return;
    deletingNoteLockRef.current.add(noteId);
    setDeletingNoteId(noteId);
    try {
      const updatedNotes = (currentCase.notes || []).filter(n => n.id !== noteId);
      await onUpdateCase({
        ...currentCase,
        notes: updatedNotes,
        updatedAt: new Date().toISOString()
      });
    } finally {
      deletingNoteLockRef.current.delete(noteId);
      setDeletingNoteId((prev) => (prev === noteId ? null : prev));
    }
  };

  // Vincular/Desvincular Processo existente com trava síncrona por processo
  const handleToggleProcessLink = async (procId: string) => {
    if (!currentCase || processLinkLockRef.current.has(procId)) return;
    processLinkLockRef.current.add(procId);
    setTogglingProcessId(procId);
    try {
      const isLinked = currentCase.processIds.includes(procId);
      let updatedList: string[];
      if (isLinked) {
        updatedList = currentCase.processIds.filter(id => id !== procId);
      } else {
        updatedList = [...currentCase.processIds, procId];
      }
      await onUpdateCase({
        ...currentCase,
        processIds: updatedList,
        updatedAt: new Date().toISOString()
      });
    } finally {
      processLinkLockRef.current.delete(procId);
      setTogglingProcessId((prev) => (prev === procId ? null : prev));
    }
  };

  // Helper de badge de status
  const getStatusBadge = (status: CaseStatus) => {
    switch (status) {
      case 'Ativo':
      case 'Em andamento':
        return <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>{status}</span>;
      case 'Em negociação':
        return <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200"><span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span>{status}</span>;
      case 'Aguardando decisão':
      case 'Fase recursal':
        return <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200"><span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>{status}</span>;
      case 'Cumprimento de sentença':
        return <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200"><span className="w-1.5 h-1.5 rounded-full bg-indigo-500"></span>{status}</span>;
      case 'Encerrado':
      case 'Arquivado':
        return <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-300"><span className="w-1.5 h-1.5 rounded-full bg-slate-400"></span>{status}</span>;
      default:
        return <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700">{status}</span>;
    }
  };

  // Helper de badge de prioridade
  const getPriorityBadge = (priority: PriorityLevel) => {
    switch (priority) {
      case 'Urgente':
        return <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-red-100 text-red-700 border border-red-200">Urgente</span>;
      case 'Alta':
        return <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-orange-100 text-orange-700 border border-orange-200">Alta</span>;
      case 'Média':
        return <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-blue-100 text-blue-700 border border-blue-200">Média</span>;
      case 'Baixa':
        return <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-slate-100 text-slate-600 border border-slate-200">Baixa</span>;
    }
  };

  // ==========================================
  // RENDERIZAÇÃO: DETALHE DA PASTA DO CASO
  // ==========================================
  if (currentCase) {
    return (
      <div className="space-y-6">
        {/* Top Header & Breadcrumbs */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setActiveCaseId(null)}
              className="p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              title="Voltar para a lista de Pastas de Casos"
            >
              <ArrowLeft size={20} />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-slate-800 text-white">
                  {currentCase.code}
                </span>
                <span className="text-xs font-semibold text-slate-500">Pasta do Caso</span>
                {getStatusBadge(currentCase.status)}
                {getPriorityBadge(currentCase.priority)}
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-1 leading-tight">
                {currentCase.title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => setIsReportModalOpen(true)}
              className="px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
            >
              <Printer size={14} /> Imprimir Relatório
            </button>
            <button
              onClick={() => handleOpenEditCaseModal(currentCase)}
              className="px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
            >
              <Edit size={14} /> Editar Pasta
            </button>
            
            {/* Dropdown de Ações Rápidas */}
            <div className="relative group">
              <button
                className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
              >
                <Plus size={15} /> Novo Registro
                <ChevronDown size={13} />
              </button>
              <div className="absolute right-0 mt-1 w-52 bg-white rounded-xl shadow-xl border border-slate-200 py-1.5 z-40 hidden group-hover:block hover:block">
                <button
                  onClick={() => { setModalError(''); setIsNewTaskModalOpen(true); }}
                  className="w-full text-left px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2"
                >
                  <CheckSquare size={14} className="text-blue-600" /> Nova Tarefa
                </button>
                <button
                  onClick={() => { setModalError(''); setIsNewMovementModalOpen(true); setMovVisibleToClient(false); }}
                  className="w-full text-left px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2"
                >
                  <Scale size={14} className="text-indigo-600" /> Novo Andamento
                </button>
                <button
                  onClick={() => { setModalError(''); setIsNewEventModalOpen(true); }}
                  className="w-full text-left px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2"
                >
                  <CalendarIcon size={14} className="text-purple-600" /> Novo Prazo / Audiência
                </button>
                <button
                  onClick={() => { setModalError(''); setIsNewTransactionModalOpen(true); }}
                  className="w-full text-left px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2"
                >
                  <DollarSign size={14} className="text-emerald-600" /> Lançamento Financeiro
                </button>
                <button
                  onClick={() => { setModalError(''); setIsNewDocumentModalOpen(true); }}
                  className="w-full text-left px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2"
                >
                  <FileText size={14} className="text-slate-600" /> Anexar Documento
                </button>
                <button
                  onClick={() => { setModalError(''); setIsNewNoteModalOpen(true); }}
                  className="w-full text-left px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2 border-t border-slate-100"
                >
                  <MessageSquare size={14} className="text-amber-600" /> Nota Estratégica
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Card Principal: Informações Gerais do Caso & Cliente */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          
          {/* Coluna 1 & 2: Descrição e Fatos Principais */}
          <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-1 flex items-center gap-1.5">
                <Briefcase size={14} /> Objeto da Lide & Estratégia Jurídica
              </h2>
              <p className="text-sm text-slate-700 whitespace-pre-line leading-relaxed">
                {currentCase.description || 'Nenhum resumo fático ou estratégia descrita para esta pasta.'}
              </p>
            </div>

            {currentCase.tags && currentCase.tags.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
                <span className="text-xs text-slate-400 font-semibold flex items-center gap-1 mr-1">
                  <Tag size={12} /> Tags:
                </span>
                {currentCase.tags.map((tag, idx) => (
                  <span key={idx} className="px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700">
                    {tag}
                  </span>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-100 text-xs">
              <div>
                <span className="text-slate-400 block font-semibold text-[11px]">Área do Direito</span>
                <span className="font-bold text-slate-800">{currentCase.area}</span>
              </div>
              <div>
                <span className="text-slate-400 block font-semibold text-[11px]">Advogado Responsável</span>
                <span className="font-bold text-slate-800">{currentCase.responsibleLawyerName}</span>
              </div>
              <div>
                <span className="text-slate-400 block font-semibold text-[11px]">Data de Abertura</span>
                <span className="font-bold text-slate-800">{formatDate(currentCase.startDate)}</span>
              </div>
              <div>
                <span className="text-slate-400 block font-semibold text-[11px]">Valor Envolvido</span>
                <span className="font-bold text-emerald-700">
                  {currentCase.estimatedValue ? formatCurrency(currentCase.estimatedValue) : 'Não informado'}
                </span>
              </div>
            </div>
          </div>

          {/* Coluna 3: Card do Cliente Titular */}
          <div className="bg-slate-50 rounded-xl border border-slate-200 p-5 shadow-xs flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                  <Users size={14} className="text-blue-600" /> Cliente Titular
                </h3>
                {currentClient && (
                  <button
                    onClick={() => onNavigate('clientes', currentClient.id)}
                    className="text-xs font-bold text-blue-600 hover:text-blue-800 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    Ver Ficha <ArrowRight size={12} />
                  </button>
                )}
              </div>

              {currentClient ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-10 h-10 rounded-full bg-blue-600 text-white font-bold flex items-center justify-center text-sm shadow-xs">
                      {currentClient.name.substring(0, 2).toUpperCase()}
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-slate-900 leading-tight">{currentClient.name}</h4>
                      <span className="text-xs text-slate-500 font-mono">
                        {currentClient.type === 'PJ' ? 'CNPJ: ' : 'CPF: '}{currentClient.document}
                      </span>
                    </div>
                  </div>

                  <div className="pt-2 text-xs space-y-1.5 text-slate-600">
                    <p className="flex items-center gap-2">
                      <span className="text-slate-400 font-semibold w-16">E-mail:</span>
                      <span className="text-slate-800 font-medium truncate">{currentClient.email || '-'}</span>
                    </p>
                    <p className="flex items-center gap-2">
                      <span className="text-slate-400 font-semibold w-16">Telefone:</span>
                      <span className="text-slate-800 font-medium">{currentClient.phone || currentClient.whatsapp || '-'}</span>
                    </p>
                    <p className="flex items-center gap-2">
                      <span className="text-slate-400 font-semibold w-16">Cidade/UF:</span>
                      <span className="text-slate-800 font-medium">
                        {currentClient.address ? `${currentClient.address.city}/${currentClient.address.state}` : '-'}
                      </span>
                    </p>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-400 italic">Cliente não encontrado ou removido.</p>
              )}
            </div>

            <div className="mt-4 pt-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
              <span>Processos vinculados:</span>
              <span className="font-bold text-slate-800 px-2 py-0.5 rounded bg-white border border-slate-200">
                {caseProcesses.length} processo(s)
              </span>
            </div>
          </div>

        </div>

        {/* Dashboard de KPIs Rápidos do Caso */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          
          <div 
            onClick={() => setDetailTab('processos')}
            className="p-3 bg-white rounded-xl border border-slate-200 hover:border-blue-400 cursor-pointer transition-all shadow-xs"
          >
            <div className="flex items-center justify-between text-slate-400 mb-1">
              <span className="text-[11px] font-bold uppercase">Processos</span>
              <Scale size={15} className="text-blue-600" />
            </div>
            <span className="text-xl font-bold text-slate-900 block">{caseProcesses.length}</span>
            <span className="text-[10px] text-slate-500">Judiciais vinculados</span>
          </div>

          <div 
            onClick={() => setDetailTab('tarefas')}
            className="p-3 bg-white rounded-xl border border-slate-200 hover:border-blue-400 cursor-pointer transition-all shadow-xs"
          >
            <div className="flex items-center justify-between text-slate-400 mb-1">
              <span className="text-[11px] font-bold uppercase">Tarefas</span>
              <CheckSquare size={15} className="text-amber-600" />
            </div>
            <span className="text-xl font-bold text-slate-900 block">{tasksSummary.pendentes}</span>
            <span className="text-[10px] text-slate-500">
              {tasksSummary.atrasadas > 0 ? (
                <span className="text-red-600 font-bold">{tasksSummary.atrasadas} em atraso</span>
              ) : (
                `${tasksSummary.concluidas} concluídas`
              )}
            </span>
          </div>

          <div 
            onClick={() => setDetailTab('andamentos')}
            className="p-3 bg-white rounded-xl border border-slate-200 hover:border-blue-400 cursor-pointer transition-all shadow-xs"
          >
            <div className="flex items-center justify-between text-slate-400 mb-1">
              <span className="text-[11px] font-bold uppercase">Andamentos</span>
              <Clock size={15} className="text-indigo-600" />
            </div>
            <span className="text-xl font-bold text-slate-900 block">{caseMovements.length}</span>
            <span className="text-[10px] text-slate-500">Movimentações</span>
          </div>

          <div 
            onClick={() => setDetailTab('agenda')}
            className="p-3 bg-white rounded-xl border border-slate-200 hover:border-blue-400 cursor-pointer transition-all shadow-xs"
          >
            <div className="flex items-center justify-between text-slate-400 mb-1">
              <span className="text-[11px] font-bold uppercase">Prazos & Agenda</span>
              <CalendarIcon size={15} className="text-purple-600" />
            </div>
            <span className="text-xl font-bold text-slate-900 block">{caseEvents.length}</span>
            <span className="text-[10px] text-slate-500">Eventos agendados</span>
          </div>

          <div 
            onClick={() => setDetailTab('financeiro')}
            className="p-3 bg-white rounded-xl border border-slate-200 hover:border-blue-400 cursor-pointer transition-all shadow-xs"
          >
            <div className="flex items-center justify-between text-slate-400 mb-1">
              <span className="text-[11px] font-bold uppercase">Saldo Líquido</span>
              <DollarSign size={15} className="text-emerald-600" />
            </div>
            <span className="text-base font-bold text-emerald-700 block truncate">
              {formatCurrency(financialSummary.saldoLiquido)}
            </span>
            <span className="text-[10px] text-slate-500">Recebido - Despesas</span>
          </div>

          <div 
            onClick={() => setDetailTab('documentos')}
            className="p-3 bg-white rounded-xl border border-slate-200 hover:border-blue-400 cursor-pointer transition-all shadow-xs"
          >
            <div className="flex items-center justify-between text-slate-400 mb-1">
              <span className="text-[11px] font-bold uppercase">Documentos</span>
              <FileText size={15} className="text-slate-600" />
            </div>
            <span className="text-xl font-bold text-slate-900 block">{caseDocuments.length}</span>
            <span className="text-[10px] text-slate-500">Arquivos anexados</span>
          </div>

        </div>

        {/* Abas de Navegação Interna da Pasta */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          
          <div className="flex items-center border-b border-slate-200 px-3 bg-slate-50 overflow-x-auto scrollbar-none">
            <button
              onClick={() => setDetailTab('visao_geral')}
              className={`py-3 px-3.5 text-xs font-bold border-b-2 flex items-center gap-2 whitespace-nowrap cursor-pointer transition-colors ${
                detailTab === 'visao_geral'
                  ? 'border-blue-600 text-blue-700 bg-white'
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100/50'
              }`}
            >
              <Sparkles size={15} className="text-blue-600" /> Linha do Tempo 360° ({unifiedTimeline.length})
            </button>

            <button
              onClick={() => setDetailTab('processos')}
              className={`py-3 px-3.5 text-xs font-bold border-b-2 flex items-center gap-2 whitespace-nowrap cursor-pointer transition-colors ${
                detailTab === 'processos'
                  ? 'border-blue-600 text-blue-700 bg-white'
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100/50'
              }`}
            >
              <Scale size={15} className="text-indigo-600" /> Processos Judiciais ({caseProcesses.length})
            </button>

            <button
              onClick={() => setDetailTab('tarefas')}
              className={`py-3 px-3.5 text-xs font-bold border-b-2 flex items-center gap-2 whitespace-nowrap cursor-pointer transition-colors ${
                detailTab === 'tarefas'
                  ? 'border-blue-600 text-blue-700 bg-white'
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100/50'
              }`}
            >
              <CheckSquare size={15} className="text-amber-600" /> Tarefas & Prazos ({caseTasks.length})
            </button>

            <button
              onClick={() => setDetailTab('andamentos')}
              className={`py-3 px-3.5 text-xs font-bold border-b-2 flex items-center gap-2 whitespace-nowrap cursor-pointer transition-colors ${
                detailTab === 'andamentos'
                  ? 'border-blue-600 text-blue-700 bg-white'
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100/50'
              }`}
            >
              <Clock size={15} className="text-blue-600" /> Andamentos ({caseMovements.length})
            </button>

            <button
              onClick={() => setDetailTab('agenda')}
              className={`py-3 px-3.5 text-xs font-bold border-b-2 flex items-center gap-2 whitespace-nowrap cursor-pointer transition-colors ${
                detailTab === 'agenda'
                  ? 'border-blue-600 text-blue-700 bg-white'
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100/50'
              }`}
            >
              <CalendarIcon size={15} className="text-purple-600" /> Agenda ({caseEvents.length})
            </button>

            <button
              onClick={() => setDetailTab('financeiro')}
              className={`py-3 px-3.5 text-xs font-bold border-b-2 flex items-center gap-2 whitespace-nowrap cursor-pointer transition-colors ${
                detailTab === 'financeiro'
                  ? 'border-blue-600 text-blue-700 bg-white'
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100/50'
              }`}
            >
              <DollarSign size={15} className="text-emerald-600" /> Financeiro ({caseTransactions.length})
            </button>

            <button
              onClick={() => setDetailTab('documentos')}
              className={`py-3 px-3.5 text-xs font-bold border-b-2 flex items-center gap-2 whitespace-nowrap cursor-pointer transition-colors ${
                detailTab === 'documentos'
                  ? 'border-blue-600 text-blue-700 bg-white'
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100/50'
              }`}
            >
              <FileText size={15} className="text-slate-600" /> Documentos ({caseDocuments.length})
            </button>

            <button
              onClick={() => setDetailTab('notas')}
              className={`py-3 px-3.5 text-xs font-bold border-b-2 flex items-center gap-2 whitespace-nowrap cursor-pointer transition-colors ${
                detailTab === 'notas'
                  ? 'border-blue-600 text-blue-700 bg-white'
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100/50'
              }`}
            >
              <MessageSquare size={15} className="text-amber-600" /> Anotações ({currentCase.notes?.length || 0})
            </button>
          </div>

          {/* Conteúdo da Aba Ativa */}
          <div className="p-5">
            
            {/* 1. VISÃO GERAL / LINHA DO TEMPO 360° */}
            {detailTab === 'visao_geral' && (
              <div className="space-y-6">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <div>
                    <h3 className="text-sm font-bold text-slate-800">Linha do Tempo Cronológica Unificada</h3>
                    <p className="text-xs text-slate-500">
                      Reunindo andamentos, tarefas, audiências, notas e lançamentos financeiros deste caso.
                    </p>
                  </div>
                  <div className="text-xs font-semibold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-lg">
                    {unifiedTimeline.length} eventos registrados
                  </div>
                </div>

                {unifiedTimeline.length === 0 ? (
                  <div className="text-center py-12 text-slate-400">
                    <Clock size={36} className="mx-auto mb-2 text-slate-300" />
                    <p className="text-sm font-semibold">Nenhum evento registrado nesta pasta do caso ainda.</p>
                    <p className="text-xs text-slate-400 mt-1">
                      Utilize o menu "+ Novo Registro" para cadastrar andamentos, tarefas ou prazos.
                    </p>
                  </div>
                ) : (
                  <div className="relative pl-6 space-y-6 before:content-[''] before:absolute before:left-2 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200">
                    {unifiedTimeline.map(item => (
                      <div key={item.id} className="relative group">
                        
                        {/* Marcador de Linha do Tempo */}
                        <div className={`absolute -left-6 top-1.5 w-4 h-4 rounded-full border-2 bg-white flex items-center justify-center ${
                          item.type === 'andamento' ? 'border-blue-600' :
                          item.type === 'tarefa' ? 'border-amber-600' :
                          item.type === 'evento' ? 'border-purple-600' :
                          item.type === 'financeiro' ? 'border-emerald-600' :
                          item.type === 'documento' ? 'border-slate-600' : 'border-amber-500'
                        }`}>
                          <div className={`w-1.5 h-1.5 rounded-full ${
                            item.type === 'andamento' ? 'bg-blue-600' :
                            item.type === 'tarefa' ? 'bg-amber-600' :
                            item.type === 'evento' ? 'bg-purple-600' :
                            item.type === 'financeiro' ? 'bg-emerald-600' :
                            item.type === 'documento' ? 'bg-slate-600' : 'bg-amber-500'
                          }`}></div>
                        </div>

                        {/* Conteúdo do Card */}
                        <div className="bg-slate-50 hover:bg-white p-4 rounded-xl border border-slate-200 transition-all shadow-xs group-hover:shadow-md">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 mb-1.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className={`text-[10px] font-bold px-2 py-0.5 rounded border uppercase ${item.badgeColor}`}>
                                {item.badge}
                              </span>
                              <h4 className="text-sm font-bold text-slate-900">{item.title}</h4>
                            </div>
                            <div className="text-right">
                              <span className="text-xs font-semibold text-slate-600 block">
                                {formatDate(item.eventDate)}
                              </span>
                              {item.recordedAt && formatDate(item.recordedAt) !== formatDate(item.eventDate) && (
                                <span className="text-[10px] text-slate-400 block" title={`Registro inserido no sistema em: ${formatDateTime(item.recordedAt)}`}>
                                  Lançado: {formatDate(item.recordedAt)}
                                </span>
                              )}
                            </div>
                          </div>

                          <p className="text-xs text-slate-600 leading-relaxed mb-3 whitespace-pre-line">
                            {item.description}
                          </p>

                          <div className="flex items-center justify-between pt-2 border-t border-slate-200/60 text-[11px] text-slate-400">
                            <span>Registrado por: <strong className="text-slate-600">{item.author || 'Sistema'}</strong></span>
                            
                            <div className="flex items-center gap-2">
                              {item.type === 'andamento' && (
                                <button
                                  onClick={() => handleOpenWhatsAppModal(item.originalRecord)}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 transition-colors cursor-pointer"
                                  title="Enviar atualização ao cliente via WhatsApp"
                                >
                                  <MessageCircle size={11} className="text-emerald-600" /> WhatsApp
                                </button>
                              )}
                              <button
                                onClick={() => setInspectedRecord({ type: item.type as any, data: item.originalRecord })}
                                className="text-slate-600 hover:text-blue-600 font-bold hover:underline flex items-center gap-1 cursor-pointer"
                              >
                                <Eye size={12} /> Ver Detalhes
                              </button>
                              
                              <button
                                onClick={() => {
                                  if (item.type === 'andamento') onNavigate('processos', item.originalRecord.processId || item.originalRecord.id);
                                  else if (item.type === 'tarefa') onNavigate('tarefas', item.originalRecord.id);
                                  else if (item.type === 'evento') onNavigate('calendario', item.originalRecord.id);
                                  else if (item.type === 'financeiro') onNavigate('financeiro', item.originalRecord.id);
                                  else if (item.type === 'documento') onNavigate('documentos', item.originalRecord.id);
                                }}
                                className="text-blue-600 hover:text-blue-800 font-bold hover:underline flex items-center gap-1 cursor-pointer"
                              >
                                <ExternalLink size={12} /> Módulo Original
                              </button>
                            </div>
                          </div>
                        </div>

                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 2. PROCESSOS JUDICIAIS */}
            {detailTab === 'processos' && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <div>
                    <h3 className="text-sm font-bold text-slate-800">Processos Judiciais Vinculados ao Caso</h3>
                    <p className="text-xs text-slate-500">
                      Um caso pode envolver múltiplos processos judiciais, incidentes ou recursos conexos.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setIsLinkProcessModalOpen(true)}
                      className="px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                    >
                      <Layers size={14} /> Vincular Processo Existente
                    </button>
                    <button
                      onClick={() => onNavigate('processos')}
                      className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                    >
                      <Plus size={14} /> Novo Processo no Módulo
                    </button>
                  </div>
                </div>

                {caseProcesses.length === 0 ? (
                  <div className="text-center py-12 text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-300">
                    <Scale size={32} className="mx-auto mb-2 text-slate-300" />
                    <p className="text-sm font-semibold text-slate-700">Nenhum processo judicial vinculado a este caso.</p>
                    <p className="text-xs text-slate-400 mt-1">
                      Clique em "Vincular Processo Existente" para associar processos do cliente a esta pasta.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {caseProcesses.map(proc => (
                      <div key={proc.id} className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs hover:border-blue-400 transition-all flex flex-col justify-between">
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <span className="text-xs font-mono font-bold text-slate-900 bg-slate-100 px-2.5 py-1 rounded">
                              {proc.number}
                            </span>
                            <span className={`text-xs px-2 py-0.5 rounded-full font-bold ${
                              proc.status === 'Em andamento' ? 'bg-emerald-100 text-emerald-800' :
                              proc.status === 'Aguardando decisão' ? 'bg-amber-100 text-amber-800' :
                              'bg-slate-100 text-slate-700'
                            }`}>
                              {proc.status}
                            </span>
                          </div>

                          <h4 className="text-sm font-bold text-slate-800 mb-1">{proc.subject}</h4>
                          <p className="text-xs text-slate-500 mb-3">{proc.office} • {proc.comarca} ({proc.court})</p>

                          <div className="grid grid-cols-2 gap-2 text-xs py-2 border-t border-slate-100">
                            <div>
                              <span className="text-slate-400 block text-[11px]">Parte Contrária:</span>
                              <span className="font-semibold text-slate-700">{proc.contraryParty || '-'}</span>
                            </div>
                            <div>
                              <span className="text-slate-400 block text-[11px]">Valor da Causa:</span>
                              <span className="font-semibold text-emerald-700">{formatCurrency(proc.value)}</span>
                            </div>
                          </div>
                        </div>

                        <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                          <button
                            type="button"
                            disabled={togglingProcessId === proc.id}
                            onClick={() => handleToggleProcessLink(proc.id)}
                            className="text-xs font-semibold text-red-600 hover:text-red-800 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            {togglingProcessId === proc.id ? 'Desvinculando...' : 'Desvincular deste Caso'}
                          </button>
                          <button
                            onClick={() => onNavigate('processos', proc.id)}
                            className="text-xs font-bold text-blue-600 hover:text-blue-800 hover:underline flex items-center gap-1 cursor-pointer"
                          >
                            Abrir em Processos <ExternalLink size={12} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 3. TAREFAS & PRAZOS */}
            {detailTab === 'tarefas' && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <div>
                    <h3 className="text-sm font-bold text-slate-800">Tarefas Relacionadas ao Caso</h3>
                    <p className="text-xs text-slate-500">
                      Tarefas pendentes, em andamento e concluídas para a equipe responsável por esta pasta.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => { setModalError(''); setIsNewTaskModalOpen(true); }}
                      className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                    >
                      <Plus size={14} /> Nova Tarefa
                    </button>
                    <button
                      onClick={() => onNavigate('tarefas')}
                      className="px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                    >
                      <ExternalLink size={13} /> Módulo de Tarefas
                    </button>
                  </div>
                </div>

                {caseTasks.length === 0 ? (
                  <div className="text-center py-12 text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-300">
                    <CheckSquare size={32} className="mx-auto mb-2 text-slate-300" />
                    <p className="text-sm font-semibold text-slate-700">Nenhuma tarefa cadastrada para este caso.</p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                    {caseTasks.map(task => {
                      const isCompleted = task.status === 'Concluída';
                      return (
                        <div key={task.id} className="p-3.5 bg-white hover:bg-slate-50 flex items-center justify-between gap-4 transition-colors">
                          <div className="flex items-center gap-3">
                            <input
                              type="checkbox"
                              checked={isCompleted}
                              onChange={(e) => {
                                onUpdateTask({
                                  ...task,
                                  status: e.target.checked ? 'Concluída' : 'A fazer',
                                  completedAt: e.target.checked ? new Date().toISOString() : undefined
                                });
                              }}
                              className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                            />
                            <div>
                              <h4 className={`text-sm font-bold text-slate-900 ${isCompleted ? 'line-through text-slate-400' : ''}`}>
                                {task.title}
                              </h4>
                              <p className="text-xs text-slate-500 mt-0.5">
                                {task.description} • Responsável: <strong className="text-slate-700">{task.responsibleName}</strong>
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            {getPriorityBadge(task.priority)}
                            <div className="text-right">
                              <span className="text-xs font-semibold text-slate-600 block">
                                Prazo: {formatDate(task.dueDate)}
                              </span>
                              <span className={`text-[10px] font-bold ${
                                isCompleted ? 'text-emerald-600' : 'text-amber-600'
                              }`}>
                                {task.status}
                              </span>
                            </div>
                            <button
                              onClick={() => setInspectedRecord({ type: 'tarefa', data: task })}
                              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                              title="Ver detalhes"
                            >
                              <Eye size={16} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* 4. ANDAMENTOS PROCESSUAIS */}
            {detailTab === 'andamentos' && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <div>
                    <h3 className="text-sm font-bold text-slate-800">Andamentos Processuais Unificados</h3>
                    <p className="text-xs text-slate-500">
                      Histórico completo de movimentações de todos os processos pertencentes a esta pasta.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => { setModalError(''); setIsNewMovementModalOpen(true); setMovVisibleToClient(false); }}
                      className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                    >
                      <Plus size={14} /> Novo Andamento
                    </button>
                    <button
                      onClick={() => onNavigate('processos')}
                      className="px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                    >
                      <ExternalLink size={13} /> Módulo de Processos
                    </button>
                  </div>
                </div>

                {/* Banner de Ação Pós-Salvamento: Enviar Atualização ao Cliente */}
                {deadlineNotice && (
                  <div
                    role="status"
                    className={
                      'mb-3 p-3 rounded-xl border flex items-start justify-between gap-3 text-xs font-semibold ' +
                      (deadlineNotice.tone === 'success'
                        ? 'bg-blue-50 border-blue-200 text-blue-900'
                        : 'bg-amber-50 border-amber-300 text-amber-900')
                    }
                  >
                    <span className="flex items-start gap-2">
                      {deadlineNotice.tone === 'success' ? <CheckCircle size={14} className="mt-0.5 shrink-0" /> : <AlertTriangle size={14} className="mt-0.5 shrink-0" />}
                      {deadlineNotice.text}
                    </span>
                    <button type="button" onClick={() => setDeadlineNotice(null)} aria-label="Fechar aviso" className="shrink-0 cursor-pointer opacity-60 hover:opacity-100">
                      <X size={14} />
                    </button>
                  </div>
                )}

                {showPostSaveCasePrompt && recentSavedCaseMovement && (
                  <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                        <MessageCircle size={16} />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-emerald-950">
                          Andamento registrado com sucesso!
                        </p>
                        <p className="text-[11px] text-emerald-800">
                          Deseja enviar atualização ao cliente ({currentClient?.name || 'Cliente'}) via WhatsApp?
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                      <button
                        type="button"
                        onClick={() => setShowPostSaveCasePrompt(false)}
                        className="px-2.5 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100 rounded-lg transition-colors cursor-pointer"
                      >
                        Agora não
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowPostSaveCasePrompt(false);
                          handleOpenWhatsAppModal(recentSavedCaseMovement);
                        }}
                        className="px-3.5 py-1.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                      >
                        <MessageCircle size={13} />
                        Enviar atualização ao cliente
                      </button>
                    </div>
                  </div>
                )}

                {caseMovements.length === 0 ? (
                  <div className="text-center py-12 text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-300">
                    <Clock size={32} className="mx-auto mb-2 text-slate-300" />
                    <p className="text-sm font-semibold text-slate-700">Nenhum andamento registrado para os processos deste caso.</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {caseMovements.map(mov => {
                      const proc = processes.find(p => p.id === mov.processId);
                      return (
                        <div key={mov.id} className="p-4 bg-white rounded-xl border border-slate-200 hover:border-blue-300 shadow-xs transition-all">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 mb-2">
                            <div className="flex items-center gap-2">
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-mono">
                                {proc ? proc.number : 'Processo'}
                              </span>
                              <span className="text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                                {mov.type}
                              </span>
                              <h4 className="text-sm font-bold text-slate-900">{mov.title}</h4>
                            </div>
                            <span className="text-xs font-semibold text-slate-500">{formatDate(mov.date)}</span>
                          </div>

                          <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-line mb-2">
                            {mov.description}
                          </p>

                          {mov.observations && (
                            <div className="p-2.5 bg-amber-50 rounded-lg border border-amber-200/60 text-xs text-amber-900 mb-2">
                              <span className="font-bold flex items-center gap-1 mb-0.5 text-[11px]">
                                <Shield size={12} /> Nota Interna (Não visível ao cliente):
                              </span>
                              {mov.observations}
                            </div>
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-400">
                            <span>Lançado por: <strong className="text-slate-600">{mov.registeredByName}</strong></span>
                            
                            <div className="flex items-center gap-2">
                              {/* Botão de Envio WhatsApp */}
                              <button
                                onClick={() => handleOpenWhatsAppModal(mov, proc)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 transition-colors cursor-pointer shadow-xs"
                                title="Enviar atualização ao cliente via WhatsApp"
                              >
                                <MessageCircle size={12} className="text-emerald-600" />
                                <span>Enviar ao Cliente (WhatsApp)</span>
                              </button>

                              {mov.whatsappSentAt && (
                                <span 
                                  className="inline-flex items-center gap-1 text-[9px] text-emerald-700 bg-emerald-100/70 px-1.5 py-0.5 rounded border border-emerald-200 font-mono"
                                  title={`WhatsApp enviado em ${new Date(mov.whatsappSentAt).toLocaleString('pt-BR')} para ${mov.whatsappSentTo || 'cliente'}`}
                                >
                                  <CheckCircle size={9} />
                                  Enviado
                                </span>
                              )}

                              <button
                                onClick={() => setInspectedRecord({ type: 'andamento', data: mov })}
                                className="text-blue-600 hover:underline font-bold flex items-center gap-1 cursor-pointer ml-1"
                              >
                                Ver Ficha Completa <ArrowRight size={11} />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* 5. AGENDA & COMPROMISSOS */}
            {detailTab === 'agenda' && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <div>
                    <h3 className="text-sm font-bold text-slate-800">Agenda, Audiências e Prazos do Caso</h3>
                    <p className="text-xs text-slate-500">
                      Compromissos agendados, reuniões de alinhamento e prazos processuais fatais.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => { setModalError(''); setIsNewEventModalOpen(true); }}
                      className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                    >
                      <Plus size={14} /> Novo Prazo / Audiência
                    </button>
                    <button
                      onClick={() => onNavigate('calendario')}
                      className="px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                    >
                      <ExternalLink size={13} /> Módulo Calendário
                    </button>
                  </div>
                </div>

                {caseEvents.length === 0 ? (
                  <div className="text-center py-12 text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-300">
                    <CalendarIcon size={32} className="mx-auto mb-2 text-slate-300" />
                    <p className="text-sm font-semibold text-slate-700">Nenhum evento ou audiência agendada para este caso.</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {caseEvents.map(evt => (
                      <div key={evt.id} className="p-4 bg-white rounded-xl border border-slate-200 shadow-xs hover:border-purple-300 transition-all flex flex-col justify-between">
                        <div>
                          <div className="flex items-center justify-between mb-2">
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-purple-100 text-purple-800 uppercase">
                              {evt.type}
                            </span>
                            <span className="text-xs font-bold text-slate-700 flex items-center gap-1">
                              <CalendarIcon size={12} className="text-purple-600" /> {formatDate(evt.date)} {evt.time ? `às ${evt.time}` : ''}
                            </span>
                          </div>

                          <h4 className="text-sm font-bold text-slate-900 mb-1">{evt.title}</h4>
                          {evt.location && (
                            <p className="text-xs text-slate-500 flex items-center gap-1 mb-2">
                              <MapPin size={12} className="text-slate-400" /> {evt.location}
                            </p>
                          )}
                          {evt.description && (
                            <p className="text-xs text-slate-600 leading-relaxed mb-3">
                              {evt.description}
                            </p>
                          )}
                        </div>

                        <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400">
                          <span>Responsável: <strong className="text-slate-700">{evt.responsibleName}</strong></span>
                          <button
                            onClick={() => setInspectedRecord({ type: 'evento', data: evt })}
                            className="text-purple-600 hover:underline font-bold flex items-center gap-1 cursor-pointer"
                          >
                            Ver Detalhes <ArrowRight size={11} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 6. FINANCEIRO DO CASO */}
            {detailTab === 'financeiro' && (
              <div className="space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <div>
                    <h3 className="text-sm font-bold text-slate-800">Financeiro & Honorários do Caso</h3>
                    <p className="text-xs text-slate-500">
                      Honorários contratados, honorários de êxito, custas e despesas judiciais associadas.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => { setModalError(''); setIsNewTransactionModalOpen(true); }}
                      className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                    >
                      <Plus size={14} /> Novo Lançamento
                    </button>
                    <button
                      onClick={() => onNavigate('financeiro')}
                      className="px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                    >
                      <ExternalLink size={13} /> Módulo Financeiro
                    </button>
                  </div>
                </div>

                {/* Resumo de Rentabilidade da Pasta */}
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                  <div>
                    <span className="text-[11px] font-bold text-slate-500 uppercase block">Receitas Recebidas</span>
                    <span className="text-base font-bold text-emerald-700">
                      {formatCurrency(financialSummary.receitasPagas)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] font-bold text-slate-500 uppercase block">Receitas a Receber</span>
                    <span className="text-base font-bold text-blue-700">
                      {formatCurrency(financialSummary.receitasPendentes)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] font-bold text-slate-500 uppercase block">Despesas / Custas</span>
                    <span className="text-base font-bold text-rose-700">
                      {formatCurrency(financialSummary.despesasPagas + financialSummary.despesasPendentes)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] font-bold text-slate-500 uppercase block">Rentabilidade Líquida</span>
                    <span className="text-base font-bold text-slate-900">
                      {formatCurrency(financialSummary.saldoLiquido)}
                    </span>
                  </div>
                </div>

                {caseTransactions.length === 0 ? (
                  <div className="text-center py-12 text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-300">
                    <DollarSign size={32} className="mx-auto mb-2 text-slate-300" />
                    <p className="text-sm font-semibold text-slate-700">Nenhum lançamento financeiro vinculado a este caso.</p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                    {caseTransactions.map(trx => (
                      <div key={trx.id} className="p-3.5 bg-white hover:bg-slate-50 flex items-center justify-between gap-4 transition-colors">
                        <div className="flex items-center gap-3">
                          <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs ${
                            trx.type === 'receita' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
                          }`}>
                            {trx.type === 'receita' ? <TrendingUp size={16} /> : <TrendingDown size={16} />}
                          </div>
                          <div>
                            <h4 className="text-sm font-bold text-slate-900">{trx.description}</h4>
                            <span className="text-xs text-slate-500">{trx.category} • Vencimento: {formatDate(trx.dueDate)}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-4">
                          <span className={`text-xs px-2 py-0.5 rounded font-bold ${
                            trx.status === 'Pago' ? 'bg-emerald-100 text-emerald-800' :
                            trx.status === 'Pendente' ? 'bg-amber-100 text-amber-800' :
                            'bg-rose-100 text-rose-800'
                          }`}>
                            {trx.status}
                          </span>
                          <span className={`text-sm font-bold ${
                            trx.type === 'receita' ? 'text-emerald-700' : 'text-rose-700'
                          }`}>
                            {trx.type === 'receita' ? '+' : '-'}{formatCurrency(trx.value)}
                          </span>
                          <button
                            onClick={() => setInspectedRecord({ type: 'transacao', data: trx })}
                            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                          >
                            <Eye size={16} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 7. DOCUMENTOS DO CASO */}
            {detailTab === 'documentos' && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <div>
                    <h3 className="text-sm font-bold text-slate-800">Documentos e Peças Processuais</h3>
                    <p className="text-xs text-slate-500">
                      Peças iniciais, procurações, decisões judiciais e contratos arquivados nesta pasta.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => { setModalError(''); setIsNewDocumentModalOpen(true); }}
                      className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                    >
                      <Plus size={14} /> Anexar Documento
                    </button>
                    <button
                      onClick={() => onNavigate('documentos')}
                      className="px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                    >
                      <ExternalLink size={13} /> Módulo Documentos
                    </button>
                  </div>
                </div>

                {caseDocuments.length === 0 ? (
                  <div className="text-center py-12 text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-300">
                    <FileText size={32} className="mx-auto mb-2 text-slate-300" />
                    <p className="text-sm font-semibold text-slate-700">Nenhum documento anexado a este caso.</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                    {caseDocuments.map(doc => (
                      <div key={doc.id} className="p-3.5 bg-white rounded-xl border border-slate-200 shadow-xs hover:border-blue-300 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 overflow-hidden">
                          <div className="w-9 h-9 rounded-lg bg-red-50 text-red-600 font-bold flex items-center justify-center text-xs shrink-0">
                            PDF
                          </div>
                          <div className="overflow-hidden">
                            <h4 className="text-xs font-bold text-slate-800 truncate" title={doc.name}>
                              {doc.name}
                            </h4>
                            <span className="text-[11px] text-slate-400">{doc.size} • {formatDate(doc.uploadDate)}</span>
                          </div>
                        </div>
                        <button
                          onClick={() => setInspectedRecord({ type: 'documento', data: doc })}
                          className="p-1.5 text-slate-400 hover:text-blue-600 cursor-pointer"
                          title="Visualizar documento"
                        >
                          <Eye size={16} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 8. ANOTAÇÕES & ESTRATÉGIA */}
            {detailTab === 'notas' && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <div>
                    <h3 className="text-sm font-bold text-slate-800">Anotações Estratégicas do Caso</h3>
                    <p className="text-xs text-slate-500">
                      Teses jurídicas, resumos de reuniões com clientes e notas confidenciais da equipe.
                    </p>
                  </div>
                  <button
                    onClick={() => { setModalError(''); setIsNewNoteModalOpen(true); }}
                    className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                  >
                    <Plus size={14} /> Nova Anotação
                  </button>
                </div>

                {(!currentCase.notes || currentCase.notes.length === 0) ? (
                  <div className="text-center py-12 text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-300">
                    <MessageSquare size={32} className="mx-auto mb-2 text-slate-300" />
                    <p className="text-sm font-semibold text-slate-700">Nenhuma anotação estratégica registrada.</p>
                    <p className="text-xs text-slate-400 mt-1">
                      Adicione insights, anotações de audiências e teses jurídicas para este caso.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {currentCase.notes.map(note => (
                      <div key={note.id} className="p-4 bg-amber-50/50 rounded-xl border border-amber-200/80 shadow-xs flex flex-col justify-between">
                        <div>
                          <div className="flex items-center justify-between mb-2">
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-200/60 text-amber-900 uppercase">
                              {note.category}
                            </span>
                            <span className="text-xs text-slate-400">{formatDate(note.createdAt)}</span>
                          </div>
                          <h4 className="text-sm font-bold text-slate-900 mb-1">{note.title}</h4>
                          <p className="text-xs text-slate-700 whitespace-pre-line leading-relaxed mb-3">
                            {note.content}
                          </p>
                        </div>
                        <div className="pt-2 border-t border-amber-200/40 flex items-center justify-between text-[11px] text-slate-400">
                          <span>Autor: <strong className="text-slate-600">{note.authorName}</strong></span>
                          <button
                            type="button"
                            disabled={deletingNoteId === note.id}
                            onClick={() => handleDeleteNote(note.id)}
                            className="text-red-500 hover:text-red-700 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            title="Excluir nota"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

          </div>

        </div>

        {/* MODAIS DO DETALHE DO CASO (Inspeção, Criação Rápida e Relatório) */}

        {/* Modal de Inspeção de Registro Original */}
        {inspectedRecord && (
          <div className="fixed inset-0 bg-slate-950/60 z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold uppercase px-2 py-0.5 rounded bg-blue-100 text-blue-800">
                    Registro Original: {inspectedRecord.type.toUpperCase()}
                  </span>
                </div>
                <button onClick={() => setInspectedRecord(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                  <X size={18} />
                </button>
              </div>

              <div className="space-y-3 text-xs">
                {inspectedRecord.type === 'andamento' && (
                  <div className="space-y-2">
                    <h3 className="text-base font-bold text-slate-900">{inspectedRecord.data.title}</h3>
                    <p className="text-slate-600"><strong>Data:</strong> {formatDate(inspectedRecord.data.date)}</p>
                    <p className="text-slate-600"><strong>Tipo:</strong> {inspectedRecord.data.type}</p>
                    <p className="text-slate-600 whitespace-pre-line"><strong>Descrição:</strong> {inspectedRecord.data.description}</p>
                    {inspectedRecord.data.observations && (
                      <p className="p-2.5 bg-amber-50 rounded border border-amber-200 text-amber-900">
                        <strong>Notas Internas:</strong> {inspectedRecord.data.observations}
                      </p>
                    )}
                    <p className="text-slate-500"><strong>Registrado por:</strong> {inspectedRecord.data.registeredByName}</p>
                  </div>
                )}

                {inspectedRecord.type === 'tarefa' && (
                  <div className="space-y-2">
                    <h3 className="text-base font-bold text-slate-900">{inspectedRecord.data.title}</h3>
                    <p className="text-slate-600"><strong>Status:</strong> {inspectedRecord.data.status}</p>
                    <p className="text-slate-600"><strong>Prazo Limite:</strong> {formatDate(inspectedRecord.data.dueDate)} {inspectedRecord.data.dueTime || ''}</p>
                    <p className="text-slate-600"><strong>Prioridade:</strong> {inspectedRecord.data.priority}</p>
                    <p className="text-slate-600"><strong>Responsável:</strong> {inspectedRecord.data.responsibleName}</p>
                    <p className="text-slate-600 whitespace-pre-line"><strong>Descrição:</strong> {inspectedRecord.data.description || 'Sem descrição adicional'}</p>
                  </div>
                )}

                {inspectedRecord.type === 'evento' && (
                  <div className="space-y-2">
                    <h3 className="text-base font-bold text-slate-900">{inspectedRecord.data.title}</h3>
                    <p className="text-slate-600"><strong>Tipo:</strong> {inspectedRecord.data.type}</p>
                    <p className="text-slate-600"><strong>Data & Hora:</strong> {formatDate(inspectedRecord.data.date)} {inspectedRecord.data.time || ''}</p>
                    {inspectedRecord.data.location && <p className="text-slate-600"><strong>Local:</strong> {inspectedRecord.data.location}</p>}
                    <p className="text-slate-600 whitespace-pre-line"><strong>Descrição:</strong> {inspectedRecord.data.description || 'Sem descrição'}</p>
                    <p className="text-slate-500"><strong>Responsável:</strong> {inspectedRecord.data.responsibleName}</p>
                  </div>
                )}

                {inspectedRecord.type === 'transacao' && (
                  <div className="space-y-2">
                    <h3 className="text-base font-bold text-slate-900">{inspectedRecord.data.description}</h3>
                    <p className="text-slate-600"><strong>Tipo:</strong> {inspectedRecord.data.type === 'receita' ? 'Receita (Honorários)' : 'Despesa'}</p>
                    <p className="text-slate-600"><strong>Valor:</strong> {formatCurrency(inspectedRecord.data.value)}</p>
                    <p className="text-slate-600"><strong>Vencimento:</strong> {formatDate(inspectedRecord.data.dueDate)}</p>
                    <p className="text-slate-600"><strong>Status:</strong> {inspectedRecord.data.status}</p>
                    <p className="text-slate-600"><strong>Categoria:</strong> {inspectedRecord.data.category}</p>
                    {inspectedRecord.data.paymentMethod && <p className="text-slate-600"><strong>Forma de Pagamento:</strong> {inspectedRecord.data.paymentMethod}</p>}
                  </div>
                )}

                {inspectedRecord.type === 'documento' && (
                  <div className="space-y-2">
                    <h3 className="text-base font-bold text-slate-900">{inspectedRecord.data.name}</h3>
                    <p className="text-slate-600"><strong>Tipo:</strong> {inspectedRecord.data.type}</p>
                    <p className="text-slate-600"><strong>Tamanho:</strong> {inspectedRecord.data.size}</p>
                    <p className="text-slate-600"><strong>Data de Upload:</strong> {formatDate(inspectedRecord.data.uploadDate)}</p>
                    <div className="p-4 bg-slate-100 rounded-lg text-center text-slate-500 italic">
                      Arquivo armazenado no repositório de documentos do LexFlow.
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-slate-200 flex justify-between items-center gap-2">
                <button
                  onClick={() => setInspectedRecord(null)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold cursor-pointer"
                >
                  Fechar
                </button>

                {inspectedRecord.type === 'andamento' && (
                  <button
                    onClick={() => {
                      const data = inspectedRecord.data;
                      setInspectedRecord(null);
                      handleOpenWhatsAppModal(data);
                    }}
                    className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs mr-auto"
                    title="Enviar atualização ao cliente via WhatsApp"
                  >
                    <MessageCircle size={13} />
                    Enviar ao Cliente (WhatsApp)
                  </button>
                )}

                <button
                  onClick={() => {
                    const rec = inspectedRecord;
                    setInspectedRecord(null);
                    if (rec.type === 'andamento' || rec.type === 'processo') onNavigate('processos', rec.data.processId || rec.data.id);
                    else if (rec.type === 'tarefa') onNavigate('tarefas', rec.data.id);
                    else if (rec.type === 'evento') onNavigate('calendario', rec.data.id);
                    else if (rec.type === 'transacao') onNavigate('financeiro', rec.data.id);
                    else if (rec.type === 'documento') onNavigate('documentos', rec.data.id);
                  }}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <ExternalLink size={14} /> Abrir no Módulo Original
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal de Criação Rápida de Tarefa */}
        {isNewTaskModalOpen && (
          <div className="fixed inset-0 bg-slate-950/60 z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                <h3 className="text-sm font-bold text-slate-900">Nova Tarefa para a Pasta do Caso</h3>
                <button type="button" disabled={isSubmittingModal} onClick={() => !isSubmittingModal && setIsNewTaskModalOpen(false)} className="text-slate-400 hover:text-slate-700 disabled:opacity-50 cursor-pointer">
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleQuickAddTask} className="space-y-3 text-xs">
                {modalError && (
                  <div className="p-2.5 bg-red-50 border border-red-200 text-red-800 rounded-lg font-semibold">
                    {modalError}
                  </div>
                )}
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Título da Tarefa *</label>
                  <input
                    type="text"
                    required
                    value={taskTitle}
                    onChange={(e) => setTaskTitle(e.target.value)}
                    placeholder="Ex: Elaborar Impugnação à Contestação"
                    className="w-full p-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Descrição / Instruções</label>
                  <textarea
                    rows={2}
                    value={taskDesc}
                    onChange={(e) => setTaskDesc(e.target.value)}
                    placeholder="Detalhes ou instrução para a equipe..."
                    className="w-full p-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Data Limite *</label>
                    <input
                      type="date"
                      required
                      value={taskDueDate}
                      onChange={(e) => setTaskDueDate(e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Horário Limite</label>
                    <input
                      type="time"
                      value={taskDueTime}
                      onChange={(e) => setTaskDueTime(e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Prioridade</label>
                    <select
                      value={taskPriority}
                      onChange={(e) => setTaskPriority(e.target.value as PriorityLevel)}
                      className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                    >
                      <option value="Baixa">Baixa</option>
                      <option value="Média">Média</option>
                      <option value="Alta">Alta</option>
                      <option value="Urgente">Urgente</option>
                    </select>
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Responsável *</label>
                    <select
                      value={taskResponsibleId}
                      onChange={(e) => setTaskResponsibleId(e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                    >
                      {users.map(u => (
                        <option key={u.id} value={u.id}>{u.name} ({u.role})</option>
                      ))}
                    </select>
                  </div>
                </div>

                {caseProcesses.length > 0 && (
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Vincular a Processo Específico (Opcional)</label>
                    <select
                      value={taskProcessId}
                      onChange={(e) => setTaskProcessId(e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                    >
                      <option value="">Geral do Caso (Todos os Processos)</option>
                      {caseProcesses.map(p => (
                        <option key={p.id} value={p.id}>{p.number} - {p.office}</option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={isSubmittingModal}
                    onClick={() => setIsNewTaskModalOpen(false)}
                    className="px-3.5 py-2 text-slate-600 hover:bg-slate-100 rounded-lg font-bold disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingModal}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSubmittingModal ? 'Salvando...' : 'Salvar Tarefa'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal de Criação Rápida de Andamento */}
        {isNewMovementModalOpen && (
          <div className="fixed inset-0 bg-slate-950/60 z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-lg w-full max-h-[92vh] overflow-y-auto p-6 shadow-2xl space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                <h3 className="text-sm font-bold text-slate-900">Novo Andamento Processual</h3>
                <button type="button" disabled={isSubmittingModal} onClick={() => !isSubmittingModal && setIsNewMovementModalOpen(false)} className="text-slate-400 hover:text-slate-700 disabled:opacity-50 cursor-pointer">
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleQuickAddMovement} onKeyDown={handleMovementFormKeyDown} className="space-y-3 text-xs">
                {modalError && (
                  <div className="p-2.5 bg-red-50 border border-red-200 text-red-800 rounded-lg font-semibold">
                    {modalError}
                  </div>
                )}
                {caseProcesses.length > 0 && (
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Processo Destino *</label>
                    <select
                      required
                      value={movProcessId || caseProcesses[0]?.id}
                      onChange={(e) => setMovProcessId(e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                    >
                      {caseProcesses.map(p => (
                        <option key={p.id} value={p.id}>{p.number} - {p.court}</option>
                      ))}
                    </select>
                  </div>
                )}

                <MovementAssistant
                  state={movAssistant}
                  onChange={setMovAssistant}
                  onApplyTemplate={handleApplyMovementTemplate}
                  processNumber={caseProcesses.find(p => p.id === (movProcessId || caseProcesses[0]?.id))?.number}
                  processCourt={caseProcesses.find(p => p.id === (movProcessId || caseProcesses[0]?.id))?.court}
                  movementDate={movDate}
                  duplicateOf={findDuplicateMovement(movements, {
                    processId: movProcessId || caseProcesses[0]?.id,
                    date: movDate,
                    title: movTitle
                  })}
                  canCreateEvent
                />

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Data da Movimentação *</label>
                    <input
                      type="date"
                      required
                      value={movDate}
                      onChange={(e) => setMovDate(e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Tipo de Ato *</label>
                    <select
                      value={movType}
                      onChange={(e) => setMovType(e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                    >
                      <option value="Movimentação">Movimentação</option>
                      <option value="Decisão">Decisão</option>
                      <option value="Despacho">Despacho</option>
                      <option value="Sentença">Sentença</option>
                      <option value="Petição">Petição</option>
                      <option value="Intimação">Intimação</option>
                      <option value="Audiência">Audiência</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Título do Andamento *</label>
                  <input
                    type="text"
                    required
                    value={movTitle}
                    onChange={(e) => setMovTitle(e.target.value)}
                    autoFocus
                    placeholder="Ex: Juntada de Petição de Réplica"
                    className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Descrição Completa *</label>
                  <textarea
                    rows={3}
                    required
                    value={movDesc}
                    onChange={(e) => setMovDesc(e.target.value)}
                    placeholder="Texto completo do despacho, certidão ou resumo do ato judicial..."
                    className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Notas Internas Confidenciais (Opcional)</label>
                  <input
                    type="text"
                    value={movObservations}
                    onChange={(e) => setMovObservations(e.target.value)}
                    placeholder="Observações que NÃO aparecem para o cliente no portal..."
                    className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                  />
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="checkbox"
                    id="visClient"
                    checked={movVisibleToClient}
                    onChange={(e) => setMovVisibleToClient(e.target.checked)}
                    className="w-4 h-4 rounded text-blue-600 cursor-pointer"
                  />
                  <label htmlFor="visClient" className="font-semibold text-slate-700 cursor-pointer">
                    Visível para o cliente no Portal de Acompanhamento
                  </label>
                </div>

                <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-2">
                  <span className="hidden sm:inline text-[10px] text-slate-400">
                    <kbd className="px-1 py-0.5 border border-slate-300 rounded bg-slate-50 font-mono">Ctrl</kbd>+
                    <kbd className="px-1 py-0.5 border border-slate-300 rounded bg-slate-50 font-mono">Enter</kbd> registra ·{' '}
                    <kbd className="px-1 py-0.5 border border-slate-300 rounded bg-slate-50 font-mono">Esc</kbd> fecha
                  </span>
                  <div className="flex justify-end gap-2 ml-auto">
                  <button
                    type="button"
                    disabled={isSubmittingModal}
                    onClick={() => setIsNewMovementModalOpen(false)}
                    className="px-3.5 py-2 text-slate-600 hover:bg-slate-100 rounded-lg font-bold disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingModal}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSubmittingModal ? 'Registrando...' : 'Registrar Andamento'}
                  </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal de Criação Rápida de Evento/Agenda */}
        {isNewEventModalOpen && (
          <div className="fixed inset-0 bg-slate-950/60 z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                <h3 className="text-sm font-bold text-slate-900">Novo Compromisso / Prazo na Agenda</h3>
                <button type="button" disabled={isSubmittingModal} onClick={() => !isSubmittingModal && setIsNewEventModalOpen(false)} className="text-slate-400 hover:text-slate-700 disabled:opacity-50 cursor-pointer">
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleQuickAddEvent} className="space-y-3 text-xs">
                {modalError && (
                  <div className="p-2.5 bg-red-50 border border-red-200 text-red-800 rounded-lg font-semibold">
                    {modalError}
                  </div>
                )}
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Título do Evento *</label>
                  <input
                    type="text"
                    required
                    value={evtTitle}
                    onChange={(e) => setEvtTitle(e.target.value)}
                    placeholder="Ex: Audiência de Instrução e Julgamento"
                    className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Tipo *</label>
                    <select
                      value={evtType}
                      onChange={(e) => setEvtType(e.target.value as any)}
                      className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                    >
                      <option value="audiência">Audiência</option>
                      <option value="prazo">Prazo Fatal</option>
                      <option value="reunião">Reunião</option>
                      <option value="compromisso">Compromisso</option>
                      <option value="diligência">Diligência</option>
                    </select>
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Data *</label>
                    <input
                      type="date"
                      required
                      value={evtDate}
                      onChange={(e) => setEvtDate(e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Horário</label>
                    <input
                      type="time"
                      value={evtTime}
                      onChange={(e) => setEvtTime(e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Duração (minutos)</label>
                    <input
                      type="number"
                      value={evtDuration}
                      onChange={(e) => setEvtDuration(e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Local / Link Virtual</label>
                  <input
                    type="text"
                    value={evtLocation}
                    onChange={(e) => setEvtLocation(e.target.value)}
                    placeholder="Ex: Fórum Central - Sala 302 ou Link Zoom/Teams"
                    className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                  />
                </div>

                <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={isSubmittingModal}
                    onClick={() => setIsNewEventModalOpen(false)}
                    className="px-3.5 py-2 text-slate-600 hover:bg-slate-100 rounded-lg font-bold disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingModal}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSubmittingModal ? 'Agendando...' : 'Agendar'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal de Criação Rápida de Lançamento Financeiro */}
        {isNewTransactionModalOpen && (
          <div className="fixed inset-0 bg-slate-950/60 z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                <h3 className="text-sm font-bold text-slate-900">Novo Lançamento Financeiro do Caso</h3>
                <button type="button" disabled={isSubmittingModal} onClick={() => !isSubmittingModal && setIsNewTransactionModalOpen(false)} className="text-slate-400 hover:text-slate-700 disabled:opacity-50 cursor-pointer">
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleQuickAddTransaction} className="space-y-3 text-xs">
                {modalError && (
                  <div className="p-2.5 bg-red-50 border border-red-200 text-red-800 rounded-lg font-semibold">
                    {modalError}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Tipo de Lançamento *</label>
                    <select
                      value={trxType}
                      onChange={(e) => setTrxType(e.target.value as any)}
                      className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                    >
                      <option value="receita">Receita (Honorários / Êxito)</option>
                      <option value="despesa">Despesa (Custas / Peritos)</option>
                    </select>
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Status *</label>
                    <select
                      value={trxStatus}
                      onChange={(e) => setTrxStatus(e.target.value as any)}
                      className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                    >
                      <option value="Pendente">Pendente</option>
                      <option value="Pago">Pago / Recebido</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Descrição *</label>
                  <input
                    type="text"
                    required
                    value={trxDesc}
                    onChange={(e) => setTrxDesc(e.target.value)}
                    placeholder="Ex: Honorários Iniciais ou Custas de Distribuição"
                    className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Valor (R$) *</label>
                    <input
                      type="number"
                      step="0.01"
                      required
                      value={trxValue}
                      onChange={(e) => setTrxValue(e.target.value)}
                      placeholder="0,00"
                      className="w-full p-2 border border-slate-300 rounded-lg text-xs font-bold text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Data de Vencimento *</label>
                    <input
                      type="date"
                      required
                      value={trxDueDate}
                      onChange={(e) => setTrxDueDate(e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Categoria</label>
                  <select
                    value={trxCategory}
                    onChange={(e) => setTrxCategory(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                  >
                    <option value="Honorários Contratuais">Honorários Contratuais</option>
                    <option value="Honorários de Êxito">Honorários de Êxito</option>
                    <option value="Honorários Sucumbenciais">Honorários Sucumbenciais</option>
                    <option value="Custas Processuais">Custas Processuais</option>
                    <option value="Perícias / Assistente Técnico">Perícias / Assistente Técnico</option>
                    <option value="Diligências / Cartório">Diligências / Cartório</option>
                  </select>
                </div>

                <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={isSubmittingModal}
                    onClick={() => setIsNewTransactionModalOpen(false)}
                    className="px-3.5 py-2 text-slate-600 hover:bg-slate-100 rounded-lg font-bold disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingModal}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSubmittingModal ? 'Lançando...' : 'Lançar no Financeiro'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal de Criação Rápida de Documento */}
        {isNewDocumentModalOpen && (
          <div className="fixed inset-0 bg-slate-950/60 z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                <h3 className="text-sm font-bold text-slate-900">Anexar Documento à Pasta do Caso</h3>
                <button type="button" disabled={isSubmittingModal} onClick={() => !isSubmittingModal && setIsNewDocumentModalOpen(false)} className="text-slate-400 hover:text-slate-700 disabled:opacity-50 cursor-pointer">
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleQuickAddDocument} className="space-y-3 text-xs">
                {modalError && (
                  <div className="p-2.5 bg-red-50 border border-red-200 text-red-800 rounded-lg font-semibold">
                    {modalError}
                  </div>
                )}
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Nome do Arquivo / Peça *</label>
                  <input
                    type="text"
                    required
                    value={docName}
                    onChange={(e) => setDocName(e.target.value)}
                    placeholder="Ex: Peticao_Intermediaria_Documentos.pdf"
                    className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Tipo de Arquivo</label>
                    <select
                      value={docType}
                      onChange={(e) => setDocType(e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                    >
                      <option value="PDF">PDF (Petição / Certidão)</option>
                      <option value="DOCX">Word (Minuta)</option>
                      <option value="PNG">Imagem / Foto (Prova)</option>
                      <option value="ZIP">Arquivo Compactado</option>
                    </select>
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Vincular a Processo (Opcional)</label>
                    <select
                      value={docProcessId}
                      onChange={(e) => setDocProcessId(e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                    >
                      <option value="">Geral da Pasta do Caso</option>
                      {caseProcesses.map(p => (
                        <option key={p.id} value={p.id}>{p.number}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="p-3 bg-slate-50 rounded-xl border border-dashed border-slate-300 text-center text-slate-500">
                  <Paperclip size={20} className="mx-auto mb-1 text-slate-400" />
                  <span className="block font-semibold">Simulação de Upload de Arquivo</span>
                  <span className="text-[10px] text-slate-400">O arquivo será indexado ao LexFlow imediatamente.</span>
                </div>

                <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={isSubmittingModal}
                    onClick={() => setIsNewDocumentModalOpen(false)}
                    className="px-3.5 py-2 text-slate-600 hover:bg-slate-100 rounded-lg font-bold disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingModal}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSubmittingModal ? 'Anexando...' : 'Anexar'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal de Criação Rápida de Nota Estratégica */}
        {isNewNoteModalOpen && (
          <div className="fixed inset-0 bg-slate-950/60 z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                <h3 className="text-sm font-bold text-slate-900">Nova Anotação Estratégica</h3>
                <button type="button" disabled={isSubmittingModal} onClick={() => !isSubmittingModal && setIsNewNoteModalOpen(false)} className="text-slate-400 hover:text-slate-700 disabled:opacity-50 cursor-pointer">
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleQuickAddNote} className="space-y-3 text-xs">
                {modalError && (
                  <div className="p-2.5 bg-red-50 border border-red-200 text-red-800 rounded-lg font-semibold">
                    {modalError}
                  </div>
                )}
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Título da Anotação *</label>
                  <input
                    type="text"
                    required
                    value={noteTitle}
                    onChange={(e) => setNoteTitle(e.target.value)}
                    placeholder="Ex: Tese sobre responsabilidade objetiva"
                    className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Categoria *</label>
                  <select
                    value={noteCategory}
                    onChange={(e) => setNoteCategory(e.target.value as any)}
                    className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                  >
                    <option value="Estratégia">Estratégia</option>
                    <option value="Tese Jurídica">Tese Jurídica</option>
                    <option value="Reunião">Reunião com Cliente</option>
                    <option value="Parecer">Parecer Técnico</option>
                    <option value="Geral">Geral</option>
                  </select>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Conteúdo da Nota *</label>
                  <textarea
                    rows={4}
                    required
                    value={noteContent}
                    onChange={(e) => setNoteContent(e.target.value)}
                    placeholder="Escreva os detalhes, orientações ou conclusões..."
                    className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                  />
                </div>

                <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={isSubmittingModal}
                    onClick={() => setIsNewNoteModalOpen(false)}
                    className="px-3.5 py-2 text-slate-600 hover:bg-slate-100 rounded-lg font-bold disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingModal}
                    className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSubmittingModal ? 'Salvando...' : 'Salvar Anotação'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal de Vinculação de Processos Existentes */}
        {isLinkProcessModalOpen && (
          <div className="fixed inset-0 bg-slate-950/60 z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4 max-h-[85vh] flex flex-col">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                <h3 className="text-sm font-bold text-slate-900">Vincular Processos Existentes à Pasta</h3>
                <button onClick={() => setIsLinkProcessModalOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                  <X size={18} />
                </button>
              </div>

              <p className="text-xs text-slate-500">
                Selecione os processos cadastrados no LexFlow que pertencem a este caso jurídico.
              </p>

              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
                {processes.map(proc => {
                  const isLinked = currentCase.processIds.includes(proc.id);
                  const isClientProc = proc.clientId === currentCase.clientId;
                  return (
                    <div 
                      key={proc.id} 
                      onClick={() => togglingProcessId !== proc.id && handleToggleProcessLink(proc.id)}
                      aria-disabled={togglingProcessId === proc.id}
                      className={`p-3 text-xs flex items-center justify-between transition-colors ${
                        togglingProcessId === proc.id
                          ? 'opacity-50 cursor-not-allowed'
                          : isLinked
                            ? 'bg-blue-50/60 cursor-pointer'
                            : 'hover:bg-slate-50 cursor-pointer'
                      }`}
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold font-mono text-slate-900">{proc.number}</span>
                          {isClientProc && (
                            <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800">
                              Mesmo Cliente
                            </span>
                          )}
                        </div>
                        <p className="text-slate-500 text-[11px] mt-0.5">{proc.subject} • {proc.court}</p>
                      </div>

                      <input
                        type="checkbox"
                        checked={isLinked}
                        readOnly
                        className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                      />
                    </div>
                  );
                })}
              </div>

              <div className="pt-3 border-t border-slate-200 flex justify-end">
                <button
                  onClick={() => setIsLinkProcessModalOpen(false)}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold"
                >
                  Concluir Vinculação
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal de Impressão / Relatório do Caso */}
        {isReportModalOpen && (
          <div className="fixed inset-0 bg-slate-950/60 z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <div className="flex items-center gap-2">
                  <Printer size={18} className="text-slate-600" />
                  <h3 className="text-sm font-bold text-slate-900">Relatório Executivo da Pasta do Caso</h3>
                </div>
                <button onClick={() => setIsReportModalOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                  <X size={18} />
                </button>
              </div>

              {/* Pré-visualização do Relatório */}
              <div className="p-6 bg-slate-50 rounded-xl border border-slate-200 space-y-4 text-xs">
                <div className="flex items-center justify-between pb-3 border-b border-slate-300">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">LEXFLOW ADVOCACIA & CONSULTORIA</h2>
                    <span className="text-[10px] text-slate-500">Relatório Geral Sintético do Caso</span>
                  </div>
                  <div className="text-right">
                    <span className="font-mono font-bold text-slate-800 text-xs block">{currentCase.code}</span>
                    <span className="text-[10px] text-slate-400">Emissão: {new Date().toLocaleDateString('pt-BR')}</span>
                  </div>
                </div>

                <div>
                  <h4 className="font-bold text-slate-900 text-sm mb-1">{currentCase.title}</h4>
                  <p className="text-slate-600">{currentCase.description}</p>
                </div>

                <div className="grid grid-cols-2 gap-4 py-2 border-y border-slate-200">
                  <div>
                    <strong className="block text-slate-500 text-[10px] uppercase">Cliente:</strong>
                    <span className="font-bold text-slate-800">{currentClient?.name || '-'} ({currentClient?.document || '-'})</span>
                  </div>
                  <div>
                    <strong className="block text-slate-500 text-[10px] uppercase">Advogado Titular:</strong>
                    <span className="font-bold text-slate-800">{currentCase.responsibleLawyerName}</span>
                  </div>
                  <div>
                    <strong className="block text-slate-500 text-[10px] uppercase">Status da Pasta:</strong>
                    <span className="font-bold text-slate-800">{currentCase.status}</span>
                  </div>
                  <div>
                    <strong className="block text-slate-500 text-[10px] uppercase">Área do Direito:</strong>
                    <span className="font-bold text-slate-800">{currentCase.area}</span>
                  </div>
                </div>

                <div>
                  <strong className="block text-slate-700 text-xs font-bold mb-1.5">Processos Judiciais Vinculados ({caseProcesses.length}):</strong>
                  <ul className="space-y-1">
                    {caseProcesses.map(p => (
                      <li key={p.id} className="p-1.5 bg-white rounded border border-slate-200 font-mono text-[11px]">
                        <strong>{p.number}</strong> — {p.court} • {p.office} ({p.status})
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <strong className="block text-slate-700 text-xs font-bold mb-1.5">Resumo Financeiro & Prazos:</strong>
                  <div className="grid grid-cols-3 gap-2 text-[11px] p-2 bg-white rounded border border-slate-200">
                    <div>
                      <span className="text-slate-500 block">Honorários Recebidos:</span>
                      <strong className="text-emerald-700">{formatCurrency(financialSummary.receitasPagas)}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Tarefas Pendentes:</span>
                      <strong className="text-amber-700">{tasksSummary.pendentes}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Próximos Prazos:</span>
                      <strong className="text-purple-700">{caseEvents.length}</strong>
                    </div>
                  </div>
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  onClick={() => setIsReportModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold cursor-pointer"
                >
                  Fechar
                </button>
                <button
                  onClick={() => window.print()}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <Printer size={14} /> Imprimir / Salvar PDF
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal de Compartilhamento de Andamento via WhatsApp */}
        <WhatsAppShareModal
          isOpen={isWhatsAppModalOpen}
          onClose={() => {
            setIsWhatsAppModalOpen(false);
            setWhatsAppMovement(null);
          }}
          movement={whatsAppMovement}
          client={currentClient}
          process={whatsAppProcess || (whatsAppMovement ? processes.find(p => p.id === whatsAppMovement.processId) : null)}
          caseFolder={currentCase}
          lawyerName={currentCase.responsibleLawyerName || currentUser.name}
          onUpdateClient={onUpdateClient}
          onRecordSent={onRecordWhatsAppSent}
        />

      </div>
    );
  }

  // ==========================================
  // RENDERIZAÇÃO: LISTAGEM DE PASTAS DE CASOS
  // ==========================================
  return (
    <div className="space-y-6">
      
      {/* Cabeçalho do Módulo */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-xl bg-blue-600 text-white shadow-xs">
              <FolderKanban size={22} />
            </span>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 leading-tight">
                Pastas de Casos
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Ponto central de consulta 360° integrando cliente, processos, prazos, tarefas, andamentos e finanças
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleOpenNewCaseModal}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-2 shadow-xs transition-colors cursor-pointer"
          >
            <Plus size={16} /> Nova Pasta do Caso
          </button>
        </div>
      </div>

      {/* Cards de Métricas Gerais */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="p-4 bg-white rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-400 mb-1">
            <span className="text-xs font-bold uppercase">Casos Ativos</span>
            <FolderKanban size={16} className="text-blue-600" />
          </div>
          <span className="text-2xl font-bold text-slate-900">{globalStats.ativos}</span>
          <span className="text-[11px] text-slate-500 block mt-0.5">De {globalStats.totalCasos} pastas cadastradas</span>
        </div>

        <div className="p-4 bg-white rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-400 mb-1">
            <span className="text-xs font-bold uppercase">Processos nos Casos</span>
            <Scale size={16} className="text-indigo-600" />
          </div>
          <span className="text-2xl font-bold text-slate-900">{globalStats.totalProcessos}</span>
          <span className="text-[11px] text-slate-500 block mt-0.5">Judiciais integrados</span>
        </div>

        <div className="p-4 bg-white rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-400 mb-1">
            <span className="text-xs font-bold uppercase">Volume Econômico</span>
            <DollarSign size={16} className="text-emerald-600" />
          </div>
          <span className="text-2xl font-bold text-emerald-700">{formatCurrency(globalStats.valorTotalEstimado)}</span>
          <span className="text-[11px] text-slate-500 block mt-0.5">Total estimado em disputa</span>
        </div>

        <div className="p-4 bg-white rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-400 mb-1">
            <span className="text-xs font-bold uppercase">Clientes Atendidos</span>
            <Users size={16} className="text-purple-600" />
          </div>
          <span className="text-2xl font-bold text-slate-900">{clients.length}</span>
          <span className="text-[11px] text-slate-500 block mt-0.5">Titulares de casos</span>
        </div>
      </div>

      {/* Barra de Filtros e Pesquisa */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          
          <div className="lg:col-span-2 relative">
            <Search size={16} className="absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar por código (CAS-...), título, cliente ou advogado..."
              className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full p-2 border border-slate-300 rounded-lg text-xs"
            >
              <option value="todos">Todos os Status</option>
              <option value="Ativo">Ativo</option>
              <option value="Em andamento">Em andamento</option>
              <option value="Em negociação">Em negociação</option>
              <option value="Aguardando decisão">Aguardando decisão</option>
              <option value="Fase recursal">Fase recursal</option>
              <option value="Cumprimento de sentença">Cumprimento de sentença</option>
              <option value="Encerrado">Encerrado</option>
              <option value="Arquivado">Arquivado</option>
            </select>
          </div>

          <div>
            <select
              value={areaFilter}
              onChange={(e) => setAreaFilter(e.target.value)}
              className="w-full p-2 border border-slate-300 rounded-lg text-xs"
            >
              <option value="todos">Todas as Áreas</option>
              {uniqueAreas.map(area => (
                <option key={area} value={area}>{area}</option>
              ))}
            </select>
          </div>

          <div>
            <select
              value={lawyerFilter}
              onChange={(e) => setLawyerFilter(e.target.value)}
              className="w-full p-2 border border-slate-300 rounded-lg text-xs"
            >
              <option value="todos">Todos os Responsáveis</option>
              {users.map(u => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
            </select>
          </div>

        </div>
      </div>

      {/* Grid de Pastas de Casos */}
      {filteredCases.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-xl border border-slate-200">
          <FolderKanban size={40} className="mx-auto mb-3 text-slate-300" />
          <h3 className="text-base font-bold text-slate-800">Nenhuma pasta de caso encontrada</h3>
          <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
            Ajuste os filtros de pesquisa ou crie uma nova pasta central para organizar processos e clientes.
          </p>
          <button
            onClick={handleOpenNewCaseModal}
            className="mt-4 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
          >
            <Plus size={14} /> Criar Pasta do Caso
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredCases.map(caseItem => {
            const client = clients.find(cl => cl.id === caseItem.clientId);
            const linkedProcesses = processes.filter(p => caseItem.processIds.includes(p.id) || p.caseId === caseItem.id);
            const linkedTasks = tasks.filter(t => t.caseId === caseItem.id || (t.processId && caseItem.processIds.includes(t.processId)));
            const linkedMovements = movements.filter(m => caseItem.processIds.includes(m.processId));

            return (
              <div 
                key={caseItem.id}
                className="bg-white rounded-xl border border-slate-200 shadow-xs hover:shadow-md hover:border-blue-400 transition-all flex flex-col justify-between overflow-hidden group"
              >
                <div className="p-5 space-y-3">
                  
                  {/* Top Bar: Código, Status, Prioridade */}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono font-bold px-2.5 py-0.5 rounded bg-slate-900 text-white">
                      {caseItem.code}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {getStatusBadge(caseItem.status)}
                      {getPriorityBadge(caseItem.priority)}
                    </div>
                  </div>

                  {/* Título & Descrição */}
                  <div>
                    <h3 
                      onClick={() => setActiveCaseId(caseItem.id)}
                      className="text-base font-bold text-slate-900 hover:text-blue-600 cursor-pointer line-clamp-1 leading-snug"
                    >
                      {caseItem.title}
                    </h3>
                    <p className="text-xs text-slate-500 line-clamp-2 mt-1 leading-relaxed">
                      {caseItem.description}
                    </p>
                  </div>

                  {/* Cliente Titular */}
                  <div className="p-2.5 bg-slate-50 rounded-lg flex items-center justify-between">
                    <div className="flex items-center gap-2 overflow-hidden">
                      <div className="w-7 h-7 rounded-full bg-blue-100 text-blue-700 font-bold flex items-center justify-center text-xs shrink-0">
                        {client?.name.substring(0, 2).toUpperCase() || 'CL'}
                      </div>
                      <div className="overflow-hidden">
                        <span className="text-xs font-bold text-slate-800 block truncate">{client?.name || 'Cliente'}</span>
                        <span className="text-[10px] text-slate-400 block truncate">{client?.document || '-'}</span>
                      </div>
                    </div>
                    <span className="text-[11px] font-semibold text-slate-600 shrink-0 bg-white px-2 py-0.5 rounded border border-slate-200">
                      {caseItem.area}
                    </span>
                  </div>

                  {/* Badges de Processos Vinculados */}
                  {linkedProcesses.length > 0 && (
                    <div className="space-y-1">
                      <span className="text-[10px] uppercase font-bold text-slate-400">Processos ({linkedProcesses.length}):</span>
                      <div className="flex flex-wrap gap-1">
                        {linkedProcesses.map(p => (
                          <span key={p.id} className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                            {p.number.substring(0, 15)}...
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Indicadores do Caso */}
                  <div className="grid grid-cols-3 gap-2 py-2 border-t border-slate-100 text-center text-xs">
                    <div>
                      <span className="text-[10px] text-slate-400 block">Tarefas</span>
                      <strong className="text-slate-800">{linkedTasks.length}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block">Andamentos</span>
                      <strong className="text-slate-800">{linkedMovements.length}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block">Valor Est.</span>
                      <strong className="text-emerald-700">
                        {caseItem.estimatedValue ? formatCurrency(caseItem.estimatedValue) : '-'}
                      </strong>
                    </div>
                  </div>

                </div>

                {/* Footer do Card */}
                <div className="px-5 py-3 bg-slate-50/80 border-t border-slate-100 flex items-center justify-between text-xs">
                  <span className="text-slate-500 font-medium">
                    Adv: <strong className="text-slate-700">{caseItem.responsibleLawyerName.split(' ')[0]}</strong>
                  </span>
                  
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleOpenEditCaseModal(caseItem)}
                      className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 rounded-lg cursor-pointer"
                      title="Editar dados da pasta"
                    >
                      <Edit size={14} />
                    </button>
                    <button
                      onClick={() => setDeletingCaseId(caseItem.id)}
                      className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                      title="Excluir pasta"
                    >
                      <Trash2 size={14} />
                    </button>
                    <button
                      onClick={() => setActiveCaseId(caseItem.id)}
                      className="px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold flex items-center gap-1 cursor-pointer transition-colors shadow-xs"
                    >
                      Abrir Pasta <ArrowRight size={12} />
                    </button>
                  </div>
                </div>

              </div>
            );
          })}
        </div>
      )}

      {/* Modal de Criação / Edição de Pasta do Caso */}
      {isCaseModalOpen && (
        <div className="fixed inset-0 bg-slate-950/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <FolderKanban size={20} className="text-blue-600" />
                <h3 className="text-base font-bold text-slate-900">
                  {isEditMode ? 'Editar Pasta do Caso' : 'Nova Pasta do Caso'}
                </h3>
              </div>
              <button type="button" disabled={isSubmittingModal} onClick={() => !isSubmittingModal && setIsCaseModalOpen(false)} className="text-slate-400 hover:text-slate-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmitCaseForm} className="space-y-4 text-xs">
              {modalError && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-800 rounded-lg font-semibold">
                  {modalError}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Código da Pasta *</label>
                  <input
                    type="text"
                    required
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value)}
                    placeholder="CAS-2026-001"
                    className="w-full p-2 border border-slate-300 rounded-lg text-xs font-mono font-bold"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="font-bold text-slate-700 block mb-1">Título / Identificação do Caso *</label>
                  <input
                    type="text"
                    required
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder="Ex: Indenizatória por Danos Morais - Supermercado TodoDia"
                    className="w-full p-2 border border-slate-300 rounded-lg text-xs font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Cliente Titular *</label>
                  <select
                    required
                    value={formClientId}
                    onChange={(e) => setFormClientId(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                  >
                    <option value="">Selecione o Cliente...</option>
                    {clients.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.type} - {c.document})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Advogado Titular Responsável *</label>
                  <select
                    required
                    value={formLawyerId}
                    onChange={(e) => setFormLawyerId(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                  >
                    {users.map(u => (
                      <option key={u.id} value={u.id}>{u.name} ({u.role})</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Área do Direito</label>
                  <select
                    value={formArea}
                    onChange={(e) => setFormArea(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                  >
                    <option value="Direito Cível">Direito Cível</option>
                    <option value="Direito do Trabalho">Direito do Trabalho</option>
                    <option value="Direito Tributário">Direito Tributário</option>
                    <option value="Direito Empresarial">Direito Empresarial</option>
                    <option value="Direito de Família">Direito de Família</option>
                    <option value="Direito Penal">Direito Penal</option>
                    <option value="Direito Previdenciário">Direito Previdenciário</option>
                  </select>
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Status da Pasta</label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as CaseStatus)}
                    className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                  >
                    <option value="Ativo">Ativo</option>
                    <option value="Em andamento">Em andamento</option>
                    <option value="Em negociação">Em negociação</option>
                    <option value="Aguardando decisão">Aguardando decisão</option>
                    <option value="Fase recursal">Fase recursal</option>
                    <option value="Cumprimento de sentença">Cumprimento de sentença</option>
                    <option value="Encerrado">Encerrado</option>
                    <option value="Arquivado">Arquivado</option>
                  </select>
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Prioridade</label>
                  <select
                    value={formPriority}
                    onChange={(e) => setFormPriority(e.target.value as PriorityLevel)}
                    className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                  >
                    <option value="Baixa">Baixa</option>
                    <option value="Média">Média</option>
                    <option value="Alta">Alta</option>
                    <option value="Urgente">Urgente</option>
                  </select>
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Data de Início</label>
                  <input
                    type="date"
                    value={formStartDate}
                    onChange={(e) => setFormStartDate(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Valor Envolvido / Causa (R$)</label>
                <input
                  type="number"
                  step="0.01"
                  value={formEstimatedValue}
                  onChange={(e) => setFormEstimatedValue(e.target.value)}
                  placeholder="Ex: 50000"
                  className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                />
              </div>

              {/* Vinculação de Múltiplos Processos */}
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Vincular Processos Judiciais (Múltiplos Processos Conexos)
                </label>
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 max-h-36 overflow-y-auto space-y-1.5">
                  {processes.length === 0 ? (
                    <p className="text-slate-400 italic text-center">Nenhum processo judicial cadastrado ainda.</p>
                  ) : (
                    processes.map(proc => {
                      const isChecked = formProcessIds.includes(proc.id);
                      return (
                        <label key={proc.id} className="flex items-center justify-between p-1.5 hover:bg-white rounded cursor-pointer">
                          <span className="font-mono font-bold text-slate-800 text-[11px]">{proc.number} ({proc.subject})</span>
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setFormProcessIds(prev => [...prev, proc.id]);
                              } else {
                                setFormProcessIds(prev => prev.filter(id => id !== proc.id));
                              }
                            }}
                            className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                          />
                        </label>
                      );
                    })
                  )}
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Objeto da Lide & Estratégia Jurídica</label>
                <textarea
                  rows={3}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="Descreva o resumo fático, teses aplicáveis e objetivos deste caso..."
                  className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Tags / Palavras-chave (separadas por vírgula)</label>
                <input
                  type="text"
                  value={formTags}
                  onChange={(e) => setFormTags(e.target.value)}
                  placeholder="Consumidor, Dano Moral, Reclamação Trabalhista"
                  className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={isSubmittingModal}
                  onClick={() => !isSubmittingModal && setIsCaseModalOpen(false)}
                  className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg font-bold disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingModal}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white rounded-lg font-bold shadow-xs cursor-pointer"
                >
                  {isSubmittingModal ? 'Salvando...' : (isEditMode ? 'Salvar Alterações' : 'Criar Pasta do Caso')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirmação de Exclusão de Pasta */}
      <ConfirmModal
        isOpen={Boolean(deletingCaseId)}
        title="Excluir Pasta do Caso"
        message="Atenção: Deseja realmente excluir esta Pasta do Caso?"
        details="Os registros de processos, tarefas e finanças permanecerão salvos em seus módulos originais, mas o agrupamento central da pasta será removido."
        confirmLabel="Sim, Excluir Pasta"
        onConfirm={async () => {
          if (deletingCaseId) {
            await onDeleteCase(deletingCaseId);
            setDeletingCaseId(null);
          }
        }}
        onCancel={() => setDeletingCaseId(null)}
      />

    </div>
  );
}
