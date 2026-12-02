'use client'
import { Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ComposedChart, LabelList } from 'recharts'
import { gbp } from '@/lib/utils'

interface WeeklyChartDatum {
  name: string
  dateRange?: string
  sales: number
  netSales: number
  orders: number
  [key: string]: any
}

/**
 * Shared X-axis tick renderer showing the week label and compact date range underneath.
 */
export function renderWeeklyXAxisTick(weeklyData: WeeklyChartDatum[], isMobile: boolean) {
  return function WeeklyTick(props: any) {
    const { x, y, payload } = props
    const data = weeklyData.find((d) => d.name === payload.value)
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
 * Shared Chart 1: Weekly Gross Sales, Weekly Net Sales, and Orders (3 bars per week).
 */
export function WeeklySalesOrdersChart({ data, isMobile }: { data: WeeklyChartDatum[]; isMobile: boolean }) {
  return (
    <div className="bg-gradient-to-r from-black/[0.04] dark:from-white/[0.04] via-[#E5B869]/10 to-black/[0.04] dark:to-white/[0.04] border border-[#E5B869]/30 shadow-xl shadow-black/40 dark:shadow-none rounded-xl p-4 sm:p-6 shadow-xl h-[450px] sm:h-[500px] flex flex-col w-full mb-8">
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 mb-6">
        <h2 className="text-slate-900 dark:text-white font-bold uppercase tracking-wide text-xs sm:text-sm">
          <span className="text-slate-900 dark:text-white mr-2">1.</span>WEEKLY SALES &amp; ORDERS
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
          <ComposedChart data={data} margin={{ top: 20, right: isMobile ? -10 : 0, left: isMobile ? -20 : 0, bottom: 40 }}>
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
