'use client'
import { useState, useEffect } from 'react'
import { fmtDateInput, snapToSunday } from '@/lib/utils'

interface AddStaffModalProps {
  open: boolean
  onClose: () => void
  clientId: string
  defaultStore: string
  storeOptions?: string[]
  onCreated: (staff: any) => void
}

/**
 * Shared modal for creating a new staff member (fixed weekly wage or hourly rate)
 * and optionally recording their first weekly wage payout in one step.
 */
export function AddStaffModal({
  open,
  onClose,
  clientId,
  defaultStore,
  storeOptions,
  onCreated,
}: AddStaffModalProps) {
  const [name, setName] = useState('')
  const [role, setRole] = useState('')
  const [payType, setPayType] = useState<'weekly' | 'hourly'>('weekly')
  const [rateValue, setRateValue] = useState('')
  const [recordInitialWage, setRecordInitialWage] = useState(true)
  const [initialAmount, setInitialAmount] = useState('')
  const [weekEnd, setWeekEnd] = useState(() => snapToSunday(fmtDateInput(new Date())))
  const [store, setStore] = useState(defaultStore)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (open) {
      setName('')
      setRole('')
      setPayType('weekly')
      setRateValue('')
      setRecordInitialWage(true)
      setInitialAmount('')
      setWeekEnd(snapToSunday(fmtDateInput(new Date())))
      setStore(defaultStore)
      setError('')
    }
  }, [open, defaultStore])

  if (!open) return null

  const effectiveAmount = payType === 'weekly' && !initialAmount ? rateValue : initialAmount

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const trimmedName = name.trim()
    if (!trimmedName) {
      setError('Please enter the staff member name.')
      return
    }

    const parsedRate = rateValue !== '' ? parseFloat(rateValue) : null
    if (parsedRate !== null && (isNaN(parsedRate) || parsedRate < 0)) {
      setError('Please enter a valid wage or hourly rate.')
      return
    }

    const parsedInitial = recordInitialWage && effectiveAmount !== '' ? parseFloat(effectiveAmount) : null
    if (recordInitialWage && effectiveAmount !== '' && (parsedInitial === null || isNaN(parsedInitial) || parsedInitial <= 0)) {
      setError('Please enter a valid wage payout amount greater than 0.')
      return
    }

    setSaving(true)
    setError('')
    try {
      const staffRes = await fetch('/api/staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId,
          name: trimmedName,
          role: role.trim() || null,
          weeklyWage: payType === 'weekly' ? parsedRate : null,
          hourlyRate: payType === 'hourly' ? parsedRate : null,
        }),
      })
      const staffData = await staffRes.json()
      if (!staffRes.ok) {
        setError(staffData.error || 'Failed to add staff member.')
        setSaving(false)
        return
      }

      if (recordInitialWage && parsedInitial && parsedInitial > 0) {
        const wageRes = await fetch('/api/staff/wages', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            clientId,
            staffId: staffData.id,
            amount: parsedInitial,
            weekEnd: `${snapToSunday(weekEnd)}T23:59:59.999Z`,
            store: store || defaultStore,
          }),
        })
        if (!wageRes.ok) {
          const wageErr = await wageRes.json().catch(() => ({}))
          alert(`Staff member "${staffData.name}" was added, but failed to log initial wage: ${wageErr.error || 'Unknown error'}`)
        }
      }

      onCreated(staffData)
      onClose()
    } catch (err: any) {
      setError(err?.message || 'Network error while saving staff member.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-[#111625] border border-slate-200 dark:border-amber-500/30 rounded-3xl p-6 sm:p-7 w-full max-w-md shadow-2xl"
      >
        <h2 className="text-xl font-black text-slate-900 dark:text-white mb-1 tracking-tight">Add New Staff &amp; Wage</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-5">Create a staff profile and optionally log their weekly wage payout.</p>

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 text-xs font-semibold">
            {error}
          </div>
        )}

        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Staff Name *</label>
              <input
                type="text"
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="e.g. Ali"
                required
                className="w-full bg-slate-50 dark:bg-[#161b2c] border border-slate-300 dark:border-[#1f2947] text-slate-900 dark:text-white font-medium rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/50"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Role (optional)</label>
              <input
                type="text"
                value={role}
                onChange={e => setRole(e.target.value)}
                placeholder="e.g. Chef, Driver"
                className="w-full bg-slate-50 dark:bg-[#161b2c] border border-slate-300 dark:border-[#1f2947] text-slate-900 dark:text-white font-medium rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/50"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">Default Pay Structure</label>
            <div className="grid grid-cols-2 gap-2 mb-2.5">
              <button
                type="button"
                onClick={() => { setPayType('weekly'); setRateValue(''); setInitialAmount('') }}
                className={`py-2 px-3 rounded-xl text-xs font-bold border transition cursor-pointer ${payType === 'weekly' ? 'bg-blue-600 text-white border-blue-600 shadow-sm' : 'bg-slate-50 dark:bg-[#161b2c] text-slate-600 dark:text-slate-300 border-slate-300 dark:border-[#1f2947]'}`}
              >
                Fixed Weekly (£)
              </button>
              <button
                type="button"
                onClick={() => { setPayType('hourly'); setRateValue(''); setInitialAmount('') }}
                className={`py-2 px-3 rounded-xl text-xs font-bold border transition cursor-pointer ${payType === 'hourly' ? 'bg-blue-600 text-white border-blue-600 shadow-sm' : 'bg-slate-50 dark:bg-[#161b2c] text-slate-600 dark:text-slate-300 border-slate-300 dark:border-[#1f2947]'}`}
              >
                Hourly Rate (£/hr)
              </button>
            </div>
            <input
              type="number"
              step="0.01"
              min="0"
              value={rateValue}
              onChange={e => setRateValue(e.target.value)}
              placeholder={payType === 'weekly' ? 'Default weekly wage e.g. 400.00 (optional)' : 'Hourly rate e.g. 12.50'}
              className="w-full bg-slate-50 dark:bg-[#161b2c] border border-slate-300 dark:border-[#1f2947] text-slate-900 dark:text-white font-semibold rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/50"
            />
          </div>

          <div className="pt-2 border-t border-slate-200 dark:border-[#1f2947] space-y-3">
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={recordInitialWage}
                onChange={e => setRecordInitialWage(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 dark:border-[#1f2947] text-blue-600 focus:ring-blue-500 cursor-pointer"
              />
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">Also log wage payout now</span>
            </label>

            {recordInitialWage && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 dark:bg-[#161b2c]/70 border border-slate-200 dark:border-[#1f2947] rounded-2xl p-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">Payout Amount (£)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={effectiveAmount}
                    onChange={e => setInitialAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full bg-white dark:bg-[#111520] border border-slate-300 dark:border-[#1f2947] text-slate-900 dark:text-white font-semibold rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/50"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">Week Ending (Sunday)</label>
                  <input
                    type="date"
                    value={weekEnd}
                    onChange={e => setWeekEnd(snapToSunday(e.target.value))}
                    className="w-full bg-white dark:bg-[#111520] border border-slate-300 dark:border-[#1f2947] text-slate-900 dark:text-white font-medium rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/50"
                  />
                </div>
                {storeOptions && storeOptions.length > 1 && (
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">Store</label>
                    <select
                      value={store}
                      onChange={e => setStore(e.target.value)}
                      className="w-full bg-white dark:bg-[#111520] border border-slate-300 dark:border-[#1f2947] text-slate-900 dark:text-white font-medium rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/50"
                    >
                      {storeOptions.map(s => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex gap-3 mt-6">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 border border-slate-300 dark:border-[#1f2947] hover:bg-slate-100 dark:hover:bg-[#1f2947] text-slate-700 dark:text-slate-300 rounded-xl py-2.5 text-sm font-bold transition cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex-1 bg-gradient-to-r from-emerald-500 to-teal-500 text-white rounded-xl py-2.5 text-sm font-bold shadow-lg shadow-emerald-500/20 hover:opacity-95 disabled:opacity-50 transition cursor-pointer"
          >
            {saving ? 'Saving…' : 'Save Staff'}
          </button>
        </div>
      </form>
    </div>
  )
}
