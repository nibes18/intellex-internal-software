'use client';

import { useState, useMemo } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { useData } from '@/contexts/DataContext';
import { formatCurrency, formatDate } from '@/lib/utils';
import { getStageLabel, WORK_STAGES } from '@/constants/stages';
import { isValidWebsite, splitLeadNames, getHistoricalBalance } from '@/lib/historical-import';
import {
  Search, Plus, ChevronRight, Filter, X, Building2,
  Phone, User, Calendar, IndianRupee, ArrowUpDown, Check,
  Globe, ExternalLink, FileText
} from 'lucide-react';

function isUrlOrDomain(str?: string): boolean {
  return isValidWebsite(str);
}

// "March (from other dates...)" -> "March"
function sheetSectionOf(section?: string): string {
  return (section || '').replace(/\s*\(.*\)\s*$/, '').trim();
}

export default function WorksPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isOwner } = useAuth();
  const { works } = useData();

  const initialFilter = searchParams.get('filter') || 'all';

  // State
  const [searchQuery, setSearchQuery] = useState('');
  const [stageFilter, setStageFilter] = useState(initialFilter);
  const [selectedClient, setSelectedClient] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [selectedDeveloper, setSelectedDeveloper] = useState('');
  const [selectedSalesperson, setSelectedSalesperson] = useState('');
  const [recordTypeFilter, setRecordTypeFilter] = useState<'all' | 'current' | 'historical'>('all');
  const [selectedSheetSection, setSelectedSheetSection] = useState('');
  const [websiteFilter, setWebsiteFilter] = useState<'all' | 'has_website' | 'has_contact' | 'no_website'>('all');
  const [sortBy, setSortBy] = useState<'updated' | 'id_asc' | 'id_desc' | 'deadline' | 'budget' | 'pending' | 'progress'>('updated');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  // Extract unique clients with project count
  const clientOptions = useMemo(() => {
    const map = new Map<string, { name: string; company: string; phone: string; count: number }>();
    works.forEach((w) => {
      const key = w.clientName || w.companyName;
      if (!key) return;
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, {
          name: w.clientName,
          company: w.companyName,
          phone: w.clientPhone,
          count: 1,
        });
      }
    });
    return Array.from(map.entries()).map(([key, val]) => ({
      key,
      ...val,
    })).sort((a, b) => b.count - a.count);
  }, [works]);

  // Extract unique developers
  const developerOptions = useMemo(() => {
    const set = new Set<string>();
    works.forEach((w) => {
      if (w.developerName) set.add(w.developerName);
    });
    return Array.from(set).sort();
  }, [works]);

  // Distinct individual lead names (case-insensitive: "RAHUL" and "Rahul" are one person)
  const salespersonOptions = useMemo(() => {
    const byKey = new Map<string, string>();
    works.forEach((w) => {
      splitLeadNames(w.salespersonName).forEach((name) => {
        const key = name.toLowerCase();
        if (!byKey.has(key)) byKey.set(key, name);
      });
    });
    return Array.from(byKey.values()).sort((a, b) => a.localeCompare(b));
  }, [works]);

  // Distinct sheet sections for historical works
  const sheetSectionOptions = useMemo(() => {
    const set = new Set<string>();
    works.forEach((w) => {
      const s = sheetSectionOf(w.sheetSection);
      if (s) set.add(s);
    });
    return Array.from(set);
  }, [works]);

  // Filter & Search Logic
  const filtered = useMemo(() => {
    let result = [...works];

    // Universal Text Search
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const phoneDigitsOnly = q.replace(/\D/g, '');

      result = result.filter((w) => {
        const wPhoneDigits = (w.clientPhone || '').replace(/\D/g, '');
        const phoneMatch = phoneDigitsOnly.length >= 3 && wPhoneDigits.includes(phoneDigitsOnly);

        return (
          w.workId.toLowerCase().includes(q) ||
          w.projectName.toLowerCase().includes(q) ||
          w.clientName.toLowerCase().includes(q) ||
          w.companyName.toLowerCase().includes(q) ||
          w.developerName.toLowerCase().includes(q) ||
          (w.salespersonName && w.salespersonName.toLowerCase().includes(q)) ||
          (w.website && w.website.toLowerCase().includes(q)) ||
          (w.notes && w.notes.toLowerCase().includes(q)) ||
          (w.historicalNotes && w.historicalNotes.toLowerCase().includes(q)) ||
          (w.paymentInfo && w.paymentInfo.toLowerCase().includes(q)) ||
          (w.historicalPayoutEntries && w.historicalPayoutEntries.toLowerCase().includes(q)) ||
          (w.paymentStatusText && w.paymentStatusText.toLowerCase().includes(q)) ||
          (w.sheetSection && w.sheetSection.toLowerCase().includes(q)) ||
          (w.statusLabel && w.statusLabel.toLowerCase().includes(q)) ||
          phoneMatch
        );
      });
    }

    // Client filter
    if (selectedClient) {
      result = result.filter(
        (w) => w.clientName === selectedClient || w.companyName === selectedClient
      );
    }

    // Developer filter
    if (selectedDeveloper) {
      result = result.filter((w) => w.developerName === selectedDeveloper);
    }

    // Lead filter: case-insensitive, matches when the lead is one of several names on a work
    if (selectedSalesperson) {
      const target = selectedSalesperson.toLowerCase();
      result = result.filter((w) =>
        splitLeadNames(w.salespersonName).some((name) => name.toLowerCase() === target)
      );
    }

    // Sheet section filter (historical records)
    if (selectedSheetSection) {
      result = result.filter((w) => sheetSectionOf(w.sheetSection) === selectedSheetSection);
    }

    // Record Type Filter (Historical vs Current)
    if (recordTypeFilter === 'historical') {
      result = result.filter((w) => w.isHistorical);
    } else if (recordTypeFilter === 'current') {
      result = result.filter((w) => !w.isHistorical);
    }

    // Website / Contact Filter
    if (websiteFilter === 'has_website') {
      result = result.filter((w) => Boolean(w.website && isUrlOrDomain(w.website)));
    } else if (websiteFilter === 'has_contact') {
      result = result.filter((w) => Boolean(w.clientPhone));
    } else if (websiteFilter === 'no_website') {
      result = result.filter((w) => !w.website || !isUrlOrDomain(w.website));
    }

    // Stage Filter
    if (stageFilter === 'ongoing') {
      result = result.filter((w) => w.currentStage !== 'COMPLETED' && w.currentStage !== 'HISTORICAL' && w.currentStage !== 'DISCONTINUED');
    } else if (stageFilter === 'completed') {
      result = result.filter((w) => w.currentStage === 'COMPLETED');
    } else if (stageFilter === 'historical') {
      result = result.filter((w) => w.isHistorical || w.currentStage === 'HISTORICAL');
    } else if (stageFilter === 'on_hold') {
      result = result.filter((w) => w.currentStage === 'ON_HOLD');
    } else if (stageFilter === 'discontinued') {
      result = result.filter((w) => w.currentStage === 'DISCONTINUED');
    } else if (stageFilter === 'design') {
      result = result.filter((w) => ['DESIGN', 'DESIGN_QC'].includes(w.currentStage));
    } else if (stageFilter === 'development') {
      result = result.filter((w) => ['DEVELOPMENT', 'DEVELOPMENT_QC'].includes(w.currentStage));
    } else if (stageFilter === 'pending-payment') {
      result = result.filter((w) => w.remainingPayment > 0);
    } else if (stageFilter === 'new') {
      result = result.filter((w) => w.currentStage === 'NEW');
    } else if (stageFilter !== 'all') {
      result = result.filter((w) => w.currentStage === stageFilter);
    }

    // Payment Filter
    if (paymentFilter === 'pending') {
      result = result.filter((w) => w.remainingPayment > 0);
    } else if (paymentFilter === 'paid') {
      // Historical records count as Paid only when the source says "Paid"; amounts alone never imply it.
      result = result.filter(
        (w) =>
          w.paymentInfo === 'Paid' ||
          w.paymentStatusText === 'Paid' ||
          (!w.isHistorical && w.totalBudget > 0 && w.remainingPayment === 0)
      );
    } else if (paymentFilter === 'advance_only') {
      result = result.filter((w) => w.advanceReceived > 0 && w.secondPayment === 0 && w.finalPayment === 0);
    } else if (paymentFilter === 'no_info') {
      result = result.filter(
        (w) => !w.advanceReceived && !w.paymentInfo && !w.paymentStatusText && w.secondPayment === 0 && w.finalPayment === 0
      );
    } else if (paymentFilter === 'has_payment') {
      result = result.filter((w) => Boolean(w.paymentInfo || w.advanceReceived > 0));
    }

    // Sort Logic
    result.sort((a, b) => {
      if (sortBy === 'id_asc') {
        return a.workId.localeCompare(b.workId);
      }
      if (sortBy === 'id_desc') {
        return b.workId.localeCompare(a.workId);
      }
      if (sortBy === 'deadline') {
        const dateA = a.expectedCompletionDate ? new Date(a.expectedCompletionDate).getTime() : Infinity;
        const dateB = b.expectedCompletionDate ? new Date(b.expectedCompletionDate).getTime() : Infinity;
        return dateA - dateB;
      }
      if (sortBy === 'budget') {
        return b.totalBudget - a.totalBudget;
      }
      if (sortBy === 'pending') {
        return b.remainingPayment - a.remainingPayment;
      }
      if (sortBy === 'progress') {
        return b.progress - a.progress;
      }
      // default: updated / recency, fallback to workId
      const timeA = new Date(a.updatedAt || a.createdAt || 0).getTime();
      const timeB = new Date(b.updatedAt || b.createdAt || 0).getTime();
      if (timeB !== timeA) return timeB - timeA;
      return a.workId.localeCompare(b.workId);
    });

    return result;
  }, [
    works,
    searchQuery,
    selectedClient,
    selectedDeveloper,
    selectedSalesperson,
    selectedSheetSection,
    recordTypeFilter,
    websiteFilter,
    stageFilter,
    paymentFilter,
    sortBy,
  ]);

  const hasActiveFilters =
    searchQuery ||
    selectedClient ||
    stageFilter !== 'all' ||
    paymentFilter !== 'all' ||
    selectedDeveloper ||
    selectedSalesperson ||
    selectedSheetSection ||
    recordTypeFilter !== 'all' ||
    websiteFilter !== 'all' ||
    sortBy !== 'updated';

  const resetAllFilters = () => {
    setSearchQuery('');
    setStageFilter('all');
    setSelectedClient('');
    setPaymentFilter('all');
    setSelectedDeveloper('');
    setSelectedSalesperson('');
    setSelectedSheetSection('');
    setRecordTypeFilter('all');
    setWebsiteFilter('all');
    setSortBy('updated');
  };

  const stageColor = (stage: string) => {
    if (stage === 'COMPLETED') return 'text-ix-green bg-ix-green-dim border-ix-green/20';
    if (['DESIGN', 'DESIGN_QC'].includes(stage)) return 'text-purple-400 bg-purple-400/10 border-purple-400/20';
    if (['DEVELOPMENT', 'DEVELOPMENT_QC'].includes(stage)) return 'text-blue-400 bg-blue-400/10 border-blue-400/20';
    if (stage === 'NEW') return 'text-ix-text-muted bg-ix-surface border-ix-border';
    if (['DEPLOYMENT', 'ONE_MONTH_SUPPORT'].includes(stage)) return 'text-emerald-400 bg-emerald-400/10 border-emerald-400/20';
    if (stage === 'ON_HOLD') return 'text-amber-400 bg-amber-400/10 border-amber-400/20';
    if (stage === 'DISCONTINUED') return 'text-rose-400 bg-rose-400/10 border-rose-400/20';
    if (stage === 'HISTORICAL') return 'text-zinc-400 bg-zinc-800/60 border-zinc-700/50';
    return 'text-amber-400 bg-amber-400/10 border-amber-400/20';
  };

  // Totals for the current filter/search result only
  const totalFilteredBudget = filtered.reduce((s, w) => s + (w.totalBudget || 0), 0);
  const totalFilteredAdvance = filtered.reduce((s, w) => s + (w.advanceReceived || 0), 0);
  const totalFilteredPending = filtered.reduce((s, w) => s + (w.remainingPayment || 0), 0);

  return (
    <div className="space-y-4 animate-fade-in pb-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Works & Projects</h1>
          <p className="text-xs sm:text-sm text-ix-text-muted">
            Showing {filtered.length} of {works.length} works • Total Budget:{' '}
            <span className="text-ix-text font-semibold">{formatCurrency(totalFilteredBudget)}</span>
            {' '}• Advance:{' '}
            <span className="text-ix-green font-semibold">{formatCurrency(totalFilteredAdvance)}</span>
            {totalFilteredPending > 0 && (
              <span className="text-amber-400 ml-1 font-semibold">
                ({formatCurrency(totalFilteredPending)} pending)
              </span>
            )}
          </p>
        </div>
        <button
          onClick={() => router.push('/works/new')}
          className="flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-ix-green text-ix-bg font-semibold text-sm hover:bg-ix-green-hover transition-colors active:scale-[0.98] shadow-lg shadow-ix-green/10"
        >
          <Plus className="w-4 h-4" />
          <span>New Work</span>
        </button>
      </div>

      {/* Main Search & Client Selector Bar */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
        {/* Universal Search Input */}
        <div className="relative md:col-span-7">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ix-text-muted" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search work name, ID, client name, phone number, dev..."
            className="w-full h-11 pl-10 pr-10 rounded-xl bg-ix-surface border border-ix-border text-sm text-ix-text placeholder:text-ix-text-muted focus:border-ix-green focus:outline-none transition-colors"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-ix-text-muted hover:text-ix-text"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Client Selector Dropdown */}
        <div className="relative md:col-span-5">
          <select
            value={selectedClient}
            onChange={(e) => setSelectedClient(e.target.value)}
            className="w-full h-11 pl-9 pr-8 rounded-xl bg-ix-surface border border-ix-border text-sm text-ix-text focus:border-ix-green focus:outline-none transition-colors appearance-none font-medium"
          >
            <option value="">All Clients ({clientOptions.length})</option>
            {clientOptions.map((c) => (
              <option key={c.key} value={c.key}>
                {c.company ? `${c.company} (${c.name})` : c.name} — {c.count} {c.count === 1 ? 'work' : 'works'}
              </option>
            ))}
          </select>
          <Building2 className="w-4 h-4 text-ix-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          {selectedClient && (
            <button
              onClick={() => setSelectedClient('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-ix-text-muted hover:text-ix-text"
              title="Clear client filter"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Quick Stage Filter Chips */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1 flex-1">
          {[
            { label: 'All Works', value: 'all' },
            { label: 'Historical', value: 'historical' },
            { label: 'Ongoing', value: 'ongoing' },
            { label: 'Pending Payment', value: 'pending-payment' },
            { label: 'Development', value: 'development' },
            { label: 'Design', value: 'design' },
            { label: 'Completed', value: 'completed' },
            { label: 'On Hold', value: 'on_hold' },
            { label: 'Discontinued', value: 'discontinued' },
            { label: 'New', value: 'new' },
          ].map((f) => (
            <button
              key={f.value}
              onClick={() => setStageFilter(f.value)}
              className={`flex-shrink-0 px-3 py-1.5 rounded-xl text-xs font-medium transition-all ${
                stageFilter === f.value
                  ? 'bg-ix-green text-ix-bg font-semibold shadow-sm'
                  : 'bg-ix-surface border border-ix-border text-ix-text-secondary hover:text-ix-text hover:bg-ix-surface-hover'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <button
          onClick={() => setShowAdvancedFilters(!showAdvancedFilters)}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors flex-shrink-0 ${
            showAdvancedFilters || paymentFilter !== 'all' || selectedDeveloper || selectedSalesperson || recordTypeFilter !== 'all' || websiteFilter !== 'all' || sortBy !== 'updated'
              ? 'bg-ix-green-dim border-ix-green/30 text-ix-green'
              : 'bg-ix-surface border-ix-border text-ix-text-secondary hover:text-ix-text'
          }`}
        >
          <Filter className="w-3.5 h-3.5" />
          <span>Filter & Sort</span>
        </button>
      </div>

      {/* Advanced Filter Panel */}
      {showAdvancedFilters && (
        <div className="p-4 rounded-2xl bg-ix-surface border border-ix-border space-y-3 animate-slide-down">
          <div className="flex items-center justify-between pb-2 border-b border-ix-border/60">
            <span className="text-xs font-bold uppercase tracking-wider text-ix-text-muted">
              Advanced Filters & Sorting
            </span>
            {hasActiveFilters && (
              <button
                onClick={resetAllFilters}
                className="text-xs text-ix-danger hover:underline flex items-center gap-1"
              >
                <X className="w-3.5 h-3.5" />
                Reset all filters
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {/* Record Source */}
            <div>
              <label className="block text-xs text-ix-text-muted mb-1">Record Type</label>
              <select
                value={recordTypeFilter}
                onChange={(e) => setRecordTypeFilter(e.target.value as any)}
                className="w-full h-9 px-3 rounded-xl bg-ix-bg border border-ix-border text-xs focus:border-ix-green focus:outline-none"
              >
                <option value="all">All Records (Current & Historical)</option>
                <option value="historical">Historical Imports Only</option>
                <option value="current">Current Works Only</option>
              </select>
            </div>

            {/* Website & Contact Filter */}
            <div>
              <label className="block text-xs text-ix-text-muted mb-1">Website & Contact</label>
              <select
                value={websiteFilter}
                onChange={(e) => setWebsiteFilter(e.target.value as any)}
                className="w-full h-9 px-3 rounded-xl bg-ix-bg border border-ix-border text-xs focus:border-ix-green focus:outline-none"
              >
                <option value="all">All (With or without web/contact)</option>
                <option value="has_website">Has Web Link</option>
                <option value="has_contact">Has Contact Number</option>
                <option value="no_website">No Web Link</option>
              </select>
            </div>

            {/* Payment Status */}
            <div>
              <label className="block text-xs text-ix-text-muted mb-1">Payment Status</label>
              <select
                value={paymentFilter}
                onChange={(e) => setPaymentFilter(e.target.value)}
                className="w-full h-9 px-3 rounded-xl bg-ix-bg border border-ix-border text-xs focus:border-ix-green focus:outline-none"
              >
                <option value="all">All Payment Statuses</option>
                <option value="pending">Pending Remaining Balance</option>
                <option value="paid">Fully Settled / Paid</option>
                <option value="advance_only">Advance Received</option>
                <option value="no_info">No Payment Info</option>
                <option value="has_payment">Has Recorded Payment</option>
              </select>
            </div>

            {/* Developer Filter */}
            <div>
              <label className="block text-xs text-ix-text-muted mb-1">Developer</label>
              <select
                value={selectedDeveloper}
                onChange={(e) => setSelectedDeveloper(e.target.value)}
                className="w-full h-9 px-3 rounded-xl bg-ix-bg border border-ix-border text-xs focus:border-ix-green focus:outline-none"
              >
                <option value="">All Developers ({developerOptions.length})</option>
                {developerOptions.map((dev) => (
                  <option key={dev} value={dev}>
                    {dev}
                  </option>
                ))}
              </select>
            </div>

            {/* Salesperson Filter */}
            <div>
              <label className="block text-xs text-ix-text-muted mb-1">Lead / Salesperson</label>
              <select
                value={selectedSalesperson}
                onChange={(e) => setSelectedSalesperson(e.target.value)}
                className="w-full h-9 px-3 rounded-xl bg-ix-bg border border-ix-border text-xs focus:border-ix-green focus:outline-none"
              >
                <option value="">All Leads ({salespersonOptions.length})</option>
                {salespersonOptions.map((sp) => (
                  <option key={sp} value={sp}>
                    {sp}
                  </option>
                ))}
              </select>
            </div>

            {/* Sheet Section (historical records) */}
            <div>
              <label className="block text-xs text-ix-text-muted mb-1">Sheet Section</label>
              <select
                value={selectedSheetSection}
                onChange={(e) => setSelectedSheetSection(e.target.value)}
                className="w-full h-9 px-3 rounded-xl bg-ix-bg border border-ix-border text-xs focus:border-ix-green focus:outline-none"
              >
                <option value="">All Sections</option>
                {sheetSectionOptions.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            {/* Sort By */}
            <div>
              <label className="block text-xs text-ix-text-muted mb-1">Sort Order</label>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="w-full h-9 px-3 rounded-xl bg-ix-bg border border-ix-border text-xs focus:border-ix-green focus:outline-none"
              >
                <option value="updated">Default / Recency</option>
                <option value="id_asc">Work ID (WRK-0001 → WRK-0205)</option>
                <option value="id_desc">Work ID (WRK-0205 → WRK-0001)</option>
                <option value="deadline">Earliest Deadline</option>
                <option value="budget">Highest Budget</option>
                <option value="pending">Highest Pending Balance</option>
                <option value="progress">Highest Progress</option>
              </select>
            </div>
          </div>
        </div>
      )}

      {/* Active Filter Pills */}
      {hasActiveFilters && (
        <div className="flex items-center gap-1.5 flex-wrap text-xs pt-0.5">
          <span className="text-ix-text-muted text-[11px]">Active Filters:</span>
          {searchQuery && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-ix-surface border border-ix-border text-ix-text">
              Query: &ldquo;{searchQuery}&rdquo;
              <X className="w-3 h-3 cursor-pointer hover:text-ix-danger" onClick={() => setSearchQuery('')} />
            </span>
          )}
          {selectedClient && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-ix-surface border border-ix-border text-ix-text">
              Client: {selectedClient}
              <X className="w-3 h-3 cursor-pointer hover:text-ix-danger" onClick={() => setSelectedClient('')} />
            </span>
          )}
          {stageFilter !== 'all' && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-ix-surface border border-ix-border text-ix-text">
              Stage: {stageFilter}
              <X className="w-3 h-3 cursor-pointer hover:text-ix-danger" onClick={() => setStageFilter('all')} />
            </span>
          )}
          {recordTypeFilter !== 'all' && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-ix-surface border border-ix-border text-ix-text">
              Type: {recordTypeFilter}
              <X className="w-3 h-3 cursor-pointer hover:text-ix-danger" onClick={() => setRecordTypeFilter('all')} />
            </span>
          )}
          {websiteFilter !== 'all' && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-ix-surface border border-ix-border text-ix-text">
              Web: {websiteFilter}
              <X className="w-3 h-3 cursor-pointer hover:text-ix-danger" onClick={() => setWebsiteFilter('all')} />
            </span>
          )}
          {paymentFilter !== 'all' && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-ix-surface border border-ix-border text-ix-text">
              Payment: {paymentFilter}
              <X className="w-3 h-3 cursor-pointer hover:text-ix-danger" onClick={() => setPaymentFilter('all')} />
            </span>
          )}
          {selectedDeveloper && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-ix-surface border border-ix-border text-ix-text">
              Dev: {selectedDeveloper}
              <X className="w-3 h-3 cursor-pointer hover:text-ix-danger" onClick={() => setSelectedDeveloper('')} />
            </span>
          )}
          {selectedSalesperson && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-ix-surface border border-ix-border text-ix-text">
              Lead: {selectedSalesperson}
              <X className="w-3 h-3 cursor-pointer hover:text-ix-danger" onClick={() => setSelectedSalesperson('')} />
            </span>
          )}
          {selectedSheetSection && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-ix-surface border border-ix-border text-ix-text">
              Sheet: {selectedSheetSection}
              <X className="w-3 h-3 cursor-pointer hover:text-ix-danger" onClick={() => setSelectedSheetSection('')} />
            </span>
          )}
          <button
            onClick={resetAllFilters}
            className="text-[11px] text-ix-green hover:underline ml-1 font-semibold"
          >
            Clear all
          </button>
        </div>
      )}

      {/* Work Cards List */}
      <div className="space-y-2.5 stagger-children">
        {filtered.map((work) => {
          const isWeb = isUrlOrDomain(work.website);
          const webUrl = isWeb && work.website ? (work.website.startsWith('http') ? work.website : `https://${work.website}`) : '';

          return (
            <div
              key={work.id}
              onClick={() => router.push(`/works/${work.id}`)}
              className="w-full rounded-2xl border border-ix-border bg-ix-surface p-4 text-left hover:bg-ix-surface-hover hover:border-ix-border-light transition-all group cursor-pointer active:scale-[0.99]"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  {/* Header tags */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-mono font-semibold text-ix-text-secondary">{work.workId}</span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full border font-semibold ${stageColor(
                        work.currentStage
                      )}`}
                    >
                      {work.statusLabel || getStageLabel(work.currentStage)}
                    </span>
                    {work.isHistorical && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-zinc-800/80 text-zinc-400 border border-zinc-700/60 font-medium">
                        Historical
                      </span>
                    )}
                    {work.projectPackage && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-ix-bg text-ix-text-secondary border border-ix-border">
                        {work.projectPackage}
                      </span>
                    )}
                  </div>

                  {/* Company & Project Title */}
                  <h3 className="text-sm sm:text-base font-bold mt-1.5 truncate group-hover:text-ix-green transition-colors">
                    {work.companyName || work.clientName}
                  </h3>
                  {work.projectName && work.projectName !== work.companyName && (
                    <p className="text-xs text-ix-text-muted mt-0.5 truncate">{work.projectName}</p>
                  )}

                  {/* Client, Contact, Team, & Website Info */}
                  <div className="flex items-center gap-x-4 gap-y-1.5 mt-2.5 flex-wrap text-xs text-ix-text-secondary">
                    {work.clientName && work.clientName !== work.companyName && (
                      <span className="flex items-center gap-1 truncate">
                        <User className="w-3.5 h-3.5 text-ix-text-muted" />
                        {work.clientName}
                      </span>
                    )}
                    {work.clientPhone && (
                      <a
                        href={`tel:${work.clientPhone}`}
                        onClick={(e) => e.stopPropagation()}
                        className="flex items-center gap-1 text-ix-text-muted hover:text-ix-green transition-colors"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        {work.clientPhone}
                      </a>
                    )}
                    {work.salespersonName && (
                      <span className="text-ix-text-muted">
                        Lead: <span className="text-ix-text font-medium">{work.salespersonName}</span>
                      </span>
                    )}
                    <span className="text-ix-text-muted">
                      Dev: <span className="text-ix-text font-medium">{work.developerName}</span>
                    </span>
                    {work.website && (
                      isWeb ? (
                        <a
                          href={webUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="flex items-center gap-1 text-ix-green hover:underline truncate max-w-[220px]"
                        >
                          <Globe className="w-3.5 h-3.5 flex-shrink-0" />
                          <span className="truncate">{work.website.replace(/^https?:\/\//, '')}</span>
                          <ExternalLink className="w-3 h-3 flex-shrink-0 opacity-70" />
                        </a>
                      ) : (
                        <span className="flex items-center gap-1 text-amber-400/90 bg-amber-400/10 px-2 py-0.5 rounded text-[11px] border border-amber-400/20">
                          {work.website}
                        </span>
                      )
                    )}
                    {work.expectedCompletionDate && (
                      <span className="flex items-center gap-1 text-ix-text-muted">
                        <Calendar className="w-3.5 h-3.5" />
                        Due: {formatDate(work.expectedCompletionDate)}
                      </span>
                    )}
                  </div>

                  {/* Notes snippet if present */}
                  {work.notes && !['Discontinued', 'On hold'].includes(work.notes) && (
                    <div className="mt-2 text-[11px] text-ix-text-muted flex items-center gap-1.5 bg-ix-bg/50 px-2.5 py-1 rounded-lg border border-ix-border/40 w-fit max-w-full truncate">
                      <FileText className="w-3 h-3 text-ix-text-muted flex-shrink-0" />
                      <span className="truncate text-ix-text-secondary">{work.notes}</span>
                    </div>
                  )}

                  {/* Financial Summary Line */}
                  <div className="flex items-center gap-3 mt-2.5 pt-2 border-t border-ix-border/50 text-xs flex-wrap">
                    {work.isHistorical ? (
                      <>
                        <span className="text-ix-text-muted">
                          Budget:{' '}
                          <span className="font-semibold text-ix-text">
                            {work.totalBudget > 0 ? formatCurrency(work.totalBudget) : '—'}
                          </span>
                        </span>
                        <span className="text-ix-text-muted">
                          Advance:{' '}
                          <span className="font-semibold text-ix-green">
                            {work.advanceReceived > 0 ? formatCurrency(work.advanceReceived) : '—'}
                          </span>
                        </span>
                        <span className="text-ix-text-muted">
                          Balance:{' '}
                          <span className="font-semibold text-ix-text">
                            {getHistoricalBalance(work) === null
                              ? 'Unknown'
                              : formatCurrency(getHistoricalBalance(work) as number)}
                          </span>
                        </span>
                        {work.paymentStatusText && (
                          <span className="text-ix-text-muted">
                            Payment: <span className="font-semibold text-ix-green">{work.paymentStatusText}</span>
                          </span>
                        )}
                      </>
                    ) : work.paymentInfo ? (
                      <span className="text-ix-text-muted">
                        Payment:{' '}
                        <span className="font-semibold text-ix-green">{work.paymentInfo}</span>
                      </span>
                    ) : work.totalBudget > 0 ? (
                      <>
                        <span className="text-ix-text-muted">
                          Budget: <span className="font-semibold text-ix-text">{formatCurrency(work.totalBudget)}</span>
                        </span>
                        <span className="text-ix-text-muted">
                          Collected:{' '}
                          <span className="font-semibold text-ix-green">
                            {formatCurrency(work.advanceReceived + work.secondPayment + work.finalPayment)}
                          </span>
                        </span>
                        {work.remainingPayment > 0 ? (
                          <span className="font-bold text-amber-400">
                            Pending: {formatCurrency(work.remainingPayment)}
                          </span>
                        ) : (
                          <span className="font-semibold text-ix-green flex items-center gap-0.5">
                            <Check className="w-3.5 h-3.5" /> Fully Paid
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="text-ix-text-muted text-[11px]">Payment: Historical / Not Set</span>
                    )}

                    {work.developerPayment > 0 && (
                      <span className="text-ix-text-muted text-[11px] ml-auto sm:ml-0">
                        Dev Payout: <span className="text-ix-text font-medium">{formatCurrency(work.developerPayment)}</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Progress Ring & Arrow */}
                <div className="flex flex-col items-end gap-2 flex-shrink-0">
                  <div className="relative w-11 h-11">
                    <svg className="w-11 h-11 -rotate-90" viewBox="0 0 36 36">
                      <circle cx="18" cy="18" r="14" fill="none" stroke="#262626" strokeWidth="3" />
                      <circle
                        cx="18"
                        cy="18"
                        r="14"
                        fill="none"
                        stroke={work.currentStage === 'COMPLETED' ? '#00ff88' : work.currentStage === 'HISTORICAL' ? '#555555' : '#4488ff'}
                        strokeWidth="3"
                        strokeDasharray={`${work.progress * 0.88} 88`}
                        strokeLinecap="round"
                      />
                    </svg>
                    <span className="absolute inset-0 flex items-center justify-center text-[10px] font-bold">
                      {work.progress}%
                    </span>
                  </div>
                  <ChevronRight className="w-4 h-4 text-ix-text-muted opacity-0 group-hover:opacity-100 transition-opacity" />
                </div>
              </div>
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div className="text-center py-16 rounded-2xl border border-ix-border bg-ix-surface/50">
            <Search className="w-10 h-10 text-ix-text-muted mx-auto mb-3 opacity-60" />
            <p className="text-sm font-semibold text-ix-text">No matching works found</p>
            <p className="text-xs text-ix-text-muted mt-1">Try adjusting your search terms or filters</p>
            {hasActiveFilters && (
              <button
                onClick={resetAllFilters}
                className="mt-4 px-4 py-2 rounded-xl bg-ix-surface border border-ix-border text-xs font-semibold text-ix-green hover:bg-ix-surface-hover transition-colors"
              >
                Clear all filters
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
