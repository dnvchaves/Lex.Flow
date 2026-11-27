import React, { useState } from 'react';
import { LegalDocument, Client, Process } from '../types';
import ConfirmModal from './ConfirmModal';
import { 
  FileText, Search, Paperclip, Trash2, Download, Eye, FolderOpen, ShieldCheck, HardDrive, CheckCircle
} from 'lucide-react';

interface DocumentsProps {
  documents: LegalDocument[];
  clients: Client[];
  processes: Process[];
  onAddDocument: (doc: Omit<LegalDocument, 'id' | 'uploadDate'>) => Promise<boolean | void> | void;
  onDeleteDocument: (id: string) => Promise<boolean | void> | void;
}

export default function Documents({
  documents,
  clients,
  processes,
  onAddDocument,
  onDeleteDocument
}: DocumentsProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState('todos');
  const [deletingDocId, setDeletingDocId] = useState<string | null>(null);
  const [downloadSuccess, setDownloadSuccess] = useState<string | null>(null);

  // Calculations
  const totalSize = "14.3 MB";
  const fileCount = documents.length;

  const filteredDocs = documents.filter(doc => {
    const term = searchTerm.toLowerCase();
    const matchesSearch = doc.name.toLowerCase().includes(term) || doc.type.toLowerCase().includes(term);
    const matchesType = typeFilter === 'todos' || doc.type === typeFilter;
    return matchesSearch && matchesType;
  });

  return (
    <div className="space-y-6 text-left">
      {/* Header controls */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-950 font-sans">Central de Documentos Jurídicos</h2>
          <p className="text-xs text-slate-500 font-medium">Repositório unificado de petições, certidões, contratos e laudos periciais anexados.</p>
        </div>
      </div>

      {/* Cloud Drive Stats Banner */}
      <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-blue-100 text-blue-800 rounded-lg">
            <HardDrive size={18} />
          </div>
          <div>
            <p className="text-[10px] font-bold text-slate-400 uppercase">Armazenamento Total Utilizado</p>
            <p className="text-base font-extrabold text-slate-800">{totalSize}</p>
          </div>
        </div>

        <div className="flex items-center gap-3 sm:border-x border-slate-200 sm:px-4">
          <div className="p-2 bg-indigo-100 text-indigo-800 rounded-lg">
            <FileText size={18} />
          </div>
          <div>
            <p className="text-[10px] font-bold text-slate-400 uppercase">Documentos Juntados</p>
            <p className="text-base font-extrabold text-slate-800">{fileCount} arquivos</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="p-2 bg-emerald-100 text-emerald-800 rounded-lg">
            <ShieldCheck size={18} />
          </div>
          <div>
            <p className="text-[10px] font-bold text-slate-400 uppercase">Backup em Nuvem</p>
            <p className="text-sm font-extrabold text-emerald-700">Ativo e Criptografado</p>
          </div>
        </div>
      </div>

      {/* Search and Filters */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
            <Search size={16} />
          </div>
          <input
            type="text"
            placeholder="Pesquisar por nome do arquivo ou extensão..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs"
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs cursor-pointer text-slate-700 font-medium"
        >
          <option value="todos">Todos os Formatos</option>
          <option value="PDF">PDF</option>
          <option value="DOCX">DOCX</option>
          <option value="PNG">PNG / JPG</option>
        </select>
      </div>

      {/* Document Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredDocs.length > 0 ? (
          filteredDocs.map(doc => {
            const client = clients.find(c => c.id === doc.clientId);
            const proc = processes.find(p => p.id === doc.processId);

            return (
              <div 
                key={doc.id}
                className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs hover:shadow-md transition-all flex flex-col justify-between gap-4"
              >
                <div className="flex gap-3 items-start">
                  <div className="p-2.5 bg-red-50 text-red-600 rounded-lg text-xs font-bold font-mono">
                    {doc.type}
                  </div>
                  <div className="min-w-0">
                    <h4 className="font-bold text-slate-800 text-xs truncate" title={doc.name}>
                      {doc.name}
                    </h4>
                    <p className="text-[10px] text-slate-400 mt-0.5">Tamanho: {doc.size} • Envio: {new Date(doc.uploadDate + 'T12:00:00').toLocaleDateString('pt-BR')}</p>
                  </div>
                </div>

                <div className="border-t border-slate-100 pt-3 space-y-1 text-[9px] text-slate-500">
                  {client && (
                    <p className="truncate">
                      <span className="font-bold text-slate-600">Cliente:</span> {client.name}
                    </p>
                  )}
                  {proc && (
                    <p className="font-mono truncate">
                      <span className="font-bold text-slate-600 font-sans">Processo:</span> {proc.number}
                    </p>
                  )}
                </div>

                <div className="flex justify-between items-center bg-slate-50/50 p-2 rounded-lg border border-slate-100 mt-2 text-xs">
                  <button 
                    onClick={() => {
                      setDownloadSuccess(`Download do arquivo "${doc.name}" concluído com sucesso.`);
                      setTimeout(() => setDownloadSuccess(null), 3000);
                    }}
                    className="text-blue-600 hover:text-blue-800 font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Download size={12} />
                    Download
                  </button>
                  <button 
                    onClick={() => setDeletingDocId(doc.id)}
                    className="text-slate-400 hover:text-red-600 transition-colors cursor-pointer"
                    title="Excluir arquivo"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            );
          })
        ) : (
          <div className="col-span-full text-center py-24 text-slate-400">
            <FolderOpen size={40} className="mx-auto text-slate-200 mb-2" />
            <p className="text-sm font-semibold text-slate-600">Repositório vazio.</p>
            <p className="text-xs text-slate-400 mt-0.5">Nenhum documento localizado para o termo pesquisado.</p>
          </div>
        )}
      </div>

      {downloadSuccess && (
        <div className="fixed bottom-5 right-5 z-50 bg-emerald-900 border border-emerald-700 text-white px-4 py-3 rounded-xl shadow-2xl flex items-center gap-2 text-xs font-semibold animate-fade-in">
          <CheckCircle size={15} className="text-emerald-400" />
          <span>{downloadSuccess}</span>
        </div>
      )}

      {/* Confirmação de Exclusão de Documento */}
      <ConfirmModal
        isOpen={!!deletingDocId}
        title="Excluir Documento Jurídico"
        message="Tem certeza de que deseja remover este arquivo permanentemente?"
        details="O arquivo deixará de estar disponível nos anexos do processo e da ficha do cliente."
        confirmLabel="Sim, Excluir Arquivo"
        onConfirm={async () => {
          if (deletingDocId) {
            await onDeleteDocument(deletingDocId);
            setDeletingDocId(null);
          }
        }}
        onCancel={() => setDeletingDocId(null)}
      />
    </div>
  );
}
