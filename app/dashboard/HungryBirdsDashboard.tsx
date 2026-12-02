'use client'
import { useEffect, useState } from 'react'
import { useSession } from 'next-auth/react'
import { useSearchParams } from 'next/navigation'
import { gbp } from '@/lib/utils'
import { exportToPDF } from '@/lib/pdfExport'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, ComposedChart, Line, LabelList, PieChart, Pie, Cell, ReferenceLine } from 'recharts'

import DateFilter, { defaultDateFilter } from '@/components/DateFilter'
import MultiPlatformFilter from '@/components/MultiPlatformFilter'
import ActiveFilters from '@/components/ActiveFilters'
import OffersCampaignView from '@/components/OffersCampaignView'
import { WeeklySalesOrdersChart, renderWeeklyXAxisTick, renderProfitBarLabel } from '@/components/WeeklyCharts'


const HB_PLATFORMS = [
  { value: 'Just Eat', label: 'Just Eat', color: '#f97316' },
  { value: 'Uber Eats', label: 'Uber Eats', color: '#22d3a5' },
  { value: 'Deliveroo', label: 'Deliveroo', color: '#4f8ef7' },
  { value: 'Walk In Cash', label: 'Walk-in Cash', color: '#10b981' },
  { value: 'Walk In Card', label: 'Walk-in Card', color: '#3b82f6' },
  { value: 'Online Web', label: 'Online Web', color: '#a855f7' },
];

const PLATFORM_LABELS: Record<string, string> = {
  just_eat: 'Just Eat', uber_eats: 'Uber Eats', deliveroo: 'Deliveroo', walk_in: 'Walk-in', cash: 'Cash', mobile_app: 'Mobile App'
}

export function HungryBirdsDashboard() {
  const searchParams = useSearchParams()
  const activeTab = searchParams?.get('tab') || 'overview'
  const { data: session } = useSession()
  const [report, setReport] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState(defaultDateFilter())
  const [platform, setPlatform] = useState('')

  // Offers State
  const [offers, setOffers] = useState<any[]>([])
  const [showOfferModal, setShowOfferModal] = useState(false)
  const [offerForm, setOfferForm] = useState({ platform: 'just_eat', store: 'Combined', amount: '', startDate: '', type: 'weekly', notes: '' })
  const [savingOffer, setSavingOffer] = useState(false)
  const [editingOfferId, setEditingOfferId] = useState<string | null>(null)

  const [isMobile, setIsMobile] = useState(false)

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768)
    handleResize()
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  useEffect(() => {
    const clientId = (session?.user?.role === 'admin' ? 'client-1' : session?.user?.clientId)
    if (!clientId) return
    fetch(`/api/offers?clientId=${clientId}&is2025=false`, { cache: 'no-store' })
      .then(r => r.json())
      .then(data => { if (Array.isArray(data)) setOffers(data) })
      .catch(console.error)
  }, [session])

  useEffect(() => {
    const clientId = (session?.user?.role === 'admin' ? 'client-1' : session?.user?.clientId)
    if (!session) return
    setLoading(true)
    const params = new URLSearchParams()
    if (clientId) params.set('clientId', clientId)
    if (platform) params.set('platform', platform)
    if (filter.from) params.set('from', filter.from)
    if (filter.to) params.set('to', filter.to)
    if (filter.weekRanges) params.set('ranges', filter.weekRanges)
    if (!filter.from && !filter.to && filter.preset === 'all_time') {
      params.set('period', 'all_time')
    }
    fetch(`/api/reports-hb?${params}`, { cache: 'no-store', headers: { 'Cache-Control': 'no-cache' } })
      .then(r => r.json())
      .then(data => { setReport(data); setLoading(false) })
      .catch(() => setLoading(false))
  }, [session, filter, platform])

  if (loading && !report) return (
    <div className="flex items-center justify-center h-64">
      <div className="w-10 h-10 border-2 border-slate-200 dark:border-[#1f2947] border-t-blue-500 rounded-full animate-spin" />
    </div>
  )

  const r = report
  
  const totalSales = r?.sales?.totalGrossSales ?? 0
  const costRatio = (val: number) => totalSales > 0 ? ((val / totalSales) * 100).toFixed(1) + '% of sales' : '0.0% of sales'
  const orders = r?.sales?.totalOrders ?? 0
  const totalCommission = r?.sales?.totalCommission ?? 0
  const totalExpenses = r?.expenses?.total ?? 0
  const totalSuppliers = r?.suppliers?.total ?? 0
  const totalStock = r?.stocks?.total ?? 0
  const netProfit = r?.profit?.net ?? 0

  const staffWages = r?.expenses?.byCategory?.['wages'] ?? 0
  const utilities = (r?.expenses?.byCategory?.['electricity'] ?? 0) + (r?.expenses?.byCategory?.['gas'] ?? 0) + (r?.expenses?.byCategory?.['water'] ?? 0) + (r?.expenses?.byCategory?.['internet'] ?? 0) + (r?.expenses?.byCategory?.['bin'] ?? 0) + (r?.expenses?.byCategory?.['utilities'] ?? 0)
  const otherExpenses = totalExpenses - staffWages - utilities
  const vat = r?.sales?.totalVat ?? 0
  const platformFees = totalCommission - vat
  const adSpends = r?.sales?.totalAdSpends ?? 0

  const platformData = r ? Object.entries(r.sales?.byPlatform ?? {}).map(([k, v]: any) => ({
    name: PLATFORM_LABELS[k] ?? k, 
    sales: v.grossSales, 
    orders: v.orders,
    deductions: v.grossSales - v.netPaid, 
    net: v.netPaid,
  })) : []

  const combinedTotalCost = totalExpenses + totalSuppliers
  const maxSales = Math.max(...platformData.map((p: any) => p.sales), 1)

  const expenseDistributionList = [
    { name: 'Supplier Purchases', amount: totalSuppliers, color: 'bg-amber-500' },
    { name: 'Staff Wages', amount: staffWages, color: 'bg-pink-500' },
    { name: 'Utilities', amount: utilities, color: 'bg-cyan-500' },
    { name: 'Ad Spend', amount: adSpends, color: 'bg-yellow-500' },
    { name: 'Other Expenses', amount: Math.max(0, otherExpenses), color: 'bg-indigo-500' },
  ].filter(item => item.amount > 0).sort((a: any, b: any) => b.amount - a.amount)

  // Compute breakdowns for Profit Summary
  const utilitiesBreakdown = (r?.expenses?.items || [])
    .filter((e: any) => ['electricity', 'gas', 'water', 'internet', 'bin', 'utilities'].includes(e.category))
    .reduce((acc: any, e: any) => {
      const name = e.subcategory || e.category || 'Utility'
      acc[name] = (acc[name] || 0) + e.amount
      return acc
    }, {})

  const otherBreakdown = (r?.expenses?.items || [])
    .filter((e: any) => !['electricity', 'gas', 'water', 'internet', 'bin', 'utilities', 'wages', 'supplier'].includes(e.category))
    .reduce((acc: any, e: any) => {
      const name = e.subcategory || e.category || 'Other'
      acc[name] = (acc[name] || 0) + e.amount
      return acc
    }, {})

  const suppliersBreakdown = (r?.suppliers?.items || [])
    .reduce((acc: any, i: any) => {
      const name = i.supplier?.name || 'Unknown'
      acc[name] = (acc[name] || 0) + (i.amount || 0)
      return acc
    }, {})

  const wagesBreakdown = r?.expenses?.wagesByStaff || {}

  const rawSales = r?.sales?.weekly || [];
  const rawSuppliers = r?.suppliers?.items || [];

  // 1. Group by Week
  const weeklyMap: any = {};
  rawSales.forEach((s: any) => {
    // Safely parse date
    let d = new Date();
    if (s.weekStart) {
      d = new Date(s.weekStart);
    }
    if (isNaN(d.getTime())) d = new Date();
    
    const dateStr = d.toISOString().split('T')[0];
    if (!weeklyMap[dateStr]) weeklyMap[dateStr] = { name: dateStr, sales: 0, orders: 0, suppliers: 0, date: d };
    weeklyMap[dateStr].sales += (Number(s.grossSales) || 0);
    weeklyMap[dateStr].orders += (Number(s.totalOrders) || 0);
  });
  rawSuppliers.forEach((s: any) => {
    let d = new Date();
    if (s.invoiceDate) d = new Date(s.invoiceDate);
    if (isNaN(d.getTime())) d = new Date();
    
    // Align to Monday using UTC to avoid timezone shifts
      const day = d.getUTCDay();
      const diff = d.getUTCDate() - day + (day === 0 ? -6 : 1);
      const mon = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), diff));
      const dateStr = mon.toISOString().split('T')[0];
    if (!weeklyMap[dateStr]) weeklyMap[dateStr] = { name: dateStr, sales: 0, orders: 0, suppliers: 0, date: mon };
    weeklyMap[dateStr].suppliers += (Number(s.amount) || 0);
  });

  const realWeeklyData = Object.values(weeklyMap).sort((a: any, b: any) => a.date.getTime() - b.date.getTime()).map((w: any, i: number) => {
    // Format like "Week 1" and sub label
    const endD = new Date(w.date);
    endD.setDate(endD.getDate() + 6);
    const formatD = (date: any) => date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    return {
      name: `Week ${i + 1}`,
      label: `${formatD(w.date)} - ${formatD(endD)}`,
      sales: Math.round(w.sales) || 0,
      orders: Math.round(w.orders) || 0,
      suppliers: Math.round(w.suppliers) || 0
    };
  });
  
  let displayWeeklyData = realWeeklyData.slice(-4);
  // Fallback if empty to prevent Recharts from crashing
  if (displayWeeklyData.length === 0) {
    displayWeeklyData = [
      { name: 'Week 1', label: 'No Data', sales: 0, orders: 0, suppliers: 0 },
      { name: 'Week 2', label: 'No Data', sales: 0, orders: 0, suppliers: 0 },
      { name: 'Week 3', label: 'No Data', sales: 0, orders: 0, suppliers: 0 },
      { name: 'Week 4', label: 'No Data', sales: 0, orders: 0, suppliers: 0 }
    ];
  } else while (displayWeeklyData.length < 4) {
    displayWeeklyData.unshift({ name: '-', label: '-', sales: 0, orders: 0, suppliers: 0 });
  }

  // 2. Group by Month (aligned with Sunday weekEnd to match Overview cards & DateFilter)
  const monthlyMap: any = {};
  rawSales.forEach((s: any) => {
    let d = new Date();
    if (s.weekEnd) d = new Date(s.weekEnd);
    else if (s.date) d = new Date(s.date);
    else if (s.weekStart) d = new Date(s.weekStart);
    if (isNaN(d.getTime())) d = new Date();
    const mStr = d.toLocaleString('en-GB', { month: 'short', year: 'numeric' });
    const monthDate = new Date(d.getFullYear(), d.getMonth(), 1);
    if (!monthlyMap[mStr]) monthlyMap[mStr] = { name: mStr, sales: 0, orders: 0, suppliers: 0, date: monthDate };
    monthlyMap[mStr].sales += (Number(s.grossSales) || 0);
    monthlyMap[mStr].orders += (Number(s.totalOrders) || 0);
  });
  rawSuppliers.forEach((s: any) => {
    let d = new Date();
    if (s.invoiceDate) d = new Date(s.invoiceDate);
    if (isNaN(d.getTime())) d = new Date();
    const mStr = d.toLocaleString('en-GB', { month: 'short', year: 'numeric' });
    const monthDate = new Date(d.getFullYear(), d.getMonth(), 1);
    if (!monthlyMap[mStr]) monthlyMap[mStr] = { name: mStr, sales: 0, orders: 0, suppliers: 0, date: monthDate };
    monthlyMap[mStr].suppliers += (Number(s.amount) || 0);
  });

  const realMonthlyData = Object.values(monthlyMap).sort((a: any, b: any) => a.date.getTime() - b.date.getTime()).map((m: any) => ({
    name: m.name,
    sales: Number((m.sales).toFixed(2)) || 0,
    orders: Math.round(m.orders) || 0,
    suppliers: Number((m.suppliers).toFixed(2)) || 0
  }));
  
  let displayMonthlyData = realMonthlyData.slice(-4);
  if (displayMonthlyData.length === 0) {
    displayMonthlyData = [
      { name: 'Month 1', sales: 0, orders: 0, suppliers: 0 },
      { name: 'Month 2', sales: 0, orders: 0, suppliers: 0 },
      { name: 'Month 3', sales: 0, orders: 0, suppliers: 0 },
      { name: 'Month 4', sales: 0, orders: 0, suppliers: 0 }
    ];
  } else while (displayMonthlyData.length < 4) {
    displayMonthlyData.unshift({ name: '-', sales: 0, orders: 0, suppliers: 0 });
  }


  // --- SMART INSIGHTS ---
  const currentWeek = displayWeeklyData[displayWeeklyData.length - 1] || { sales: 0 };
  const prevWeek = displayWeeklyData[displayWeeklyData.length - 2] || { sales: 0 };
  let insightMsg = "Not enough data for insights.";
  let isPositive = true;
  if (currentWeek.sales >= 0 && prevWeek.sales > 0) {
    const diff = currentWeek.sales - prevWeek.sales;
    const percent = Math.round((Math.abs(diff) / prevWeek.sales) * 100);
    isPositive = diff >= 0;
    insightMsg = isPositive 
      ? `📈 Great job! Sales are up ${percent}% (£${Math.abs(diff).toLocaleString()}) compared to the previous week.`
      : `📉 Heads up: Sales are down ${percent}% (£${Math.abs(diff).toLocaleString()}) compared to the previous week.`;
  } else if (currentWeek.sales > 0 && prevWeek.sales === 0) {
    insightMsg = `📈 Great job! You made £${currentWeek.sales.toLocaleString()} this week, up from £0 last week.`;
  }

  // --- EXPENSE PIE CHART ---
  const expenseMap: any = {};
  rawSuppliers.forEach((s: any) => {
    const cat = s.supplier?.category || 'Other';
    if (!expenseMap[cat]) expenseMap[cat] = 0;
    expenseMap[cat] += (Number(s.amount) || 0);
  });
  const expensePieData = Object.keys(expenseMap).map(k => ({ name: k, value: Math.round(expenseMap[k]) })).filter(e => e.value > 0);
  if (expensePieData.length === 0) expensePieData.push({ name: 'No Expenses', value: 1 });
  const pieColors = ['#3b82f6', '#f97316', '#10b981', '#a855f7', '#f43f5e', '#eab308'];

  // --- MONTHLY GOAL TRACKER ---
  const monthlyTarget = 30000;
  const currentMonthObj = displayMonthlyData[displayMonthlyData.length - 1] || { sales: 0 };
  const currentMonthSales = currentMonthObj.sales;
  const targetPercent = Math.min(100, Math.round((currentMonthSales / monthlyTarget) * 100));


  const selectedPlatforms = platform ? platform.split(',').map((p: string) => p.trim()) : [];
  const realOffersData = offers
    .filter(o => {
      if (selectedPlatforms.length === 0) return true;
      const oPlatformLabel = PLATFORM_LABELS[o.platform?.toLowerCase()] || o.platform;
      return selectedPlatforms.includes(oPlatformLabel);
    })
    .map(offer => {
    const matchingSales = rawSales.filter((s: any) => {
      let pMatch = false
      const sPlatform = (s.platform || '').toLowerCase().replace(/_/g, ' ')
      const oPlatform = (offer.platform || '').toLowerCase().replace(/_/g, ' ')
      if (sPlatform.includes(oPlatform) || oPlatform.includes(sPlatform) || oPlatform === sPlatform) pMatch = true

      const offerDate = new Date(offer.startDate).getTime()
      const saleDate = new Date(s.weekStart || s.weekEnd).getTime()
      
      let dMatch = false
      if (offer.type === 'weekly') {
        const diff = Math.abs(saleDate - offerDate)
        if (diff <= 7 * 24 * 60 * 60 * 1000) dMatch = true
      } else {
        const oD = new Date(offer.startDate)
        const sD = new Date(s.weekStart || s.weekEnd)
        if (oD.getMonth() === sD.getMonth() && oD.getFullYear() === sD.getFullYear()) dMatch = true
      }

      return pMatch && dMatch
    })

    const totalOrders = matchingSales.reduce((sum: number, s: any) => sum + (Number(s.totalOrders) || 0), 0)
    const totalGrossSales = matchingSales.reduce((sum: number, s: any) => sum + (Number(s.grossSales) || 0), 0)
    const totalRevenue = matchingSales.reduce((sum: number, s: any) => sum + (Number(s.netPaid || s.grossSales) || 0), 0)
    const deductions = totalGrossSales - totalRevenue
    const deductionPercent = totalGrossSales > 0 ? ((deductions / totalGrossSales) * 100).toFixed(1) : '0.0'
    const roi = offer.amount > 0 ? Math.round(((totalRevenue - offer.amount) / offer.amount) * 100) : 0
    
    return {
      id: offer.id,
      startDate: offer.startDate ? new Date(offer.startDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '-',
      platform: PLATFORM_LABELS[offer.platform] || offer.platform,
      notes: offer.notes,
      spend: offer.amount,
      orders: totalOrders,
      grossSales: totalGrossSales,
      deductions: deductions,
      deductionPercent: deductionPercent,
      revenue: totalRevenue,
      ROI: totalRevenue > 0 ? `${roi}%` : 'Pending'
    }
  })

  if(realOffersData.length === 0) realOffersData.push({ id: 'none', startDate: '-', notes: '', platform: 'No active marketing spend found for this period', spend: 0, orders: 0, grossSales: 0, deductions: 0, deductionPercent: '0.0', revenue: 0, ROI: 'N/A' });

// --- Weekly Comparison Data Logic ---
  const uniqueWeeksSet = new Set<string>();
  rawSales.forEach((s: any) => { if (s.weekStart) uniqueWeeksSet.add(s.weekStart); });
  const uniqueWeeks = Array.from(uniqueWeeksSet).sort((a: any, b: any) => new Date(b).getTime() - new Date(a).getTime());

  // We want the last 6 weeks (from the latest available date)
  const latest6WeeksDates = uniqueWeeks.slice(0, 6).reverse(); // oldest to newest
  const previous6WeeksDates = uniqueWeeks.slice(6, 12).reverse();

  const getWeeklyStats = (weekDates: string[]) => {
    const weeklyData = weekDates.map(dateStr => {
      const weekSales = rawSales.filter((s: any) => s.weekStart === dateStr);
      const wSales = weekSales.reduce((sum: number, s: any) => sum + (s.grossSales || 0), 0);
      const wOrders = weekSales.reduce((sum: number, s: any) => sum + (s.totalOrders || 0), 0);
      const wNetPaid = weekSales.reduce((sum: number, s: any) => sum + (s.netPaid || 0), 0);

      const d = new Date(dateStr);
      const endD = new Date(d.getTime() + 7 * 86400000 - 1);
      const formatD = (date: Date) => date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

      const wExp = (r?.expenses?.items || []).filter((e: any) => {
        const ed = new Date(e.date);
        return ed >= d && ed <= endD;
      }).reduce((sum: number, e: any) => sum + (e.amount || 0), 0);

      const wSupp = (r?.suppliers?.items || []).filter((s: any) => {
        const sd = new Date(s.invoiceDate);
        return sd >= d && sd <= endD;
      }).reduce((sum: number, s: any) => sum + (s.amount || 0), 0);

      const wWages = (r?.expenses?.wages || []).filter((wg: any) => {
        const wd = new Date(wg.weekEnd);
        return wd >= d && wd <= endD;
      }).reduce((sum: number, wg: any) => sum + (wg.amount || 0), 0);

      const wProfit = Number((wNetPaid - wExp - wSupp - wWages).toFixed(2));
      const mapKey = dateStr.split('T')[0];
      const wSuppliers = weeklyMap[mapKey]?.suppliers || 0;

      const w1 = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
      const isoWeek = 1 + Math.round(((d.getTime() - w1.getTime()) / 86400000 - 3 + (w1.getUTCDay() + 6) % 7) / 7);

      return {
        dateStr,
        name: `Week ${isoWeek}`,
        dateRange: `${formatD(d)} - ${formatD(endD)}`,
        sales: Number(wSales.toFixed(2)),
        netSales: Number(wNetPaid.toFixed(2)),
        orders: wOrders,
        aov: wOrders > 0 ? wSales / wOrders : 0,
        profit: wProfit,
        suppliers: wSuppliers
      };
    });

    const totalSales = weeklyData.reduce((sum, w) => sum + w.sales, 0);
    const totalOrders = weeklyData.reduce((sum, w) => sum + w.orders, 0);
    const totalProfit = weeklyData.reduce((sum, w) => sum + w.profit, 0);
    const totalAov = totalOrders > 0 ? totalSales / totalOrders : 0;

    return { weeklyData, totalSales, totalOrders, totalProfit, aov: totalAov };
  };

  const curr6Stats = getWeeklyStats(latest6WeeksDates);
  const prev6Stats = getWeeklyStats(previous6WeeksDates);

  const calcTrend = (curr: number, prev: number) => {
    if (prev === 0) return curr > 0 ? 100 : 0;
    return ((curr - prev) / prev) * 100;
  };

  const trendSales = calcTrend(curr6Stats.totalSales, prev6Stats.totalSales);
  const trendOrders = calcTrend(curr6Stats.totalOrders, prev6Stats.totalOrders);
  const trendAov = calcTrend(curr6Stats.aov, prev6Stats.aov);
  const trendProfit = calcTrend(curr6Stats.totalProfit, prev6Stats.totalProfit);

  

  const customExpensePieData = [
    { name: 'Supplier Purchases', value: totalSuppliers },
    { name: 'Staff Wages', value: staffWages },
    { name: 'Utilities', value: utilities },
    { name: 'Ad Spend', value: adSpends },
    { name: 'Other Expenses', value: Math.max(0, otherExpenses) }
  ].filter(e => e.value > 0);
  const customExpensePieTotal = customExpensePieData.reduce((sum, e) => sum + e.value, 0);

  const customSalesPieData = platformData.map((p: any) => ({
    name: p.name,
    value: p.sales
  })).filter((e: any) => e.value > 0);
  const customSalesPieTotal = customSalesPieData.reduce((sum, e) => sum + e.value, 0);

  const chartColors = ['#3b82f6', '#10b981', '#f97316', '#ec4899', '#a855f7', '#eab308', '#06b6d4'];

  const getDynamicSubtitle = () => {
    let parts: string[] = []
    if (filter.preset === 'specific_period' && filter.year !== 'all') {
      const monthNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
      if (filter.month !== 'all') {
        const m = parseInt(filter.month || '0')
        parts.push(`${monthNames[m]} ${filter.year}`)
        if (filter.week !== 'all') {
          const date = new Date(Date.UTC(parseInt(filter.year), m, 1))
          while (date.getUTCDay() !== 0) date.setUTCDate(date.getUTCDate() + 1)
          let weekNum = 1
          while (date.getUTCMonth() === m) {
            if (weekNum.toString() === filter.week) {
              parts.push(`Week ${weekNum} (ending Sun, ${date.getUTCDate()} ${monthNames[m]})`)
              break
            }
            date.setUTCDate(date.getUTCDate() + 7)
            weekNum++
          }
        }
      } else {
        parts.push(`Year ${filter.year}`)
      }
    } else if (filter.preset === 'all_time') {
      parts.push('All Time')
    } else if (filter.preset === 'last_week') {
      parts.push('Last Week')
    } else if (filter.preset === 'last_4_weeks') {
      parts.push('Last 4 Weeks')
    } else if (filter.preset === 'this_month') {
      parts.push('This Month')
    } else if (filter.preset === 'last_month') {
      parts.push('Last Month')
    }
    return parts.join(' | ') || 'All Time'
  }

  const getPdfFilename = () => {
    const clientName = session?.user?.clientName ?? 'Hungry Birds'
    let periodText = 'All Time'
    if (filter.preset === 'specific_period' && filter.year !== 'all') {
      const fullMonthNames = ['January','February','March','April','May','June','July','August','September','October','November','December']
      if (filter.month !== 'all') {
        const m = parseInt(filter.month || '0')
        periodText = `${fullMonthNames[m]} ${filter.year}`
        if (filter.week !== 'all') {
          const date = new Date(Date.UTC(parseInt(filter.year), m, 1))
          while (date.getUTCDay() !== 0) date.setUTCDate(date.getUTCDate() + 1)
          let weekNum = 1
          while (date.getUTCMonth() === m) {
            if (weekNum.toString() === filter.week) {
              periodText = `Week ${weekNum} (ending Sun ${date.getUTCDate()} ${fullMonthNames[m]} ${filter.year})`
              break
            }
            date.setUTCDate(date.getUTCDate() + 7)
            weekNum++
          }
        }
      } else {
        periodText = `Year ${filter.year}`
      }
    } else if (filter.preset === 'all_time') {
      periodText = 'All Time'
    } else if (filter.preset === 'this_month') {
      const fullMonthNames = ['January','February','March','April','May','June','July','August','September','October','November','December']
      const now = new Date()
      periodText = `${fullMonthNames[now.getMonth()]} ${now.getFullYear()}`
    } else if (filter.preset === 'last_week') {
      periodText = 'Last Week'
    } else if (filter.preset === 'last_4_weeks') {
      periodText = 'Last 4 Weeks'
    } else if (filter.preset === 'last_month') {
      periodText = 'Last Month'
    }

    if (platform) {
      periodText += ` - ${platform}`
    }

    return `${clientName} - ${periodText}`
  }

  return (
    <div id="hungry-birds-export-area" className="space-y-8 pb-10 max-w-full min-w-0">
      {/* Header & Filter Controls Section */}
      <div className="flex flex-col gap-6 relative z-10">
        
        {/* Tier 1: Dynamic Title & PDF Export Button */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between mb-2 relative gap-4">
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/hungry-birds-logo.jpg" alt="Hungry Birds Logo" className="h-11 w-auto rounded-xl shadow-md border border-slate-200 dark:border-[#1f2947] shrink-0" />
            <div>
              <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tracking-tight break-words">
                {session?.user?.clientName ?? 'Hungry Birds'}
              </h1>
              <p className="text-slate-500 dark:text-slate-400 mt-0.5 font-medium">{getDynamicSubtitle()}</p>
            </div>
          </div>
          <div className="print:hidden self-start sm:self-auto" data-html2canvas-ignore="true">
            <button
              onClick={() => exportToPDF('hungry-birds-export-area', getPdfFilename())}
              className="bg-gradient-to-r from-black/[0.04] dark:from-white/[0.04] via-[#E5B869]/10 to-black/[0.04] dark:to-white/[0.04] border border-[#E5B869]/30 shadow-xl shadow-black/40 dark:shadow-none rounded-xl px-4 py-2.5 text-slate-900 dark:text-white hover:text-blue-300 hover:bg-slate-200 dark:hover:bg-[#1a2235] text-sm font-bold transition flex items-center gap-2 shadow-lg cursor-pointer whitespace-nowrap"
            >
              <span>📄</span> Export PDF Report
            </button>
          </div>
        </div>

        {/* Tier 2: Filter Toolbar (Single Brand - No Store Tabs) */}
        {activeTab !== 'offers' && (
          <>
            <div className="w-full max-w-full bg-gradient-to-r from-black/[0.04] dark:from-white/[0.04] via-[#E5B869]/10 to-black/[0.04] dark:to-white/[0.04] border border-[#E5B869]/30 shadow-xl shadow-black/40 dark:shadow-none rounded-2xl p-2.5 sm:p-3 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3 sm:gap-4 print:hidden shadow-lg backdrop-blur-sm">
              {/* Left Side: Platform toggle tabs & selector */}
              <div className="flex flex-wrap items-center gap-3">
                <MultiPlatformFilter selectedPlatforms={platform} onChange={setPlatform} options={HB_PLATFORMS} />
              </div>

              {/* Right Side: DateFilter & Reset */}
              <div className="flex flex-wrap items-center gap-3">
                <div className="bg-slate-50 dark:bg-[#0e121b] border border-slate-200 dark:border-[#1f2947] rounded-xl px-4 py-2 flex gap-2 items-center">
                  <div className="text-slate-500 dark:text-slate-400 opacity-70 mr-1 text-sm">📅</div>
                  <DateFilter filter={filter} setFilter={setFilter} />
                </div>
                
                <button
                  onClick={() => { setFilter(defaultDateFilter()); setPlatform(''); }}
                  className="bg-slate-50 dark:bg-[#0e121b] border border-slate-200 dark:border-[#1f2947] rounded-xl px-4 py-2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white text-xs font-bold transition cursor-pointer"
                >
                  Reset
                </button>
              </div>
            </div>

            {/* Active Filters Bar */}
            <ActiveFilters
              platform={platform}
              onClearPlatform={() => setPlatform('')}
              filter={filter}
              onClearFilter={() => setFilter(defaultDateFilter())}
              onClearAll={() => { setFilter(defaultDateFilter()); setPlatform(''); }}
              className="px-1"
            />
          </>
        )}
      </div>

      <div className={activeTab === 'overview' ? 'flex flex-col gap-8' : 'hidden'}>
        {/* Primary KPIs - 5 cards */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-4">
        <div className="bg-gradient-to-r from-black/[0.04] dark:from-white/[0.04] via-[#E5B869]/10 to-black/[0.04] dark:to-white/[0.04] border border-[#E5B869]/30 shadow-xl shadow-black/40 dark:shadow-none rounded-2xl p-3.5 sm:p-4 lg:p-3.5 xl:p-5 shadow-lg min-w-0 overflow-hidden flex flex-col justify-between">
          <div className="text-[10px] sm:text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1 truncate">Total Orders</div>
          <div className="text-base sm:text-lg md:text-xl lg:text-[1.15rem] xl:text-2xl font-black text-slate-900 dark:text-white tracking-tight tabular-nums truncate">{orders}</div>
        </div>
        <div className="bg-gradient-to-r from-black/[0.04] dark:from-white/[0.04] via-[#E5B869]/10 to-black/[0.04] dark:to-white/[0.04] border border-[#E5B869]/30 shadow-xl shadow-black/40 dark:shadow-none rounded-2xl p-3.5 sm:p-4 lg:p-3.5 xl:p-5 shadow-lg min-w-0 overflow-hidden flex flex-col justify-between">
          <div className="text-[10px] sm:text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1 truncate">Gross Sales</div>
          <div className="text-base sm:text-lg md:text-xl lg:text-[1.15rem] xl:text-2xl font-black text-slate-900 dark:text-white tracking-tight tabular-nums truncate">{gbp(totalSales)}</div>
        </div>
        <div className="bg-gradient-to-r from-black/[0.04] dark:from-white/[0.04] via-[#E5B869]/10 to-black/[0.04] dark:to-white/[0.04] border border-[#E5B869]/30 shadow-xl shadow-black/40 dark:shadow-none rounded-2xl p-3.5 sm:p-4 lg:p-3.5 xl:p-5 shadow-lg min-w-0 overflow-hidden flex flex-col justify-between">
          <div className="text-[10px] sm:text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1 truncate">Net Sales</div>
          <div className="text-base sm:text-lg md:text-xl lg:text-[1.15rem] xl:text-2xl font-black text-slate-900 dark:text-white tracking-tight tabular-nums truncate">{gbp(r?.sales?.totalNetPaid ?? 0)}</div>
        </div>
        <div className="bg-gradient-to-r from-black/[0.04] dark:from-white/[0.04] via-[#E5B869]/10 to-black/[0.04] dark:to-white/[0.04] border border-[#E5B869]/30 shadow-xl shadow-black/40 dark:shadow-none rounded-2xl p-3.5 sm:p-4 lg:p-3.5 xl:p-5 shadow-lg min-w-0 overflow-hidden flex flex-col justify-between">
          <div className="text-[10px] sm:text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1 truncate">Total Expenses</div>
          <div className="text-base sm:text-lg md:text-xl lg:text-[1.15rem] xl:text-2xl font-black text-slate-900 dark:text-white tracking-tight tabular-nums truncate">{gbp(totalExpenses + totalSuppliers)}</div>
        </div>

        <div className="col-span-2 sm:col-span-2 md:col-span-1 lg:col-span-1 bg-white dark:bg-[#111520] border border-slate-200 dark:border-[#E5B869]/30 rounded-2xl p-3.5 sm:p-4 lg:p-3.5 xl:p-5 shadow-sm dark:shadow-[#E5B869]/5 dark:shadow-xl min-w-0 overflow-hidden flex flex-col justify-between">
          <div className={`text-[10px] sm:text-[11px] font-bold ${netProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'} uppercase tracking-wider mb-1 truncate`}>Net Profit</div>
          <div className={`text-lg sm:text-xl md:text-2xl lg:text-xl xl:text-3xl font-black ${netProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'} tracking-tight tabular-nums truncate`}>{gbp(netProfit)}</div>
        </div>
      </div>

      {/* Expense Breakdown Strip — 7 tiles */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-7 gap-2 sm:gap-3">
        <div className="bg-gradient-to-r from-black/[0.04] dark:from-white/[0.04] via-[#E5B869]/10 to-black/[0.04] dark:to-white/[0.04] border border-[#E5B869]/30 shadow-sm rounded-2xl p-3 sm:p-3.5 flex flex-col justify-between min-w-0 overflow-hidden">
          <div className="text-[10px] sm:text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1 truncate flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-red-500 shrink-0"></span>
            <span className="truncate">Commissions</span>
          </div>
          <div className="text-sm sm:text-base md:text-lg font-black text-slate-900 dark:text-white tracking-tight tabular-nums truncate">{gbp(totalCommission)}</div>
          <div className="text-[10px] font-semibold text-slate-400 dark:text-slate-500 mt-0.5">{costRatio(totalCommission)}</div>
        </div>
        <div className="bg-gradient-to-r from-black/[0.04] dark:from-white/[0.04] via-[#E5B869]/10 to-black/[0.04] dark:to-white/[0.04] border border-[#E5B869]/30 shadow-sm rounded-2xl p-3 sm:p-3.5 flex flex-col justify-between min-w-0 overflow-hidden">
          <div className="text-[10px] sm:text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1 truncate flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-pink-500 shrink-0"></span>
            <span className="truncate">Ad Spend</span>
          </div>
          <div className="text-sm sm:text-base md:text-lg font-black text-slate-900 dark:text-white tracking-tight tabular-nums truncate">{gbp(adSpends)}</div>
          <div className="text-[10px] font-semibold text-slate-400 dark:text-slate-500 mt-0.5">{costRatio(adSpends)}</div>
        </div>
        <div className="bg-gradient-to-r from-black/[0.04] dark:from-white/[0.04] via-[#E5B869]/10 to-black/[0.04] dark:to-white/[0.04] border border-[#E5B869]/30 shadow-sm rounded-2xl p-3 sm:p-3.5 flex flex-col justify-between min-w-0 overflow-hidden">
          <div className="text-[10px] sm:text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1 truncate flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-sky-500 shrink-0"></span>
            <span className="truncate">Utilities</span>
          </div>
          <div className="text-sm sm:text-base md:text-lg font-black text-slate-900 dark:text-white tracking-tight tabular-nums truncate">{gbp(utilities)}</div>
          <div className="text-[10px] font-semibold text-slate-400 dark:text-slate-500 mt-0.5">{costRatio(utilities)}</div>
        </div>
        <div className="bg-gradient-to-r from-black/[0.04] dark:from-white/[0.04] via-[#E5B869]/10 to-black/[0.04] dark:to-white/[0.04] border border-[#E5B869]/30 shadow-sm rounded-2xl p-3 sm:p-3.5 flex flex-col justify-between min-w-0 overflow-hidden">
          <div className="text-[10px] sm:text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1 truncate flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-purple-500 shrink-0"></span>
            <span className="truncate">Wages</span>
          </div>
          <div className="text-sm sm:text-base md:text-lg font-black text-slate-900 dark:text-white tracking-tight tabular-nums truncate">{gbp(staffWages)}</div>
          <div className="text-[10px] font-semibold text-slate-400 dark:text-slate-500 mt-0.5">{costRatio(staffWages)}</div>
        </div>
        <div className="bg-gradient-to-r from-black/[0.04] dark:from-white/[0.04] via-[#E5B869]/10 to-black/[0.04] dark:to-white/[0.04] border border-[#E5B869]/30 shadow-sm rounded-2xl p-3 sm:p-3.5 flex flex-col justify-between min-w-0 overflow-hidden">
          <div className="text-[10px] sm:text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1 truncate flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"></span>
            <span className="truncate">Suppliers</span>
          </div>
          <div className="text-sm sm:text-base md:text-lg font-black text-slate-900 dark:text-white tracking-tight tabular-nums truncate">{gbp(totalSuppliers)}</div>
          <div className="text-[10px] font-semibold text-slate-400 dark:text-slate-500 mt-0.5">{costRatio(totalSuppliers)}</div>
        </div>
        <div className="bg-gradient-to-r from-black/[0.04] dark:from-white/[0.04] via-[#E5B869]/10 to-black/[0.04] dark:to-white/[0.04] border border-[#E5B869]/30 shadow-sm rounded-2xl p-3 sm:p-3.5 flex flex-col justify-between min-w-0 overflow-hidden">
          <div className="text-[10px] sm:text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1 truncate flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0"></span>
            <span className="truncate">Others</span>
          </div>
          <div className="text-sm sm:text-base md:text-lg font-black text-slate-900 dark:text-white tracking-tight tabular-nums truncate">{gbp(otherExpenses)}</div>
          <div className="text-[10px] font-semibold text-slate-400 dark:text-slate-500 mt-0.5">{costRatio(otherExpenses)}</div>
        </div>
        <div className="bg-purple-500/10 border border-purple-500/30 shadow-sm rounded-2xl p-3 sm:p-3.5 flex flex-col justify-between min-w-0 overflow-hidden">
          <div className="text-[10px] sm:text-[11px] font-bold text-purple-700 dark:text-purple-300 uppercase tracking-wider mb-1 truncate flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-purple-600 shrink-0"></span>
            <span className="truncate">Total Expenses</span>
          </div>
          <div className="text-sm sm:text-base md:text-lg font-black text-purple-800 dark:text-purple-200 tracking-tight tabular-nums truncate">{gbp(totalExpenses + totalSuppliers)}</div>
          <div className="text-[10px] font-semibold text-purple-600/80 dark:text-purple-300/80 mt-0.5">{costRatio(totalExpenses + totalSuppliers)}</div>
        </div>
      </div>

      {/* Analytics Split: Profit Summary & Platform Performance */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        
        {/* Left Column: Waterfall Profit Summary */}
        <div className="bg-gradient-to-r from-black/[0.04] dark:from-white/[0.04] via-[#E5B869]/10 to-black/[0.04] dark:to-white/[0.04] border border-[#E5B869]/30 shadow-xl shadow-black/40 dark:shadow-none rounded-3xl p-8 shadow-2xl flex flex-col justify-between relative overflow-hidden z-0">
          <div className="absolute -top-32 -left-32 w-80 h-80 bg-emerald-500/10 blur-[100px] -z-10 rounded-full mix-blend-screen pointer-events-none"></div>
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-6 flex items-center gap-3">
              <span className="w-8 h-8 rounded-lg bg-emerald-500/10 text-slate-900 dark:text-white flex items-center justify-center border border-slate-200 dark:border-[#E5B869]/20 shadow-inner text-lg">
                💰
              </span>
              Profit Summary
            </h2>
            
            <div className="mb-6 border-b border-slate-200 dark:border-[#1f2947] pb-4 flex justify-between items-end">
              <span className="text-slate-600 dark:text-slate-300 font-bold text-lg">Gross Sales</span>
              <span className="text-slate-900 dark:text-white font-bold text-2xl">{gbp(totalSales)}</span>
            </div>

            <div className="text-xs font-semibold text-slate-500 uppercase tracking-widest mb-3">LESS:</div>
            <ul className="space-y-3.5 font-normal">
              <li className="text-sm">
                <div className="flex justify-between items-center mb-1">
                  <span className="text-slate-700 dark:text-slate-200 font-semibold flex items-center gap-2 text-sm">
                    <span className="w-2 h-2 rounded-full bg-red-400"></span>
                    Commission
                  </span>
                  <span className="text-red-400 font-bold text-sm">-{gbp(totalCommission)}</span>
                </div>
                {Object.entries(r?.sales?.byPlatform || {}).some(([_, d]: any) => d.commission > 0) && (
                  <ul className="pl-4 space-y-1 border-l border-slate-200/50 dark:border-[#1f2947]/50 ml-1 my-1">
                    {Object.entries(r?.sales?.byPlatform || {}).map(([name, data]: any) => {
                      if (!data.commission) return null
                      return (
                        <li key={name} className="flex justify-between items-center text-xs text-slate-500 dark:text-slate-400">
                          <span>{PLATFORM_LABELS[name] ?? name}</span>
                          <span className="font-medium text-slate-600 dark:text-slate-300">-{gbp(data.commission)}</span>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </li>

              <li className="text-sm">
                <div className="flex justify-between items-center mb-1">
                  <span className="text-slate-700 dark:text-slate-200 font-semibold flex items-center gap-2 text-sm">
                    <span className="w-2 h-2 rounded-full bg-yellow-400"></span>
                    Ad Spends & Promoted
                  </span>
                  <span className="text-red-400 font-bold text-sm">-{gbp(adSpends)}</span>
                </div>
                {Object.entries(r?.sales?.byPlatform || {}).some(([_, d]: any) => d.adSpends > 0) && (
                  <ul className="pl-4 space-y-1 border-l border-slate-200/50 dark:border-[#1f2947]/50 ml-1 my-1">
                    {Object.entries(r?.sales?.byPlatform || {}).map(([name, data]: any) => {
                      if (!data.adSpends) return null
                      return (
                        <li key={name} className="flex justify-between items-center text-xs text-slate-500 dark:text-slate-400">
                          <span>{PLATFORM_LABELS[name] ?? name}</span>
                          <span className="font-medium text-slate-600 dark:text-slate-300">-{gbp(data.adSpends)}</span>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </li>

              <li className="text-sm">
                <div className="flex justify-between items-center mb-1">
                  <span className="text-slate-700 dark:text-slate-200 font-semibold flex items-center gap-2 text-sm">
                    <span className="w-2 h-2 rounded-full bg-pink-400"></span>
                    Other Deductions
                  </span>
                  <span className="text-red-400 font-bold text-sm">-{gbp(vat)}</span>
                </div>
                {Object.entries(r?.sales?.byPlatform || {}).some(([_, d]: any) => (d.grossSales - d.netPaid - d.commission - d.adSpends) > 0) && (
                  <ul className="pl-4 space-y-1 border-l border-slate-200/50 dark:border-[#1f2947]/50 ml-1 my-1">
                    {Object.entries(r?.sales?.byPlatform || {}).map(([name, data]: any) => {
                      const otherDed = data.grossSales - data.netPaid - (data.commission || 0) - (data.adSpends || 0)
                      if (otherDed <= 0) return null
                      return (
                        <li key={name} className="flex justify-between items-center text-xs text-slate-500 dark:text-slate-400">
                          <span>{PLATFORM_LABELS[name] ?? name}</span>
                          <span className="font-medium text-slate-600 dark:text-slate-300">-{gbp(otherDed)}</span>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </li>

              <li className="text-sm">
                <div className="flex justify-between items-center mb-1">
                  <span className="text-slate-700 dark:text-slate-200 font-semibold flex items-center gap-2 text-sm">
                    <span className="w-2 h-2 rounded-full bg-cyan-400"></span>
                    Utilities
                  </span>
                  <span className="text-red-400 font-bold text-sm">-{gbp(utilities)}</span>
                </div>
                {Object.keys(utilitiesBreakdown).length > 0 && (
                  <ul className="pl-4 space-y-1 border-l border-slate-200/50 dark:border-[#1f2947]/50 ml-1 my-1">
                    {Object.entries(utilitiesBreakdown).map(([name, amount]: any) => (
                      <li key={name} className="flex justify-between items-center text-xs text-slate-500 dark:text-slate-400">
                        <span>{name}</span>
                        <span className="font-medium text-slate-600 dark:text-slate-300">-{gbp(amount)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>

              <li className="text-sm">
                <div className="flex justify-between items-center mb-1">
                  <span className="text-slate-700 dark:text-slate-200 font-semibold text-sm">Supplier Purchases</span>
                  <span className="text-red-400 font-bold text-sm">-{gbp(totalSuppliers)}</span>
                </div>
                {Object.keys(suppliersBreakdown).length > 0 && (
                  <ul className="pl-4 space-y-1 border-l border-slate-200/50 dark:border-[#1f2947]/50 ml-1 my-1">
                    {Object.entries(suppliersBreakdown).map(([name, amount]: any) => (
                      <li key={name} className="flex justify-between items-center text-xs text-slate-500 dark:text-slate-400">
                        <span>{name}</span>
                        <span className="font-medium text-slate-600 dark:text-slate-300">-{gbp(amount)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>

              <li className="text-sm">
                <div className="flex justify-between items-center mb-1">
                  <span className="text-slate-700 dark:text-slate-200 font-semibold text-sm">Staff Wages</span>
                  <span className="text-red-400 font-bold text-sm">-{gbp(staffWages)}</span>
                </div>
                {Object.keys(wagesBreakdown).length > 0 && (
                  <ul className="pl-4 space-y-1 border-l border-slate-200/50 dark:border-[#1f2947]/50 ml-1 my-1">
                    {Object.entries(wagesBreakdown).map(([name, amount]: any) => (
                      <li key={name} className="flex justify-between items-center text-xs text-slate-500 dark:text-slate-400">
                        <span>{name}</span>
                        <span className="font-medium text-slate-600 dark:text-slate-300">-{gbp(amount)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>

              <li className="text-sm">
                <div className="flex justify-between items-center mb-1">
                  <span className="text-slate-700 dark:text-slate-200 font-semibold text-sm">Other Expenses</span>
                  <span className="text-red-400 font-bold text-sm">-{gbp(otherExpenses)}</span>
                </div>
                {Object.keys(otherBreakdown).length > 0 && (
                  <ul className="pl-4 space-y-1 border-l border-slate-200/50 dark:border-[#1f2947]/50 ml-1 my-1">
                    {Object.entries(otherBreakdown).map(([name, amount]: any) => (
                      <li key={name} className="flex justify-between items-center text-xs text-slate-500 dark:text-slate-400">
                        <span>{name}</span>
                        <span className="font-medium text-slate-600 dark:text-slate-300">-{gbp(amount)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            </ul>
          </div>

          <div className="mt-8 pt-6 border-t border-slate-200 dark:border-[#E5B869]/20 flex justify-between items-center">
            <span className={`font-bold text-xl tracking-tight ${netProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>= Net Profit</span>
            <span className={`font-bold text-2xl ${netProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>{gbp(netProfit)}</span>
          </div>
        </div>

        {/* Right Column (2 cols wide): Platform Performance Table */}
        <div className="lg:col-span-2 bg-gradient-to-r from-black/[0.04] dark:from-white/[0.04] via-[#E5B869]/10 to-black/[0.04] dark:to-white/[0.04] border border-[#E5B869]/30 shadow-xl shadow-black/40 dark:shadow-none rounded-3xl p-5 sm:p-8 shadow-2xl flex flex-col justify-between relative overflow-hidden z-0">
          <div className="absolute -bottom-32 -right-32 w-80 h-80 bg-blue-500/10 blur-[100px] -z-10 rounded-full mix-blend-screen pointer-events-none"></div>
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-6 sm:mb-8 flex items-center gap-3">
              <span className="w-8 h-8 rounded-lg bg-blue-500/10 text-slate-900 dark:text-white flex items-center justify-center border border-blue-500/20 shadow-inner text-lg">
                📊
              </span>
              Platform Performance
            </h2>
            <div className="overflow-x-auto w-full -webkit-overflow-scrolling-touch">
              <table className="w-full text-left text-sm whitespace-nowrap min-w-[550px]">
                <thead>
                  <tr className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-[#1f2947]">
                    <th className="pb-3 font-semibold uppercase tracking-wider text-xs">Platform</th>
                    <th className="pb-3 font-semibold uppercase tracking-wider text-xs text-right">Orders</th>
                    <th className="pb-3 font-semibold uppercase tracking-wider text-xs text-right">Sales</th>
                    <th className="pb-3 font-semibold uppercase tracking-wider text-xs text-right">Deductions</th>
                    <th className="pb-3 font-semibold uppercase tracking-wider text-xs text-right">%</th>
                    <th className="pb-3 font-semibold uppercase tracking-wider text-xs text-right text-slate-900 dark:text-white">Net Received</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1f2947]">
                  {platformData.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500 font-medium">No platform data available</td>
                    </tr>
                  ) : (
                    platformData.map((p: any, i: number) => (
                      <tr key={i} className="hover:bg-black/5 dark:hover:bg-white/5 transition-colors group">
                        <td className="py-3.5 font-semibold text-slate-700 dark:text-slate-200 text-sm">{p.name}</td>
                        <td className="py-3.5 text-slate-600 dark:text-slate-300 text-right font-medium text-sm">{p.orders}</td>
                        <td className="py-3.5 text-slate-900 dark:text-white text-right font-bold text-sm">{gbp(p.sales)}</td>
                        <td className="py-3.5 text-red-400 text-right font-bold text-sm">{gbp(p.deductions)}</td>
                        <td className="py-3.5 text-slate-500 dark:text-slate-400 text-right font-medium text-xs">
                          {p.sales > 0 ? ((p.deductions / p.sales) * 100).toFixed(1) : '0.0'}%
                        </td>
                        <td className="py-3.5 text-slate-900 dark:text-white text-right font-bold text-sm">{gbp(p.net)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Visual Distribution Charts Stacked Vertically under Platform Performance */}
            <div className="mt-8 pt-6 border-t border-slate-200 dark:border-[#1f2947] flex flex-col gap-5">
              
              {/* Sales Distribution */}
              <div className="space-y-2">
                <div className="flex justify-between items-center text-sm font-bold text-slate-900 dark:text-white">
                  <span className="flex items-center gap-2"><span className="text-slate-900 dark:text-white">📈</span> Sales Distribution</span>
                  <span className="text-slate-900 dark:text-white font-bold text-xs">{gbp(totalSales)}</span>
                </div>
                <div className="space-y-1.5">
                  {platformData.map((p: any, idx: number) => (
                    <div key={idx} className="space-y-1">
                      <div className="flex justify-between items-center text-xs">
                        <span className="text-slate-600 dark:text-slate-300 font-medium">{p.name}</span>
                        <span className="text-slate-900 dark:text-white font-bold text-xs">{gbp(p.sales)}</span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-50 dark:bg-[#0e121b] rounded-full overflow-hidden border border-slate-200 dark:border-[#1f2947]">
                        <div 
                          style={{ width: `${Math.min(100, Math.max(3, (p.sales / maxSales) * 100))}%` }} 
                          className="h-full bg-gradient-to-r from-blue-600 to-blue-400 rounded-full"
                        ></div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Expense Distribution */}
              <div className="space-y-2">
                <div className="flex justify-between items-center text-sm font-bold text-slate-900 dark:text-white">
                  <span className="flex items-center gap-2"><span className="text-slate-900 dark:text-white">💸</span> Expense Distribution</span>
                  <span className="text-slate-900 dark:text-white font-bold text-xs">{gbp(combinedTotalCost)}</span>
                </div>
                <div className="space-y-1.5">
                  {expenseDistributionList.map((item: any, idx: number) => {
                    const pct = combinedTotalCost > 0 ? ((item.amount / combinedTotalCost) * 100).toFixed(1) : '0.0'
                    return (
                      <div key={idx} className="space-y-1">
                        <div className="flex justify-between items-center text-xs">
                          <span className="text-slate-600 dark:text-slate-300 font-medium">{item.name}</span>
                          <span className="text-slate-700 dark:text-slate-200 font-bold text-xs">{pct}% <span className="text-slate-500 font-normal">({gbp(item.amount)})</span></span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-50 dark:bg-[#0e121b] rounded-full overflow-hidden border border-slate-200 dark:border-[#1f2947]">
                          <div 
                            style={{ width: `${combinedTotalCost > 0 ? Math.min(100, Math.max(3, (item.amount / combinedTotalCost) * 100)) : 0}%` }} 
                            className={`h-full ${item.color} rounded-full`}
                          ></div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

            </div>
          </div>
        </div>

      </div>
      </div>

        {/* --- WEEKLY TAB --- */}
          <div className={activeTab === 'weekly' ? 'block' : 'hidden'}>
            {curr6Stats.weeklyData.length > 0 ? (
            <div className="w-full mt-2">

              {/* 1. Weekly Sales & Orders */}
              <WeeklySalesOrdersChart data={curr6Stats.weeklyData} isMobile={isMobile} />

              {/* 2. Weekly Net Profit Chart */}
              <div className="bg-gradient-to-r from-black/[0.04] dark:from-white/[0.04] via-[#E5B869]/10 to-black/[0.04] dark:to-white/[0.04] border border-[#E5B869]/30 shadow-xl shadow-black/40 dark:shadow-none rounded-xl p-4 sm:p-6 shadow-xl h-[450px] sm:h-[500px] flex flex-col w-full mb-8">
                <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 mb-6">
                  <h2 className="text-slate-900 dark:text-white font-bold uppercase tracking-wide text-xs sm:text-sm flex items-center">
                    <span className="text-slate-900 dark:text-white mr-2">2.</span>WEEKLY NET PROFIT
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
                    <BarChart data={curr6Stats.weeklyData} margin={{ top: 25, right: isMobile ? -10 : 0, left: isMobile ? -20 : 0, bottom: 40 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1f2947" vertical={false} />
                      <ReferenceLine y={0} stroke="#475569" strokeWidth={1.5} strokeDasharray="3 3" />
                      <XAxis
                        dataKey="name"
                        stroke="#64748b"
                        tick={renderWeeklyXAxisTick(curr6Stats.weeklyData, isMobile)}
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
                          if (!active || !payload || !payload.length) return null;
                          const d = payload[0]?.payload;
                          if (!d) return null;
                          return (
                            <div className="bg-[#0a0c14] border border-[#1f2947] rounded-xl p-3 shadow-2xl text-xs sm:text-sm min-w-[215px]">
                              <div className="font-bold text-white mb-0.5">{d.name}</div>
                              <div className="text-slate-400 text-[11px] mb-2.5">{d.dateRange}</div>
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
                                  <span className={`w-2.5 h-2.5 rounded-full ${d.profit >= 0 ? 'bg-[#10b981]' : 'bg-[#ef4444]'}`}></span>
                                  <span className="text-slate-300 font-bold uppercase text-[11px]">Net Profit:</span>
                                </div>
                                <span className={`font-black ${d.profit >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                                  {gbp(d.profit)}
                                </span>
                              </div>
                            </div>
                          );
                        }}
                      />
                      <Bar dataKey="profit" name="Net Profit (£)" radius={[4, 4, 0, 0]} maxBarSize={60}>
                        {curr6Stats.weeklyData.map((entry: any, index: number) => (
                          <Cell key={`profit-cell-${index}`} fill={entry.profit >= 0 ? '#10b981' : '#ef4444'} />
                        ))}
                        {!isMobile && (
                          <LabelList dataKey="profit" content={renderProfitBarLabel('#10b981', '#ef4444')} />
                        )}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

                {/* 3 Bottom Widgets */}
                <div className="flex flex-col gap-6 w-full mb-8">
                  {/* Top Row: 2 Pies */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 w-full">
                  {/* Sales Mix */}
                  <div className="bg-gradient-to-r from-black/[0.04] dark:from-white/[0.04] via-[#E5B869]/10 to-black/[0.04] dark:to-white/[0.04] border border-[#E5B869]/30 shadow-xl shadow-black/40 dark:shadow-none rounded-xl p-4 sm:p-6 shadow-xl flex flex-col items-center">
                    <h2 className="text-slate-900 dark:text-white font-bold mb-4 sm:mb-6 self-start text-base sm:text-lg">Sales Mix</h2>
                    <div className="flex flex-col sm:flex-row w-full items-center gap-6">
                      <div className="w-[220px] h-[220px] relative shrink-0">
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie data={customSalesPieData} cx="50%" cy="50%" innerRadius={70} outerRadius={100} stroke="none" dataKey="value">
                              {customSalesPieData.map((e, i) => <Cell key={i} fill={chartColors[i % chartColors.length]} />)}
                            </Pie>
                            <Tooltip cursor={{ fill: '#1e293b' }} itemStyle={{ color: '#fff' }} contentStyle={{ backgroundColor: '#0a0c14', borderColor: '#1f2947', borderRadius: '8px', color: '#fff' }} formatter={(v: any) => gbp(v)} />
                          </PieChart>
                        </ResponsiveContainer>
                        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                          <span className="text-[#a17a36] dark:text-[#E5B869] font-black text-xl tracking-tighter truncate w-full text-center px-1">{gbp(customSalesPieTotal)}</span>
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-bold uppercase">Total Sales</span>
                        </div>
                      </div>
                      <div className="w-full sm:flex-1 sm:pl-6 flex flex-col gap-2.5">
                        {customSalesPieData.map((d, i) => (
                          <div key={i} className="flex justify-between items-center text-xs sm:text-[13px]">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full shrink-0" style={{ backgroundColor: chartColors[i % chartColors.length] }}></span>
                              <span className="text-slate-600 dark:text-slate-300 font-medium truncate">{d.name}</span>
                            </div>
                            <span className="text-slate-500 dark:text-slate-400 font-semibold shrink-0 ml-2">{((d.value / (customSalesPieTotal || 1)) * 100).toFixed(1)}%</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Expense Breakdown */}
                  <div className="bg-gradient-to-r from-black/[0.04] dark:from-white/[0.04] via-[#E5B869]/10 to-black/[0.04] dark:to-white/[0.04] border border-[#E5B869]/30 shadow-xl shadow-black/40 dark:shadow-none rounded-xl p-4 sm:p-6 shadow-xl flex flex-col items-center">
                    <h2 className="text-slate-900 dark:text-white font-bold mb-4 sm:mb-6 self-start text-base sm:text-lg">Expense Breakdown</h2>
                    <div className="flex flex-col sm:flex-row w-full items-center gap-6">
                      <div className="w-[220px] h-[220px] relative shrink-0">
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie data={customExpensePieData} cx="50%" cy="50%" innerRadius={70} outerRadius={100} stroke="none" dataKey="value">
                              {customExpensePieData.map((e, i) => <Cell key={i} fill={chartColors[i % chartColors.length]} />)}
                            </Pie>
                            <Tooltip cursor={{ fill: '#1e293b' }} itemStyle={{ color: '#fff' }} contentStyle={{ backgroundColor: '#0a0c14', borderColor: '#1f2947', borderRadius: '8px', color: '#fff' }} formatter={(v: any) => gbp(v)} />
                          </PieChart>
                        </ResponsiveContainer>
                        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                          <span className="text-[#a17a36] dark:text-[#E5B869] font-black text-xl tracking-tighter truncate w-full text-center px-1">{gbp(customExpensePieTotal)}</span>
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-bold uppercase text-center leading-tight mt-1">Total<br/>Expenses</span>
                        </div>
                      </div>
                      <div className="w-full sm:flex-1 sm:pl-6 flex flex-col gap-2.5">
                        {customExpensePieData.map((d, i) => (
                          <div key={i} className="flex justify-between items-center text-xs sm:text-[13px]">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full shrink-0" style={{ backgroundColor: chartColors[i % chartColors.length] }}></span>
                              <span className="text-slate-600 dark:text-slate-300 font-medium truncate max-w-[120px]" title={d.name}>{d.name}</span>
                            </div>
                            <span className="text-slate-500 dark:text-slate-400 font-semibold shrink-0 ml-2">{((d.value / (customExpensePieTotal || 1)) * 100).toFixed(1)}%</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  </div>

                  {/* Bottom Row: Supplier Purchases */}
                  <div className="bg-gradient-to-r from-black/[0.04] dark:from-white/[0.04] via-[#E5B869]/10 to-black/[0.04] dark:to-white/[0.04] border border-[#E5B869]/30 shadow-xl shadow-black/40 dark:shadow-none rounded-xl p-4 sm:p-6 shadow-xl flex flex-col w-full h-[350px]">
                    <div className="flex justify-between items-center mb-6">
                      <h2 className="text-slate-900 dark:text-white font-bold text-base sm:text-lg">Supplier Purchases</h2>
                      <span className="text-xs bg-slate-300 dark:bg-[#1f2947] text-slate-600 dark:text-slate-300 px-3 py-1.5 rounded-md border border-[#2a3454] uppercase font-bold tracking-wider">Last 6 Weeks</span>
                    </div>
                    <div className="flex-1 min-h-0 w-full mt-2">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={curr6Stats.weeklyData} margin={{ top: 15, right: isMobile ? 10 : 0, left: isMobile ? -25 : -25, bottom: 40 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#1f2947" vertical={false} />
                          <XAxis 
                            dataKey="name" 
                            stroke="#64748b" 
                            tick={(props: any) => {
                              const { x, y, payload } = props;
                              const data = curr6Stats.weeklyData.find((d: any) => d.name === payload.value);
                              return (
                                <g transform={`translate(${x},${y})`}>
                                  <text x={0} y={0} dy={16} textAnchor="middle" fill="#94a3b8" fontSize={isMobile ? 10 : 12} fontWeight="bold">{payload.value}</text>
                                  {data?.dateRange && (
                                    <text x={0} y={0} dy={30} textAnchor="middle" fill="#64748b" fontSize={isMobile ? 9 : 11}>
                                      {isMobile ? data.dateRange.replace(/ Sept/g, ' Sep').replace(/ Oct/g, ' Oct').replace(/ Aug/g, ' Aug').replace(/ July/g, ' Jul') : data.dateRange}
                                    </text>
                                  )}
                                </g>
                              );
                            }}
                            tickMargin={12} 
                            axisLine={false} 
                            tickLine={false} 
                          />
                          <YAxis stroke="#64748b" tick={{ fill: '#94a3b8', fontSize: isMobile ? 10 : 12 }} axisLine={false} tickLine={false} tickFormatter={(v: any) => '£' + (v >= 1000 ? (v/1000).toFixed(1) + 'k' : v)} />
                          <Tooltip cursor={{ fill: '#1e293b' }} itemStyle={{ color: '#fff' }} contentStyle={{ backgroundColor: '#0a0c14', borderColor: '#1f2947', borderRadius: '8px', color: '#fff' }} formatter={(v: any) => gbp(v)} />
                          <Bar dataKey="suppliers" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={60}>
                            {!isMobile && (
                              <LabelList dataKey="suppliers" position="top" fill="#10b981" fontSize={13} fontWeight="bold" formatter={(v: any) => gbp(v)} offset={8} />
                            )}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </div>

                          </div>
            ) : (
              <div className="bg-gradient-to-r from-black/[0.04] dark:from-white/[0.04] via-[#E5B869]/10 to-black/[0.04] dark:to-white/[0.04] border border-[#E5B869]/30 shadow-xl shadow-black/40 dark:shadow-none rounded-3xl p-16 shadow-2xl flex flex-col items-center justify-center text-center mt-6 w-full">
                <h2 className="text-3xl font-black text-slate-900 dark:text-white mb-3">No Data Available</h2>
                <p className="text-slate-500 dark:text-slate-400 max-w-md">There are no sales records available for the selected period.</p>
              </div>
            )}
          </div>

        {/* --- MONTHLY TAB --- */}
          <div className={activeTab === 'monthly' ? 'block' : 'hidden'}>
            {displayMonthlyData.length > 0 ? (
            <div className="w-full mt-2">

              {/* Main Chart (Dark Theme) */}
              <div className="bg-gradient-to-r from-black/[0.04] dark:from-white/[0.04] via-[#E5B869]/10 to-black/[0.04] dark:to-white/[0.04] border border-[#E5B869]/30 shadow-xl shadow-black/40 dark:shadow-none rounded-xl p-4 sm:p-6 shadow-xl h-[450px] sm:h-[500px] flex flex-col w-full mb-8">
                <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 mb-6">
                  <h2 className="text-slate-900 dark:text-white font-bold uppercase tracking-wide text-xs sm:text-sm">
                    <span className="text-slate-900 dark:text-white mr-2">1.</span>MONTHLY SALES & ORDERS
                  </h2>
                  <div className="flex items-center gap-4 sm:gap-6 text-xs sm:text-[13px] font-bold">
                    <div className="flex items-center gap-2">
                      <span className="w-3 h-3 rounded-full bg-[#3b82f6]"></span> 
                      <span className="text-slate-600 dark:text-slate-300">Sales (£)</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="w-3 h-3 rounded-full bg-[#f97316]"></span> 
                      <span className="text-slate-600 dark:text-slate-300">Orders</span>
                    </div>
                  </div>
                </div>
                <div className="flex-1 min-h-0 w-full overflow-x-auto">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={displayMonthlyData} margin={{ top: 20, right: isMobile ? -10 : 0, left: isMobile ? -20 : 0, bottom: 20 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1f2947" vertical={false} />
                      <XAxis 
                        dataKey="name" 
                        stroke="#64748b" 
                        tick={{ fill: '#94a3b8', fontSize: isMobile ? 10 : 12, fontWeight: 'bold' }} 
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
                        tickFormatter={(v: any) => '£' + (v >= 1000 ? (v/1000).toFixed(0) + 'k' : v)} 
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
                      <Tooltip cursor={{ fill: '#1e293b' }} itemStyle={{ color: '#fff' }} contentStyle={{ backgroundColor: '#0a0c14', borderColor: '#1f2947', borderRadius: '8px', color: '#fff' }} formatter={(v: any, name: string) => name === 'sales' ? gbp(v as number) : v} />
                      
                      <Bar yAxisId="left" dataKey="sales" fill="#3b82f6" radius={[4, 4, 0, 0]} maxBarSize={60}>
                        {!isMobile && (
                          <LabelList dataKey="sales" position="top" fill="#3b82f6" fontSize={12} fontWeight="bold" formatter={(v: any) => gbp(v as number)} offset={8} />
                        )}
                      </Bar>
                      <Bar yAxisId="right" dataKey="orders" fill="#f97316" radius={[4, 4, 0, 0]} maxBarSize={60}>
                        {!isMobile && (
                          <LabelList dataKey="orders" position="top" fill="#f97316" fontSize={12} fontWeight="bold" offset={8} />
                        )}
                      </Bar>
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* 3 Bottom Widgets */}
              <div className="flex flex-col gap-6 w-full mb-8">
                {/* Top Row: 2 Pies */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 w-full">
                  {/* Sales Mix */}
                  <div className="bg-gradient-to-r from-black/[0.04] dark:from-white/[0.04] via-[#E5B869]/10 to-black/[0.04] dark:to-white/[0.04] border border-[#E5B869]/30 shadow-xl shadow-black/40 dark:shadow-none rounded-xl p-4 sm:p-6 shadow-xl flex flex-col items-center">
                    <h2 className="text-slate-900 dark:text-white font-bold mb-4 sm:mb-6 self-start text-base sm:text-lg">Sales Mix</h2>
                    <div className="flex flex-col sm:flex-row w-full items-center gap-6">
                      <div className="w-[220px] h-[220px] relative shrink-0">
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie data={customSalesPieData} cx="50%" cy="50%" innerRadius={70} outerRadius={100} stroke="none" dataKey="value">
                              {customSalesPieData.map((e, i) => <Cell key={i} fill={chartColors[i % chartColors.length]} />)}
                            </Pie>
                            <Tooltip cursor={{ fill: '#1e293b' }} itemStyle={{ color: '#fff' }} contentStyle={{ backgroundColor: '#0a0c14', borderColor: '#1f2947', borderRadius: '8px', color: '#fff' }} formatter={(v: any) => gbp(v)} />
                          </PieChart>
                        </ResponsiveContainer>
                        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-2">
                          <span className="text-[#a17a36] dark:text-[#E5B869] font-black text-xl tracking-tighter truncate w-full text-center">{gbp(customSalesPieTotal)}</span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 font-bold uppercase mt-1">Total Sales</span>
                        </div>
                      </div>
                      <div className="w-full sm:flex-1 sm:pl-6 flex flex-col gap-2.5">
                        {customSalesPieData.map((d, i) => (
                          <div key={i} className="flex justify-between items-center text-xs sm:text-[13px]">
                            <div className="flex items-center gap-3 min-w-0">
                              <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full shrink-0" style={{ backgroundColor: chartColors[i % chartColors.length] }}></span>
                              <span className="text-slate-600 dark:text-slate-300 font-medium truncate">{d.name}</span>
                            </div>
                            <span className="text-slate-500 dark:text-slate-400 font-semibold shrink-0 ml-2">{((d.value / (customSalesPieTotal || 1)) * 100).toFixed(1)}%</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Expense Breakdown */}
                  <div className="bg-gradient-to-r from-black/[0.04] dark:from-white/[0.04] via-[#E5B869]/10 to-black/[0.04] dark:to-white/[0.04] border border-[#E5B869]/30 shadow-xl shadow-black/40 dark:shadow-none rounded-xl p-4 sm:p-6 shadow-xl flex flex-col items-center">
                    <h2 className="text-slate-900 dark:text-white font-bold mb-4 sm:mb-6 self-start text-base sm:text-lg">Expense Breakdown</h2>
                    <div className="flex flex-col sm:flex-row w-full items-center gap-6">
                      <div className="w-[220px] h-[220px] relative shrink-0">
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie data={customExpensePieData} cx="50%" cy="50%" innerRadius={70} outerRadius={100} stroke="none" dataKey="value">
                              {customExpensePieData.map((e, i) => <Cell key={i} fill={chartColors[i % chartColors.length]} />)}
                            </Pie>
                            <Tooltip cursor={{ fill: '#1e293b' }} itemStyle={{ color: '#fff' }} contentStyle={{ backgroundColor: '#0a0c14', borderColor: '#1f2947', borderRadius: '8px', color: '#fff' }} formatter={(v: any) => gbp(v)} />
                          </PieChart>
                        </ResponsiveContainer>
                        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-2">
                          <span className="text-[#a17a36] dark:text-[#E5B869] font-black text-xl tracking-tighter truncate w-full text-center">{gbp(customExpensePieTotal)}</span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 font-bold uppercase text-center leading-tight mt-1">Total<br/>Expenses</span>
                        </div>
                      </div>
                      <div className="w-full sm:flex-1 sm:pl-6 flex flex-col gap-2.5">
                        {customExpensePieData.map((d, i) => (
                          <div key={i} className="flex justify-between items-center text-xs sm:text-[13px]">
                            <div className="flex items-center gap-3 min-w-0">
                              <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full shrink-0" style={{ backgroundColor: chartColors[i % chartColors.length] }}></span>
                              <span className="text-slate-600 dark:text-slate-300 font-medium truncate max-w-[120px]" title={d.name}>{d.name}</span>
                            </div>
                            <span className="text-slate-500 dark:text-slate-400 font-semibold shrink-0 ml-2">{((d.value / (customExpensePieTotal || 1)) * 100).toFixed(1)}%</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Bottom Row: Supplier Purchases */}
                <div className="bg-gradient-to-r from-black/[0.04] dark:from-white/[0.04] via-[#E5B869]/10 to-black/[0.04] dark:to-white/[0.04] border border-[#E5B869]/30 shadow-xl shadow-black/40 dark:shadow-none rounded-xl p-4 sm:p-6 shadow-xl flex flex-col w-full h-[350px]">
                  <div className="flex justify-between items-center mb-6">
                    <h2 className="text-slate-900 dark:text-white font-bold text-base sm:text-lg">Supplier Purchases</h2>
                    <span className="text-xs bg-slate-300 dark:bg-[#1f2947] text-slate-600 dark:text-slate-300 px-3 py-1.5 rounded-md border border-[#2a3454] uppercase font-bold tracking-wider">Last 6 Months</span>
                  </div>
                  <div className="flex-1 min-h-0 w-full mt-2">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={displayMonthlyData} margin={{ top: 15, right: isMobile ? 10 : 0, left: isMobile ? -25 : -25, bottom: 20 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1f2947" vertical={false} />
                        <XAxis 
                          dataKey="name" 
                          stroke="#64748b" 
                          tick={{ fill: '#94a3b8', fontSize: isMobile ? 10 : 12, fontWeight: 'bold' }}
                          tickMargin={12} 
                          axisLine={false} 
                          tickLine={false} 
                        />
                        <YAxis stroke="#64748b" tick={{ fill: '#94a3b8', fontSize: isMobile ? 10 : 12 }} axisLine={false} tickLine={false} tickFormatter={(v: any) => '£' + (v >= 1000 ? (v/1000).toFixed(1) + 'k' : v)} />
                        <Tooltip cursor={{ fill: '#1e293b' }} itemStyle={{ color: '#fff' }} contentStyle={{ backgroundColor: '#0a0c14', borderColor: '#1f2947', borderRadius: '8px', color: '#fff' }} formatter={(v: any) => gbp(v)} />
                        <Bar dataKey="suppliers" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={60}>
                          {!isMobile && (
                            <LabelList dataKey="suppliers" position="top" fill="#10b981" fontSize={13} fontWeight="bold" formatter={(v: any) => gbp(v)} offset={8} />
                          )}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </div>
            ) : (
            <div className="bg-gradient-to-r from-black/[0.04] dark:from-white/[0.04] via-[#E5B869]/10 to-black/[0.04] dark:to-white/[0.04] border border-[#E5B869]/30 shadow-xl shadow-black/40 dark:shadow-none rounded-3xl p-16 shadow-2xl flex flex-col items-center justify-center text-center mt-6 w-full">
              <h2 className="text-3xl font-black text-slate-900 dark:text-white mb-3">No Data Available</h2>
              <p className="text-slate-500 dark:text-slate-400 max-w-md">There are no sales records available for the selected period.</p>
            </div>
          )}
          </div>

      {/* --- OFFERS TAB --- */}
      <div className={activeTab === 'offers' ? 'block' : 'hidden'}>
        <OffersCampaignView
          offers={offers}
          currWeeklyData={curr6Stats.weeklyData}
          prevWeeklyData={prev6Stats.weeklyData}
          rawSales={rawSales}
          platformData={platformData}
          isAdmin={false}
          clientId={session?.user?.role === 'admin' ? 'client-1' : (session?.user?.clientId || undefined)}
          currentStore="Combined"
          availableStores={['Combined']}
          is2025={false}
          onOffersChange={(updated) => setOffers(updated)}
        />
      </div>
    </div>
  )
}













