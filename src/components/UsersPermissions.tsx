import React, { useState } from 'react';
import { User, UserRole } from '../types';
import { Shield, Users, Check, X, UserPlus, Trash2, ShieldAlert } from 'lucide-react';

interface UsersPermissionsProps {
  users: User[];
  currentUser: User;
  onAddUser: (user: Omit<User, 'id'>) => Promise<boolean | void> | void;
  onUpdateUser: (user: User) => Promise<boolean | void> | void;
}

export default function UsersPermissions({
  users,
  currentUser,
  onAddUser,
  onUpdateUser
}: UsersPermissionsProps) {
  const isAdministrator = currentUser.role === 'Administrador';
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<UserRole>('Advogado');
  const [formError, setFormError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  
  // Hardcoded standard matrix of role permission capabilities
  const permissionsMatrix = [
    { module: 'Clientes (CRUD)', Administrador: true, Advogado: true, Assistente: true, Estagiário: false },
    { module: 'Processos (Visualizar)', Administrador: true, Advogado: true, Assistente: true, Estagiário: true },
    { module: 'Processos (Criar/Editar)', Administrador: true, Advogado: true, Assistente: false, Estagiário: false },
    { module: 'Lançar Andamentos', Administrador: true, Advogado: true, Assistente: true, Estagiário: true },
    { module: 'Gerar Portal Cliente', Administrador: true, Advogado: true, Assistente: false, Estagiário: false },
    { module: 'Tarefas (Kanban)', Administrador: true, Advogado: true, Assistente: true, Estagiário: true },
    { module: 'Painel Financeiro', Administrador: true, Advogado: false, Assistente: false, Estagiário: false },
    { module: 'Auditoria de Logs', Administrador: true, Advogado: false, Assistente: false, Estagiário: false }
  ];

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name || !email) return;

    setFormError('');
    setIsSubmitting(true);
    try {
      const ok = await onAddUser({
        name,
        email,
        role,
        passwordHash: '123456',
        status: 'Ativo',
        createdAt: new Date().toISOString()
      });

      if (ok === false) {
        setFormError('Não foi possível confirmar o cadastro do operador no Cloud Firestore.');
        return;
      }

      setIsModalOpen(false);
      setName('');
      setEmail('');
    } catch (err: any) {
      setFormError(err?.message || 'Erro ao salvar usuário.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleStatus = async (u: User) => {
    await onUpdateUser({
      ...u,
      status: u.status === 'Ativo' ? 'Inativo' : 'Ativo'
    });
  };

  return (
    <div className="space-y-6 text-left">
      {/* Header controls */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-950 font-sans">Membros da Equipe & Permissões</h2>
          <p className="text-xs text-slate-500 font-medium font-sans">Cadastre os advogados, assistentes ou estagiários de seu escritório e controle os níveis de acesso.</p>
        </div>
        {isAdministrator ? (
          <button
            onClick={() => { setFormError(''); setIsModalOpen(true); }}
            className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs px-4 py-2 rounded-lg flex items-center gap-1.5 cursor-pointer shadow-xs"
          >
            <UserPlus size={15} />
            Convidar Membro
          </button>
        ) : (
          <span className="text-xs font-semibold text-slate-400 bg-slate-100 border border-slate-200 px-3 py-1.5 rounded-lg">
            Acesso Restrito: Somente Administrador
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* Users List (6 cols) */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs lg:col-span-6 flex flex-col">
          <div className="p-4 bg-slate-50 border-b border-slate-100 text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
            <Users size={14} />
            Membros Ativos do Escritório
          </div>

          <div className="divide-y divide-slate-100 text-sm">
            {users.map(u => (
              <div key={u.id} className="p-4 flex justify-between items-center hover:bg-slate-50/50 transition-colors">
                <div>
                  <h4 className="font-bold text-slate-800">{u.name}</h4>
                  <p className="text-xs text-slate-400 mt-0.5">{u.email} • <span className="font-bold text-blue-600">{u.role}</span></p>
                </div>
                
                <div className="flex items-center gap-3">
                  <span className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase ${
                    u.status === 'Ativo' ? 'bg-emerald-50 text-emerald-700 border border-emerald-100' : 'bg-red-50 text-red-700 border border-red-100'
                  }`}>
                    {u.status}
                  </span>

                  <button
                    onClick={() => handleToggleStatus(u)}
                    className="text-xs text-slate-500 font-semibold border border-slate-200 hover:bg-slate-50 px-2 py-1 rounded cursor-pointer"
                  >
                    {u.status === 'Ativo' ? 'Desativar' : 'Reativar'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Permissions matrix (6 cols) */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs lg:col-span-6 flex flex-col">
          <div className="p-4 bg-slate-50 border-b border-slate-100 text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
            <Shield size={14} />
            Matriz de Governança e Permissões (LGPD)
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50/50 text-slate-400 text-[10px] font-bold uppercase tracking-wider border-b border-slate-100">
                  <th className="py-2.5 px-4">Capacidade / Recurso</th>
                  <th className="py-2.5 px-2 text-center">Adm</th>
                  <th className="py-2.5 px-2 text-center">Adv</th>
                  <th className="py-2.5 px-2 text-center">Asst</th>
                  <th className="py-2.5 px-2 text-center">Estg</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {permissionsMatrix.map(row => (
                  <tr key={row.module} className="hover:bg-slate-50/30">
                    <td className="py-3 px-4 font-bold text-slate-700">{row.module}</td>
                    <td className="py-3 px-2 text-center">
                      {row.Administrador ? <Check size={14} className="text-emerald-600 mx-auto" /> : <X size={14} className="text-red-500 mx-auto" />}
                    </td>
                    <td className="py-3 px-2 text-center">
                      {row.Advogado ? <Check size={14} className="text-emerald-600 mx-auto" /> : <X size={14} className="text-red-500 mx-auto" />}
                    </td>
                    <td className="py-3 px-2 text-center">
                      {row.Assistente ? <Check size={14} className="text-emerald-600 mx-auto" /> : <X size={14} className="text-red-500 mx-auto" />}
                    </td>
                    <td className="py-3 px-2 text-center">
                      {row.Estagiário ? <Check size={14} className="text-emerald-600 mx-auto" /> : <X size={14} className="text-red-500 mx-auto" />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-slate-50 p-4 border-t border-slate-100 text-[11px] text-slate-500 flex gap-2 items-start">
            <ShieldAlert size={14} className="text-amber-500 shrink-0 mt-0.5" />
            <p>
              As permissões são estáticas e aplicadas em tempo de execução de acordo com o papel do membro. O Administrador tem poder irrestrito de governança sobre todas as pastas de processos e controle financeiro.
            </p>
          </div>
        </div>

      </div>

      {/* CREATE USER MODAL */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-slate-950/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 max-w-sm w-full">
            <div className="bg-slate-50 px-6 py-4 border-b border-slate-100 flex justify-between items-center">
              <h3 className="font-bold text-slate-900 text-sm">Convidar Novo Operador</h3>
              <button 
                onClick={() => setIsModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-md hover:bg-slate-100 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleCreateUser} className="p-6 space-y-4">
              {formError && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-800 rounded-lg text-xs font-semibold">
                  {formError}
                </div>
              )}

              <div>
                <label className="text-xs font-bold text-slate-500 block mb-1">Nome Completo *</label>
                <input
                  type="text"
                  required
                  placeholder="Dra. Roberta Dias"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 block mb-1">E-mail Corporativo *</label>
                <input
                  type="email"
                  required
                  placeholder="roberta@lexflow.adv.br"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 block mb-1">Cargo / Papel</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as any)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm cursor-pointer"
                >
                  <option value="Administrador">Administrador</option>
                  <option value="Advogado">Advogado</option>
                  <option value="Assistente">Assistente</option>
                  <option value="Estagiário">Estagiário</option>
                </select>
              </div>

              <div className="flex justify-end gap-3 border-t border-slate-100 pt-4 mt-4">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white rounded-lg text-xs font-bold cursor-pointer"
                >
                  {isSubmitting ? 'Salvando...' : 'Salvar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
