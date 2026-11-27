import React, { useState } from 'react';
import { FinancialTransaction, Client, Process, FinancialType, FinancialStatus, User } from '../types';
import { hasPermission } from '../services/auth';
import ConfirmModal from './ConfirmModal';
import ExpenseDoughnutChart from './ExpenseDoughnutChart';
import { 
  Plus, Search, ArrowUpRight, ArrowDownRight, DollarSign, Clock, 
  Trash2, X, RefreshCw, AlertTriangle, Briefcase, UserCheck, Calendar, Filter, ShieldAlert, Lock
} from 'lucide-react';

interface FinancialProps {
  transactions: FinancialTransaction[];
  clients: Client[];
  processes: Process[];
  currentUser: User;
  onAddTransaction: (transaction: Omit<FinancialTransaction, 'id' | 'createdAt'>) => Promise<boolean | void> | void;
  onDeleteTransaction: (id: string) => Promise<boolean | void> | void;
}

export default function Financial({
  transactions,
  clients,
  processes,
  currentUser,
  onAddTransaction,
  onDeleteTransaction
}: FinancialProps) {
  const canRead = hasPermission(currentUser.role, 'financial', 'read');
  const canCreate = hasPermission(currentUser.role, 'financial', 'create');
  const canDelete = hasPermission(currentUser.role, 'financial', 'delete');

  if (!canRead) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center max-w-lg mx-auto shadow-xs my-8 space-y-4">
        <div className="w-14 h-14 bg-red-50 text-red-600 rounded-2xl flex items-center justify-center mx-auto border border-red-100">
          <Lock size={28} />
        </div>
        <div>
          <h3 className="text-lg font-bold text-slate-900">Acesso Restrito ao Módulo Financeiro</h3>
          <p className="text-xs text-slate-500 mt-1 leading-relaxed">
            Seu perfil atual de acesso (<span className="font-bold text-slate-700">{currentUser.role}</span>) não possui autorização para consultar, registrar ou manipular o fluxo de caixa, honorários e dados financeiros do escritório.
          </p>
        </div>
        <div className="pt-2">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider bg-slate-100 px-3 py-1 rounded-full">
            Segurança em Conformidade com a Matriz RBAC
          </span>
        </div>
      </div>
    );
  }
  const [activeTab, setActiveTab] = useState<'painel' | 'receitas' | 'despesas'>('painel');
  const [isNewModalOpen, setIsNewModalOpen] = useState(false);
  const [newType, setNewType] = useState<FinancialType>('receita');

  // Filter state
  const [dateFilter, setDateFilter] = useState('todos'); // 'todos', 'outubro-2026'

  // Form states
  const [description, setDescription] = useState('');
  const [clientId, setClientId] = useState('');
  const [processId, setProcessId] = useState('');
  const [category, setCategory] = useState('Honorários Contratuais');
  const [value, setValue] = useState('');
  const [dueDate, setDueDate] = useState('2026-10-07');
  const [paymentDate, setPaymentDate] = useState('');
  const [status, setStatus] = useState<FinancialStatus>('Pendente');
  const [paymentMethod, setPaymentMethod] = useState('PIX');
  const [supplier, setSupplier] = useState('');
  const [observations, setObservations] = useState('');

  const [formError, setFormError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingTrnId, setDeletingTrnId] = useState<string | null>(null);

  // Date threshold for overdue (October 7, 2026)
  const SIMULATED_TODAY = '2026-10-07';

  // Calculations
  const filteredTransactions = transactions.filter(t => {
    if (dateFilter === 'outubro-2026') {
      return t.dueDate.startsWith('2026-10');
    }
    return true;
  });

  // KPI Calculations
  const paidRevenues = filteredTransactions
    .filter(t => t.type === 'receita' && t.status === 'Pago')
    .reduce((sum, t) => sum + t.value, 0);

  const paidExpenses = filteredTransactions
    .filter(t => t.type === 'despesa' && t.status === 'Pago')
    .reduce((sum, t) => sum + t.value, 0);

  const netBalance = paidRevenues - paidExpenses;

  const pendingRevenues = filteredTransactions
    .filter(t => t.type === 'receita' && t.status === 'Pendente')
    .reduce((sum, t) => sum + t.value, 0);

  const overdueRevenues = filteredTransactions
    .filter(t => t.type === 'receita' && t.status === 'Vencido')
    .reduce((sum, t) => sum + t.value, 0);

  // Categories breakdown for chart
  const expensesByCategory: { [key: string]: number } = {};
  filteredTransactions
    .filter(t => t.type === 'despesa')
    .forEach(t => {
      expensesByCategory[t.category] = (expensesByCategory[t.category] || 0) + t.value;
    });

  const expenseCategories = Object.keys(expensesByCategory).map(cat => ({
    name: cat,
    value: expensesByCategory[cat]
  }));

  const totalExpenseVolume = expenseCategories.reduce((sum, item) => sum + item.value, 0);

  // Format currency
  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val);
  };

  const handleCreateTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!description || !value || !dueDate) {
      setFormError('Preencha os campos obrigatórios (Descrição, Valor e Vencimento).');
      return;
    }

    setFormError('');
    setIsSubmitting(true);
    try {
      const ok = await onAddTransaction({
        type: newType,
        description,
        clientId: clientId || undefined,
        processId: processId || undefined,
        category,
        value: parseFloat(value) || 0,
        dueDate,
        paymentDate: paymentDate || undefined,
        status,
        paymentMethod: paymentMethod || undefined,
        supplier: newType === 'despesa' ? (supplier || undefined) : undefined,
        observations: observations || undefined,
        registeredByUserId: currentUser.id
      });

      if (ok === false) {
        setFormError('Não foi possível confirmar o lançamento financeiro no Cloud Firestore. Tente novamente.');
        return;
      }

      setIsNewModalOpen(false);
      // Reset Form
      setDescription('');
      setClientId('');
      setProcessId('');
      setValue('');
      setSupplier('');
      setObservations('');
      setFormError('');
    } catch (err: any) {
      setFormError(err?.message || 'Falha ao salvar lançamento financeiro.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 text-left">
      {/* Header and Controls */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-950">Controle Financeiro</h2>
          <p className="text-xs text-slate-500">Mapeie o fluxo de caixa, honorários advocatícios, repasses e despesas de manutenção.</p>
        </div>
        <div className="flex gap-2 self-stretch sm:self-auto">
          {/* Month selector filter */}
          <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-lg border border-slate-200 text-xs font-semibold">
            <button
              onClick={() => setDateFilter('todos')}
              className={`px-3 py-1.5 rounded-md cursor-pointer transition-all ${
                dateFilter === 'todos' ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Histórico Geral
            </button>
            <button
              onClick={() => setDateFilter('outubro-2026')}
              className={`px-3 py-1.5 rounded-md cursor-pointer transition-all ${
                dateFilter === 'outubro-2026' ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Outubro/2026
            </button>
          </div>

          <button
            onClick={() => {
              setNewType('receita');
              setCategory('Honorários Contratuais');
              setIsNewModalOpen(true);
            }}
            className="bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs px-3.5 py-2 rounded-lg flex items-center gap-1 cursor-pointer transition-colors"
          >
            <Plus size={15} />
            Nova Transação
          </button>
        </div>
      </div>

      {/* Numerical Quick Stats Dashboard */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-xl border border-slate-200 flex items-center justify-between shadow-xs">
          <div>
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Receitas Recebidas</span>
            <span className="text-xl font-black text-slate-800 block mt-1">{formatCurrency(paidRevenues)}</span>
            <span className="text-[10px] text-emerald-600 font-bold mt-0.5 inline-block">Soma de entradas quitadas</span>
          </div>
          <div className="p-3 bg-emerald-50 text-emerald-600 rounded-xl">
            <ArrowUpRight size={20} />
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 flex items-center justify-between shadow-xs">
          <div>
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Despesas Pagas</span>
            <span className="text-xl font-black text-slate-800 block mt-1">{formatCurrency(paidExpenses)}</span>
            <span className="text-[10px] text-red-500 font-bold mt-0.5 inline-block">Soma de despesas quitadas</span>
          </div>
          <div className="p-3 bg-red-50 text-red-600 rounded-xl">
            <ArrowDownRight size={20} />
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 flex items-center justify-between shadow-xs">
          <div>
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Saldo do Período</span>
            <span className={`text-xl font-black block mt-1 ${netBalance >= 0 ? 'text-blue-700' : 'text-red-700'}`}>
              {formatCurrency(netBalance)}
            </span>
            <span className="text-[10px] text-slate-400 font-semibold mt-0.5 inline-block">Entradas líquidas (PIX/Boleto)</span>
          </div>
          <div className={`p-3 rounded-xl ${netBalance >= 0 ? 'bg-blue-50 text-blue-600' : 'bg-red-50 text-red-600'}`}>
            <DollarSign size={20} />
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 flex items-center justify-between shadow-xs">
          <div>
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">A Receber / Vencidos</span>
            <span className="text-xl font-black text-slate-800 block mt-1">{formatCurrency(pendingRevenues)}</span>
            <span className="text-[10px] text-red-600 font-bold mt-0.5 block flex items-center gap-0.5">
              <AlertTriangle size={10} />
              {formatCurrency(overdueRevenues)} já vencidos
            </span>
          </div>
          <div className="p-3 bg-amber-50 text-amber-600 rounded-xl">
            <Clock size={20} />
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-slate-200 text-xs font-bold">
        <button
          onClick={() => setActiveTab('painel')}
          className={`py-3 px-5 border-b-2 transition-all cursor-pointer ${
            activeTab === 'painel' ? 'border-blue-600 text-blue-600 bg-white' : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Análise de Gráficos
        </button>
        <button
          onClick={() => setActiveTab('receitas')}
          className={`py-3 px-5 border-b-2 transition-all cursor-pointer ${
            activeTab === 'receitas' ? 'border-blue-600 text-blue-600 bg-white' : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Receitas ({filteredTransactions.filter(t => t.type === 'receita').length})
        </button>
        <button
          onClick={() => setActiveTab('despesas')}
          className={`py-3 px-5 border-b-2 transition-all cursor-pointer ${
            activeTab === 'despesas' ? 'border-blue-600 text-blue-600 bg-white' : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Despesas ({filteredTransactions.filter(t => t.type === 'despesa').length})
        </button>
      </div>

      {/* TAB CONTENT: 1. PAINEL DE GRÁFICOS */}
      {activeTab === 'painel' && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
          {/* Revenue vs Expense Column Chart (7 cols) */}
          <div className="bg-white p-6 rounded-xl border border-slate-200 md:col-span-7 flex flex-col justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-800">Comparativo: Receitas x Despesas</h3>
              <p className="text-[10px] text-slate-400 mt-0.5">Visão de caixa comparando entradas e saídas de recursos no período ativo.</p>
            </div>

            <div className="py-8 flex justify-center items-end h-[240px] relative">
              {/* Dynamic SVG bar comparisons */}
              <svg width="100%" height="200" viewBox="0 0 400 200" className="w-full">
                {/* Background gridlines */}
                <line x1="40" y1="20" x2="360" y2="20" stroke="#f1f5f9" strokeWidth="1" />
                <line x1="40" y1="70" x2="360" y2="70" stroke="#f1f5f9" strokeWidth="1" />
                <line x1="40" y1="120" x2="360" y2="120" stroke="#f1f5f9" strokeWidth="1" />
                <line x1="40" y1="170" x2="360" y2="170" stroke="#94a3b8" strokeWidth="1.5" />

                {/* Left labels */}
                <text x="10" y="25" fill="#94a3b8" fontSize="9" fontWeight="bold">100%</text>
                <text x="10" y="75" fill="#94a3b8" fontSize="9" fontWeight="bold">50%</text>
                <text x="10" y="125" fill="#94a3b8" fontSize="9" fontWeight="bold">25%</text>
                <text x="15" y="175" fill="#94a3b8" fontSize="9" fontWeight="bold">0%</text>

                {/* Bar 1: Paid Revenues */}
                <rect x="100" y={170 - Math.min(140, (paidRevenues / Math.max(1, paidRevenues + paidExpenses)) * 200)} width="40" height={Math.min(140, (paidRevenues / Math.max(1, paidRevenues + paidExpenses)) * 200)} rx="4" fill="#3b82f6" />
                <text x="120" y="190" textAnchor="middle" fill="#475569" fontSize="10" fontWeight="bold">Receitas</text>
                
                {/* Bar 2: Paid Expenses */}
                <rect x="240" y={170 - Math.min(140, (paidExpenses / Math.max(1, paidRevenues + paidExpenses)) * 200)} width="40" height={Math.min(140, (paidExpenses / Math.max(1, paidRevenues + paidExpenses)) * 200)} rx="4" fill="#ef4444" />
                <text x="260" y="190" textAnchor="middle" fill="#475569" fontSize="10" fontWeight="bold">Despesas</text>
              </svg>
            </div>

            <div className="flex justify-center gap-6 text-xs font-semibold pt-4 border-t border-slate-50">
              <span className="flex items-center gap-1.5 text-blue-600">
                <span className="w-3 h-3 rounded-full bg-blue-600 block"></span>
                Receitas: {formatCurrency(paidRevenues)}
              </span>
              <span className="flex items-center gap-1.5 text-red-600">
                <span className="w-3 h-3 rounded-full bg-red-500 block"></span>
                Despesas: {formatCurrency(paidExpenses)}
              </span>
            </div>
          </div>

          {/* Expenses by Category Doughnut Chart (5 cols) */}
          <div className="bg-white p-6 rounded-xl border border-slate-200 md:col-span-5 flex flex-col justify-between shadow-xs">
            <div>
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-800">Despesas por Categoria</h3>
                {expenseCategories.length > 0 && (
                  <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-2.5 py-0.5 rounded-full border border-slate-200">
                    {expenseCategories.length} {expenseCategories.length === 1 ? 'categoria' : 'categorias'}
                  </span>
                )}
              </div>
              <p className="text-[10px] text-slate-400 mt-0.5">Rateio percentual de custos operacionais do escritório.</p>
            </div>

            <div className="py-2 flex-1 flex flex-col justify-center">
              <ExpenseDoughnutChart
                categories={expenseCategories}
                totalValue={totalExpenseVolume}
                formatCurrency={formatCurrency}
                periodLabel={dateFilter === 'outubro-2026' ? 'Outubro/2026' : 'Período Completo'}
              />
            </div>

            <div className="border-t border-slate-100 pt-3 text-[10px] text-slate-400 text-center font-medium">
              Categorização automática realizada na emissão do lançamento
            </div>
          </div>
        </div>
      )}

      {/* TAB CONTENT: 2. RECEITAS TABLE */}
      {activeTab === 'receitas' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-400 text-[10px] font-bold uppercase tracking-wider border-b border-slate-150">
                  <th className="py-3 px-4">Descrição</th>
                  <th className="py-3 px-4">Cliente / Processo</th>
                  <th className="py-3 px-4">Categoria</th>
                  <th className="py-3 px-4">Vencimento</th>
                  <th className="py-3 px-4">Valor</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredTransactions.filter(t => t.type === 'receita').length > 0 ? (
                  filteredTransactions.filter(t => t.type === 'receita').map(trn => {
                    const client = clients.find(c => c.id === trn.clientId);
                    const proc = processes.find(p => p.id === trn.processId);

                    return (
                      <tr key={trn.id} className="hover:bg-slate-50/50 transition-colors">
                        <td className="py-3.5 px-4 font-bold text-slate-800">
                          {trn.description}
                          {trn.observations && <span className="block text-[10px] text-slate-400 font-normal">{trn.observations}</span>}
                        </td>
                        <td className="py-3.5 px-4 text-xs space-y-0.5">
                          {client && (
                            <div className="flex items-center gap-1 text-slate-600">
                              <UserCheck size={10} />
                              {client.name}
                            </div>
                          )}
                          {proc && (
                            <div className="flex items-center gap-1 text-slate-400 font-mono text-[9px]">
                              <Briefcase size={9} />
                              {proc.number}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-xs font-semibold text-slate-600">{trn.category}</td>
                        <td className="py-3.5 px-4 text-xs text-slate-500 font-mono">
                          {new Date(trn.dueDate + 'T12:00:00').toLocaleDateString('pt-BR')}
                        </td>
                        <td className="py-3.5 px-4 font-extrabold text-slate-800">{formatCurrency(trn.value)}</td>
                        <td className="py-3.5 px-4">
                          <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            trn.status === 'Pago' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' :
                            trn.status === 'Vencido' ? 'bg-red-50 text-red-800 border border-red-200 animate-pulse' :
                            'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}>
                            {trn.status}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <button
                            onClick={() => setDeletingTrnId(trn.id)}
                            className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md cursor-pointer transition-colors border border-transparent hover:border-red-100"
                            title="Remover"
                          >
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-slate-400">
                      <DollarSign size={36} className="mx-auto text-slate-300 mb-2" />
                      <p className="font-semibold text-slate-700">Nenhuma receita registrada neste período.</p>
                      <button
                        onClick={() => {
                          setNewType('receita');
                          setCategory('Honorários Contratuais');
                          setIsNewModalOpen(true);
                        }}
                        className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer"
                      >
                        <Plus size={13} /> Nova Receita
                      </button>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB CONTENT: 3. DESPESAS TABLE */}
      {activeTab === 'despesas' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-400 text-[10px] font-bold uppercase tracking-wider border-b border-slate-150">
                  <th className="py-3 px-4">Descrição</th>
                  <th className="py-3 px-4">Fornecedor</th>
                  <th className="py-3 px-4">Categoria</th>
                  <th className="py-3 px-4">Vencimento</th>
                  <th className="py-3 px-4">Valor</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredTransactions.filter(t => t.type === 'despesa').length > 0 ? (
                  filteredTransactions.filter(t => t.type === 'despesa').map(trn => {
                    return (
                      <tr key={trn.id} className="hover:bg-slate-50/50 transition-colors">
                        <td className="py-3.5 px-4 font-bold text-slate-800">
                          {trn.description}
                          {trn.observations && <span className="block text-[10px] text-slate-400 font-normal">{trn.observations}</span>}
                        </td>
                        <td className="py-3.5 px-4 text-xs font-semibold text-slate-600">{trn.supplier || 'Não informado'}</td>
                        <td className="py-3.5 px-4 text-xs text-slate-500">{trn.category}</td>
                        <td className="py-3.5 px-4 text-xs text-slate-500 font-mono">
                          {new Date(trn.dueDate + 'T12:00:00').toLocaleDateString('pt-BR')}
                        </td>
                        <td className="py-3.5 px-4 font-extrabold text-red-600">{formatCurrency(trn.value)}</td>
                        <td className="py-3.5 px-4">
                          <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            trn.status === 'Pago' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' :
                            trn.status === 'Vencido' ? 'bg-red-50 text-red-850 border border-red-200' :
                            'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}>
                            {trn.status}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <button
                            onClick={() => setDeletingTrnId(trn.id)}
                            className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md cursor-pointer transition-colors border border-transparent hover:border-red-100"
                            title="Remover"
                          >
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-slate-400">
                      <DollarSign size={36} className="mx-auto text-slate-300 mb-2" />
                      <p className="font-semibold text-slate-700">Nenhuma despesa registrada neste período.</p>
                      <button
                        onClick={() => {
                          setNewType('despesa');
                          setCategory('Custas Processuais');
                          setIsNewModalOpen(true);
                        }}
                        className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer"
                      >
                        <Plus size={13} /> Nova Despesa
                      </button>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* NEW TRANSACTION FORM MODAL */}
      {isNewModalOpen && (
        <div className="fixed inset-0 bg-slate-950/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 max-w-lg w-full max-h-[90vh] overflow-y-auto">
            <div className="bg-slate-50 px-6 py-4 border-b border-slate-100 flex justify-between items-center">
              <h3 className="font-bold text-slate-900 text-base">Registrar Lançamento Financeiro</h3>
              <button 
                onClick={() => setIsNewModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-md hover:bg-slate-100 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleCreateTransaction} className="p-6 space-y-4">
              {formError && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-800 rounded-lg text-xs font-semibold">
                  {formError}
                </div>
              )}

              {/* Type toggle */}
              <div>
                <label className="text-xs font-bold text-slate-500 uppercase block mb-1.5">Fluxo de Caixa *</label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setNewType('receita');
                      setCategory('Honorários Contratuais');
                    }}
                    className={`py-2 px-4 rounded-lg border text-xs font-bold cursor-pointer transition-all ${
                      newType === 'receita' 
                        ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs' 
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    Receita (Entrada)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNewType('despesa');
                      setCategory('Aluguel / Infraestrutura');
                    }}
                    className={`py-2 px-4 rounded-lg border text-xs font-bold cursor-pointer transition-all ${
                      newType === 'despesa' 
                        ? 'bg-red-600 border-red-600 text-white shadow-xs' 
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    Despesa (Saída)
                  </button>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 block mb-1">Descrição do Lançamento *</label>
                <input
                  type="text"
                  required
                  placeholder={newType === 'receita' ? 'Honorários iniciais cível' : 'Aluguel sl. 805'}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Valor (R$) *</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    placeholder="1500.00"
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Categoria de Lançamento</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm cursor-pointer text-slate-700"
                  >
                    {newType === 'receita' ? (
                      <>
                        <option value="Honorários Contratuais">Honorários Contratuais</option>
                        <option value="Honorários Sucumbenciais/Contratuais">Honorários Sucumbenciais</option>
                        <option value="Retentor Mensal (Assessoria)">Retentor Mensal (Assessoria)</option>
                        <option value="Honorários de Êxito">Honorários de Êxito</option>
                        <option value="Reembolso de Custas">Reembolso de Custas</option>
                      </>
                    ) : (
                      <>
                        <option value="Aluguel / Infraestrutura">Aluguel / Infraestrutura</option>
                        <option value="Software / Tecnologia">Software / Tecnologia</option>
                        <option value="Livros e Material de Estudo">Livros e Estudo</option>
                        <option value="Taxas e Custas Processuais">Taxas e Custas</option>
                        <option value="Salários e Encargos">Salários e Pró-labore</option>
                        <option value="Outros Administrativos">Outros Administrativos</option>
                      </>
                    )}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Data de Vencimento *</label>
                  <input
                    type="date"
                    required
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Data de Pagamento (Se quitado)</label>
                  <input
                    type="date"
                    value={paymentDate}
                    onChange={(e) => setPaymentDate(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>
              </div>

              {newType === 'receita' ? (
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs font-bold text-slate-500 block mb-1">Cliente Vinculado</label>
                    <select
                      value={clientId}
                      onChange={(e) => setClientId(e.target.value)}
                      className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm cursor-pointer text-slate-700"
                    >
                      <option value="">Nenhum</option>
                      {clients.map(c => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-500 block mb-1">Processo Vinculado</label>
                    <select
                      value={processId}
                      onChange={(e) => setProcessId(e.target.value)}
                      className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm cursor-pointer text-slate-700"
                    >
                      <option value="">Nenhum</option>
                      {processes.map(p => (
                        <option key={p.id} value={p.id}>{p.number}</option>
                      ))}
                    </select>
                  </div>
                </div>
              ) : (
                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Fornecedor / Beneficiário</label>
                  <input
                    type="text"
                    placeholder="Ex: Companhia Energética, Livraria Jurídica"
                    value={supplier}
                    onChange={(e) => setSupplier(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Status do Lançamento</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as any)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm cursor-pointer"
                  >
                    <option value="Pendente">Pendente</option>
                    <option value="Pago">Pago / Recebido</option>
                    <option value="Vencido">Vencido</option>
                    <option value="Cancelado">Cancelado</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Forma de Pagamento</label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm cursor-pointer"
                  >
                    <option value="PIX">PIX</option>
                    <option value="Boleto Bancário">Boleto Bancário</option>
                    <option value="Cartão de Crédito">Cartão de Crédito</option>
                    <option value="Dinheiro">Dinheiro em espécie</option>
                    <option value="Transferência Bancária">Transferência (TED/DOC)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 block mb-1">Observações Internas</label>
                <textarea
                  placeholder="Detalhamento adicional do faturamento..."
                  value={observations}
                  onChange={(e) => setObservations(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  rows={2}
                />
              </div>

              <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setIsNewModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white rounded-lg text-xs font-bold cursor-pointer transition-colors shadow-xs"
                >
                  {isSubmitting ? 'Salvando...' : 'Salvar Lançamento'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirmação de Exclusão Financeira */}
      <ConfirmModal
        isOpen={!!deletingTrnId}
        title="Excluir Lançamento Financeiro"
        message="Tem certeza de que deseja excluir este registro financeiro?"
        details="O valor será removido do balanço de fluxo de caixa e dos relatórios de receitas/despesas do escritório."
        confirmLabel="Sim, Excluir Lançamento"
        onConfirm={async () => {
          if (deletingTrnId) {
            await onDeleteTransaction(deletingTrnId);
            setDeletingTrnId(null);
          }
        }}
        onCancel={() => setDeletingTrnId(null)}
      />
    </div>
  );
}
