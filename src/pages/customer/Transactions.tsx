import { uiText } from '../../uiText';
import { formatDateTime, formatCurrency } from '../../utils';
import { Link } from 'react-router-dom';
import { ArrowLeft, ChevronRight, Star, Gift, Wallet, IndianRupee } from 'lucide-react';
import { UserProfile } from '../../types';
import { useCustomerDashboard, useCustomerTransactions } from '../../hooks/useCustomerData';
import { useState } from 'react';

type Tab = 'transactions' | 'summary';

export function CustomerTransactions({ user }: { user: UserProfile }) {
  const [page, setPage] = useState(1);
  const [activeTab, setActiveTab] = useState<Tab>('transactions');
  const { data, isLoading } = useCustomerTransactions(page);
  const { data: dashboard } = useCustomerDashboard();
  const transactions = data?.transactions ?? [];
  const availablePoints = dashboard?.reward_points ?? 0;
  const summary = data?.summary;
  const allEarned = summary?.total_earned ?? 0;
  const allRedeemed = summary?.total_redeemed ?? 0;
  const monthlyActivity = summary?.monthly_activity ?? [];
  const chartMax = Math.max(1, ...monthlyActivity.flatMap(month => [month.earned, month.redeemed]));
  const monthLabel = (month: string) => new Intl.DateTimeFormat(undefined, { month: 'short' }).format(new Date(`${month}-01T12:00:00`));

  const getInitials = (name?: string) => {
    if (!name) return 'AE';
    const parts = name.trim().split(' ');
    if (parts.length > 1) return (parts[0][0] + parts[1][0]).toUpperCase();
    return name.substring(0, 2).toUpperCase();
  };

  const getAvatarColor = (index: number) => {
    const colors = ['bg-[#e9f8f0] text-[#087a4b]', 'bg-[#fff5dc] text-[#a86100]', 'bg-[#e8f5fb] text-[#0876a9]', 'bg-[#ffedef] text-[#c43745]'];
    return colors[index % colors.length];
  };

  return (
    <div className="glass-points customer-modern-page bg-gray-50 min-h-screen text-gray-900 font-sans pb-[100px]">
      {/* Header */}
      <header className="flex justify-between items-center px-5 py-4 bg-white sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-4 text-gray-800">
          <Link to="/customer/profile"><ArrowLeft size={24} /></Link>
          <h1 className="text-lg font-bold">{uiText("Your Points")}</h1>
        </div>
      </header>

      <div className="px-5 pt-6 space-y-6">
        {/* Points Card */}
        <div className="customer-modern-points-card rounded-[20px] p-5 text-white shadow-lg relative overflow-hidden">
          <div className="absolute -right-4 -top-4 w-32 h-32 bg-white/10 rounded-full blur-2xl"></div>
          <div className="flex justify-between items-center relative z-10">
            <div>
              <p className="text-[13px] font-medium text-green-50/90 mb-1">{uiText("Total AE Points")}</p>
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 bg-[#f59e0b] rounded-full flex items-center justify-center shadow-inner">
                  <span className="text-white font-bold text-lg leading-none">★</span>
                </div>
                <span className="text-[32px] font-bold tracking-tight">{availablePoints}</span>
              </div>
              <p className="text-[11px] text-green-50/70 mt-1">{uiText("Points expire 1 year from issue date")}</p>
            </div>
            <ChevronRight size={24} className="text-white/80" />
          </div>
        </div>

        <div className="glass-stats"><div><Star size={16}/><strong>{allEarned.toLocaleString('en-IN')}</strong><span>{uiText("Total Earned")}</span></div><div><Gift size={16}/><strong>{allRedeemed.toLocaleString('en-IN')}</strong><span>{uiText("Total Redeemed")}</span></div><div><Wallet size={16}/><strong>{availablePoints.toLocaleString('en-IN')}</strong><span>{uiText("Available Balance")}</span></div><div><IndianRupee size={16}/><strong>{(summary?.purchase_count ?? 0).toLocaleString('en-IN')}</strong><span>{uiText("Purchases")}</span></div></div>
        {/* Stats Row */}
        <div className="hidden flex justify-between px-2">
          <div className="text-center">
            <p className="text-[16px] font-bold text-gray-900">{allEarned}</p>
            <p className="text-[12px] font-medium text-gray-500">{uiText("Earned")}</p>
          </div>
          <div className="text-center">
            <p className="text-[16px] font-bold text-gray-900">{allRedeemed}</p>
            <p className="text-[12px] font-medium text-gray-500">{uiText("Redeemed")}</p>
          </div>
          <div className="text-center">
            <p className="text-[16px] font-bold text-[#087a4b]">{availablePoints}</p>
            <p className="text-[12px] font-medium text-gray-500">{uiText("Available")}</p>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-gray-200">
          <button
            onClick={() => setActiveTab('transactions')}
            className={`flex-1 pb-3 text-[14px] font-bold transition-colors ${
              activeTab === 'transactions'
                ? 'text-[#087a4b] border-b-2 border-[#087a4b]'
                : 'text-gray-400 hover:text-gray-600'
            }`}
          >{uiText(" Transactions ")}</button>
          <button
            onClick={() => setActiveTab('summary')}
            className={`flex-1 pb-3 text-[14px] font-bold transition-colors ${
              activeTab === 'summary'
                ? 'text-[#087a4b] border-b-2 border-[#087a4b]'
                : 'text-gray-400 hover:text-gray-600'
            }`}
          >{uiText(" Summary ")}</button>
        </div>

        {/* Tab Content */}
        {activeTab === 'transactions' ? (
          <>
            {/* Transactions List */}
            <div className="space-y-0 divide-y divide-gray-100 bg-white rounded-[24px] border border-gray-100 shadow-sm overflow-hidden mt-6">
              {isLoading ? (
                <div className="py-12 text-center text-gray-400">{uiText("Loading transactions...")}</div>
              ) : transactions.length === 0 ? (
                <div className="py-12 text-center text-gray-400">{uiText("No transactions found.")}</div>
              ) : (
                transactions.map((t, idx) => (
                  <div key={t.id} className="glass-transaction-row p-4 flex items-center justify-between hover:bg-gray-50 transition-colors">
                    <div className="flex items-center gap-4">
                      <div className={`w-12 h-12 ${getAvatarColor(idx)} rounded-full flex items-center justify-center font-bold text-sm tracking-tighter`}>
                        {t.bonus_kind === 'welcome' ? <Gift size={22} /> : getInitials(t.merchant_name)}
                      </div>
                      <div>
                        <p className="font-bold text-[16px] text-gray-900 leading-tight">{t.bonus_kind === 'welcome' ? uiText('Welcome bonus') : t.merchant_name || uiText('Store')}</p>
                        <p className="text-[12px] text-gray-400 mt-1">
                          {formatDateTime(t.created_at)}
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className={`font-bold text-[16px] ${t.type !== 'redeem' ? 'text-[#087a4b]' : 'text-[#c43745]'}`}>
                        {t.type !== 'redeem' ? '+' : '-'}{t.points}<small>{uiText("Points")}</small>
                      </p>
                      <p className="text-[11px] text-gray-300 mt-1 font-medium">{t.bonus_kind === 'welcome' ? uiText('System bonus') : t.type === 'bonus' ? uiText("Loyalty bonus") : t.type === 'earn' ? uiText("Purchase") : uiText("Redemption")}</p>
                    </div>
                    {t.bonus_kind !== 'welcome' && <div className="glass-money">{t.amount == null ? '—' : formatCurrency(t.amount)}<small>{t.type === 'earn' && t.accountingDetailsRecorded ? uiText('Amount to pay') : t.type === 'earn' ? uiText("Purchase") : uiText("Transaction")}</small>
                      {t.type === 'earn' && t.accountingDetailsRecorded && <div style={{fontSize:11,fontWeight:400,lineHeight:1.6,marginTop:6}}>
                        <div>{uiText('Bill total')}: {formatCurrency(t.billTotal)}</div>
                        <div>{uiText('Merchant discount')}: −{formatCurrency(t.merchantDiscount)}</div>
                        <div>{uiText('AE discount')}: −{formatCurrency(t.aeDiscount)}</div>
                        {Number(t.couponDiscount)>0 && <div>{uiText('Coupon')}: −{formatCurrency(t.couponDiscount)}</div>}
                      </div>}
                    </div>}
                  </div>
                ))
              )}
            </div>

            {data?.pagination && data.pagination.totalPages > 1 && (
              <div className="flex justify-between items-center pt-4 pb-6 px-2">
                <button
                  disabled={page === 1}
                  onClick={() => setPage(p => p - 1)}
                  className="px-4 py-2 bg-gray-100 text-gray-600 rounded-full text-sm font-bold disabled:opacity-50"
                >{uiText(" Previous ")}</button>
                <span className="text-sm text-gray-500 font-medium">{uiText("Page ")}{page}{uiText(" of ")}{data.pagination.totalPages}</span>
                <button
                  disabled={page === data.pagination.totalPages}
                  onClick={() => setPage(p => p + 1)}
                  className="px-4 py-2 bg-gray-100 text-gray-600 rounded-full text-sm font-bold disabled:opacity-50"
                >{uiText(" Next ")}</button>
              </div>
            )}
          </>
        ) : (
          /* Summary Tab */
          <div className="space-y-3 mt-2">
            <div className="bg-white rounded-[20px] p-5 border border-gray-100 shadow-sm">
              <p className="text-[13px] font-bold text-gray-500 uppercase tracking-wider mb-4">{uiText("Points Breakdown")}</p>
              <div className="space-y-4">
                {!!summary?.welcome_bonus_points && <div className="glass-points-summary-row flex justify-between items-center"><div className="flex items-center gap-3"><Gift size={22}/><div><p className="font-bold text-[14px]">{uiText('Welcome bonus')}</p><p className="text-[12px] text-gray-500">{uiText('System bonus')}</p></div></div><p className="font-bold text-[18px] text-[#087a4b]">+{summary.welcome_bonus_points}</p></div>}
                <div className="glass-points-summary-row flex justify-between items-center">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 bg-green-100 rounded-full flex items-center justify-center text-[#087a4b] font-bold text-[13px]">+</div>
                    <div>
                      <p className="font-bold text-[14px] text-gray-900">{uiText("Total Earned")}</p>
                      <p className="text-[12px] text-gray-500">{uiText("Purchases and bonuses")}</p>
                    </div>
                  </div>
                  <p className="font-bold text-[18px] text-[#087a4b]">+{allEarned}</p>
                </div>
                <div className="glass-points-summary-row flex justify-between items-center">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 bg-red-100 rounded-full flex items-center justify-center text-red-500 font-bold text-[13px]">-</div>
                    <div>
                      <p className="font-bold text-[14px] text-gray-900">{uiText("Total Redeemed")}</p>
                      <p className="text-[12px] text-gray-500">{uiText("Used for rewards")}</p>
                    </div>
                  </div>
                  <p className="font-bold text-[18px] text-red-500">-{allRedeemed}</p>
                </div>
                <div className="glass-points-summary-row border-t border-gray-100 pt-4 flex justify-between items-center">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 bg-[#f59e0b] rounded-full flex items-center justify-center text-white font-bold text-[13px]">★</div>
                    <div>
                      <p className="font-bold text-[14px] text-gray-900">{uiText("Available Balance")}</p>
                      <p className="text-[12px] text-gray-500">{uiText("Ready to use")}</p>
                    </div>
                  </div>
                  <p className="font-bold text-[18px] text-gray-900">{availablePoints}</p>
                </div>
              </div>
            </div>
            <section className="glass-points-chart" aria-labelledby="customer-points-summary-title">
              <h2 id="customer-points-summary-title">{uiText("Monthly points activity")}</h2>
              <p>{uiText("Last 6 months")}</p>
              <div className="flex gap-4 text-[11px]" aria-label={uiText("Chart legend")}>
                <span><i style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 3, background: '#069854', marginRight: 5 }} />{uiText("Points earned")}</span>
                <span><i style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 3, background: '#1476ed', marginRight: 5 }} />{uiText("Points redeemed")}</span>
              </div>
              <div className="glass-chart-bars" role="list" aria-label={uiText("Monthly points activity chart")}>
                {monthlyActivity.map(month => <div key={month.month} role="listitem" aria-label={`${monthLabel(month.month)}: ${uiText("Points earned")} ${month.earned}, ${uiText("Points redeemed")} ${month.redeemed}`}>
                  <i style={{ height: `${month.earned ? Math.max(3, month.earned / chartMax * 100) : 0}%`, minHeight: month.earned ? 3 : 0 }} />
                  <b style={{ height: `${month.redeemed ? Math.max(3, month.redeemed / chartMax * 100) : 0}%`, minHeight: month.redeemed ? 3 : 0 }} />
                  <small>{monthLabel(month.month)}</small>
                </div>)}
              </div>
              {allEarned === 0 && allRedeemed === 0 && <p className="mt-4">{uiText("Your points activity will appear here.")}</p>}
            </section>
            <div className="bg-white rounded-[20px] p-5 border border-gray-100 shadow-sm">
              <p className="text-[13px] font-bold text-gray-500 uppercase tracking-wider mb-4">{uiText("Activity Stats")}</p>
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-gray-50 rounded-[14px] p-4 text-center">
                  <p className="text-[22px] font-bold text-gray-900">{summary?.purchase_count ?? 0}</p>
                  <p className="text-[12px] font-medium text-gray-500 mt-1">{uiText("Purchases")}</p>
                </div>
                <div className="bg-gray-50 rounded-[14px] p-4 text-center">
                  <p className="text-[22px] font-bold text-gray-900">{summary?.redemption_count ?? 0}</p>
                  <p className="text-[12px] font-medium text-gray-500 mt-1">{uiText("Redemptions")}</p>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
