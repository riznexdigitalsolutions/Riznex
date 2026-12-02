'use client'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ComposedChart, LabelList, ReferenceLine, Cell } from 'recharts'
import { gbp } from '@/lib/utils'

interface PeriodChartDatum {
  name: string
  dateRange?: string
  sales: number
  netSales: number
  orders: number
  profit?: number
  tastyBunProfit?: number
  herbiesProfit?: number
  totalProfit?: number
  [key: string]: any
}

/**
 * Shared X-axis tick renderer showing the week label and compact date range underneath.
 */
export function renderWeeklyXAxisTick(periodData: PeriodChartDatum[], isMobile: boolean) {
  return function WeeklyTick(props: any) {
    const { x, y, payload } = props
    const data = periodData.find((d) => d.name === payload.value)
    return (
      <g transform={`translate(${x},${y})`}>
        <text x={0} y={0} dy={16} textAnchor="middle" fill="#94a3b8" fontSize={isMobile ? 10 : 12} fontWeight="bold">
          {payload.value}
        </text>
        {data?.dateRange && (
          <text x={0} y={0} dy={30} textAnchor="middle" fill="#64748b" fontSize={isMobile ? 9 : 11}>
            {isMobile
              ? data.dateRange.replace(/ Sept/g, ' Sep').replace(/ July/g, ' Jul')
              : data.dateRange}
          </text>
        )}
      </g>
    )
  }
}

/**
 * Shared LabelList content renderer for profit bars supporting both positive and negative values.
 */
export function renderProfitBarLabel(color: string, negativeColor?: string) {
  return function ProfitLabel(props: any) {
    const { x, y, width, height, value } = props
    if (value === undefined || value === null || value === 0) return null
    const isNeg = value < 0
    const labelY = isNeg ? Math.max(y, y + height) + 14 : Math.min(y, y + height) - 6
    return (
      <text
        x={x + width / 2}
        y={labelY}
        fill={isNeg && negativeColor ? negativeColor : color}
        textAnchor="middle"
        fontSize={11}
        fontWeight="bold"
      >
        {gbp(value)}
      </text>
    )
  }
}

/**
 * Shared Chart 1: Gross Sales, Net Sales, and Orders (3 bars per period: weekly or monthly).
 */
export function WeeklySalesOrdersChart({
  data,
  isMobile,
  title = 'WEEKLY SALES & ORDERS',
}: {
  data: PeriodChartDatum[]
  isMobile: boolean
  title?: string
}) {
  const hasDateRange = data.some((d) => Boolean(d.dateRange))
  return (
    <div className="bg-gradient-to-r from-black/[0.04] dark:from-white/[0.04] via-[#E5B869]/10 to-black/[0.04] dark:to-white/[0.04] border border-[#E5B869]/30 shadow-xl shadow-black/40 dark:shadow-none rounded-xl p-4 sm:p-6 shadow-xl h-[450px] sm:h-[500px] flex flex-col w-full mb-8">
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 mb-6">
        <h2 className="text-slate-900 dark:text-white font-bold uppercase tracking-wide text-xs sm:text-sm">
          <span className="text-slate-900 dark:text-white mr-2">1.</span>{title}
        </h2>
        <div className="flex flex-wrap items-center gap-4 sm:gap-6 text-xs sm:text-[13px] font-bold">
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-[#3b82f6]"></span>
            <span className="text-slate-600 dark:text-slate-300">Gross Sales (£)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-[#10b981]"></span>
            <span className="text-slate-600 dark:text-slate-300">Net Sales (£)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-[#f97316]"></span>
            <span className="text-slate-600 dark:text-slate-300">Orders</span>
          </div>
        </div>
      </div>
      <div className="flex-1 min-h-0 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 20, right: isMobile ? -10 : 0, left: isMobile ? -20 : 0, bottom: hasDateRange ? 40 : 20 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#1f2947" vertical={false} />
            <XAxis
              dataKey="name"
              stroke="#64748b"
              tick={renderWeeklyXAxisTick(data, isMobile)}
              tickMargin={12}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              yAxisId="left"
              stroke="#64748b"
              tick={{ fill: '#94a3b8', fontSize: isMobile ? 10 : 12 }}
              axisLine={false}
              tickLine={false}
              tickFormatter={(v: any) => '£' + (v >= 1000 ? (v / 1000).toFixed(0) + 'k' : v)}
              dx={-5}
            />
            <YAxis
              yAxisId="right"
              orientation="right"
              stroke="#64748b"
              tick={{ fill: '#94a3b8', fontSize: isMobile ? 10 : 12 }}
              axisLine={false}
              tickLine={false}
              dx={5}
            />
            <Tooltip
              cursor={{ fill: '#1e293b' }}
              content={({ active, payload }: any) => {
                if (!active || !payload || !payload.length) return null
                const d = payload[0]?.payload
                if (!d) return null
                return (
                  <div className="bg-[#0a0c14] border border-[#1f2947] rounded-xl p-3 shadow-2xl text-xs sm:text-sm min-w-[195px]">
                    <div className="font-bold text-white mb-0.5">{d.name}</div>
                    {d.dateRange && <div className="text-slate-400 text-[11px] mb-2">{d.dateRange}</div>}
                    <div className="flex items-center justify-between gap-4 py-0.5">
                      <span className="text-blue-400 font-medium">Gross Sales:</span>
                      <span className="font-bold text-white">{gbp(d.sales)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-4 py-0.5">
                      <span className="text-emerald-400 font-medium">Net Sales:</span>
                      <span className="font-bold text-white">{gbp(d.netSales)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-4 py-0.5">
                      <span className="text-orange-400 font-medium">Orders:</span>
                      <span className="font-bold text-white">{d.orders}</span>
                    </div>
                  </div>
                )
              }}
            />
            <Bar yAxisId="left" dataKey="sales" name="Gross Sales (£)" fill="#3b82f6" radius={[4, 4, 0, 0]} maxBarSize={44}>
              {!isMobile && (
                <LabelList dataKey="sales" position="top" fill="#3b82f6" fontSize={11} fontWeight="bold" formatter={(v: any) => gbp(v as number)} offset={8} />
              )}
            </Bar>
            <Bar yAxisId="left" dataKey="netSales" name="Net Sales (£)" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={44}>
              {!isMobile && (
                <LabelList dataKey="netSales" position="top" fill="#10b981" fontSize={11} fontWeight="bold" formatter={(v: any) => gbp(v as number)} offset={8} />
              )}
            </Bar>
            <Bar yAxisId="right" dataKey="orders" name="Orders" fill="#f97316" radius={[4, 4, 0, 0]} maxBarSize={44}>
              {!isMobile && (
                <LabelList dataKey="orders" position="top" fill="#f97316" fontSize={11} fontWeight="bold" offset={8} />
              )}
            </Bar>
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}


/**
 * Shared Chart 2 for Henley on Thames (Herbies Pizza, Tasty Bun, Total Net Profit) across weekly & monthly tabs.
 */
export function HenleyNetProfitChart({
  data,
  isMobile,
  title = 'WEEKLY NET PROFIT',
}: {
  data: PeriodChartDatum[]
  isMobile: boolean
  title?: string
}) {
  const hasDateRange = data.some((d) => Boolean(d.dateRange))
  return (
    <div className="bg-gradient-to-r from-black/[0.04] dark:from-white/[0.04] via-[#E5B869]/10 to-black/[0.04] dark:to-white/[0.04] border border-[#E5B869]/30 shadow-xl shadow-black/40 dark:shadow-none rounded-xl p-4 sm:p-6 shadow-xl h-[460px] sm:h-[510px] flex flex-col w-full mb-8">
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 mb-6">
        <h2 className="text-slate-900 dark:text-white font-bold uppercase tracking-wide text-xs sm:text-sm flex items-center">
          <span className="text-slate-900 dark:text-white mr-2">2.</span>{title}
        </h2>
        <div className="flex flex-wrap items-center gap-4 sm:gap-6 text-xs sm:text-[13px] font-bold">
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-[#ef4444]"></span>
            <span className="text-slate-600 dark:text-slate-300">Herbies Pizza (£)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-[#f59e0b]"></span>
            <span className="text-slate-600 dark:text-slate-300">Tasty Bun (£)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-[#10b981]"></span>
            <span className="text-slate-600 dark:text-slate-300">Total Net Profit (£)</span>
          </div>
        </div>
      </div>
      <div className="flex-1 min-h-0 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 25, right: isMobile ? -10 : 0, left: isMobile ? -20 : 0, bottom: hasDateRange ? 40 : 20 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#1f2947" vertical={false} />
            <ReferenceLine y={0} stroke="#475569" strokeWidth={1.5} strokeDasharray="3 3" />
            <XAxis
              dataKey="name"
              stroke="#64748b"
              tick={renderWeeklyXAxisTick(data, isMobile)}
              tickMargin={12}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              stroke="#64748b"
              tick={{ fill: '#94a3b8', fontSize: isMobile ? 10 : 12 }}
              axisLine={false}
              tickLine={false}
              padding={{ top: 20, bottom: 24 }}
              tickFormatter={(v: any) => (v < 0 ? '-£' : '£') + (Math.abs(v) >= 1000 ? (Math.abs(v) / 1000).toFixed(0) + 'k' : Math.abs(v))}
              dx={-5}
            />
            <Tooltip
              cursor={{ fill: '#1e293b' }}
              content={({ active, payload }: any) => {
                if (!active || !payload || !payload.length) return null
                const d = payload[0]?.payload
                if (!d) return null
                return (
                  <div className="bg-[#0a0c14] border border-[#1f2947] rounded-xl p-3 shadow-2xl text-xs sm:text-sm min-w-[215px]">
                    <div className="font-bold text-white mb-0.5">{d.name}</div>
                    {d.dateRange && <div className="text-slate-400 text-[11px] mb-2.5">{d.dateRange}</div>}
                    <div className="flex items-center justify-between gap-4 py-1">
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-[#ef4444]"></span>
                        <span className="text-slate-300 font-medium">Herbies Pizza:</span>
                      </div>
                      <span className={`font-bold ${(d.herbiesProfit ?? 0) >= 0 ? 'text-rose-400' : 'text-red-400'}`}>
                        {gbp(d.herbiesProfit ?? 0)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4 py-1">
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-[#f59e0b]"></span>
                        <span className="text-slate-300 font-medium">Tasty Bun:</span>
                      </div>
                      <span className={`font-bold ${(d.tastyBunProfit ?? 0) >= 0 ? 'text-amber-400' : 'text-red-400'}`}>
                        {gbp(d.tastyBunProfit ?? 0)}
                      </span>
                    </div>
                    <div className="border-t border-slate-800 my-2 pt-2 flex items-center justify-between gap-4">
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-[#10b981]"></span>
                        <span className="text-slate-300 font-bold uppercase text-[11px]">Total Net Profit:</span>
                      </div>
                      <span className={`font-black ${(d.totalProfit ?? 0) >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                        {gbp(d.totalProfit ?? 0)}
                      </span>
                    </div>
                  </div>
                )
              }}
            />
            <Bar dataKey="herbiesProfit" name="Herbies Pizza" fill="#ef4444" radius={[4, 4, 0, 0]} maxBarSize={38}>
              {!isMobile && <LabelList dataKey="herbiesProfit" content={renderProfitBarLabel('#ef4444')} />}
            </Bar>
            <Bar dataKey="tastyBunProfit" name="Tasty Bun" fill="#f59e0b" radius={[4, 4, 0, 0]} maxBarSize={38}>
              {!isMobile && <LabelList dataKey="tastyBunProfit" content={renderProfitBarLabel('#f59e0b')} />}
            </Bar>
            <Bar dataKey="totalProfit" name="Total Net Profit" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={38}>
              {!isMobile && <LabelList dataKey="totalProfit" content={renderProfitBarLabel('#10b981')} />}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

/**
 * Shared Chart 2 for single-store dashboards (Hungry Birds) across weekly & monthly tabs.
 */
export function SingleNetProfitChart({
  data,
  isMobile,
  title = 'WEEKLY NET PROFIT',
}: {
  data: PeriodChartDatum[]
  isMobile: boolean
  title?: string
}) {
  const hasDateRange = data.some((d) => Boolean(d.dateRange))
  return (
    <div className="bg-gradient-to-r from-black/[0.04] dark:from-white/[0.04] via-[#E5B869]/10 to-black/[0.04] dark:to-white/[0.04] border border-[#E5B869]/30 shadow-xl shadow-black/40 dark:shadow-none rounded-xl p-4 sm:p-6 shadow-xl h-[450px] sm:h-[500px] flex flex-col w-full mb-8">
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 mb-6">
        <h2 className="text-slate-900 dark:text-white font-bold uppercase tracking-wide text-xs sm:text-sm flex items-center">
          <span className="text-slate-900 dark:text-white mr-2">2.</span>{title}
        </h2>
        <div className="flex items-center gap-4 sm:gap-6 text-xs sm:text-[13px] font-bold">
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-[#10b981]"></span>
            <span className="text-slate-600 dark:text-slate-300">Net Profit (£)</span>
          </div>
        </div>
      </div>
      <div className="flex-1 min-h-0 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 25, right: isMobile ? -10 : 0, left: isMobile ? -20 : 0, bottom: hasDateRange ? 40 : 20 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#1f2947" vertical={false} />
            <ReferenceLine y={0} stroke="#475569" strokeWidth={1.5} strokeDasharray="3 3" />
            <XAxis
              dataKey="name"
              stroke="#64748b"
              tick={renderWeeklyXAxisTick(data, isMobile)}
              tickMargin={12}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              stroke="#64748b"
              tick={{ fill: '#94a3b8', fontSize: isMobile ? 10 : 12 }}
              axisLine={false}
              tickLine={false}
              padding={{ top: 20, bottom: 24 }}
              tickFormatter={(v: any) => (v < 0 ? '-£' : '£') + (Math.abs(v) >= 1000 ? (Math.abs(v) / 1000).toFixed(0) + 'k' : Math.abs(v))}
              dx={-5}
            />
            <Tooltip
              cursor={{ fill: '#1e293b' }}
              content={({ active, payload }: any) => {
                if (!active || !payload || !payload.length) return null
                const d = payload[0]?.payload
                if (!d) return null
                return (
                  <div className="bg-[#0a0c14] border border-[#1f2947] rounded-xl p-3 shadow-2xl text-xs sm:text-sm min-w-[215px]">
                    <div className="font-bold text-white mb-0.5">{d.name}</div>
                    {d.dateRange && <div className="text-slate-400 text-[11px] mb-2.5">{d.dateRange}</div>}
                    <div className="flex items-center justify-between gap-4 py-1">
                      <span className="text-slate-300 font-medium">Gross Sales:</span>
                      <span className="font-bold text-blue-400">{gbp(d.sales)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-4 py-1">
                      <span className="text-slate-300 font-medium">Net Sales:</span>
                      <span className="font-bold text-emerald-400">{gbp(d.netSales)}</span>
                    </div>
                    <div className="border-t border-slate-800 my-2 pt-2 flex items-center justify-between gap-4">
                      <div className="flex items-center gap-2">
                        <span className={`w-2.5 h-2.5 rounded-full ${(d.profit ?? 0) >= 0 ? 'bg-[#10b981]' : 'bg-[#ef4444]'}`}></span>
                        <span className="text-slate-300 font-bold uppercase text-[11px]">Net Profit:</span>
                      </div>
                      <span className={`font-black ${(d.profit ?? 0) >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                        {gbp(d.profit ?? 0)}
                      </span>
                    </div>
                  </div>
                )
              }}
            />
            <Bar dataKey="profit" name="Net Profit (£)" radius={[4, 4, 0, 0]} maxBarSize={60}>
              {data.map((entry: any, index: number) => (
                <Cell key={`profit-cell-${index}`} fill={(entry.profit ?? 0) >= 0 ? '#10b981' : '#ef4444'} />
              ))}
              {!isMobile && <LabelList dataKey="profit" content={renderProfitBarLabel('#10b981', '#ef4444')} />}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
