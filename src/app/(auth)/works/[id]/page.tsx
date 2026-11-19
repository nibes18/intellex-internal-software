'use client';

import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { useData } from '@/contexts/DataContext';
import { formatCurrency, formatDate } from '@/lib/utils';
import { WORK_STAGES, getStageIndex, getStageLabel } from '@/constants/stages';
import type { WorkStage } from '@/types';
import {
  ArrowLeft, Phone, Mail, User, Briefcase, IndianRupee,
  Calendar, Clock, CheckCircle2, AlertTriangle, ChevronRight, Plus,
  Globe, ExternalLink, FileText, Edit3, Save, X, History, Check
} from 'lucide-react';
import AddPaymentModal from '@/components/AddPaymentModal';
import { isValidWebsite, getHistoricalBalance } from '@/lib/historical-import';

function isUrlOrDomain(str?: string): boolean {
  return isValidWebsite(str);
}

export default function WorkDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { isOwner } = useAuth();
  const { getWorkById, getPaymentsForWork, alerts, updateWork } = useData();
  const router = useRouter();

  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  const work = getWorkById(id);

  // Edit form state
  const [editDeveloper, setEditDeveloper] = useState('');
  const [editSalesperson, setEditSalesperson] = useState('');
  const [editStage, setEditStage] = useState<WorkStage>('NEW');
  const [editPhone, setEditPhone] = useState('');
  const [editWebsite, setEditWebsite] = useState('');
  const [editNotes, setEditNotes] = useState('');

  useEffect(() => {
    if (work) {
      setEditDeveloper(work.developerName || '');
      setEditSalesperson(work.salespersonName || '');
      setEditStage(work.currentStage || 'NEW');
      setEditPhone(work.clientPhone || '');
      setEditWebsite(work.website || '');
      setEditNotes(work.notes || '');
    }
  }, [work]);

  if (!work) {
    return (
      <div className="flex items-center justify-center h-64">
        <p className="text-ix-text-muted">Work not found</p>
      </div>
    );
  }

  const workAlerts = alerts.filter((a) => a.workId === id && a.status === 'Active');
  const workPayments = getPaymentsForWork(id);
  const stageIdx = getStageIndex(work.currentStage);

  const isWeb = isUrlOrDomain(work.website);
  const webUrl = isWeb && work.website ? (work.website.startsWith('http') ? work.website : `https://${work.website}`) : '';
  const historicalBalance = work.isHistorical ? getHistoricalBalance(work) : null;

  const handleStartEdit = () => {
    setEditDeveloper(work.developerName || '');
    setEditSalesperson(work.salespersonName || '');
    setEditStage(work.currentStage || 'NEW');
    setEditPhone(work.clientPhone || '');
    setEditWebsite(work.website || '');
    setEditNotes(work.notes || '');
    setIsEditing(true);
  };

  const handleSaveEdit = () => {
    let statusLabel = work.statusLabel;
    if (editStage === 'HISTORICAL') statusLabel = 'Historical / Not Set';
    else if (editStage === 'ON_HOLD') statusLabel = 'On Hold';
    else if (editStage === 'DISCONTINUED') statusLabel = 'Discontinued';
    else statusLabel = getStageLabel(editStage);

    updateWork(work.id, {
      developerName: editDeveloper.trim() || 'Unassigned',
      salespersonName: editSalesperson.trim(),
      currentStage: editStage,
      statusLabel,
      clientPhone: editPhone.trim(),
      website: editWebsite.trim(),
      notes: editNotes.trim(),
    });

    setIsEditing(false);
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 3000);
  };

  return (
    <div className="space-y-4 animate-fade-in pb-8">
      {/* Top Navigation & Action Row */}
      <div className="flex items-center justify-between gap-2">
        <button
          onClick={() => router.push('/works')}
          className="flex items-center gap-2 text-ix-text-secondary hover:text-ix-text transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span className="text-sm font-medium">Back to Works</span>
        </button>

        <div className="flex items-center gap-2">
          {saveSuccess && (
            <span className="text-xs text-ix-green flex items-center gap-1 font-semibold animate-fade-in">
              <Check className="w-3.5 h-3.5" /> Changes saved
            </span>
          )}

          {!isEditing ? (
            <button
              onClick={handleStartEdit}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-ix-surface border border-ix-border text-xs font-semibold text-ix-text hover:bg-ix-surface-hover hover:border-ix-border-light transition-colors"
            >
              <Edit3 className="w-3.5 h-3.5 text-ix-text-muted" />
              <span>Edit Details</span>
            </button>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setIsEditing(false)}
                className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-ix-surface border border-ix-border text-xs font-semibold text-ix-text-muted hover:text-ix-text transition-colors"
              >
                <X className="w-3.5 h-3.5" />
                <span>Cancel</span>
              </button>
              <button
                onClick={handleSaveEdit}
                className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-ix-green text-ix-bg text-xs font-semibold hover:bg-ix-green-hover transition-colors shadow-sm"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Header Card */}
      <div className="rounded-2xl border border-ix-border bg-ix-surface p-5">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-mono font-bold text-ix-green">{work.workId}</span>
              {work.isHistorical && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-400 border border-zinc-700 font-medium">
                  Historical Record
                </span>
              )}
              <span className="text-[10px] px-2 py-0.5 rounded-full border font-semibold text-ix-text-secondary bg-ix-bg border-ix-border">
                {work.statusLabel || getStageLabel(work.currentStage)}
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold mt-1.5 truncate text-white">{work.companyName}</h1>
            <p className="text-sm text-ix-text-muted mt-0.5 truncate">{work.projectName}</p>
          </div>

          <div className="relative w-14 h-14 flex-shrink-0">
            <svg className="w-14 h-14 -rotate-90" viewBox="0 0 36 36">
              <circle cx="18" cy="18" r="14" fill="none" stroke="#262626" strokeWidth="3" />
              <circle
                cx="18"
                cy="18"
                r="14"
                fill="none"
                stroke={work.currentStage === 'COMPLETED' ? '#00ff88' : work.currentStage === 'HISTORICAL' ? '#666666' : '#4488ff'}
                strokeWidth="3"
                strokeDasharray={`${work.progress * 0.88} 88`}
                strokeLinecap="round"
              />
            </svg>
            <span className="absolute inset-0 flex items-center justify-center text-sm font-bold">
              {work.progress}%
            </span>
          </div>
        </div>

        {/* Stage Pipeline (for active lifecycle projects) */}
        {work.currentStage !== 'HISTORICAL' && (
          <div className="mt-5 overflow-x-auto no-scrollbar">
            <div className="flex gap-1 min-w-max">
              {WORK_STAGES.filter((s) => !['HISTORICAL', 'ON_HOLD', 'DISCONTINUED'].includes(s.key)).map((stage, i) => {
                const isCompleted = i < stageIdx;
                const isCurrent = i === stageIdx;
                return (
                  <div
                    key={stage.key}
                    className={`flex items-center gap-1 px-2 py-1 rounded text-[9px] font-medium transition-all ${
                      isCompleted
                        ? 'bg-ix-green/20 text-ix-green'
                        : isCurrent
                        ? 'bg-ix-green text-ix-bg'
                        : 'bg-ix-bg text-ix-text-muted'
                    }`}
                  >
                    {isCompleted && <CheckCircle2 className="w-3 h-3" />}
                    {isCurrent && <Clock className="w-3 h-3" />}
                    <span className="whitespace-nowrap">{stage.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Dates */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4 pt-3 border-t border-ix-border/50 text-xs text-ix-text-secondary">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-ix-text-muted" />
            Started: {work.startDate ? formatDate(work.startDate) : 'Historical'}
          </div>
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-ix-text-muted" />
            Deadline: {work.expectedCompletionDate ? formatDate(work.expectedCompletionDate) : 'Not specified'}
          </div>
        </div>
      </div>

      {/* Quick Edit Panel (when isEditing is true) */}
      {isEditing && (
        <div className="rounded-2xl border border-ix-green/30 bg-ix-green-dim/10 p-4 space-y-3 animate-slide-down">
          <div className="flex items-center justify-between pb-2 border-b border-ix-green/20">
            <h3 className="text-xs font-bold uppercase tracking-wider text-ix-green flex items-center gap-1.5">
              <Edit3 className="w-3.5 h-3.5" />
              Edit Work Information
            </h3>
            <span className="text-[11px] text-ix-text-muted">Updates save to Firestore</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block text-ix-text-muted mb-1 font-medium">Developer</label>
              <input
                type="text"
                value={editDeveloper}
                onChange={(e) => setEditDeveloper(e.target.value)}
                placeholder="Assign developer..."
                className="w-full h-9 px-3 rounded-xl bg-ix-surface border border-ix-border text-ix-text focus:border-ix-green focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-ix-text-muted mb-1 font-medium">Lead / Salesperson</label>
              <input
                type="text"
                value={editSalesperson}
                onChange={(e) => setEditSalesperson(e.target.value)}
                placeholder="Lead / Salesperson..."
                className="w-full h-9 px-3 rounded-xl bg-ix-surface border border-ix-border text-ix-text focus:border-ix-green focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-ix-text-muted mb-1 font-medium">Project Status / Stage</label>
              <select
                value={editStage}
                onChange={(e) => setEditStage(e.target.value as WorkStage)}
                className="w-full h-9 px-3 rounded-xl bg-ix-surface border border-ix-border text-ix-text focus:border-ix-green focus:outline-none"
              >
                {WORK_STAGES.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-ix-text-muted mb-1 font-medium">Client Contact</label>
              <input
                type="text"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                placeholder="Client contact number..."
                className="w-full h-9 px-3 rounded-xl bg-ix-surface border border-ix-border text-ix-text focus:border-ix-green focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-ix-text-muted mb-1 font-medium">Website / Web Link</label>
              <input
                type="text"
                value={editWebsite}
                onChange={(e) => setEditWebsite(e.target.value)}
                placeholder="Website link or domain status..."
                className="w-full h-9 px-3 rounded-xl bg-ix-surface border border-ix-border text-ix-text focus:border-ix-green focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-ix-text-muted mb-1 font-medium">Notes</label>
              <input
                type="text"
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                placeholder="Project notes..."
                className="w-full h-9 px-3 rounded-xl bg-ix-surface border border-ix-border text-ix-text focus:border-ix-green focus:outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              onClick={() => setIsEditing(false)}
              className="px-3 py-1.5 rounded-xl bg-ix-surface border border-ix-border text-xs font-medium text-ix-text-muted hover:text-ix-text"
            >
              Cancel
            </button>
            <button
              onClick={handleSaveEdit}
              className="px-4 py-1.5 rounded-xl bg-ix-green text-ix-bg text-xs font-bold hover:bg-ix-green-hover"
            >
              Save Changes
            </button>
          </div>
        </div>
      )}

      {/* 1. PROJECT INFORMATION & TEAM */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Project Information */}
        <div className="rounded-2xl border border-ix-border bg-ix-surface p-4">
          <h2 className="font-semibold mb-3 flex items-center gap-2 text-sm text-ix-text">
            <Briefcase className="w-4 h-4 text-ix-text-muted" />
            Project Information
          </h2>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between items-center">
              <span className="text-ix-text-muted">Work ID</span>
              <span className="font-mono text-xs font-semibold text-ix-green">{work.workId}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-ix-text-muted">Work Name</span>
              <span className="font-medium text-right max-w-[200px] truncate">{work.projectName || work.companyName}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-ix-text-muted">Company</span>
              <span className="text-right max-w-[200px] truncate">{work.companyName}</span>
            </div>
            {work.isHistorical && (
              <>
                <div className="flex justify-between items-center">
                  <span className="text-ix-text-muted">Sheet Date</span>
                  <span>{work.sheetDate || 'Not given'}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-ix-text-muted">Sheet Section</span>
                  <span className="text-right max-w-[200px] truncate">{work.sheetSection || 'Not given'}</span>
                </div>
              </>
            )}
            <div className="flex justify-between items-center">
              <span className="text-ix-text-muted">Package</span>
              <span>{work.projectPackage || 'Standard'}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-ix-text-muted">Status</span>
              <span className="font-semibold text-white">
                {work.statusLabel || getStageLabel(work.currentStage)}
              </span>
            </div>
          </div>
        </div>

        {/* Team: Lead & Developer */}
        <div className="rounded-2xl border border-ix-border bg-ix-surface p-4">
          <h2 className="font-semibold mb-3 flex items-center gap-2 text-sm text-ix-text">
            <User className="w-4 h-4 text-ix-text-muted" />
            Team & Assignment
          </h2>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between items-center">
              <span className="text-ix-text-muted">Lead / Salesperson</span>
              <span className="font-medium text-white">{work.salespersonName || 'Unassigned'}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-ix-text-muted">Developer</span>
              <span className={`font-medium ${work.developerName === 'Unassigned' ? 'text-amber-400' : 'text-white'}`}>
                {work.developerName || 'Unassigned'}
              </span>
            </div>
            {work.developerPayment > 0 && (
              <div className="flex justify-between items-center">
                <span className="text-ix-text-muted">Developer Payout</span>
                <span className="font-medium text-ix-text">{formatCurrency(work.developerPayment)}</span>
              </div>
            )}
            <div className="flex justify-between items-center">
              <span className="text-ix-text-muted">Designer</span>
              <span className={work.sameAsDeveloper ? 'text-ix-text-secondary' : 'text-white font-medium'}>
                {work.sameAsDeveloper ? 'Same as Developer' : work.designerName || 'Unassigned'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 2. CONTACT INFORMATION */}
      <div className="rounded-2xl border border-ix-border bg-ix-surface p-4">
        <h2 className="font-semibold mb-3 flex items-center gap-2 text-sm text-ix-text">
          <Phone className="w-4 h-4 text-ix-text-muted" />
          Client & Contact Details
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-ix-text-muted">Client Name</span>
              <span className="font-medium">{work.clientName || work.companyName}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-ix-text-muted">Client Contact</span>
              {work.clientPhone ? (
                <a
                  href={`tel:${work.clientPhone}`}
                  className="text-ix-green hover:underline flex items-center gap-1 font-medium font-mono text-xs"
                >
                  <Phone className="w-3 h-3" />
                  {work.clientPhone}
                </a>
              ) : (
                <span className="text-ix-text-muted italic">Not provided</span>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-ix-text-muted">Website / Link</span>
              {work.website ? (
                isWeb ? (
                  <a
                    href={webUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-ix-green hover:underline flex items-center gap-1 font-medium truncate max-w-[200px]"
                  >
                    <Globe className="w-3.5 h-3.5 flex-shrink-0" />
                    <span className="truncate">{work.website.replace(/^https?:\/\//, '')}</span>
                    <ExternalLink className="w-3 h-3 flex-shrink-0 opacity-70" />
                  </a>
                ) : (
                  <span className="text-amber-400 bg-amber-400/10 px-2 py-0.5 rounded text-xs border border-amber-400/20">
                    {work.website}
                  </span>
                )
              ) : (
                <span className="text-ix-text-muted italic">Not provided</span>
              )}
            </div>

            {work.clientEmail && (
              <div className="flex justify-between items-center">
                <span className="text-ix-text-muted">Email</span>
                <a href={`mailto:${work.clientEmail}`} className="text-ix-green hover:underline flex items-center gap-1 truncate max-w-[180px]">
                  <Mail className="w-3 h-3" />
                  <span className="truncate">{work.clientEmail}</span>
                </a>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3a. HISTORICAL PAYMENT — OWNER ONLY, read-only source values (no transactions are created) */}
      {isOwner && work.isHistorical && (
        <div className="rounded-2xl border border-ix-border bg-ix-surface p-4">
          <h2 className="font-semibold mb-3 flex items-center gap-2 text-sm text-ix-text">
            <IndianRupee className="w-4 h-4 text-ix-text-muted" />
            Payment Information (Historical)
          </h2>
          <div className="p-3 rounded-xl bg-ix-bg mb-3">
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-ix-text-muted">Total Budget</span>
                <span className="font-semibold">{work.totalBudget > 0 ? formatCurrency(work.totalBudget) : 'Not given'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-ix-text-muted">Advance</span>
                <span className="text-ix-green font-medium">
                  {work.advanceReceived > 0 ? formatCurrency(work.advanceReceived) : 'Not given'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-ix-text-muted">Payment Status</span>
                <span className="font-medium">{work.paymentStatusText || 'Not given'}</span>
              </div>
              <div className="flex justify-between pt-1 border-t border-ix-border">
                <span className="text-ix-text-muted">Balance</span>
                <span className="font-semibold">
                  {historicalBalance === null ? 'Unknown' : formatCurrency(historicalBalance)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-ix-text-muted">Developer Cost</span>
                <span>{work.developerCost ? formatCurrency(work.developerCost) : 'Not given'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-ix-text-muted">Unlabeled Amount (column G)</span>
                <span>{work.unlabeledAmount ? formatCurrency(work.unlabeledAmount) : 'Not given'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-ix-text-muted">Payment Date</span>
                <span>Unknown / Historical</span>
              </div>
            </div>
          </div>
          <div className="p-3 rounded-xl bg-ix-bg">
            <p className="text-[10px] text-ix-text-muted uppercase tracking-wider mb-1">
              Historical Payout Entries (read-only text)
            </p>
            <p className="text-xs text-ix-text-secondary whitespace-pre-wrap">
              {work.historicalPayoutEntries || 'None recorded'}
            </p>
          </div>
        </div>
      )}

      {/* 3. PAYMENT & FINANCE — OWNER ONLY */}
      {isOwner && !work.isHistorical && (
        <div className="rounded-2xl border border-ix-border bg-ix-surface p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-semibold flex items-center gap-2 text-sm text-ix-text">
              <IndianRupee className="w-4 h-4 text-ix-text-muted" />
              Payment Information
            </h2>
            <button
              onClick={() => setPaymentModalOpen(true)}
              className="flex items-center gap-1 px-3 py-1 rounded-xl bg-ix-green text-ix-bg text-xs font-bold hover:bg-ix-green-hover transition-colors shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              Record Payment
            </button>
          </div>

          {/* Historical Payment Banner if present */}
          {work.paymentInfo && (
            <div className="p-3 rounded-xl bg-ix-bg border border-ix-border mb-3 flex items-center justify-between">
              <div>
                <p className="text-[10px] text-ix-text-muted uppercase tracking-wider">Historical Payment Status</p>
                <p className="text-sm font-bold text-ix-green mt-0.5">{work.paymentInfo}</p>
              </div>
              <span className="text-xs text-ix-text-muted">Date: Historical / Unknown</span>
            </div>
          )}

          {/* Client Side Breakdown */}
          <div className="p-3 rounded-xl bg-ix-bg mb-3">
            <p className="text-[10px] text-ix-text-muted uppercase tracking-wider mb-2">Project Balances</p>
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-ix-text-muted">Total Budget / Value</span>
                <span className="font-semibold">{formatCurrency(work.totalBudget)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-ix-text-muted">Advance Collected</span>
                <span className="text-ix-green font-medium">{formatCurrency(work.advanceReceived)}</span>
              </div>
              {work.secondPayment > 0 && (
                <div className="flex justify-between">
                  <span className="text-ix-text-muted">Second Payment</span>
                  <span className="text-ix-green font-medium">{formatCurrency(work.secondPayment)}</span>
                </div>
              )}
              {work.finalPayment > 0 && (
                <div className="flex justify-between">
                  <span className="text-ix-text-muted">Final Payment</span>
                  <span className="text-ix-green font-medium">{formatCurrency(work.finalPayment)}</span>
                </div>
              )}
              <div className="flex justify-between pt-1 border-t border-ix-border">
                <span className="text-ix-text-muted">Pending Balance</span>
                <span className={`font-semibold ${work.remainingPayment > 0 ? 'text-amber-400' : 'text-ix-green'}`}>
                  {formatCurrency(work.remainingPayment)}
                </span>
              </div>
            </div>
          </div>

          {/* Recorded Payments History */}
          {workPayments.length > 0 && (
            <div className="p-3 rounded-xl bg-ix-bg mb-3">
              <p className="text-[10px] text-ix-text-muted uppercase tracking-wider mb-2">
                Recorded Transactions ({workPayments.length})
              </p>
              <div className="space-y-1.5">
                {workPayments.map((p) => (
                  <div key={p.id} className="flex justify-between items-center text-xs">
                    <span className="text-ix-text-secondary">
                      {p.type} ({formatDate(p.date)})
                    </span>
                    <span className="font-semibold text-ix-green">+{formatCurrency(p.amount)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Expenses */}
          <div className="p-3 rounded-xl bg-ix-bg mb-3 text-sm">
            <p className="text-[10px] text-ix-text-muted uppercase tracking-wider mb-2">Expenses</p>
            <div className="space-y-1.5">
              <div className="flex justify-between">
                <span className="text-ix-text-muted">Developer Cost</span>
                <span>{formatCurrency(work.developerPayment)}</span>
              </div>
              {work.designerPayment > 0 && (
                <div className="flex justify-between">
                  <span className="text-ix-text-muted">Designer Cost</span>
                  <span>{formatCurrency(work.designerPayment)}</span>
                </div>
              )}
              {work.domainCost > 0 && (
                <div className="flex justify-between">
                  <span className="text-ix-text-muted">Domain</span>
                  <span>{formatCurrency(work.domainCost)}</span>
                </div>
              )}
              {work.hostingCost > 0 && (
                <div className="flex justify-between">
                  <span className="text-ix-text-muted">Hosting</span>
                  <span>{formatCurrency(work.hostingCost)}</span>
                </div>
              )}
              {work.otherExpenses > 0 && (
                <div className="flex justify-between">
                  <span className="text-ix-text-muted">Other Expenses</span>
                  <span>{formatCurrency(work.otherExpenses)}</span>
                </div>
              )}
            </div>
          </div>

          {/* Profit */}
          <div className="p-3 rounded-xl bg-emerald-400/5 border border-emerald-400/10 flex justify-between items-center text-sm">
            <span className="text-ix-text-muted">Estimated Margin / Profit</span>
            <span className="text-base font-bold text-emerald-400">
              {formatCurrency(work.estimatedProfit)}
            </span>
          </div>
        </div>
      )}

      {/* 4. NOTES */}
      <div className="rounded-2xl border border-ix-border bg-ix-surface p-4">
        <h2 className="font-semibold mb-2 flex items-center gap-2 text-sm text-ix-text">
          <FileText className="w-4 h-4 text-ix-text-muted" />
          Project Notes
        </h2>
        {work.historicalNotes && (
          <div className="mb-3">
            <p className="text-[10px] text-ix-text-muted uppercase tracking-wider mb-1">Historical note (from source)</p>
            <div className="p-3 rounded-xl bg-ix-bg border border-ix-border text-xs sm:text-sm text-ix-text-secondary whitespace-pre-wrap">
              {work.historicalNotes}
            </div>
          </div>
        )}
        {work.notes ? (
          <div className="p-3 rounded-xl bg-ix-bg border border-ix-border text-xs sm:text-sm text-ix-text-secondary whitespace-pre-wrap">
            {work.notes}
          </div>
        ) : (
          !work.historicalNotes && <p className="text-xs text-ix-text-muted italic">No notes recorded for this work.</p>
        )}
      </div>

      {/* 5. HISTORY & AUDIT */}
      <div className="rounded-2xl border border-ix-border bg-ix-surface p-4">
        <h2 className="font-semibold mb-3 flex items-center gap-2 text-sm text-ix-text">
          <History className="w-4 h-4 text-ix-text-muted" />
          Audit & Record History
        </h2>
        <div className="space-y-1.5 text-xs text-ix-text-muted">
          <div className="flex justify-between">
            <span>Record Origin</span>
            <span className="text-ix-text font-medium">{work.source || (work.isHistorical ? 'Historical Import' : 'AdminLink Standard')}</span>
          </div>
          <div className="flex justify-between">
            <span>Created By</span>
            <span className="text-ix-text font-medium">{work.createdBy || 'Historical Record'}</span>
          </div>
          <div className="flex justify-between">
            <span>Initial Date</span>
            <span>{work.startDate ? formatDate(work.startDate) : 'Historical'}</span>
          </div>
          {work.updatedAt && (
            <div className="flex justify-between">
              <span>Last Modified</span>
              <span>{formatDate(work.updatedAt)}</span>
            </div>
          )}
        </div>
      </div>

      {/* Alerts if any */}
      {workAlerts.length > 0 && (
        <div className="rounded-2xl border border-ix-border bg-ix-surface p-4">
          <h2 className="font-semibold mb-3 flex items-center gap-2 text-sm text-amber-400">
            <AlertTriangle className="w-4 h-4" />
            Active Alerts ({workAlerts.length})
          </h2>
          <div className="space-y-2">
            {workAlerts.map((alert) => (
              <div key={alert.id} className="flex items-start gap-3 p-2.5 rounded-xl bg-ix-bg border border-ix-border text-xs">
                <div className={`mt-1 w-2 h-2 rounded-full flex-shrink-0 ${
                  alert.priority === 'Critical' ? 'bg-ix-danger' :
                  alert.priority === 'High' ? 'bg-orange-400' :
                  'bg-amber-400'
                }`} />
                <div>
                  <p className="font-semibold text-ix-text">{alert.title}</p>
                  <p className="text-ix-text-muted mt-0.5">{alert.description}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Record Payment Modal */}
      <AddPaymentModal
        isOpen={paymentModalOpen}
        onClose={() => setPaymentModalOpen(false)}
        defaultWorkId={id}
      />
    </div>
  );
}
